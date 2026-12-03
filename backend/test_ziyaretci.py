# Ziyaretçi uçlarının ve olay günlüğünün testleri.
import os
import time
import unittest
import uuid

from fastapi.testclient import TestClient

import deneme_ortami  # noqa: F401  # main'den önce yüklenmeli
import api_ziyaretci
import koruma
import main
import ziyaretci
from islem_motoru import GUN, tutarlilik_denetimi
from olay_gunlugu import PostgresOlayGunlugu, SqliteOlayGunlugu, hata_ozeti
from simulasyon import Simulasyon, calisma_kopyasi_ac
from test_simulasyon import SahteSaat
from test_uretici import _ozet
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=10)
TL = 100


class ZiyaretciTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temel = deneme_ortami.KLASOR / "ziyaretci-temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, cls.temel)
        db.close()
        cls.sayac = 0

    def _sunucu(self, gunluk_deposu=None, saat=None):
        """Temel dosyanın taze kopyasıyla, sunucunun açılışta yaptığının aynısını kurar."""
        ZiyaretciTestleri.sayac += 1
        yol = deneme_ortami.KLASOR / f"ziyaretci-calisma{self.sayac}.sqlite"
        sim = Simulasyon(calisma_kopyasi_ac(self.temel, yol), gunluk_deposu, saat)
        self.addCleanup(sim.db.close)
        servis = ziyaretci.ZiyaretciServisi(sim)
        sim.yetis()
        main.app.state.simulasyon = sim
        main.app.state.ziyaretci = servis
        main.app.state.veritabani_yolu = yol
        return sim

    def setUp(self):
        # Ziyaretçi müşterisinin adı ve tanıdıkları rastgele tohumdan üretilir. Testlerde tohum sabitlenir ki
        # sonuç (ör. tanıdıkların ziyaretçiye para gönderip göndermediği) her çalıştırmada aynı olsun.
        sayac = iter(range(1_000_000))
        orijinal = ziyaretci.secrets.token_hex
        ziyaretci.secrets.token_hex = lambda n=8: f"{next(sayac):0{2 * n}x}"
        self.addCleanup(setattr, ziyaretci.secrets, "token_hex", orijinal)
        main.hiz_siniri = koruma.HizSiniri()
        api_ziyaretci.musteri_acma_siniri = koruma.HizSiniri(sinir=3, pencere=3600)
        self.saat = SahteSaat(AYAR.baslangic + 10 * 3600)
        self.gunluk_deposu = SqliteOlayGunlugu()
        self.sim = self._sunucu(self.gunluk_deposu, self.saat)
        self.istemci = TestClient(main.app)
        yanit = self.istemci.post("/api/ziyaretci")
        self.assertEqual(yanit.status_code, 201, yanit.text)
        self.anahtar = yanit.json()["anahtar"]
        self.basliklar = {"X-Ziyaretci-Anahtar": self.anahtar}
        self.ben = self._al("/api/ben")
        self.vadesiz = next(h for h in self.ben["hesaplar"] if h["tur"] == "VADESIZ")
        self.banka_karti = next(k for k in self.ben["kartlar"] if k["tur"] == "BANKA")
        self.kredi_karti = next(k for k in self.ben["kartlar"] if k["tur"] == "KREDI")
        self.alici = self.sim.db.execute(
            "SELECT h.numara, h.id FROM hesaplar h JOIN musteriler m ON m.id = h.musteri_id"
            " WHERE h.tur = 'VADESIZ' AND m.ziyaretci_anahtar_ozeti IS NULL ORDER BY h.id LIMIT 1").fetchone()
        self.market = self._al("/api/is-yerleri?kategori=MARKET")[0]

    def tearDown(self):
        self.assertEqual(tutarlilik_denetimi(self.sim.db), [])
        main.app.state.simulasyon = None
        main.app.state.ziyaretci = None

    # ---------- yardımcılar ----------

    def _al(self, adres, kod=200):
        yanit = self.istemci.get(adres, headers=self.basliklar)
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json()

    def _gonder(self, adres, govde=None, kod=200):
        self.saat.zaman += 60
        yanit = self.istemci.post(adres, json=govde, headers=self.basliklar)
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json() if yanit.content else None

    def _havale(self, tutar, kod=200, **degisen):
        govde = {"gonderen_hesap_id": self.vadesiz["id"], "alici_hesap_no": self.alici["numara"], "tutar_kurus": tutar,
                 "aciklama": "Borç"}
        govde.update(degisen)
        return self._gonder("/api/ben/havale", govde, kod)

    def _bakiye(self, hesap_id):
        return self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0]

    # ---------- testler ----------

    def test_yeni_musteri_hazir_gelir(self):
        self.assertEqual(self.vadesiz["bakiye_kurus"], ziyaretci.ACILIS_BAKIYESI_KURUS)
        self.assertEqual(len(self.ben["kartlar"]), 2)
        for kart in self.ben["kartlar"]:
            self.assertRegex(kart["numara"], r"^•••• •••• •••• \d{4}$")
        self.assertEqual(len(self.ben["tanidiklar"]), ziyaretci.TANIDIK_SAYISI)
        self.assertEqual(self.ben["okunmamis_bildirim"], 1)
        self.assertTrue(self.ben["ziyaretci"])
        self.assertIn("Borç", self.ben["havale_aciklamalari"])

    def test_anahtar_sunucuda_yalnizca_ozet_olarak_durur(self):
        self.assertIsNone(self.sim.db.execute("SELECT 1 FROM musteriler WHERE ziyaretci_anahtar_ozeti = ?",
                                              (self.anahtar,)).fetchone())
        for olay in self.gunluk_deposu.olaylar(0):
            self.assertNotIn(self.anahtar, str(olay.veri))

    def test_anahtarsiz_veya_yanlis_anahtarla_erisilemez(self):
        self.assertEqual(self.istemci.get("/api/ben").status_code, 401)
        self.assertEqual(self.istemci.get("/api/ben", headers={"X-Ziyaretci-Anahtar": "yanlis"}).status_code, 401)

    def test_havale(self):
        sonuc = self._havale(1_500 * TL)
        self.assertEqual(sonuc["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 23_500 * TL)
        hareket = self._al("/api/ben/hareketler")[0]
        self.assertEqual((hareket["tur"], hareket["tutar_kurus"], hareket["kaynak"]), ("HAVALE", 1_500 * TL, "ZIYARETCI"))

    def test_yetersiz_bakiyeli_havale_reddedilir_ve_gerekcesi_doner(self):
        sonuc = self._havale(30_000 * TL)
        self.assertEqual(sonuc["karar"], "RET")
        self.assertEqual([k["kural"] for k in sonuc["kural_sonuclari"]], ["YETERSIZ_BAKIYE"])
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 25_000 * TL)
        self.assertIn("reddedildi", self._al("/api/ben/bildirimler")[0]["mesaj"])

    def test_gecersiz_havaleler(self):
        self._havale(100, kod=422, aciklama="Serbest metin")
        self._havale(100, kod=422, alici_hesap_no="SIM-1000-999999")
        self._havale(100, kod=422, gonderen_hesap_id=self.alici["id"])  # başkasının hesabı
        self._havale(0, kod=422)
        self.assertEqual(len(self.gunluk_deposu.olaylar(0)), 1)  # yalnızca müşteri açılışı

    def test_kart_harcamasi_ve_kartin_kapatilmasi(self):
        govde = {"kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 250 * TL}
        self.assertEqual(self._gonder("/api/ben/kart-harcama", govde)["karar"], "ONAY")
        self._gonder(f"/api/ben/kartlar/{self.banka_karti['id']}/durum", {"durum": "BLOKE"}, 204)
        sonuc = self._gonder("/api/ben/kart-harcama", govde)
        self.assertEqual([k["kural"] for k in sonuc["kural_sonuclari"]], ["KART_BLOKE"])
        self._gonder(f"/api/ben/kartlar/{self.banka_karti['id']}/durum", {"durum": "AKTIF"}, 204)
        self.assertEqual(self._gonder("/api/ben/kart-harcama", govde)["karar"], "ONAY")

    # Kartın internet alışverişi izni ve günlük limiti.
    def test_kart_internet_izni(self):
        e_ticaret = self._al("/api/is-yerleri?kategori=E_TICARET")[0]
        kart = self.banka_karti["id"]
        harca = lambda yer: self._gonder("/api/ben/kart-harcama", {"kart_id": kart, "is_yeri_id": yer["id"], "tutar_kurus": 50 * TL})
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"internet_izni": False}, kod=204)
        self.assertEqual(self._al("/api/ben")["kartlar"][0]["internet_izni"], 0)
        sonuc = harca(e_ticaret)
        self.assertEqual((sonuc["karar"], sonuc["kural_sonuclari"][0]["kural"]), ("RET", "KART_INTERNET_KAPALI"))
        self.assertEqual(harca(self.market)["karar"], "ONAY")  # mağazada kullanılabilir
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"internet_izni": True}, kod=204)
        self.assertEqual(harca(e_ticaret)["karar"], "ONAY")
        mesajlar = [b["mesaj"] for b in self._al("/api/ben/bildirimler")]
        self.assertIn("Kartınız internet alışverişine kapatıldı.", mesajlar)
        self.assertIn("Kartınız internet alışverişine açıldı.", mesajlar)

    def test_kart_gunluk_limiti_musteri_tarafindan_degistirilir(self):
        kart = self.banka_karti["id"]
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"gunluk_limit_kurus": 500 * TL}, kod=204)
        self.assertEqual(self._al("/api/ben")["kartlar"][0]["gunluk_limit_kurus"], 500 * TL)
        sonuc = self._gonder("/api/ben/kart-harcama", {"kart_id": kart, "is_yeri_id": self.market["id"], "tutar_kurus": 600 * TL})
        self.assertEqual(sonuc["kural_sonuclari"][0]["kural"], "KART_GUNLUK_LIMIT")
        # Banka üst sınırının üstü, alt sınırın altı ve başkasının kartı kabul edilmez.
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"gunluk_limit_kurus": ziyaretci.BANKA_KARTI_LIMITI_KURUS + 1}, kod=422)
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"gunluk_limit_kurus": 99 * TL}, kod=422)
        baska = self.sim.db.execute("SELECT id FROM kartlar WHERE musteri_id <> ? LIMIT 1", (self.ben["id"],)).fetchone()[0]
        self._gonder(f"/api/ben/kartlar/{baska}/ayar", {"internet_izni": False}, kod=422)
        self.assertEqual(self._al("/api/ben")["kart_limit_araligi"]["en_az_kurus"], 100 * TL)

    def test_kart_ayarlari_yeniden_acilista_korunur(self):
        kart = self.banka_karti["id"]
        self._gonder(f"/api/ben/kartlar/{kart}/ayar", {"internet_izni": False, "gunluk_limit_kurus": 700 * TL}, kod=204)
        sim = self._sunucu(self.gunluk_deposu, self.saat)
        satir = sim.db.execute("SELECT k.gunluk_limit_kurus, a.internet_izni FROM kartlar k JOIN kart_ayarlari a ON a.kart_id = k.id"
                               " WHERE k.id = ?", (kart,)).fetchone()
        self.assertEqual(tuple(satir), (700 * TL, 0))

    # Harcama analizi yalnızca dışarıya giden ve dışarıdan gelen parayı sayar.
    def test_harcama_analizi(self):
        self._gonder("/api/ben/kart-harcama", {"kart_id": self.kredi_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 300 * TL})
        self._gonder("/api/ben/kart-harcama", {"kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 200 * TL})
        self._havale(1_000 * TL)
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 300 * TL})  # kendi hesapları arası, gider değil
        self._havale(90_000 * TL)  # reddedilen işlem sayılmaz
        analiz = self._al("/api/ben/harcama-analizi")
        bu_ay = analiz["aylar"][-1]
        self.assertEqual(bu_ay["gider_kurus"], 1_500 * TL)
        kategoriler = {k["kategori"]: k for k in analiz["kategoriler"]}
        self.assertEqual(kategoriler["MARKET"]["bu_ay_kurus"], 500 * TL)
        self.assertEqual(kategoriler["MARKET"]["adet"], 2)
        self.assertEqual(kategoriler["HAVALE"]["bu_ay_kurus"], 1_000 * TL)
        self.assertNotIn("KREDI_KARTI_ODEME", kategoriler)
        self.assertEqual(analiz["gecen_ay_ayni_donem_gider_kurus"], 0)  # müşteri bu ay açıldı
        # Açılış bakiyesi gelir değildir; yeni müşterinin geçmiş ayları listelenmez.
        self.assertEqual(len(analiz["aylar"]), 1)
        gelen = self.sim.db.execute(
            "SELECT COALESCE(SUM(i.tutar_kurus), 0) FROM islemler i JOIN hesaplar h ON h.id = i.alan_hesap_id"
            " WHERE h.musteri_id = ? AND i.tur IN ('MAAS', 'HAVALE') AND i.karar <> 'RET'", (self.ben["id"],)).fetchone()[0]
        self.assertEqual(bu_ay["gelir_kurus"], gelen)

    def test_baskasinin_kartiyla_harcama_yapilamaz(self):
        baska_kart = self.sim.db.execute("SELECT id FROM kartlar WHERE musteri_id = 1").fetchone()[0]
        self._gonder("/api/ben/kart-harcama", {"kart_id": baska_kart, "is_yeri_id": self.market["id"], "tutar_kurus": 100}, 422)
        self._gonder(f"/api/ben/kartlar/{baska_kart}/durum", {"durum": "BLOKE"}, 422)

    def test_kredi_karti_harcamasi_ve_borc_odemesi(self):
        kredi = next(h for h in self.ben["hesaplar"] if h["tur"] == "KREDI_KARTI")
        govde = {"kart_id": self.kredi_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 800 * TL}
        self.assertEqual(self._gonder("/api/ben/kart-harcama", govde)["karar"], "ONAY")
        self.assertEqual(self._bakiye(kredi["id"]), -800 * TL)
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 900 * TL}, 422)
        self.assertEqual(self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 800 * TL})["karar"], "ONAY")
        self.assertEqual(self._bakiye(kredi["id"]), 0)
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 24_200 * TL)

    def test_yatirim_aktarimi_uclari(self):
        # Aynı kimlik ikinci kez para oynatmaz; kapanan aktarımın durumu değişmez.
        kimlik = str(uuid.uuid4())
        govde = {"kimlik": kimlik, "tutar_kurus": 4_000 * TL}
        self.assertEqual(self._gonder("/api/ben/yatirim/gonder", govde)["durum"], "BEKLIYOR")
        self.assertEqual(self._gonder("/api/ben/yatirim/gonder", govde)["durum"], "BEKLIYOR")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 21_000 * TL)
        self.assertEqual([(a["kimlik"], a["durum"]) for a in self._al("/api/ben/yatirim")], [(kimlik, "BEKLIYOR")])
        self.assertEqual(self._gonder(f"/api/ben/yatirim/{kimlik}/tamamla")["durum"], "TAMAM")
        self._gonder(f"/api/ben/yatirim/{kimlik}/vazgec", None, 422)

        cekim = str(uuid.uuid4())
        self.assertEqual(self._gonder("/api/ben/yatirim/cek", {"kimlik": cekim, "tutar_kurus": 500 * TL})["islem_id"], None)
        self.assertEqual(self._gonder(f"/api/ben/yatirim/{cekim}/vazgec")["durum"], "IPTAL")
        ret = self._gonder("/api/ben/yatirim/cek", {"kimlik": str(uuid.uuid4()), "tutar_kurus": 300_001 * TL})
        self.assertEqual((ret["karar"], ret["durum"]), ("RET", None))
        self._gonder("/api/ben/yatirim/gonder", {"kimlik": "kisa", "tutar_kurus": 100}, 422)
        self._gonder("/api/ben/yatirim/gonder", {"kimlik": "x" * 36, "tutar_kurus": 100}, 422)
        self._gonder(f"/api/ben/yatirim/{uuid.uuid4()}/tamamla", None, 422)
        self.assertEqual(self.istemci.get("/api/ben/yatirim").status_code, 401)

    def test_bildirimler_okundu(self):
        self._gonder("/api/ben/bildirimler/okundu", None, 204)
        self.assertEqual(self._al("/api/ben")["okunmamis_bildirim"], 0)

    def test_ayni_adresten_cok_musteri_acilamaz(self):
        self._gonder("/api/ziyaretci", None, 201)
        self._gonder("/api/ziyaretci", None, 201)
        self._gonder("/api/ziyaretci", None, 429)

    def test_ziyaretci_siniri(self):
        eski = ziyaretci.EN_FAZLA_ZIYARETCI
        ziyaretci.EN_FAZLA_ZIYARETCI = 1
        self.addCleanup(setattr, ziyaretci, "EN_FAZLA_ZIYARETCI", eski)
        self._gonder("/api/ziyaretci", None, 422)

    def test_simulasyon_hazir_degilken_503(self):
        self.sim.hazir = False
        self._havale(100, kod=503)

    def test_yetisirken_anahtar_reddedilmez_hizmet_verilemiyor_denir(self):
        # 401 dönseydi arayüz anahtarı silerdi ve ziyaretçi müşterisini kaybederdi.
        self.sim.hazir = False
        self._al("/api/ben", 503)
        self.sim.hazir = True
        self.assertEqual(self._al("/api/ben")["id"], self.ben["id"])

    def test_gunluk_yoksa_panel_calisir_ziyaretci_islemleri_kapanir(self):
        self.sim.ziyaretcileri_kapat()
        self._al("/api/ben", 503)
        self._havale(100, kod=503)
        self._gonder("/api/ziyaretci", None, 503)
        self._al("/api/panel/ozet")
        self._al("/api/panel/islemler?adet=5")
        self.assertFalse(self._al("/api/durum")["ziyaretci_acik"])
        once = self.sim.imlec
        self.sim.ilerle(once + 3600)
        self.assertEqual(self.sim.imlec, once + 3600)

    def test_gunluge_ulasilamazsa_islem_uygulanmaz_baglanti_gelince_surer(self):
        def ulasilamiyor():
            raise OSError("bağlantı yok")

        self.gunluk_deposu.denetle = ulasilamiyor
        self._havale(1_000 * TL, kod=503)
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 25_000 * TL)
        del self.gunluk_deposu.denetle
        self.assertEqual(self._havale(1_000 * TL)["karar"], "ONAY")

    def test_gunluge_yazilamazsa_ziyaretci_islemleri_durur(self):
        def yazilamiyor(*_):
            raise OSError("bağlantı koptu")

        self.gunluk_deposu.ekle = yazilamiyor
        self._havale(1_000 * TL, kod=503)
        self.assertFalse(self.sim.ziyaretci_acik)
        self._havale(1_000 * TL, kod=503)
        # yeniden açılışta günlükteki durum esas alınır: yazılamayan havale yoktur
        del self.gunluk_deposu.ekle
        self.sim = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 25_000 * TL)

    def test_acilista_gunluk_okunamazsa_simulasyon_yine_yetisir(self):
        def okunamiyor(sonra):
            raise OSError("bağlantı yok")

        self.gunluk_deposu.olaylar = okunamiyor
        yol = deneme_ortami.KLASOR / "ziyaretci-gunluksuz.sqlite"
        sim = Simulasyon(calisma_kopyasi_ac(self.temel, yol), self.gunluk_deposu, self.saat)
        ziyaretci.ZiyaretciServisi(sim)
        sim.baslat(aralik=0.01)
        self.addCleanup(sim.db.close)
        self.addCleanup(sim.durdur)
        for _ in range(3000):
            if sim.hazir:
                break
            time.sleep(0.01)
        self.assertTrue(sim.hazir)
        self.assertFalse(sim.ziyaretci_acik)

    def test_hata_ozeti_adresi_sizdirmaz(self):
        self.assertNotIn("gizli", hata_ozeti(ValueError("postgresql://kullanici:gizli@sunucu/db")))

    def test_sunucu_yeniden_acilinca_ziyaretci_islemleri_geri_gelir(self):
        self._havale(1_000 * TL)
        self._gonder("/api/ben/kart-harcama", {"kart_id": self.kredi_karti["id"], "is_yeri_id": self.market["id"],
                                               "tutar_kurus": 333 * TL})
        self._gonder(f"/api/ben/kartlar/{self.banka_karti['id']}/durum", {"durum": "BLOKE"}, 204)
        self.saat.zaman += 2 * 3600
        self.sim.ilerle(int(self.saat.zaman))
        once = _ozet(self.sim.db)

        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(_ozet(yeniden.db), once)
        self.sim = yeniden
        # aynı anahtar yeni sunucuda da çalışır
        self.assertEqual(self._al("/api/ben")["id"], self.ben["id"])

    def test_tanidiklar_zamanla_ziyaretciye_para_gonderir(self):
        self.saat.zaman += 120 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        gelen = self.sim.db.execute(
            "SELECT COUNT(*) FROM islemler WHERE alan_hesap_id = ? AND tur = 'HAVALE' AND kaynak = 'SIMULASYON'",
            (self.vadesiz["id"],)).fetchone()[0]
        self.assertGreater(gelen, 0)


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"), "TEST_DATABASE_URL tanımlı değil")
class PostgresGunlukTestleri(unittest.TestCase):
    """Yalnızca bir test veritabanı adresi verilirse çalışır. Tabloyu kullanmadan önce boşaltır."""

    def test_ekle_ve_oku(self):
        gunluk_deposu = PostgresOlayGunlugu(os.environ["TEST_DATABASE_URL"])
        gunluk_deposu._calistir("TRUNCATE ziyaretci_olaylari", ())
        gunluk_deposu.ekle(10, "A", {"x": 1, "metin": "çğü"})
        gunluk_deposu.ekle(20, "B", {"y": 2})
        self.assertEqual([(o.zaman, o.tur, o.veri) for o in gunluk_deposu.olaylar(10)], [(20, "B", {"y": 2})])
        self.assertEqual(gunluk_deposu.olaylar(0)[0].veri["metin"], "çğü")


if __name__ == "__main__":
    unittest.main()
