# Banka paneli uçlarının testleri. Küçük bir dünya üretilir ve simülasyon birkaç saat ilerletilir.
import json
import re
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

import deneme_ortami  # noqa: F401  # main'den önce yüklenmeli
import api_panel
import koruma
import main
import sorgular
from islem_motoru import GUN
from simulasyon import Simulasyon, calisma_kopyasi_ac
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=35, kasitli_carpan=30)


class PanelTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temel = deneme_ortami.KLASOR / "panel-temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, temel)
        db.close()
        cls.yol = deneme_ortami.KLASOR / "panel-calisma.sqlite"
        cls.sim = Simulasyon(calisma_kopyasi_ac(temel, cls.yol))
        cls.sim.ilerle(AYAR.baslangic + GUN // 2)
        cls.sim.hazir = True

    @classmethod
    def tearDownClass(cls):
        cls.sim.db.close()

    def setUp(self):
        main.hiz_siniri = koruma.HizSiniri()
        main.app.state.simulasyon = self.sim
        main.app.state.veritabani_yolu = self.yol
        self.istemci = TestClient(main.app)

    def tearDown(self):
        main.app.state.simulasyon = None

    def _al(self, adres, kod=200):
        yanit = self.istemci.get(adres)
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json()

    def test_durum(self):
        durum = self._al("/api/durum")
        self.assertTrue(durum["hazir"])
        self.assertEqual(durum["simulasyon_zamani"], AYAR.baslangic + GUN // 2)

    def test_simulasyon_yoksa_503(self):
        main.app.state.simulasyon = None
        self._al("/api/panel/ozet", 503)

    def test_panel_ozeti(self):
        ozet = self._al("/api/panel/ozet")
        self.assertEqual(ozet["musteri_sayisi"], AYAR.musteri_sayisi)
        self.assertEqual(len(ozet["son_30_gun"]), 30)
        self.assertGreater(sum(g["adet"] for g in ozet["son_30_gun"]), 0)
        self.assertGreater(ozet["bugun"]["adet"], 0)
        self.assertTrue(ozet["kategoriler"])
        self.assertEqual(sum(s["musteri"] for s in ozet["sehirler"]), AYAR.musteri_sayisi)
        beklenen = self.sim.db.execute("SELECT SUM(bakiye_kurus) FROM hesaplar WHERE tur = 'VADESIZ'").fetchone()[0]
        self.assertEqual(ozet["toplam_mevduat_kurus"], beklenen)

    def test_islemler_yeniden_eskiye_ve_sayfali(self):
        ilk = self._al("/api/panel/islemler?adet=20")
        self.assertEqual(len(ilk), 20)
        kimlikler = [i["id"] for i in ilk]
        self.assertEqual(kimlikler, sorted(kimlikler, reverse=True))
        ikinci = self._al(f"/api/panel/islemler?adet=20&once={kimlikler[-1]}")
        self.assertLess(ikinci[0]["id"], kimlikler[-1])

    def test_islem_bicimi(self):
        islem = self._al("/api/panel/islemler?tur=KART_HARCAMA&adet=1")[0]
        for anahtar in ("id", "zaman", "tur", "karar", "tutar_kurus", "aciklama", "kategori", "gonderen", "alan", "uyarilar"):
            self.assertIn(anahtar, islem)
        self.assertTrue(islem["gonderen"]["no"].startswith("SIM-"))
        self.assertIsNotNone(islem["kategori"])

    def test_karar_filtresi_ve_uyarilar(self):
        reddedilenler = self._al("/api/panel/islemler?karar=RET&adet=10")
        self.assertTrue(reddedilenler)
        for islem in reddedilenler:
            self.assertEqual(islem["karar"], "RET")
            self.assertTrue(any(u["seviye"] == "RET" for u in islem["uyarilar"]))
        for islem in self._al("/api/panel/islemler?sadece_uyarili=true&adet=30"):
            self.assertIn(islem["karar"], ("UYARI", "RET"))

    def test_gecersiz_filtreler_reddedilir(self):
        self._al("/api/panel/islemler?karar=BELKI", 422)
        self._al("/api/panel/islemler?tur=KUMAR", 422)
        self._al("/api/panel/islemler?adet=500", 422)
        self._al("/api/is-yerleri?kategori=SILAH", 422)

    def test_musteri_filtresi(self):
        islemler = self._al("/api/panel/islemler?musteri_id=3&adet=30")
        self.assertTrue(islemler)
        for islem in islemler:
            self.assertIn(3, (islem["gonderen"]["musteri_id"], islem["alan"]["musteri_id"]))

    def test_musteri_arama_ve_detay(self):
        musteri = self._al("/api/panel/musteriler?adet=1")[0]
        bulunan = self._al(f"/api/panel/musteriler?ara={musteri['soyad']}")
        self.assertIn(musteri["id"], [m["id"] for m in bulunan])
        detay = self._al(f"/api/panel/musteriler/{musteri['id']}")
        self.assertEqual(detay["ad"], musteri["ad"])
        self.assertTrue(detay["hesaplar"])
        self.assertTrue(detay["son_islemler"])
        for kart in detay["kartlar"]:
            self.assertRegex(kart["numara"], r"^•••• •••• •••• \d{4}$")
        self.assertNotRegex(json.dumps(detay), r"\d{16}")
        self._al("/api/panel/musteriler/99999", 404)

    def test_is_yerleri(self):
        hepsi = self._al("/api/is-yerleri")
        self.assertTrue(hepsi)
        self.assertNotIn("FATURA", {y["kategori"] for y in hepsi})
        marketler = self._al("/api/is-yerleri?kategori=MARKET")
        self.assertEqual({y["kategori"] for y in marketler}, {"MARKET"})

    def test_akis_yeni_islemleri_sirayla_verir(self):
        db = sorgular.okuma_baglantisi(self.yol)
        self.addCleanup(db.close)
        en_son = db.execute("SELECT MAX(id) FROM islemler").fetchone()[0]
        mesajlar, son = api_panel.akis_mesajlari(db, en_son - 5)
        self.assertEqual(len(mesajlar), 5)
        self.assertEqual(son, en_son)
        kimlikler = [int(re.match(r"id: (\d+)", m).group(1)) for m in mesajlar]
        self.assertEqual(kimlikler, list(range(en_son - 4, en_son + 1)))
        self.assertTrue(all("event: islem\ndata: {" in m and m.endswith("\n\n") for m in mesajlar))
        self.assertEqual(api_panel.akis_mesajlari(db, en_son), ([], en_son))


if __name__ == "__main__":
    unittest.main()
