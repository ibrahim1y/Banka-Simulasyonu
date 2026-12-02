# Canlı simülasyonun testleri. Asıl denetlenen şey tekrarlanabilirlik: saat nasıl ilerletilirse ilerletilsin
# ve sunucu kaç kez yeniden başlatılırsa başlatılsın, aynı olaylar aynı sonucu vermeli.
import os
import time
import random
import sqlite3
import tempfile
import unittest
from pathlib import Path

import veritabani
from islem_motoru import GUN, IslemIstegi, tutarlilik_denetimi
from simulasyon import KayitliOlay, Simulasyon, SimulasyonHazirDegil, calisma_kopyasi_ac
from test_uretici import _ozet
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=4, kasitli_carpan=20)


class SahteSaat:
    def __init__(self, zaman: int):
        self.zaman = zaman

    def __call__(self) -> float:
        return self.zaman


class BellekGunlugu:
    def __init__(self):
        self.kayitlar: list[KayitliOlay] = []

    def ekle(self, zaman, tur, veri):
        self.kayitlar.append(KayitliOlay(len(self.kayitlar) + 1, zaman, tur, dict(veri)))
        return len(self.kayitlar)

    def denetle(self):
        pass

    def olaylar(self, sonra):
        return [o for o in self.kayitlar if o.zaman > sonra]


def _test_havalesini_tanimla(sim: Simulasyon) -> None:
    """Testlerde kullanılan basit bir ziyaretçi olayı: 1 numaralı müşteriden 2 numaralıya havale."""

    def uygula(zaman, veri):
        gonderen = sim.db.execute("SELECT id FROM hesaplar WHERE musteri_id = 1 AND tur = 'VADESIZ'").fetchone()[0]
        alan = sim.db.execute("SELECT id FROM hesaplar WHERE musteri_id = 2 AND tur = 'VADESIZ'").fetchone()[0]
        return sim.motor.isle(IslemIstegi(zaman, "HAVALE", "ZIYARETCI", gonderen, alan, veri["tutar"], "Deneme",
                                          musteri_id=1))

    sim.ziyaretci_olayi_tanimla("TEST_HAVALE", uygula)


class SimulasyonTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.klasor = tempfile.TemporaryDirectory()
        cls.temel = Path(cls.klasor.name) / "temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, cls.temel)
        db.close()
        cls.sayac = 0

    @classmethod
    def tearDownClass(cls):
        cls.klasor.cleanup()

    def _kopya(self) -> sqlite3.Connection:
        SimulasyonTestleri.sayac += 1
        db = calisma_kopyasi_ac(self.temel, Path(self.klasor.name) / f"calisma{self.sayac}.sqlite")
        self.addCleanup(db.close)
        return db

    def test_kopya_temel_dosyayi_degistirmez(self):
        once = os.path.getmtime(self.temel)
        sim = Simulasyon(self._kopya())
        sim.ilerle(AYAR.baslangic + GUN)
        self.assertEqual(os.path.getmtime(self.temel), once)
        temel = veritabani.baglan(self.temel)
        self.assertEqual(int(temel.execute("SELECT deger FROM simulasyon_durumu WHERE anahtar = 'son_islenen_zaman'")
                             .fetchone()[0]), AYAR.baslangic - 1)
        temel.close()

    def test_saat_ilerledikce_islem_uretilir_ve_defter_tutarli_kalir(self):
        sim = Simulasyon(self._kopya())
        once = sim.db.execute("SELECT COUNT(*) FROM islemler").fetchone()[0]
        islenen = sim.ilerle(AYAR.baslangic + 2 * GUN)
        self.assertGreater(islenen, 0)
        self.assertGreater(sim.db.execute("SELECT COUNT(*) FROM islemler").fetchone()[0], once)
        self.assertEqual(sim.db.execute("SELECT MAX(zaman) FROM islemler").fetchone()[0] <= AYAR.baslangic + 2 * GUN, True)
        self.assertEqual(tutarlilik_denetimi(sim.db), [])

    def test_saat_nasil_ilerletilirse_ilerletilsin_sonuc_ayni(self):
        hedef = AYAR.baslangic + 3 * GUN
        tek_seferde = Simulasyon(self._kopya())
        tek_seferde.ilerle(hedef)
        parca_parca = Simulasyon(self._kopya())
        rng = random.Random(3)
        while parca_parca.imlec < hedef:
            parca_parca.ilerle(min(hedef, parca_parca.imlec + rng.randint(1, 20_000)))
        self.assertEqual(_ozet(tek_seferde.db), _ozet(parca_parca.db))

    def test_geri_gitmez(self):
        sim = Simulasyon(self._kopya())
        sim.ilerle(AYAR.baslangic + GUN)
        self.assertEqual(sim.ilerle(AYAR.baslangic), 0)
        self.assertEqual(sim.imlec, AYAR.baslangic + GUN)

    def test_ziyaretci_olaylari_yeniden_oynatilinca_ayni_sonuc(self):
        saat = SahteSaat(AYAR.baslangic)
        gunluk_deposu = BellekGunlugu()
        canli = Simulasyon(self._kopya(), gunluk_deposu, saat)
        _test_havalesini_tanimla(canli)
        canli.yetis()
        rng = random.Random(9)
        for _ in range(12):
            saat.zaman += rng.randint(600, 20_000)
            canli.ilerle(int(saat.zaman) - rng.randint(0, 500))  # arka plan iş parçacığının araya girmesi
            canli.ziyaretci_olayi("TEST_HAVALE", {"tutar": rng.randint(100, 5_000_00)})
        saat.zaman += 5_000
        canli.ilerle(int(saat.zaman))

        # Sunucu yeniden başlatılır: temel dosyanın taze kopyası ve aynı günlük.
        yeniden = Simulasyon(self._kopya(), gunluk_deposu, saat)
        _test_havalesini_tanimla(yeniden)
        yeniden.yetis()
        self.assertEqual(yeniden.imlec, canli.imlec)
        self.assertEqual(_ozet(yeniden.db), _ozet(canli.db))
        ziyaretci_islemleri = yeniden.db.execute("SELECT COUNT(*) FROM islemler WHERE kaynak = 'ZIYARETCI'").fetchone()[0]
        self.assertEqual(ziyaretci_islemleri, 12)

    def test_yetismeden_ziyaretci_islemi_kabul_edilmez(self):
        sim = Simulasyon(self._kopya(), BellekGunlugu(), SahteSaat(AYAR.baslangic + GUN))
        _test_havalesini_tanimla(sim)
        with self.assertRaises(SimulasyonHazirDegil):
            sim.ziyaretci_olayi("TEST_HAVALE", {"tutar": 100})
        sim.yetis()
        self.assertTrue(sim.hazir)
        self.assertEqual(sim.ziyaretci_olayi("TEST_HAVALE", {"tutar": 100}).karar, "ONAY")

    def test_arka_planda_calisir(self):
        saat = SahteSaat(AYAR.baslangic + GUN // 2)
        sim = Simulasyon(self._kopya(), None, saat)
        sim.baslat(aralik=0.01)
        self.addCleanup(sim.durdur)
        for _ in range(3000):  # yavaş CI makinelerinde de yetişmeye zaman tanınır (en fazla 30 sn)
            if sim.hazir:
                break
            time.sleep(0.01)
        self.assertTrue(sim.hazir)
        self.assertEqual(sim.imlec, saat.zaman)

    def test_bellekte_yetisme_ayni_sonucu_dosyaya_yazar(self):
        # Bellekte yetişip dosyaya yazmak, doğrudan dosyada ilerlemekle aynı sonucu vermeli.
        saat = SahteSaat(AYAR.baslangic + GUN + 777)
        gunluk_deposu = BellekGunlugu()
        gunluk_deposu.ekle(AYAR.baslangic + 5_000, "TEST_HAVALE", {"tutar": 12_345})
        dogrudan = Simulasyon(self._kopya(), gunluk_deposu, saat)
        _test_havalesini_tanimla(dogrudan)
        dogrudan.yetis()

        bellekte = Simulasyon(self._kopya(), gunluk_deposu, saat)
        _test_havalesini_tanimla(bellekte)
        disk = bellekte.db
        bellekte.bellekte_yetis()
        self.assertTrue(bellekte.hazir)
        self.assertIs(bellekte.db, disk)
        self.assertEqual(bellekte.imlec, saat.zaman)
        self.assertEqual(_ozet(disk), _ozet(dogrudan.db))
        # yetiştikten sonra canlı akış dosya üzerinde sürer
        saat.zaman += 3_600
        bellekte.ilerle(int(saat.zaman))
        dogrudan.ilerle(int(saat.zaman))
        self.assertEqual(_ozet(disk), _ozet(dogrudan.db))


if __name__ == "__main__":
    unittest.main()
