# Derlemede ilerletmenin testleri. Asıl denetlenen: ilerletilmiş veritabanıyla açılan sunucu, hiç kapanmamış
# bir sunucuyla birebir aynı durumda olmalı.
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

import deneme_ortami
import ziyaretci
from ilerlet import ilerlet
from islem_motoru import GUN, tutarlilik_denetimi
from olay_gunlugu import SqliteOlayGunlugu
from simulasyon import Simulasyon, calisma_kopyasi_ac, durum_oku
from test_simulasyon import SahteSaat
from test_uretici import _ozet
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=5)
KLASOR = deneme_ortami.KLASOR / "ilerlet"


class IlerletmeTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        KLASOR.mkdir(exist_ok=True)
        cls.temel = KLASOR / "temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, cls.temel)
        db.close()
        cls.sayac = 0

    def _kopya(self, ad: str) -> Path:
        IlerletmeTestleri.sayac += 1
        hedef = KLASOR / f"{ad}{self.sayac}.sqlite"
        shutil.copy(self.temel, hedef)
        return hedef

    def _sunucu(self, yol: Path, gunluk_deposu, saat) -> Simulasyon:
        IlerletmeTestleri.sayac += 1
        sim = Simulasyon(calisma_kopyasi_ac(yol, KLASOR / f"calisma{self.sayac}.sqlite"), gunluk_deposu, saat)
        self.addCleanup(sim.db.close)
        servis = ziyaretci.ZiyaretciServisi(sim)
        sim.yetis()
        return sim, servis

    def test_ilerletilmis_veritabani_kesintisiz_sunucuyla_ayni_sonucu_verir(self):
        gunluk_deposu = SqliteOlayGunlugu()
        saat = SahteSaat(AYAR.baslangic + 9 * 3600)
        canli, servis = self._sunucu(self.temel, gunluk_deposu, saat)

        # Üç güne yayılan ziyaretçi işlemleri: müşteri açma, havale, kart harcaması, kart kapatma.
        _, musteri = servis.musteri_ac()
        ben = canli.db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (musteri,)).fetchone()[0]
        alici = canli.db.execute("SELECT numara FROM hesaplar WHERE musteri_id = 1 AND tur = 'VADESIZ'").fetchone()[0]
        kart = canli.db.execute("SELECT id FROM kartlar WHERE musteri_id = ? AND tur = 'BANKA'", (musteri,)).fetchone()[0]
        is_yeri = canli.db.execute("SELECT id FROM is_yerleri WHERE kategori = 'MARKET'").fetchone()[0]
        for gun in range(3):
            saat.zaman = AYAR.baslangic + gun * GUN + 14 * 3600
            servis.havale(musteri, ben, alici, 1_000_00 + gun, "Borç")
            saat.zaman += 600
            servis.kart_harcamasi(musteri, kart, is_yeri, 250_00)
        servis.kart_durumu(musteri, kart, "BLOKE")

        # Dördüncü günün öğleni: kesintisiz sunucu buraya kadar ilerler.
        saat.zaman = AYAR.baslangic + 3 * GUN + 12 * 3600
        canli.ilerle(int(saat.zaman))

        # Derleme dördüncü günün başında yapılır, sunucu öğlen açılır.
        derleme = self._kopya("derleme")
        onceki, yeni = ilerlet(derleme, gunluk_deposu, AYAR.baslangic + 3 * GUN - 1)
        self.assertEqual((onceki, yeni), (AYAR.baslangic - 1, AYAR.baslangic + 3 * GUN - 1))
        yeniden, _ = self._sunucu(derleme, gunluk_deposu, saat)

        self.assertEqual(yeniden.imlec, canli.imlec)
        self.assertEqual(_ozet(yeniden.db), _ozet(canli.db))
        self.assertEqual(tutarlilik_denetimi(yeniden.db), [])

    def test_hedef_gecmisteyse_dokunmaz(self):
        yol = self._kopya("gecmis")
        once = yol.read_bytes()
        self.assertEqual(ilerlet(yol, SqliteOlayGunlugu(), AYAR.baslangic - 10), (AYAR.baslangic - 1, AYAR.baslangic - 1))
        self.assertEqual(yol.read_bytes(), once)

    def test_ziyaretci_olayi_yoksa_yalnizca_simulasyon_ilerler(self):
        yol = self._kopya("bos")
        ilerlet(yol, SqliteOlayGunlugu(), AYAR.baslangic + GUN - 1)
        db = calisma_kopyasi_ac(yol, KLASOR / "bos-calisma.sqlite")
        self.addCleanup(db.close)
        self.assertEqual(int(durum_oku(db)["son_islenen_zaman"]), AYAR.baslangic + GUN - 1)
        self.assertGreater(db.execute("SELECT COUNT(*) FROM islemler WHERE zaman >= ?", (AYAR.baslangic,)).fetchone()[0], 0)

    def test_adres_yoksa_betik_veritabanini_degistirmez(self):
        yol = self._kopya("betik")
        once = yol.read_bytes()
        sonuc = subprocess.run(
            [sys.executable, "ilerlet.py", str(yol), "--adres-dosyasi", str(KLASOR / "olmayan-dosya")],
            cwd=Path(__file__).resolve().parent, capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(sonuc.returncode, 0, sonuc.stderr)
        self.assertIn("ilerletilmeden", sonuc.stdout)
        self.assertEqual(yol.read_bytes(), once)


if __name__ == "__main__":
    unittest.main()
