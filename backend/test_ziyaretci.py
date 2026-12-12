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
import ekstre
from islem_motoru import GUN, tutarlilik_denetimi
from para import gun_baslangici  # Geç ödeme testinde gün sınırı için.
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

    # Çoklu ziyaretçi testlerinde yeni sanal müşteri açıp başlık, profil ve vadesiz hesabını döner.
    def _yeni_ziyaretci(self):
        self.saat.zaman += 60
        yanit = self.istemci.post("/api/ziyaretci")
        self.assertEqual(yanit.status_code, 201, yanit.text)
        basliklar = {"X-Ziyaretci-Anahtar": yanit.json()["anahtar"]}
        ben = self.istemci.get("/api/ben", headers=basliklar).json()
        vadesiz = next(h for h in ben["hesaplar"] if h["tur"] == "VADESIZ")
        return basliklar, ben, vadesiz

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

    # Takma ad tanımlama, değiştirme, kaldırma, kendi kendine sorgulama ve bildirim akışı.
    def test_takma_ad_tanimlama_degistirme_kaldirma(self):
        self.assertIsNone(self.ben["takma_ad"])
        self._gonder("/api/ben/takma-ad", {"ad": "Deniz.Kaya_1"}, kod=204)
        self.assertEqual(self._al("/api/ben")["takma_ad"], "deniz.kaya_1")

        # Kendi takma adına bakmak serbesttir; maskeli ad ve hesap numarasının son 4 hanesi döner.
        onizleme = self._al("/api/ben/takma-ad/deniz.kaya_1")
        self.assertEqual(onizleme["ad"], "deniz.kaya_1")
        self.assertIn("***", onizleme["alici_ad"])
        self.assertTrue(onizleme["hesap_no"].endswith(self.vadesiz["numara"][-4:]))

        self._gonder("/api/ben/takma-ad", {"ad": "yeni_adres"}, kod=204)
        self.assertEqual(self._al("/api/ben")["takma_ad"], "yeni_adres")
        self._al("/api/ben/takma-ad/deniz.kaya_1", kod=404)

        self._gonder("/api/ben/takma-ad", {"ad": None}, kod=204)
        self.assertIsNone(self._al("/api/ben")["takma_ad"])
        self._al("/api/ben/takma-ad/yeni_adres", kod=404)

        mesajlar = [b["mesaj"] for b in self._al("/api/ben/bildirimler")]
        self.assertTrue(any("@deniz.kaya_1" in m for m in mesajlar))
        self.assertTrue(any("@yeni_adres" in m for m in mesajlar))
        self.assertTrue(any("kaldırıldı" in m for m in mesajlar))

    # Geçersiz biçimli ve başkasına ait takma adlar reddedilir, olay günlüğüne yazılmaz.
    def test_takma_ad_gecersiz_ve_cakisan(self):
        olay_sayisi = len(self.gunluk_deposu.olaylar(0))
        for hatali in ("", "ab", "a" * 21, "1abc", "_abc", ".abc", "ali-veli", "ali veli", "@ali_1", "şeker"):
            self._gonder("/api/ben/takma-ad", {"ad": hatali}, kod=422)
        with self.assertRaises(ValueError):
            main.app.state.ziyaretci.takma_ad(self.ben["id"], "9gecersiz")
        self.assertEqual(len(self.gunluk_deposu.olaylar(0)), olay_sayisi)

        self._gonder("/api/ben/takma-ad", {"ad": "ortak_ad"}, kod=204)
        diger_basliklar, _, _ = self._yeni_ziyaretci()
        olay_sayisi_sonra = len(self.gunluk_deposu.olaylar(0))
        self.saat.zaman += 60
        yanit = self.istemci.post("/api/ben/takma-ad", json={"ad": "ORTAK_AD"}, headers=diger_basliklar)
        self.assertEqual(yanit.status_code, 422, yanit.text)
        self.assertEqual(len(self.gunluk_deposu.olaylar(0)), olay_sayisi_sonra)

    # "@takmaad" ile havale alıcı bakiyesini artırır, bulunamayan takma ad 422 döner.
    def test_takma_adla_havale(self):
        alici_basliklar, alici_ben, alici_vadesiz = self._yeni_ziyaretci()
        self.saat.zaman += 60
        self.assertEqual(
            self.istemci.post("/api/ben/takma-ad", json={"ad": "alici_hesap"}, headers=alici_basliklar).status_code,
            204,
        )
        onizleme = self._al("/api/ben/takma-ad/alici_hesap")
        self.assertTrue(onizleme["alici_ad"].startswith(f"{alici_ben['ad'][0]}***"))
        self.assertTrue(onizleme["hesap_no"].endswith(alici_vadesiz["numara"][-4:]))

        sonuc = self._havale(1_200 * TL, alici_hesap_no="@alici_hesap")
        self.assertEqual(sonuc["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), 23_800 * TL)
        self.assertEqual(self._bakiye(alici_vadesiz["id"]), 26_200 * TL)

        olay_sayisi = len(self.gunluk_deposu.olaylar(0))
        self._havale(100 * TL, kod=422, alici_hesap_no="@olmayan_kisi")
        self.assertEqual(len(self.gunluk_deposu.olaylar(0)), olay_sayisi)

    # Sunucu olay günlüğünden yeniden açıldığında takma ad ve takma adla yapılan havale korunur.
    def test_takma_ad_ve_havale_yeniden_acilista_korunur(self):
        alici_basliklar, _, alici_vadesiz = self._yeni_ziyaretci()
        self._gonder("/api/ben/takma-ad", {"ad": "gonderen_1"}, kod=204)
        self.saat.zaman += 60
        self.assertEqual(
            self.istemci.post("/api/ben/takma-ad", json={"ad": "hedef_1"}, headers=alici_basliklar).status_code,
            204,
        )
        self.assertEqual(self._havale(1_000 * TL, alici_hesap_no="@hedef_1")["karar"], "ONAY")
        once_gonderen = self._bakiye(self.vadesiz["id"])
        once_alici = self._bakiye(alici_vadesiz["id"])

        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.sim = yeniden
        self.assertEqual(self._al("/api/ben")["takma_ad"], "gonderen_1")
        self.assertEqual(self._al("/api/ben/takma-ad/hedef_1")["ad"], "hedef_1")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once_gonderen)
        self.assertEqual(self._bakiye(alici_vadesiz["id"]), once_alici)

    # Takma ad başka müşteriye geçse bile olay günlüğündeki eski havale çözülmüş hesapla doğru alıcıya uygulanır.
    def test_takma_ad_degistikten_sonra_yeniden_oynatma_eski_havaleyi_dogru_aliciya_uygular(self):
        b_basliklar, _, b_vadesiz = self._yeni_ziyaretci()
        c_basliklar, _, c_vadesiz = self._yeni_ziyaretci()

        self.saat.zaman += 60
        self.assertEqual(
            self.istemci.post("/api/ben/takma-ad", json={"ad": "ortak.isim"}, headers=b_basliklar).status_code,
            204,
        )
        self.assertEqual(self._havale(1_000 * TL, alici_hesap_no="@ortak.isim")["karar"], "ONAY")

        # Olay günlüğüne takma ad yerine çözülmüş hesap numarası yazılmış olmalıdır.
        havale_olaylari = [o for o in self.gunluk_deposu.olaylar(0) if o.tur == "HAVALE"]
        self.assertEqual(havale_olaylari[-1].veri["alici_hesap_no"], b_vadesiz["numara"])

        # B takma adını değiştirir, C eski takma adı alır; yeni havale C'ye gider.
        self.saat.zaman += 60
        self.assertEqual(
            self.istemci.post("/api/ben/takma-ad", json={"ad": "b_yeni_ad"}, headers=b_basliklar).status_code,
            204,
        )
        self.saat.zaman += 60
        self.assertEqual(
            self.istemci.post("/api/ben/takma-ad", json={"ad": "ortak.isim"}, headers=c_basliklar).status_code,
            204,
        )
        self.assertEqual(self._havale(500 * TL, alici_hesap_no="@ortak.isim")["karar"], "ONAY")

        beklenen = (
            self._bakiye(self.vadesiz["id"]),
            self._bakiye(b_vadesiz["id"]),
            self._bakiye(c_vadesiz["id"]),
        )
        self.assertEqual(beklenen, (23_500 * TL, 26_000 * TL, 25_500 * TL))

        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.sim = yeniden
        self.assertEqual(
            (self._bakiye(self.vadesiz["id"]), self._bakiye(b_vadesiz["id"]), self._bakiye(c_vadesiz["id"])),
            beklenen,
        )
        self.assertEqual(self.istemci.get("/api/ben", headers=b_basliklar).json()["takma_ad"], "b_yeni_ad")
        self.assertEqual(self.istemci.get("/api/ben", headers=c_basliklar).json()["takma_ad"], "ortak.isim")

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


    # Kumbara, para üstü ve hedef bildirimi.
    def test_kumbara_ve_para_ustu(self):
        self._gonder("/api/ben/kumbara/aktar", {"yon": "CEK", "tutar_kurus": 10 * TL}, 422)
        self._gonder("/api/ben/kumbara/ayar", {"para_ustu": True, "hedef_kurus": 100 * TL}, 204)
        kumbara = self._al("/api/ben")["kumbara"]
        self.assertEqual((kumbara["bakiye_kurus"], kumbara["para_ustu"], kumbara["hedef_kurus"]), (0, True, 100 * TL))
        harca = lambda kart, tutar: self._gonder("/api/ben/kart-harcama", {  # noqa: E731
            "kart_id": kart["id"], "is_yeri_id": self.market["id"], "tutar_kurus": tutar})
        harca(self.banka_karti, 12_340)
        self.assertEqual(self._bakiye(kumbara["hesap_id"]), 660)
        harca(self.banka_karti, 50 * TL)
        harca(self.kredi_karti, 5_050)
        self.assertEqual(self._bakiye(kumbara["hesap_id"]), 660)
        vadesiz = self._bakiye(self.vadesiz["id"])
        self.assertEqual(self._gonder("/api/ben/kumbara/aktar", {"yon": "YATIR", "tutar_kurus": 100 * TL})["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), vadesiz - 100 * TL)
        self.assertTrue(any("hedefine ulaştı" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))
        self._gonder("/api/ben/kumbara/aktar", {"yon": "CEK", "tutar_kurus": 50 * TL})
        self.assertEqual(self._bakiye(kumbara["hesap_id"]), 5_660)
        self.assertEqual(self._gonder("/api/ben/kumbara/aktar", {"yon": "CEK", "tutar_kurus": 100 * TL})["karar"], "RET")
        self._gonder("/api/ben/kumbara/ayar", {"para_ustu": False}, 204)
        harca(self.banka_karti, 1_001)
        self.assertEqual(self._bakiye(kumbara["hesap_id"]), 5_660)

    # Sanal kişilerden istenen para ertesi gün yanıtlanır; tanımayan her zaman reddeder.
    def test_para_iste_ve_bolustur(self):
        tanidiklar = [t["hesap_no"] for t in self.ben["tanidiklar"]][:2]
        yabanci = self.sim.db.execute(
            "SELECT h.numara FROM hesaplar h JOIN musteriler m ON m.id = h.musteri_id WHERE h.tur = 'VADESIZ'"
            " AND m.ziyaretci_anahtar_ozeti IS NULL AND m.id NOT IN (SELECT tanidik_id FROM tanidiklar WHERE musteri_id = ?)"
            " ORDER BY h.id LIMIT 1", (self.ben["id"],)).fetchone()[0]
        govde = {"hesap_nolar": tanidiklar, "toplam_kurus": 301 * TL, "aciklama": "Yemek hesabı", "kendisi_dahil": True}
        self.assertEqual(len(self._gonder("/api/ben/istekler", govde, 201)["istek_idleri"]), 2)
        self._gonder("/api/ben/istekler", {**govde, "hesap_nolar": [yabanci], "kendisi_dahil": False}, 201)
        giden = self._al("/api/ben/istekler")["giden"]
        self.assertEqual(sorted(i["tutar_kurus"] for i in giden), [10_033, 10_033, 30_100])
        self._gonder("/api/ben/istekler", {**govde, "hesap_nolar": [self.vadesiz["numara"]]}, 422)
        self._gonder("/api/ben/istekler", {**govde, "aciklama": "Serbest metin"}, 422)
        self._gonder("/api/ben/istekler", {**govde, "hesap_nolar": [yabanci, yabanci]}, 422)
        vadesiz = self._bakiye(self.vadesiz["id"])
        self.saat.zaman += 2 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        giden = self._al("/api/ben/istekler")["giden"]
        self.assertNotIn("BEKLIYOR", [i["durum"] for i in giden])
        self.assertEqual(next(i for i in giden if i["karsi_hesap_no"] == yabanci)["durum"], "REDDEDILDI")
        odenen = self.sim.db.execute(
            "SELECT COALESCE(SUM(i.tutar_kurus), 0) FROM para_istekleri p JOIN islemler i ON i.id = p.islem_id"
            " WHERE p.isteyen_musteri_id = ?", (self.ben["id"],)).fetchone()[0]
        gelen_diger = self.sim.db.execute(
            "SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler WHERE alan_hesap_id = ? AND karar <> 'RET' AND zaman > ?"
            " AND id NOT IN (SELECT islem_id FROM para_istekleri WHERE islem_id IS NOT NULL)",
            (self.vadesiz["id"], int(self.saat.zaman) - 2 * GUN)).fetchone()[0]
        giden_diger = self.sim.db.execute(
            "SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler WHERE gonderen_hesap_id = ? AND karar <> 'RET' AND zaman > ?",
            (self.vadesiz["id"], int(self.saat.zaman) - 2 * GUN)).fetchone()[0]
        self.assertEqual(self._bakiye(self.vadesiz["id"]), vadesiz + odenen + gelen_diger - giden_diger)

    # İki ziyaretçi arasında istek, ödeme, ret ve geri alma.
    def test_ziyaretciler_arasi_para_istegi(self):
        diger = {"X-Ziyaretci-Anahtar": self.istemci.post("/api/ziyaretci").json()["anahtar"]}
        diger_ben = self.istemci.get("/api/ben", headers=diger).json()
        diger_vadesiz = next(h for h in diger_ben["hesaplar"] if h["tur"] == "VADESIZ")

        def iste(tutar):
            yanit = self.istemci.post("/api/ben/istekler", headers=diger, json={
                "hesap_nolar": [self.vadesiz["numara"]], "toplam_kurus": tutar, "aciklama": "Borç"})
            self.assertEqual(yanit.status_code, 201, yanit.text)
            return yanit.json()["istek_idleri"][0]
        odenecek, reddedilecek, geri_alinacak = iste(75 * TL), iste(20 * TL), iste(30 * TL)
        self.assertEqual({i["id"] for i in self._al("/api/ben/istekler")["gelen"]}, {odenecek, reddedilecek, geri_alinacak})
        once = self._bakiye(self.vadesiz["id"]), self._bakiye(diger_vadesiz["id"])
        self.assertEqual(self._gonder(f"/api/ben/istekler/{odenecek}/yanitla", {"ode": True})["karar"], "ONAY")
        self.assertEqual((self._bakiye(self.vadesiz["id"]), self._bakiye(diger_vadesiz["id"])),
                         (once[0] - 75 * TL, once[1] + 75 * TL))
        self._gonder(f"/api/ben/istekler/{reddedilecek}/yanitla", {"ode": False})
        self._gonder(f"/api/ben/istekler/{geri_alinacak}/iptal", None, 422)
        self.assertEqual(self.istemci.post(f"/api/ben/istekler/{geri_alinacak}/iptal", headers=diger).status_code, 204)
        self._gonder(f"/api/ben/istekler/{geri_alinacak}/yanitla", {"ode": True}, 422)
        self._gonder(f"/api/ben/istekler/{odenecek}/yanitla", {"ode": True}, 422)
        durumlar = {i["id"]: i["durum"] for i in self._al("/api/ben/istekler")["gelen"]}
        self.assertEqual(durumlar, {odenecek: "ODENDI", reddedilecek: "REDDEDILDI", geri_alinacak: "IPTAL"})

    # Talimatlar her ayın gününde çalışır, kaldırılan talimat bir daha çalışmaz.
    def test_duzenli_odeme_talimatlari(self):
        kurum = self._al("/api/is-yerleri?kategori=FATURA")[0]
        havale = {"tur": "HAVALE", "gun": 15, "alici_hesap_no": self.alici["numara"], "tutar_kurus": 250 * TL,
                  "aciklama": "Kira payı"}
        havale_id = self._gonder("/api/ben/talimatlar", havale, 201)["talimat_id"]
        self._gonder("/api/ben/talimatlar", {"tur": "FATURA", "gun": 3, "is_yeri_id": kurum["id"]}, 201)
        self._gonder("/api/ben/talimatlar", {"tur": "FATURA", "gun": 5, "is_yeri_id": kurum["id"]}, 422)
        self._gonder("/api/ben/talimatlar", {**havale, "alici_hesap_no": self.vadesiz["numara"]}, 422)
        self._gonder("/api/ben/talimatlar", {**havale, "gun": 29}, 422)
        self._gonder("/api/ben/talimatlar", {"tur": "FATURA", "gun": 3, "is_yeri_id": self.market["id"]}, 422)
        self.assertEqual([t["tur"] for t in self._al("/api/ben/talimatlar")], ["FATURA", "HAVALE"])

        def sayilar():
            return [self.sim.db.execute(
                f"SELECT COUNT(*) FROM islemler WHERE gonderen_hesap_id = ? AND {kosul}",
                (self.vadesiz["id"],)).fetchone()[0] for kosul in ("aciklama = 'Düzenli ödeme: Kira payı'", "tur = 'FATURA'")]
        self.saat.zaman += 40 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        ilk = sayilar()
        self.assertGreaterEqual(min(ilk), 1)
        self._gonder(f"/api/ben/talimatlar/{havale_id}/sil", None, 204)
        self._gonder(f"/api/ben/talimatlar/{havale_id}/sil", None, 422)
        self.saat.zaman += 40 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        son = sayilar()
        self.assertEqual(son[0], ilk[0])
        self.assertGreater(son[1], ilk[1])
        self.assertTrue(any("Düzenli ödeme talimatınızla" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))

    # Kumbara, istek ve talimatlar olay günlüğünden yeniden kurulunca aynı sonucu verir.
    def test_yeni_ozellikler_yeniden_acilista_korunur(self):
        self._gonder("/api/ben/kumbara/ayar", {"para_ustu": True}, 204)
        self._gonder("/api/ben/kart-harcama", {"kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"],
                                               "tutar_kurus": 4_321})
        self._gonder("/api/ben/istekler", {"hesap_nolar": [self.ben["tanidiklar"][0]["hesap_no"]], "toplam_kurus": 80 * TL,
                                           "aciklama": "Borç"}, 201)
        self._gonder("/api/ben/talimatlar", {"tur": "HAVALE", "gun": 10, "alici_hesap_no": self.alici["numara"],
                                             "tutar_kurus": 90 * TL, "aciklama": "Harçlık"}, 201)
        self.saat.zaman += 35 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        tablolar = ("kumbaralar", "para_istekleri", "talimatlar")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden


    # Vadeli hesap vadesinde faiz ve stopajla kapanır, bozulan hesap faiz almaz.
    def test_vadeli_mevduat(self):
        secenekler = self._al("/api/ben/vadeli")["secenekler"]
        self.assertEqual([s["vade_gun"] for s in secenekler], [32, 92, 181, 365])
        self._gonder("/api/ben/vadeli", {"tutar_kurus": 500 * TL, "vade_gun": 32}, 422)
        self._gonder("/api/ben/vadeli", {"tutar_kurus": 2_000 * TL, "vade_gun": 33}, 422)
        self._gonder("/api/ben/vadeli", {"tutar_kurus": 900_000 * TL, "vade_gun": 32}, 422)
        once = self._bakiye(self.vadesiz["id"])
        vadeli = self._gonder("/api/ben/vadeli", {"tutar_kurus": 10_000 * TL, "vade_gun": 32}, 201)["hesap_id"]
        bozulacak = self._gonder("/api/ben/vadeli", {"tutar_kurus": 2_000 * TL, "vade_gun": 92}, 201)["hesap_id"]
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - 12_000 * TL)
        acik = {h["hesap_id"]: h for h in self._al("/api/ben/vadeli")["hesaplar"]}
        # 10.000 TL * %38 * 32 / 365 = 333,15 TL brüt; %17,5 stopaj 58,30 TL
        self.assertEqual((acik[vadeli]["brut_faiz_kurus"], acik[vadeli]["stopaj_kurus"]), (33_315, 5_830))
        self._gonder(f"/api/ben/vadeli/{bozulacak}/boz")
        self._gonder(f"/api/ben/vadeli/{bozulacak}/boz", None, 422)
        self.assertEqual(self._bakiye(bozulacak), 0)
        gelen_diger = lambda: self.sim.db.execute(  # noqa: E731
            "SELECT COALESCE(SUM(k.tutar_kurus), 0) FROM kayitlar k JOIN islemler i ON i.id = k.islem_id"
            " WHERE k.hesap_id = ? AND i.tur NOT IN ('VADELI')", (self.vadesiz["id"],)).fetchone()[0]
        ara = self._bakiye(self.vadesiz["id"]) - gelen_diger()
        self.saat.zaman += 33 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        self.assertEqual(self._bakiye(vadeli), 0)
        self.assertEqual(self._bakiye(self.vadesiz["id"]) - gelen_diger() - ara, 10_000 * TL + 33_315 - 5_830)
        durumlar = {h["hesap_id"]: h["durum"] for h in self._al("/api/ben/vadeli")["hesaplar"]}
        self.assertEqual(durumlar, {vadeli: "KAPANDI", bozulacak: "BOZULDU"})
        self.assertTrue(any("vadesi doldu" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))

    # Kumbara ayın ilk günü geçen ayın ortalama bakiyesi üzerinden faiz alır; vadeli hesap yeniden
    # açılışta aynı sonuçla kurulur.
    def test_kumbara_faizi_ve_yeniden_acilis(self):
        self._gonder("/api/ben/kumbara/aktar", {"yon": "YATIR", "tutar_kurus": 5_000 * TL})
        kumbara = self._al("/api/ben")["kumbara"]
        self.assertEqual(kumbara["yillik_faiz_onbinde"], 3_000)
        self._gonder("/api/ben/vadeli", {"tutar_kurus": 3_000 * TL, "vade_gun": 32}, 201)
        self.saat.zaman += 70 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        faizler = self.sim.db.execute(
            "SELECT tutar_kurus FROM islemler WHERE alan_hesap_id = ? AND tur = 'FAIZ' ORDER BY zaman",
            (kumbara["hesap_id"],)).fetchall()
        self.assertGreaterEqual(len(faizler), 2)
        # Tam ay boyunca duran 5.000 TL ve ilk ayın net faizi: (5.000 TL + net faiz) * %30 * gün / 365
        ilk_net = faizler[0][0] - faizler[0][0] * 1_750 // 10_000
        self.assertIn(faizler[1][0], [(5_000 * TL + ilk_net) * 3_000 * g // (10_000 * 365) for g in (30, 31)])
        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM vadeli_hesaplar").fetchall()
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM vadeli_hesaplar").fetchall()), once)
        self.sim = yeniden

    # Serbest çalışan programı: katılma, vergi payının ayrılması, günlük sınır, aylık maaş, tamponun
    # azalınca düşük maaş, ayrılma ve günlükten yeniden kurulumda aynı sonuç.
    def _serbest_maas_gunu(self):
        """2-10 gün sonrasından ayın 28'ini geçmeyen ilk gün ve o güne kalan gün sayısı."""
        from para import istanbul_saati
        for k in range(2, 11):
            gun = istanbul_saati(int(self.saat.zaman) + k * GUN).day
            if gun <= 28:
                return gun, k

    def _serbest_gun_ilerle(self, gun_sayisi):
        self.saat.zaman += gun_sayisi * GUN
        self.sim.ilerle(int(self.saat.zaman))

    def test_serbest_calisan_programi(self):
        oz = self._al("/api/ben/serbest")
        self.assertFalse(oz["katildi"])
        # Katılmamış müşteriye 40.000 TL beyan ve %20 pay varsayımıyla öneri: 40.000 * 0,8 * 0,7 = 22.400 TL.
        self.assertEqual(oz["onerilen_maas"]["tutar_kurus"], 22_400 * TL)
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Proje", "tutar_kurus": 1_000 * TL}, 422)
        maas_gunu, kalan = self._serbest_maas_gunu()
        ayar = {"tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL, "maas_gunu": maas_gunu,
                "beklenen_gelir_kurus": 0}
        self._gonder("/api/ben/serbest/ayar", {**ayar, "vergi_orani_onbinde": 100}, 422)
        self._gonder("/api/ben/serbest/ayar", {**ayar, "maas_kurus": 500 * TL}, 422)
        self._gonder("/api/ben/serbest/ayar", {**ayar, "maas_gunu": 29}, 422)
        self._gonder("/api/ben/serbest/ayar", ayar, 204)
        oz = self._al("/api/ben/serbest")
        self.assertTrue(oz["katildi"] and oz["aktif"])
        havuz, vergi = oz["havuz"]["hesap_id"], oz["vergi"]["hesap_id"]

        # 100.000 TL'lik gelirin %20'si vergi kumbarasına ayrılır; günde en fazla 5 elle kayıt.
        self.assertEqual(self._gonder("/api/ben/serbest/tahsilat",
                                      {"kaynak_adi": "Ajans proje ödemesi", "tutar_kurus": 100_000 * TL})["karar"], "ONAY")
        self.assertEqual((self._bakiye(havuz), self._bakiye(vergi)), (80_000 * TL, 20_000 * TL))
        for _ in range(4):
            self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Küçük iş", "tutar_kurus": 100 * TL})
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Küçük iş", "tutar_kurus": 100 * TL}, 422)
        self.assertEqual(self._bakiye(havuz), 80_320 * TL)
        self.assertEqual(self._al("/api/ben/serbest")["tampon_hafta_onda"], 80_320 * TL * 10 // (30_000 * TL * 12 // 52))

        # Maaş gününde havuzdan vadesize tam maaş aktarılır.
        vadesiz = self._bakiye(self.vadesiz["id"])
        self._serbest_gun_ilerle(kalan + 1)
        self.assertEqual(self._bakiye(self.vadesiz["id"]) - vadesiz, 30_000 * TL)
        self.assertEqual(self._bakiye(havuz), 50_320 * TL)
        self.assertEqual(self._al("/api/ben/serbest")["son_maaslar"][0]["durum"], "TAM")

        # Tampon 2 haftanın altına inecekse maaş %20 düşük ödenir.
        self._gonder("/api/ben/serbest/aktar", {"yon": "HAVUZDAN", "tutar_kurus": 10_320 * TL})
        self.assertEqual(self._gonder("/api/ben/serbest/aktar", {"yon": "VERGIDEN", "tutar_kurus": 30_000 * TL})["karar"],
                         "RET")
        self._serbest_gun_ilerle(31)
        maas = self._al("/api/ben/serbest")["son_maaslar"][0]
        self.assertEqual((maas["durum"], maas["odenen_kurus"]), ("DUSURULDU", 24_000 * TL))
        self.assertEqual(self._bakiye(havuz), 16_000 * TL)

        # Ayrılınca kalan para vadesize döner, planlama durur.
        self._gonder("/api/ben/serbest/ayril", None, 204)
        self.assertEqual(self.sim.db.execute(
            "SELECT SUM(tutar_kurus) FROM islemler WHERE alan_hesap_id = ? AND aciklama LIKE '%kapanış aktarımı'",
            (self.vadesiz["id"],)).fetchone()[0], 36_080 * TL)  # havuzda 16.000, kumbarada 20.080 TL
        self.assertEqual((self._bakiye(havuz), self._bakiye(vergi)), (0, 0))
        self.assertFalse(self._al("/api/ben/serbest")["aktif"])
        self._gonder("/api/ben/serbest/aktar", {"yon": "HAVUZA", "tutar_kurus": 10 * TL}, 422)

        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM serbest_maaslar").fetchall()
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM serbest_maaslar").fetchall()), once)
        self.sim = yeniden

    # Gelir Havuzu'na gelen net iş geliri kredi değerlendirmesinde gelir sayılır; tampon zayıflar ya da
    # vergi kumbarası boşaltılırsa düzenli gelir puanı düşer.
    def test_serbest_nakit_akisi_kredi_notu(self):
        def gelir_bileseni():
            notu = self._al("/api/ben/kredi")["kredi_notu"]
            return notu, next(b for b in notu["bilesenler"] if b["kod"] == "GELIR")
        notu, gelir = gelir_bileseni()
        self.assertEqual((notu["aylik_gelir_kurus"], gelir["puan"], notu["nakit_akisi"]), (0, 0, None))
        self._gonder("/api/ben/serbest/ayar", {"tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL,
                                               "maas_gunu": 28, "beklenen_gelir_kurus": 0}, 204)
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Ajans proje ödemesi", "tutar_kurus": 90_000 * TL})
        notu, gelir = gelir_bileseni()
        # 90.000 TL'den %20 vergi payı düşülür; üç aylık ortalama alınır.
        self.assertEqual(notu["aylik_gelir_kurus"], 72_000 * TL // 3)
        self.assertEqual((gelir["puan"], notu["nakit_akisi"]["puan_dusumu"]), (150, 0))
        self.assertIn("Gelir Havuzu", gelir["aciklama"])

        # Vergi kumbarasının yarısından fazlası çekilirse puan düşer.
        self._gonder("/api/ben/serbest/aktar", {"yon": "VERGIDEN", "tutar_kurus": 10_000 * TL})
        notu, gelir = gelir_bileseni()
        self.assertEqual((gelir["puan"], notu["nakit_akisi"]["vergi_korunuyor"]), (55, False))
        # Tampon 2 haftanın altına inince puan sıfıra kadar düşer.
        self._gonder("/api/ben/serbest/aktar", {"yon": "HAVUZDAN", "tutar_kurus": 65_000 * TL})
        notu, gelir = gelir_bileseni()
        self.assertEqual((gelir["puan"], notu["nakit_akisi"]["puan_dusumu"]), (0, 190))
        self.assertEqual(len(notu["nakit_akisi"]["notlar"]), 2)

        # Programdan ayrılınca düzeltme kalkar, ama gelen gelir gelir sayılmaya devam eder.
        self._gonder("/api/ben/serbest/ayril", None, 204)
        notu, gelir = gelir_bileseni()
        self.assertEqual((notu["nakit_akisi"], gelir["puan"], notu["aylik_gelir_kurus"]), (None, 150, 72_000 * TL // 3))

    # Faturaya karşılık avans: gelir olmadan verilmez, oran ve komisyon doğru hesaplanır, fatura vadede
    # ödenince avans havuzdan geri alınır; açık avans varken programdan ayrılınamaz.
    def test_serbest_fatura_avansi(self):
        self._gonder("/api/ben/serbest/ayar", {"tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL,
                                               "maas_gunu": 28, "beklenen_gelir_kurus": 0}, 204)
        fatura = {"karsi_taraf": "Ajans", "tutar_kurus": 50_000 * TL, "vade_gun": 30}
        self._gonder("/api/ben/serbest/faturalar", {**fatura, "vade_gun": 5}, 422)
        self._gonder("/api/ben/serbest/faturalar", {**fatura, "tutar_kurus": 500 * TL}, 422)
        fatura_id = self._gonder("/api/ben/serbest/faturalar", fatura, 201)["fatura_id"]
        oz = self._al("/api/ben/serbest")
        self.assertFalse(oz["faturalar"][0]["avans_onizleme"]["uygun"])  # henüz gelir yok
        self._gonder(f"/api/ben/serbest/faturalar/{fatura_id}/avans", None, 422)

        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Proje", "tutar_kurus": 90_000 * TL})
        onizleme = self._al("/api/ben/serbest")["faturalar"][0]["avans_onizleme"]
        gun = onizleme["kalan_gun"]
        self.assertIn(gun, (30, 31))
        # %20 vergi payında avans oranı %70: 35.000 TL; komisyon 30 gün için %2,5.
        self.assertEqual((onizleme["uygun"], onizleme["avans_kurus"]), (True, 35_000 * TL))
        self.assertEqual(onizleme["komisyon_kurus"], 35_000 * TL * 250 * gun // (10_000 * 30))
        havuz = self._al("/api/ben/serbest")["havuz"]["hesap_id"]
        once = self._bakiye(havuz)
        avans = self._gonder(f"/api/ben/serbest/faturalar/{fatura_id}/avans")
        self.assertEqual(self._bakiye(havuz) - once, avans["net_kurus"])
        self._gonder(f"/api/ben/serbest/faturalar/{fatura_id}/avans", None, 422)
        self._gonder(f"/api/ben/serbest/faturalar/{fatura_id}/iptal", None, 422)
        self._gonder("/api/ben/serbest/ayril", None, 422)

        # Avanssız fatura iptal edilebilir.
        ikinci = self._gonder("/api/ben/serbest/faturalar", {**fatura, "tutar_kurus": 10_000 * TL}, 201)["fatura_id"]
        self._gonder(f"/api/ben/serbest/faturalar/{ikinci}/iptal", None, 204)

        # Vade geçince (karşı taraf en çok 14 gün gecikir) fatura ödenir, avans havuzdan geri alınır.
        self._serbest_gun_ilerle(46)
        durumlar = {f["id"]: f["durum"] for f in self._al("/api/ben/serbest")["faturalar"]}
        self.assertEqual((durumlar[fatura_id], durumlar[ikinci]), ("ODENDI", "IPTAL"))
        self.assertEqual([tuple(r) for r in self.sim.db.execute(
            "SELECT tutar_kurus, vergi_payi_kurus FROM serbest_tahsilatlar WHERE kaynak_adi = 'Ajans fatura ödemesi'").fetchall()
            ], [(50_000 * TL, 10_000 * TL)])
        self.assertEqual([r[0] for r in self.sim.db.execute(
            "SELECT tutar_kurus FROM islemler WHERE gonderen_hesap_id = ? AND tur = 'KREDI_TAKSIT'", (havuz,))], [35_000 * TL])
        self._gonder("/api/ben/serbest/ayril", None, 204)

        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM serbest_faturalar").fetchall()
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM serbest_faturalar").fetchall()), once)
        self.sim = yeniden

    # Üç tam aylık geçmiş oluşunca öneri gerçek gelirden hesaplanır; mevcut maaştan belirgin farklıysa ayın
    # ilk günü bildirilir. Maaş kendiliğinden değişmez.
    def test_serbest_maas_onerisi_bildirimi(self):
        ayar = {"tur": "ICERIK_URETICISI", "vergi_orani_onbinde": 1_500, "maas_kurus": 100_000 * TL, "maas_gunu": 28,
                "beklenen_gelir_kurus": 60_000 * TL}
        self._gonder("/api/ben/serbest/ayar", ayar, 204)
        self.assertEqual(self._al("/api/ben/serbest")["onerilen_maas"]["ay_sayisi"], 0)
        self._serbest_gun_ilerle(125)
        oz = self._al("/api/ben/serbest")
        oneri = oz["onerilen_maas"]
        self.assertGreaterEqual(oneri["ay_sayisi"], 3)
        self.assertLess(oneri["tutar_kurus"], 100_000 * TL)
        self.assertEqual(oneri["tutar_kurus"] % (100 * TL), 0)
        self.assertEqual(oz["ayar"]["maas_kurus"], 100_000 * TL)  # maaş kendiliğinden değişmedi
        # Bildirim ucu yalnız son 30 bildirimi verir; aradaki gelir ve maaş bildirimleri nedeniyle doğrudan tabloya bakılır.
        bildirimler = [r[0] for r in self.sim.db.execute("SELECT mesaj FROM bildirimler WHERE musteri_id = ?", (self.ben["id"],))
                       if "önerilen maaşınız" in r[0]]
        self.assertGreaterEqual(len(bildirimler), 1)
        # Öneri uygulanınca maaş güncellenir.
        self._gonder("/api/ben/serbest/ayar", {**ayar, "maas_kurus": oneri["tutar_kurus"]}, 204)
        self.assertEqual(self._al("/api/ben/serbest")["ayar"]["maas_kurus"], oneri["tutar_kurus"])

        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM bildirimler ORDER BY id").fetchall()
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM bildirimler ORDER BY id").fetchall()), once)
        self.sim = yeniden

    # Beyan edilen aylık gelire göre simülasyon iş geliri üretir; aynı günlükten aynı gelirler çıkar.
    def test_serbest_planlanan_gelir(self):
        ayar = {"tur": "ICERIK_URETICISI", "vergi_orani_onbinde": 1_500, "maas_kurus": 20_000 * TL, "maas_gunu": 15,
                "beklenen_gelir_kurus": 60_000 * TL}
        self._gonder("/api/ben/serbest/ayar", ayar, 204)
        self._serbest_gun_ilerle(60)
        tahsilatlar = self.sim.db.execute("SELECT tutar_kurus, vergi_payi_kurus, elle FROM serbest_tahsilatlar").fetchall()
        self.assertGreater(len(tahsilatlar), 0)
        for tutar, pay, elle in tahsilatlar:
            self.assertEqual((pay, elle), (tutar * 1_500 // 10_000, 0))
        oz = self._al("/api/ben/serbest")
        self.assertEqual(sum(a["gelir_kurus"] for a in oz["aylar"]), sum(t[0] for t in tahsilatlar))
        self.assertGreaterEqual(len(oz["son_maaslar"]), 1)
        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM serbest_tahsilatlar").fetchall()
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM serbest_tahsilatlar").fetchall()), once)
        self.sim = yeniden


    # Sanal kart yalnız internette geçer, dondurulamaz, silinince yenisi alınabilir.
    def test_sanal_kart(self):
        kart_id = self._gonder("/api/ben/sanal-kart", None, 201)["kart_id"]
        self._gonder("/api/ben/sanal-kart", None, 422)
        e_ticaret = self._al("/api/is-yerleri?kategori=E_TICARET")[0]
        harca = lambda yer, tutar: self._gonder("/api/ben/kart-harcama", {  # noqa: E731
            "kart_id": kart_id, "is_yeri_id": yer["id"], "tutar_kurus": tutar})
        self.assertEqual(harca(e_ticaret, 150 * TL)["karar"], "ONAY")
        sonuc = harca(self.market, 50 * TL)
        self.assertEqual((sonuc["karar"], sonuc["kural_sonuclari"][0]["kural"]), ("RET", "SANAL_KART_FIZIKSEL"))
        self.assertEqual(harca(e_ticaret, 2_000 * TL)["karar"], "RET")
        self._gonder(f"/api/ben/kartlar/{kart_id}/durum", {"durum": "BLOKE"}, 422)
        self._gonder(f"/api/ben/kartlar/{kart_id}/ayar", {"gunluk_limit_kurus": 5_000 * TL}, 204)
        self.assertEqual(harca(e_ticaret, 2_000 * TL)["karar"], "ONAY")
        self._gonder(f"/api/ben/sanal-kart/{kart_id}/sil", None, 204)
        self.assertEqual(harca(e_ticaret, 10 * TL)["karar"], "RET")
        yeni = self._gonder("/api/ben/sanal-kart", None, 201)["kart_id"]
        self.assertNotEqual(yeni, kart_id)

    # Bütçe %80'de ve aşılınca bir kez uyarır, harcamayı engellemez.
    def test_kategori_butcesi(self):
        self._gonder("/api/ben/butce", {"kategori": "FATURA", "limit_kurus": 100 * TL}, 422)
        self._gonder("/api/ben/butce", {"kategori": "MARKET", "limit_kurus": 1_000 * TL}, 204)
        harca = lambda tutar: self._gonder("/api/ben/kart-harcama", {  # noqa: E731
            "kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": tutar})
        uyarilar = lambda: [b["mesaj"] for b in self._al("/api/ben/bildirimler") if "bütçe" in b["mesaj"]]  # noqa: E731
        harca(700 * TL)
        self.assertEqual(uyarilar(), [])
        harca(150 * TL)
        harca(50 * TL)
        self.assertEqual(len(uyarilar()), 1)
        self.assertEqual(harca(200 * TL)["karar"], "ONAY")
        self.assertTrue(any("aştınız" in u for u in uyarilar()))
        self.assertEqual(self._al("/api/ben")["butceler"],
                         [{"kategori": "MARKET", "limit_kurus": 1_000 * TL, "harcanan_kurus": 1_100 * TL}])
        self._gonder("/api/ben/butce", {"kategori": "MARKET"}, 204)
        self.assertEqual(self._al("/api/ben")["butceler"], [])

    # Uyarıya takılan havale onay bekler; onaylanınca gerçekleşir, iptal edilen veya süresi dolan
    # havalede para hareket etmez. Sunucu yeniden açıldığında aynı durum oluşur.
    def test_supheli_havale_onay_bekler(self):
        once = self._bakiye(self.vadesiz["id"])
        self.assertEqual(self._havale(100 * TL)["karar"], "ONAY")
        self.assertEqual(self._havale(100 * TL)["karar"], "ONAY")
        # Aynı alıcıya bir saat içinde üçüncü havale uyarı kuralına takılır.
        bekleyen = self._havale(300 * TL)
        self.assertEqual((bekleyen["karar"], bekleyen["islem_id"]), ("ONAY_BEKLIYOR", None))
        self.assertEqual([k["kural"] for k in bekleyen["kural_sonuclari"]], ["TEKRARLI_HAVALE"])
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - 200 * TL)
        self.assertEqual(self._al("/api/ben")["bekleyen_islem_sayisi"], 1)
        self.assertTrue(any("onayınızı bekliyor" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))
        liste = self._al("/api/ben/bekleyen-islemler")
        self.assertEqual((liste[0]["id"], liste[0]["durum"], liste[0]["tutar_kurus"], liste[0]["uyarilar"][0]["kural"]),
                         (bekleyen["bekleyen_id"], "BEKLIYOR", 300 * TL, "TEKRARLI_HAVALE"))
        self.assertEqual(liste[0]["alici_hesap_no"], self.alici["numara"])

        sonuc = self._gonder(f"/api/ben/bekleyen-islemler/{bekleyen['bekleyen_id']}/onayla")
        self.assertEqual(sonuc["karar"], "UYARI")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - 500 * TL)
        self.assertEqual(self._al("/api/ben/bekleyen-islemler")[0]["islem_id"], sonuc["islem_id"])
        self._gonder(f"/api/ben/bekleyen-islemler/{bekleyen['bekleyen_id']}/onayla", kod=422)

        iptal = self._havale(400 * TL)["bekleyen_id"]
        self._gonder(f"/api/ben/bekleyen-islemler/{iptal}/iptal", kod=204)
        self._gonder(f"/api/ben/bekleyen-islemler/{iptal}/onayla", kod=422)

        geciken = self._havale(500 * TL)["bekleyen_id"]
        self.saat.zaman += 16 * 60
        self.sim.ilerle(int(self.saat.zaman))
        self._gonder(f"/api/ben/bekleyen-islemler/{geciken}/onayla", kod=422)
        durumlar = [k["durum"] for k in self._al("/api/ben/bekleyen-islemler")]
        self.assertEqual(durumlar, ["SURESI_DOLDU", "IPTAL", "ONAYLANDI"])
        self.assertEqual(self._al("/api/ben")["bekleyen_islem_sayisi"], 0)
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - 500 * TL)

        tablo = self.sim.db.execute("SELECT * FROM bekleyen_islemler").fetchall()
        ozet = _ozet(self.sim.db)
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), yeniden.db.execute("SELECT * FROM bekleyen_islemler").fetchall()), (ozet, tablo))
        self.sim = yeniden

    # Onay beklerken bakiye azalırsa onaylanan havale reddedilir ve listede Reddedildi görünür.
    def test_onayda_reddedilen_havale(self):
        self._havale(100 * TL)
        self._havale(100 * TL)
        bekleyen = self._havale(20_000 * TL)["bekleyen_id"]
        self._gonder("/api/ben/vadeli", {"tutar_kurus": 10_000 * TL, "vade_gun": 32}, 201)
        once = self._bakiye(self.vadesiz["id"])
        self.assertEqual(self._gonder(f"/api/ben/bekleyen-islemler/{bekleyen}/onayla")["karar"], "RET")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once)
        self.assertEqual(self._al("/api/ben/bekleyen-islemler")[0]["durum"], "REDDEDILDI")

    # Onaya bırakılamayacak havale (ör. yetersiz bakiye) doğrudan reddedilir, bekleyen kayıt açılmaz.
    def test_reddedilecek_havale_onay_beklemez(self):
        self.assertEqual(self._havale(100 * TL)["karar"], "ONAY")
        self.assertEqual(self._havale(100 * TL)["karar"], "ONAY")
        self.assertEqual(self._havale(900_000 * TL)["karar"], "RET")
        self.assertEqual(self._al("/api/ben/bekleyen-islemler"), [])

    # Otomatik aktarım izin olmadan yapılamaz ve aylık sınırı aşamaz; izin kaldırılınca durur.
    def test_otomatik_yatirim_izni(self):
        gonder = lambda tutar, kod=200: self._gonder(  # noqa: E731
            "/api/ben/yatirim/gonder", {"kimlik": str(uuid.uuid4()), "tutar_kurus": tutar, "otomatik": True}, kod)
        self.assertEqual(self._al("/api/ben/yatirim/otomatik-izin"), {"aylik_limit_kurus": None, "bu_ay_kullanilan_kurus": 0})
        gonder(100 * TL, 422)
        self._gonder("/api/ben/yatirim/otomatik-izin", {"aylik_limit_kurus": 500 * TL}, 204)
        self.assertEqual(gonder(300 * TL)["durum"], "BEKLIYOR")
        gonder(300 * TL, 422)
        self.assertEqual(gonder(200 * TL)["durum"], "BEKLIYOR")
        self.assertEqual(self._al("/api/ben/yatirim/otomatik-izin")["bu_ay_kullanilan_kurus"], 500 * TL)
        # Elle yapılan aktarım sınıra sayılmaz.
        self._gonder("/api/ben/yatirim/gonder", {"kimlik": str(uuid.uuid4()), "tutar_kurus": 100 * TL})
        self._gonder("/api/ben/yatirim/otomatik-izin", {"aylik_limit_kurus": None}, 204)
        gonder(1 * TL, 422)

    # Alarm bildirimi müşterinin bildirimlerine düşer; bozuk sembol reddedilir.
    def test_fiyat_alarmi_bildirimi(self):
        self._gonder("/api/ben/bildirimler/fiyat-alarmi",
                     {"sembol": "THYAO", "hedef_kurus": 31_050, "fiyat_kurus": 31_120, "yon": "UST"}, 204)
        self._gonder("/api/ben/bildirimler/fiyat-alarmi",
                     {"sembol": "<b>", "hedef_kurus": 1, "fiyat_kurus": 1, "yon": "UST"}, 422)
        mesajlar = [b["mesaj"] for b in self._al("/api/ben/bildirimler")]
        self.assertTrue(any(m.startswith("Fiyat alarmı: THYAO yükseldi") for m in mesajlar), mesajlar)

    def test_fiyat_alarmi_gunluk_siniri(self):
        govde = {"sembol": "ASELS", "hedef_kurus": 100, "fiyat_kurus": 99, "yon": "ALT"}
        for _ in range(ziyaretci.GUNLUK_ALARM_BILDIRIMI):
            self._gonder("/api/ben/bildirimler/fiyat-alarmi", govde, 204)
        self._gonder("/api/ben/bildirimler/fiyat-alarmi", govde, 422)

    # Aynı cihazdan yarım saat içindeki ikinci giriş yazılmaz; cihaz adı tarayıcı bilgisinden çıkar.
    def test_giris_gecmisi(self):
        krom = {**self.basliklar, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36"}
        telefon = {**self.basliklar, "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1"}
        for basliklar in (krom, krom, telefon):
            self.saat.zaman += 60
            self.assertEqual(self.istemci.post("/api/ben/oturum", headers=basliklar).status_code, 204)
        self.assertEqual([o["cihaz"] for o in self._al("/api/ben/oturumlar")], ["Safari · iOS", "Chrome · Windows"])
        self.saat.zaman += 31 * 60
        self.istemci.post("/api/ben/oturum", headers=krom)
        self.assertEqual(len(self._al("/api/ben/oturumlar")), 3)

    # Alışta satış kuru, satışta alış kuru kullanılır; eldeki miktardan fazlası satılamaz.
    def test_doviz_alis_satis(self):
        ozet = self._al("/api/ben/doviz")
        usd = next(k for k in ozet["kurlar"] if k["birim"] == "USD")
        self.assertLess(usd["alis_kurus"], usd["satis_kurus"])
        self.assertEqual(len(usd["gecmis"]), 30)
        once = self._bakiye(self.vadesiz["id"])
        alis = self._gonder("/api/ben/doviz/al", {"birim": "USD", "miktar": 10_000})
        self.assertEqual(alis["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - alis["tl_kurus"])
        self._gonder("/api/ben/doviz/sat", {"birim": "USD", "miktar": 10_001}, 422)
        satis = self._gonder("/api/ben/doviz/sat", {"birim": "USD", "miktar": 4_000})
        self.assertLess(satis["kur_kurus"], alis["kur_kurus"])
        ozet = self._al("/api/ben/doviz")
        self.assertEqual(ozet["varliklar"], {"USD": 6_000})
        self.assertEqual([i["yon"] for i in ozet["islemler"]], ["SATIS", "ALIS"])
        self._gonder("/api/ben/doviz/al", {"birim": "EUR", "miktar": 1}, 422)  # 0,01 avronun karşılığı 1 TL'nin altında
        self._gonder("/api/ben/doviz/al", {"birim": "USD", "miktar": 10_000_000}, 422)  # bakiye ve üst sınır
        self._gonder("/api/ben/doviz/al", {"birim": "GBP", "miktar": 100}, 422)

    def test_yeni_olaylar_yeniden_acilista_korunur(self):
        self._gonder("/api/ben/yatirim/otomatik-izin", {"aylik_limit_kurus": 500 * TL}, 204)
        self._gonder("/api/ben/yatirim/gonder", {"kimlik": str(uuid.uuid4()), "tutar_kurus": 300 * TL, "otomatik": True})
        self._gonder("/api/ben/bildirimler/fiyat-alarmi",
                     {"sembol": "THYAO", "hedef_kurus": 31_050, "fiyat_kurus": 31_120, "yon": "UST"}, 204)
        self._gonder("/api/ben/oturum", None, 204)
        self._gonder("/api/ben/doviz/al", {"birim": "XAU", "miktar": 250})
        self._gonder("/api/ben/doviz/sat", {"birim": "XAU", "miktar": 100})
        tablolar = ("otomatik_yatirim_izinleri", "otomatik_aktarimlar", "oturumlar", "doviz_hesaplari", "doviz_islemleri",
                    "bildirimler")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden

    # Kredi kartı ekstresi yardımcıları.
    def _kredi_hesabi(self):
        return next(h for h in self.ben["hesaplar"] if h["tur"] == "KREDI_KARTI")

    def _harca(self, tutar, taksit=1, kart=None, kod=200):
        return self._gonder("/api/ben/kart-harcama", {"kart_id": (kart or self.kredi_karti)["id"], "is_yeri_id": self.market["id"],
                                                     "tutar_kurus": tutar, "taksit": taksit}, kod)

    def _ilerle(self, gun):
        self.saat.zaman += gun * GUN
        self.sim.ilerle(int(self.saat.zaman))

    def _sonraki_kesime_kadar(self):
        """Saati, kartın bir sonraki hesap kesiminin hemen sonrasına getirir ve o ekstreyi döner."""
        hesap_id = self._kredi_hesabi()["id"]
        once = self.sim.db.execute("SELECT COUNT(*) FROM ekstreler WHERE hesap_id = ?", (hesap_id,)).fetchone()[0]
        for _ in range(32):
            self._ilerle(1)
            sayi = self.sim.db.execute("SELECT COUNT(*) FROM ekstreler WHERE hesap_id = ?", (hesap_id,)).fetchone()[0]
            if sayi > once:
                return self.sim.db.execute("SELECT * FROM ekstreler WHERE hesap_id = ? ORDER BY kesim DESC LIMIT 1",
                                           (hesap_id,)).fetchone()
        self.fail("Hesap kesimi olmadı")

    # Taksit yalnız kredi kartıyla, izin verilen sayılarla ve alt sınırın üstündeki tutarda yapılır.
    def test_taksit_kurallari(self):
        self._harca(1_200 * TL, taksit=3)
        self.assertEqual([tuple(s) for s in self.sim.db.execute("SELECT taksit_sayisi, tutar_kurus, faturalanan FROM taksitler")],
                         [(3, 1_200 * TL, 0)])
        self._harca(1_200 * TL, taksit=4, kod=422)
        self._harca(100 * TL, taksit=3, kod=422)
        self._harca(1_200 * TL, taksit=3, kart=self.banka_karti, kod=422)
        # Tutarın tamamı limitten hemen düşer.
        self.assertEqual(self._bakiye(self._kredi_hesabi()["id"]), -1_200 * TL)

    # Kesimde dönem borcu peşin harcama artı ilk taksittir; asgari ödenip kalanı ödenmezse sonraki kesimde akdi
    # faiz ve vergisi işlenir, ikinci taksit de yeni ekstreye girer.
    def test_ekstre_asgari_odeme_ve_akdi_faiz(self):
        self._harca(1_000 * TL)
        self._harca(900 * TL, taksit=3)
        e = self._sonraki_kesime_kadar()
        self.assertEqual((e["donem_borcu_kurus"], e["gelecek_taksit_kurus"]), (1_300 * TL, 600 * TL))
        self.assertEqual(e["asgari_kurus"], 260 * TL)
        ozet = self._al("/api/ben/ekstre")
        self.assertEqual(ozet["ekstreler"][0]["durum"], "ACIK")
        self.assertEqual(ozet["taksitler"][0]["faturalanan"], 1)
        self.assertTrue(any("ekstreniz kesildi" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))

        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 260 * TL})
        self.assertEqual(self._al("/api/ben/ekstre")["ekstreler"][0]["durum"], "ASGARI_ODENDI")
        yeni = self._sonraki_kesime_kadar()
        gun = max(round((yeni["kesim"] - e["son_odeme"]) / GUN), 1)
        faiz = 1_040 * TL * ekstre.AKDI_FAIZ_ONBINDE * gun // (10_000 * 30)
        vergi = faiz * ekstre.FAIZ_VERGISI_ONBINDE // 10_000
        self.assertEqual((yeni["faiz_kurus"], yeni["vergi_kurus"]), (faiz, vergi))
        self.assertEqual(yeni["donem_borcu_kurus"], 1_040 * TL + 300 * TL + faiz + vergi)
        self.assertEqual(yeni["gelecek_taksit_kurus"], 300 * TL)

    # Asgari ödenmezse ödenmeyen asgari kısma gecikme, kalanına akdi faiz uygulanır; tamamı ödenirse faiz yoktur.
    def test_ekstre_gecikme_ve_tam_odeme(self):
        self._harca(2_000 * TL)
        e = self._sonraki_kesime_kadar()
        yeni = self._sonraki_kesime_kadar()
        gun = max(round((yeni["kesim"] - e["son_odeme"]) / GUN), 1)
        self.assertEqual(yeni["faiz_kurus"], (400 * TL * ekstre.GECIKME_FAIZ_ONBINDE + 1_600 * TL * ekstre.AKDI_FAIZ_ONBINDE) * gun
                         // (10_000 * 30))
        self.assertEqual(self._al("/api/ben/ekstre")["ekstreler"][1]["durum"], "GECIKMEDE")
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": yeni["donem_borcu_kurus"]})
        son = self._sonraki_kesime_kadar()
        self.assertEqual((son["faiz_kurus"], son["donem_borcu_kurus"]), (0, 0))

    # Son ödemeden sonra ödenen borç "geç ödendi" sayılır; faiz yalnız ödeme gününe kadar işler.
    def test_gec_odeme_faizi_odeme_gunune_kadar_isler(self):
        self._harca(1_000 * TL)
        e = self._sonraki_kesime_kadar()
        while self.saat.zaman < e["son_odeme"] + 5 * GUN:
            self._ilerle(1)
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 1_000 * TL})
        self.assertEqual(self._al("/api/ben/ekstre")["ekstreler"][0]["durum"], "GEC_ODENDI")
        odeme = self.sim.db.execute("SELECT MAX(zaman) FROM islemler WHERE tur = 'KREDI_KARTI_ODEME'").fetchone()[0]
        gun = (gun_baslangici(odeme) - e["son_odeme"] - 1) // GUN
        self.assertGreater(gun, 0)
        yeni = self._sonraki_kesime_kadar()
        beklenen = (200 * TL * ekstre.GECIKME_FAIZ_ONBINDE + 800 * TL * ekstre.AKDI_FAIZ_ONBINDE) * gun // (10_000 * 30)
        self.assertEqual(yeni["faiz_kurus"], beklenen)
        self.assertEqual(self._al("/api/ben/ekstre")["ekstreler"][1]["durum"], "GEC_ODENDI")

    # Gelecek taksitler dahil bütün borç ödenirse taksit kapanır, sonraki peşin harcama ertelenmez.
    def test_tum_borc_odenince_taksitler_kapanir(self):
        self._harca(1_200 * TL, taksit=3)
        self._sonraki_kesime_kadar()
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 1_200 * TL})
        ozet = self._al("/api/ben/ekstre")
        self.assertEqual((ozet["taksitler"], ozet["gelecek_taksit_kurus"]), ([], 0))
        self._harca(500 * TL)
        e = self._sonraki_kesime_kadar()
        self.assertEqual((e["donem_borcu_kurus"], e["gelecek_taksit_kurus"]), (500 * TL, 0))

    # Dönem borcundan fazla ödenen kısım son taksitleri kapatır; kalan taksit tutarı doğru faturalanır.
    def test_kismi_erken_odeme_son_taksitleri_kapatir(self):
        self._harca(1_200 * TL, taksit=3)
        self._sonraki_kesime_kadar()
        self._gonder("/api/ben/kredi-karti-odeme", {"tutar_kurus": 1_000 * TL})
        ozet = self._al("/api/ben/ekstre")
        self.assertEqual((ozet["gelecek_taksit_kurus"], ozet["taksitler"][0]["kalan_kurus"]), (200 * TL, 200 * TL))
        e = self._sonraki_kesime_kadar()
        self.assertEqual((e["donem_borcu_kurus"], e["gelecek_taksit_kurus"]), (200 * TL, 0))
        self.assertEqual(self._al("/api/ben/ekstre")["taksitler"], [])

    # Hazır geçmişli müşteri yardımcıları.
    def _devral(self, kod=201):
        self.saat.zaman += 60
        yanit = self.istemci.post("/api/ziyaretci", json={"hazir_gecmis": True})
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json()

    def _hesaplarin_islemleri(self, musteri_id, kaynak, sonra=0):
        return self.sim.db.execute(
            "SELECT COUNT(*) FROM islemler i JOIN hesaplar h ON h.id IN (i.gonderen_hesap_id, i.alan_hesap_id)"
            " WHERE h.musteri_id = ? AND i.kaynak = ? AND i.zaman > ?", (musteri_id, kaynak, sonra)).fetchone()[0]

    # Devralınan müşteri geçmişiyle gelir, ziyaretçi onu kullanabilir ve simülasyon onu yaşatmayı sürdürür.
    def test_hazir_gecmisli_musteri_devralinir_ve_yasamaya_devam_eder(self):
        yanit = self._devral()
        m = yanit["musteri_id"]
        basliklar = {"X-Ziyaretci-Anahtar": yanit["anahtar"]}
        satir = self.sim.db.execute("SELECT profil, olusturma FROM musteriler WHERE id = ?", (m,)).fetchone()
        self.assertIn(satir["profil"], ziyaretci.DEVRALINABILIR_PROFILLER)
        self.assertLess(satir["olusturma"], self.saat.zaman - GUN)
        devir = self.saat.zaman
        self.assertGreater(self._hesaplarin_islemleri(m, "SIMULASYON"), 10)
        ben = self.istemci.get("/api/ben", headers=basliklar).json()
        # Geçmişteki bildirimler okunmuş sayılır; yalnız hoş geldin mesajı yenidir.
        self.assertEqual(ben["okunmamis_bildirim"], 1)
        self.assertEqual(self.istemci.get("/api/ben/ekstre", headers=basliklar).status_code, 200)
        # Seçilen müşteri olay günlüğüne yazılır.
        self.assertEqual(self.gunluk_deposu.olaylar(0)[-1].veri["musteri_id"], m)
        # Kredi kartı günlük limitinin üst sınırı müşterinin kart limitidir.
        kredi_limiti = -self.sim.db.execute("SELECT alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'",
                                            (m,)).fetchone()[0]
        self.assertEqual(ben["kart_limit_araligi"]["en_cok_kurus"]["KREDI"], kredi_limiti)

        # Ziyaretçi müşteriyle işlem yapabilir.
        kredi = next(k for k in ben["kartlar"] if k["tur"] == "KREDI" and k["durum"] == "AKTIF")
        self.saat.zaman += 60
        harcama = self.istemci.post("/api/ben/kart-harcama", headers=basliklar,
                                    json={"kart_id": kredi["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 900 * TL,
                                          "taksit": 9})
        self.assertEqual(harcama.status_code, 200, harcama.text)

        # Simülasyon müşterinin günlük hayatını planlamaya devam eder; otomatik kart ödemesi gelecek taksitleri peşin kapatmaz.
        self._ilerle(35)
        self.assertGreater(self._hesaplarin_islemleri(m, "SIMULASYON", devir), 0)
        ozet = self.istemci.get("/api/ben/ekstre", headers=basliklar).json()
        self.assertGreater(ozet["gelecek_taksit_kurus"], 0)
        self.assertGreaterEqual(ozet["borc_kurus"], ozet["gelecek_taksit_kurus"])

        # İkinci devir başka bir müşteriyi seçer.
        self.assertNotEqual(self._devral()["musteri_id"], m)

        # Yeniden açılışta aynı durum kurulur.
        tablolar = ("devralinan_musteriler", "musteriler")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden

    # Devredilecek müşteri sınırı dolunca anlaşılır bir hata döner.
    def test_devralma_siniri(self):
        eski = ziyaretci.EN_FAZLA_DEVRALINAN
        ziyaretci.EN_FAZLA_DEVRALINAN = 1
        self.addCleanup(setattr, ziyaretci, "EN_FAZLA_DEVRALINAN", eski)
        self._devral()
        self.assertIn("kalmadı", self._devral(kod=422)["detail"])

    def test_taksit_yeniden_acilista_korunur(self):
        self._harca(1_200 * TL, taksit=6)
        self._sonraki_kesime_kadar()
        tablolar = ("taksitler", "ekstreler")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden

    # Gelirin %80'i tek kaynaktan gelince tampon hedefi 10 haftaya çıkar; hedefin ve bir aylık maaşın
    # üstündeki fazlanın seçilen oranı ayda bir kez Gelir Havuzu'ndan yatırım platformuna gider, iadesi havuza döner.
    def test_serbest_bagimlilik_ve_tampon_fazlasi(self):
        self._gonder("/api/ben/serbest/ayar", {"tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL,
                                               "maas_gunu": 28, "beklenen_gelir_kurus": 0}, 204)
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Mavi Ajans", "tutar_kurus": 240_000 * TL})
        self.assertFalse(self._al("/api/ben/serbest")["bagimlilik"]["degerlendirildi"])  # en az 3 tahsilat gerekir
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "  mavi   AJANS ", "tutar_kurus": 80_000 * TL})
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Kuzey Yazılım", "tutar_kurus": 80_000 * TL})
        oz = self._al("/api/ben/serbest")
        b = oz["bagimlilik"]
        self.assertEqual((b["degerlendirildi"], b["en_buyuk_kaynak"], b["pay_onbinde"], b["kaynak_sayisi"], b["tampon_hedef_hafta"]),
                         (True, "Mavi Ajans", 8_000, 2, 10))
        self.assertEqual(self._al("/api/ben/kredi")["kredi_notu"]["nakit_akisi"]["tampon_hedef_hafta"], 10)

        # Havuz 320.000 TL; korunan 10 haftalık maaş + 1 maaş. %50 oranla fazlanın yarısı, 100 TL'ye yuvarlanır.
        havuz = oz["havuz"]["hesap_id"]
        self.assertEqual(self._bakiye(havuz), 320_000 * TL)
        self.assertEqual(oz["yatirim"]["aktarilabilir_kurus"], 0)  # ayar kapalı
        self._gonder("/api/ben/serbest/yatirim-ayar", {"aktif": True, "oran_onbinde": 3_000}, 422)
        self._gonder("/api/ben/serbest/yatirim-ayar", {"aktif": True, "oran_onbinde": 5_000}, 204)
        y = self._al("/api/ben/serbest")["yatirim"]
        korunan = 10 * (30_000 * TL * 12 // 52) + 30_000 * TL
        fazla = 320_000 * TL - korunan
        self.assertEqual((y["korunan_kurus"], y["fazla_kurus"]), (korunan, fazla))
        tutar = fazla // 2 // (100 * TL) * (100 * TL)
        self.assertEqual(y["aktarilabilir_kurus"], tutar)

        gonder = lambda kimlik, t, kod=200: self._gonder("/api/ben/yatirim/gonder",
                                                       {"kimlik": kimlik, "tutar_kurus": t, "havuz": True}, kod)
        gonder(str(uuid.uuid4()), tutar - 100 * TL, 422)  # tutar güncel değil
        vadesiz = self._bakiye(self.vadesiz["id"])
        kimlik = str(uuid.uuid4())
        self.assertEqual(gonder(kimlik, tutar)["durum"], "BEKLIYOR")
        self.assertEqual((self._bakiye(havuz), self._bakiye(self.vadesiz["id"])), (320_000 * TL - tutar, vadesiz))
        y = self._al("/api/ben/serbest")["yatirim"]
        self.assertEqual((y["bu_ay_aktarilan_kurus"], y["aktarilabilir_kurus"]), (tutar, 0))
        gonder(str(uuid.uuid4()), tutar, 422)  # ayda bir kez
        # Platform parayı alamazsa iade havuza döner ve bu ay yeniden aktarılabilir.
        self._gonder(f"/api/ben/yatirim/{kimlik}/vazgec")
        self.assertEqual((self._bakiye(havuz), self._bakiye(self.vadesiz["id"])), (320_000 * TL, vadesiz))
        self.assertEqual(self._al("/api/ben/serbest")["yatirim"]["aktarilabilir_kurus"], tutar)
        ikinci = str(uuid.uuid4())
        gonder(ikinci, tutar)
        self._gonder(f"/api/ben/yatirim/{ikinci}/tamamla")
        self._gonder("/api/ben/serbest/yatirim-ayar", {"aktif": False, "oran_onbinde": 5_000}, 204)
        self.assertFalse(self._al("/api/ben/serbest")["yatirim"]["aktif"])

        # Net varlıkta platforma aktarılan tutar görünür; havuz azalmıştır.
        net = self._al("/api/ben/net-varlik")
        self.assertIn({"grup": "YATIRIM", "ad": "Yatırım platformuna net aktarılan", "kurus": tutar}, net["varliklar"])
        self.assertEqual(net["net_kurus"], net["toplam_varlik_kurus"] - net["toplam_borc_kurus"])
        self.assertEqual(net["vergiye_ayrilan_kurus"], 80_000 * TL)

        tablolar = ("serbest_yatirim_ayarlari", "havuz_aktarimlari", "yatirim_aktarimlari")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden

    # Net varlık döviz ve altını alış kuruyla, kredi kartı borcunu borç olarak sayar.
    def test_net_varlik(self):
        net = self._al("/api/ben/net-varlik")
        nakit = next(v for v in net["varliklar"] if v["grup"] == "NAKIT")
        self.assertEqual(nakit["kurus"], self._bakiye(self.vadesiz["id"]))
        self.assertEqual(net["net_kurus"], net["toplam_varlik_kurus"] - net["toplam_borc_kurus"])
        self.assertEqual(self.istemci.get("/api/ben/net-varlik").status_code, 401)

    # KMH ancak yeterli not ve gelirle açılır; vadesiz limite kadar eksiye iner, eksi bakiyeden yatırıma
    # para gönderilmez, ay başında geçen ayın gün sonu borçlarına faiz ve vergi işlenir; limit doluysa faiz bekler.
    def test_serbest_izin_fonu(self):
        from para import istanbul_saati

        # Programa katılmadan önce izin fonu ayarı yapılamaz.
        self._gonder("/api/ben/serbest/izin-ayar", {"aktif": True, "hedef_hafta": 2}, 422)

        maas_gunu, kalan = self._serbest_maas_gunu()
        self._gonder("/api/ben/serbest/ayar", {
            "tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL,
            "maas_gunu": maas_gunu, "beklenen_gelir_kurus": 0,
        }, 204)
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Ajans proje ödemesi", "tutar_kurus": 200_000 * TL})

        # Hedef hafta sınırı (1..6) denetlenir; geçerli ayarla izin fonu açılır.
        self._gonder("/api/ben/serbest/izin-ayar", {"aktif": True, "hedef_hafta": 7}, 422)
        self._gonder("/api/ben/serbest/izin-ayar", {"aktif": True, "hedef_hafta": 2}, 204)

        oz = self._al("/api/ben/serbest")
        havuz = oz["havuz"]["hesap_id"]
        fon_hesap = oz["izin"]["hesap_id"]
        haftalik_maas = 30_000 * TL * 12 // 52
        beklenen_pay = 2 * haftalik_maas // 12
        self.assertTrue(oz["izin"]["acik"] and oz["izin"]["aktif"])
        self.assertEqual(oz["izin"]["hedef_kurus"], 2 * haftalik_maas)

        # Maaş gününe ilerleyince tam maaş ödenir ve fona aylık pay aktarılır.
        self._serbest_gun_ilerle(kalan + 1)
        self.assertEqual(self._bakiye(fon_hesap), beklenen_pay)

        # Geçmiş tarih ve hedeften uzun izin reddedilir; geçerli izin planlanır, çakışan reddedilir.
        gecmis_gun = istanbul_saati(int(self.saat.zaman) - GUN).strftime("%Y-%m-%d")
        izin_gun = istanbul_saati(int(self.saat.zaman) + 10 * GUN).strftime("%Y-%m-%d")
        cakisan_gun = istanbul_saati(int(self.saat.zaman) + 12 * GUN).strftime("%Y-%m-%d")
        ikinci_gun = istanbul_saati(int(self.saat.zaman) + 30 * GUN).strftime("%Y-%m-%d")
        self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": gecmis_gun, "hafta": 1}, 422)
        self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": izin_gun, "hafta": 3}, 422)
        izin_id = self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": izin_gun, "hafta": 1}, 201)["izin_id"]
        self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": cakisan_gun, "hafta": 1}, 422)

        # İkinci izin planlanıp iptal edilir; ikinci kez iptal reddedilir.
        ikinci_id = self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": ikinci_gun, "hafta": 1}, 201)["izin_id"]
        self._gonder(f"/api/ben/serbest/izinler/{ikinci_id}/iptal", None, 204)
        self._gonder(f"/api/ben/serbest/izinler/{ikinci_id}/iptal", None, 422)

        # İzin gününe ilerleyince izin KULLANILDI olur, fondaki tutar havuza aktarılır ve bildirim yazılır.
        havuz_once = self._bakiye(havuz)
        fon_once = self._bakiye(fon_hesap)
        self._serbest_gun_ilerle(11)
        self.assertEqual(self._bakiye(havuz) - havuz_once, fon_once)
        self.assertEqual(self._bakiye(fon_hesap), 0)
        izinler = {i["id"]: i for i in self._al("/api/ben/serbest")["izin"]["izinler"]}
        self.assertEqual((izinler[izin_id]["durum"], izinler[izin_id]["odenen_kurus"]), ("KULLANILDI", fon_once))
        self.assertTrue(any("İyi tatiller!" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))

        # Sonraki maaş gününde fona tekrar pay birikir; programdan ayrılınca fon bakiyesi vadesize döner.
        self._serbest_gun_ilerle(31)
        fon_kalan = self._bakiye(fon_hesap)
        self.assertGreater(fon_kalan, 0)
        self._gonder("/api/ben/serbest/ayril", None, 204)
        self.assertEqual(self._bakiye(fon_hesap), 0)
        self.assertEqual(self.sim.db.execute(
            "SELECT tutar_kurus FROM islemler WHERE alan_hesap_id = ? AND aciklama = 'İzin Fonu kapanış aktarımı'",
            (self.vadesiz["id"],)).fetchone()[0], fon_kalan)

        once = (
            _ozet(self.sim.db),
            self.sim.db.execute("SELECT * FROM serbest_izin_fonlari").fetchall(),
            self.sim.db.execute("SELECT * FROM serbest_izinler").fetchall(),
        )
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((
            _ozet(yeniden.db),
            yeniden.db.execute("SELECT * FROM serbest_izin_fonlari").fetchall(),
            yeniden.db.execute("SELECT * FROM serbest_izinler").fetchall(),
        ), once)
        self.sim = yeniden

    # İzin süresince simülasyon o müşteri için iş geliri üretmez.
    def test_serbest_izinde_gelir_uretilmez(self):
        from para import istanbul_saati

        self._gonder("/api/ben/serbest/ayar", {
            "tur": "SERBEST_MESLEK", "vergi_orani_onbinde": 2_000, "maas_kurus": 30_000 * TL,
            "maas_gunu": 28, "beklenen_gelir_kurus": 100_000 * TL,
        }, 204)
        self._gonder("/api/ben/serbest/izin-ayar", {"aktif": True, "hedef_hafta": 6}, 204)
        baslangic_gun = istanbul_saati(int(self.saat.zaman) + 2 * GUN).strftime("%Y-%m-%d")
        izin_id = self._gonder("/api/ben/serbest/izinler", {"baslangic_gun": baslangic_gun, "hafta": 6}, 201)["izin_id"]
        musteri_id, baslangic = self.sim.db.execute(
            "SELECT musteri_id, baslangic FROM serbest_izinler WHERE id = ?", (izin_id,)).fetchone()
        bitis = baslangic + 6 * 7 * GUN

        self._serbest_gun_ilerle(45)
        self.assertEqual(self.sim.db.execute(
            "SELECT COUNT(*) FROM serbest_tahsilatlar WHERE musteri_id = ? AND elle = 0 AND zaman >= ? AND zaman < ?",
            (musteri_id, baslangic, bitis)).fetchone()[0], 0)
        self.assertEqual(self.sim.db.execute(
            "SELECT durum FROM serbest_izinler WHERE id = ?", (izin_id,)).fetchone()[0], "KULLANILDI")

    # Gece kilidi aralıkta eşiği aşan havaleyi reddeder, aralık dışında ve eşik altında dokunmaz.
    def test_gece_kilidi(self):
        import gece_kilidi
        from datetime import timedelta
        from para import istanbul_saati
        self.assertTrue(gece_kilidi.aralikta(23, 7, 2) and gece_kilidi.aralikta(23, 7, 23) and gece_kilidi.aralikta(0, 7, 0))
        self.assertFalse(gece_kilidi.aralikta(23, 7, 7) or gece_kilidi.aralikta(23, 7, 12) or gece_kilidi.aralikta(0, 7, 7))
        self.assertFalse(self._al("/api/ben/gece-kilidi")["aktif"])
        for hatali in ({"aktif": True, "baslangic_saat": 3, "bitis_saat": 3, "esik_kurus": 0},
                       {"aktif": True, "baslangic_saat": 24, "bitis_saat": 3, "esik_kurus": 0}):
            self._gonder("/api/ben/gece-kilidi", hatali, 422)
        self._gonder("/api/ben/gece-kilidi", {"aktif": True, "baslangic_saat": 0, "bitis_saat": 7, "esik_kurus": 1_000 * TL}, 204)

        # Ertesi gün 02:00'ye ilerlenir: eşik altı geçer, eşik üstü reddedilir.
        yerel = istanbul_saati(int(self.saat.zaman))
        gece = (yerel + timedelta(days=1)).replace(hour=2, minute=0, second=0, microsecond=0)
        self.saat.zaman = int(gece.timestamp())
        self.sim.ilerle(int(self.saat.zaman))
        oz = self._al("/api/ben/gece-kilidi")
        self.assertTrue(oz["su_an_kilitli"])
        self.assertIn(self._havale(900 * TL)["karar"], ("ONAY", "UYARI"))
        ret = self._havale(1_500 * TL)
        self.assertEqual(ret["karar"], "RET")
        self.assertIn("GECE_KILIDI", [k["kural"] for k in ret["kural_sonuclari"]])
        oz = self._al("/api/ben/gece-kilidi")
        self.assertEqual(oz["son_30_gun_engellenen"], 1)
        self.assertEqual(oz["son_engellenenler"][0]["tutar_kurus"], 1_500 * TL)

        # Sabah 09:00'da kilit yoktur.
        self.saat.zaman = int(gece.replace(hour=9).timestamp())
        self.sim.ilerle(int(self.saat.zaman))
        self.assertFalse(self._al("/api/ben/gece-kilidi")["su_an_kilitli"])
        self.assertNotIn("GECE_KILIDI", [k["kural"] for k in self._havale(1_500 * TL)["kural_sonuclari"]])

        # Ayar günlükten yeniden kurulumda aynı kalır.
        ayar = self._al("/api/ben/gece-kilidi")
        m = self.sim.db.execute("SELECT musteri_id FROM hesaplar WHERE id = ?", (self.vadesiz["id"],)).fetchone()[0]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(gece_kilidi.ozet(yeniden.db, m, int(self.saat.zaman)), ayar)

    # Gider etiketi, alıcı kuralı, etiket başına aylık toplam ve yeniden oynatma.
    def test_gider_etiketleri(self):
        import etiket
        harcama = {"kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 120 * TL}
        ilk = self._gonder("/api/ben/kart-harcama", harcama)["islem_id"]
        havale = self._havale(300 * TL)["islem_id"]

        # Gelen para, başkasının işlemi ve geçersiz etiket reddedilir.
        gelen = self.sim.db.execute("SELECT id FROM islemler WHERE alan_hesap_id = ? ORDER BY id LIMIT 1",
                                    (self.vadesiz["id"],)).fetchone()[0]
        self._gonder(f"/api/ben/islemler/{gelen}/etiket", {"etiket": "Maaş"}, 422)
        self._gonder("/api/ben/islemler/1/etiket", {"etiket": "Market"}, 422)
        self._gonder(f"/api/ben/islemler/{ilk}/etiket", {"etiket": "x" * 25}, 422)

        # Market harcaması kuralla, havale elle etiketlenir; aynı marketteki sonraki harcama kuraldan etiket alır.
        self._gonder(f"/api/ben/islemler/{ilk}/etiket", {"etiket": "  Ev   alışverişi ", "kural": True}, 204)
        self._gonder(f"/api/ben/islemler/{havale}/etiket", {"etiket": "Borç"}, 204)
        ikinci = self._gonder("/api/ben/kart-harcama", harcama)["islem_id"]
        hareketler = {h["id"]: h for h in self._al(f"/api/ben/hareketler?hesap_id={self.vadesiz['id']}")}
        self.assertEqual((hareketler[ilk]["etiket"], hareketler[ilk]["etiket_kuraldan"]), ("Ev alışverişi", False))
        self.assertEqual((hareketler[ikinci]["etiket"], hareketler[ikinci]["etiket_kuraldan"]), ("Ev alışverişi", True))
        self.assertEqual(hareketler[havale]["etiket"], "Borç")
        self.assertFalse(hareketler[gelen]["etiketlenebilir"])

        oz = self._al("/api/ben/etiketler")
        toplam = {e["etiket"]: e["bu_ay_kurus"] for e in oz["etiketler"]}
        self.assertEqual(toplam, {"Ev alışverişi": 240 * TL, "Borç": 300 * TL})
        self.assertEqual(len(oz["kurallar"]), 1)

        # Elle verilen etiket kuraldan önce gelir; kural silinince kuraldan gelen etiket kalkar, elle verilen kalır.
        self._gonder(f"/api/ben/islemler/{ikinci}/etiket", {"etiket": "Misafir"}, 204)
        self._gonder(f"/api/ben/etiket-kurallari/{oz['kurallar'][0]['alan_hesap_id']}/sil", None, 204)
        ucuncu = self._gonder("/api/ben/kart-harcama", harcama)["islem_id"]
        hareketler = {h["id"]: h for h in self._al(f"/api/ben/hareketler?hesap_id={self.vadesiz['id']}")}
        self.assertEqual(hareketler[ikinci]["etiket"], "Misafir")
        self.assertIsNone(hareketler[ucuncu]["etiket"])
        self._gonder(f"/api/ben/islemler/{havale}/etiket", {"etiket": ""}, 204)

        # Etiketler günlükten yeniden kurulumda aynı kalır.
        m = self.sim.db.execute("SELECT musteri_id FROM hesaplar WHERE id = ?", (self.vadesiz["id"],)).fetchone()[0]
        once = etiket.ozet(self.sim.db, m, int(self.saat.zaman))
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(etiket.ozet(yeniden.db, m, int(self.saat.zaman)), once)
        self.assertEqual({e["etiket"] for e in once["etiketler"]}, {"Ev alışverişi", "Misafir"})

    # Ortak hesap: açma, davetle katılma, para koyma, limit, çekme, havale, çıkarma, kapatma ve yeniden oynatma.
    def test_ortak_hesap(self):
        import ortak_hesap
        self._gonder("/api/ben/ortak-hesaplar", {"ad": "   "}, 422)
        hesap_id = self._gonder("/api/ben/ortak-hesaplar", {"ad": "Ev  giderleri"})["hesap_id"]
        oz = self._al("/api/ben/ortak-hesaplar")["hesaplar"][0]
        self.assertEqual((oz["ad"], oz["rol"], oz["bakiye_kurus"]), ("Ev giderleri", "SAHIP", 0))
        kod = oz["davet_kodu"]
        self.assertRegex(kod, r"^ORT-[0-9A-F]{6}$")

        # İkinci ziyaretçi kodla katılır; yanlış kod ve ikinci katılım reddedilir; üye kodu göremez.
        b2, ben2, vadesiz2 = self._yeni_ziyaretci()
        def gonder2(adres, govde=None, kod_=200):
            self.saat.zaman += 60
            y = self.istemci.post(adres, json=govde, headers=b2)
            self.assertEqual(y.status_code, kod_, y.text)
            return y.json() if y.content else None
        gonder2("/api/ben/ortak-hesaplar/katil", {"davet_kodu": "ORT-000000"}, 422)
        self.assertEqual(gonder2("/api/ben/ortak-hesaplar/katil", {"davet_kodu": f" {kod.lower()} "})["hesap_id"], hesap_id)
        gonder2("/api/ben/ortak-hesaplar/katil", {"davet_kodu": kod}, 422)
        uye_oz = self.istemci.get("/api/ben/ortak-hesaplar", headers=b2).json()["hesaplar"][0]
        self.assertIsNone(uye_oz["davet_kodu"])
        self.assertEqual(uye_oz["rol"], "UYE")

        # İki üye para koyar; sahip üyeye 500 TL aylık limit koyar.
        self._gonder(f"/api/ben/ortak-hesaplar/{hesap_id}/para-koy", {"tutar_kurus": 2_000 * TL})
        gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/para-koy", {"tutar_kurus": 1_000 * TL})
        self.assertEqual(self._bakiye(hesap_id), 3_000 * TL)
        gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/limit", {"musteri_id": ben2["id"], "aylik_limit_kurus": 1}, 422)
        self._gonder(f"/api/ben/ortak-hesaplar/{hesap_id}/limit", {"musteri_id": ben2["id"], "aylik_limit_kurus": 500 * TL}, 204)

        # Üye limit içinde çeker ve havale yapar; limiti aşan istek reddedilir.
        once2 = self._bakiye(vadesiz2["id"])
        self.assertEqual(gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/cek", {"tutar_kurus": 300 * TL})["karar"], "ONAY")
        self.assertEqual(self._bakiye(vadesiz2["id"]), once2 + 300 * TL)
        gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/havale",
                {"alici_hesap_no": self.alici["numara"], "tutar_kurus": 300 * TL, "aciklama": "Ortak alışveriş"}, 422)
        gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/havale",
                {"alici_hesap_no": self.alici["numara"], "tutar_kurus": 150 * TL, "aciklama": "Ortak alışveriş"})
        self.assertEqual(self._bakiye(hesap_id), 2_550 * TL)

        # Özet kimin ne koyup harcadığını gösterir.
        oz = self._al("/api/ben/ortak-hesaplar")["hesaplar"][0]
        uyeler = {u["musteri_id"]: u for u in oz["uyeler"]}
        self.assertEqual((uyeler[ben2["id"]]["bu_ay_koydu_kurus"], uyeler[ben2["id"]]["bu_ay_harcadi_kurus"]), (1_000 * TL, 450 * TL))
        self.assertEqual(uyeler[self.ben["id"]]["bu_ay_koydu_kurus"], 2_000 * TL)
        self.assertEqual([h["tur"] for h in oz["hareketler"]], ["HAVALE", "CEKME", "KOYMA", "KOYMA"])
        self.assertIsNotNone(oz["hareketler"][0]["karsi_taraf"])

        # Üye olmayan erişemez; sahip ayrılamaz, üye ayrılır, sahip kapatınca kalan bakiye sahibe geçer.
        b3, _, _ = self._yeni_ziyaretci()
        y = self.istemci.post(f"/api/ben/ortak-hesaplar/{hesap_id}/cek", json={"tutar_kurus": 100}, headers=b3)
        self.assertEqual(y.status_code, 422)
        self._gonder(f"/api/ben/ortak-hesaplar/{hesap_id}/ayril", None, 422)
        gonder2(f"/api/ben/ortak-hesaplar/{hesap_id}/ayril", None, 204)
        once = self._bakiye(self.vadesiz["id"])
        self._gonder(f"/api/ben/ortak-hesaplar/{hesap_id}/kapat", None, 204)
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once + 2_550 * TL)
        self.assertEqual(self._bakiye(hesap_id), 0)
        self.assertEqual(self._al("/api/ben/ortak-hesaplar")["hesaplar"], [])
        gonder2("/api/ben/ortak-hesaplar/katil", {"davet_kodu": kod}, 422)

        # Günlükten yeniden kurulumda bakiyeler ve geçmiş aynı kalır.
        hareket_sayisi = self.sim.db.execute("SELECT COUNT(*) FROM ortak_hesap_hareketleri").fetchone()[0]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(yeniden.db.execute("SELECT COUNT(*) FROM ortak_hesap_hareketleri").fetchone()[0], hareket_sayisi)
        self.assertEqual(yeniden.db.execute("SELECT davet_kodu, kapanis IS NOT NULL FROM ortak_hesaplar").fetchall()[0][:], (kod, 1))
        self.assertEqual(ortak_hesap.ozet(yeniden.db, ben2["id"], int(self.saat.zaman))["hesaplar"], [])

    # Dövizli fatura kesimi, avans kur payı, alış kuruyla tahsilat ve yeniden oynatma.
    def test_serbest_doviz_fatura(self):
        import doviz

        # Yurt dışına hizmet veren serbest çalışan olarak programa katıl ve avans için gelir oluştur.
        self._gonder("/api/ben/serbest/ayar", {
            "tur": "HIZMET_IHRACATI", "vergi_orani_onbinde": 1_000, "maas_kurus": 30_000 * TL,
            "maas_gunu": 28, "beklenen_gelir_kurus": 0,
        }, 204)
        self._gonder("/api/ben/serbest/tahsilat", {"kaynak_adi": "Yurt Disi Proje", "tutar_kurus": 200_000 * TL})

        # Geçersiz dövizli fatura istekleri reddedilir.
        self._gonder("/api/ben/serbest/faturalar", {
            "karsi_taraf": "Kuzey Yazilim", "birim": "GBP", "doviz_tutar_sent": 200_000, "vade_gun": 30,
        }, 422)
        self._gonder("/api/ben/serbest/faturalar", {
            "karsi_taraf": "Kuzey Yazilim", "birim": "USD", "vade_gun": 30,
        }, 422)
        self._gonder("/api/ben/serbest/faturalar", {
            "karsi_taraf": "Kuzey Yazilim", "birim": "USD", "doviz_tutar_sent": 10_00, "vade_gun": 30,
        }, 422)

        # 2.000,00 USD fatura kes; TL karşılığı kesim günündeki orta kurla hesaplanır.
        kesim_zamani = int(self.saat.zaman)
        usd_id = self._gonder("/api/ben/serbest/faturalar", {
            "karsi_taraf": "Kuzey Yazilim", "birim": "USD", "doviz_tutar_sent": 200_000, "vade_gun": 30,
        }, 201)["fatura_id"]
        beklenen_tl = 200_000 * doviz.orta_kur("USD", kesim_zamani) // 100

        # Aynı TL tutarlı klasik TL fatura eski gövdeyle 201 döner.
        tl_id = self._gonder("/api/ben/serbest/faturalar", {
            "karsi_taraf": "Yerli Ajans", "tutar_kurus": beklenen_tl, "vade_gun": 30,
        }, 201)["fatura_id"]

        # Serbest özetinde döviz alanları ve %10 azaltılmış avans önizlemesi doğrulanır.
        oz = self._al("/api/ben/serbest")
        faturalar_map = {f["id"]: f for f in oz["faturalar"]}
        usd_f, tl_f = faturalar_map[usd_id], faturalar_map[tl_id]
        self.assertEqual(usd_f["tutar_kurus"], beklenen_tl)
        self.assertEqual(usd_f["doviz"]["birim"], "USD")
        self.assertEqual(usd_f["doviz"]["tutar_sent"], 200_000)
        self.assertIsNone(tl_f["doviz"])

        self.assertTrue(usd_f["avans_onizleme"]["uygun"])
        self.assertTrue(tl_f["avans_onizleme"]["uygun"])
        self.assertEqual(usd_f["avans_onizleme"]["kur_payi_onbinde"], 1_000)
        self.assertEqual(tl_f["avans_onizleme"]["kur_payi_onbinde"], 0)
        beklenen_tl_avans = beklenen_tl * 7_000 // 10_000
        beklenen_tl_avans -= beklenen_tl_avans % (100 * TL)
        beklenen_usd_avans = beklenen_tl * 7_000 // 10_000 * 9_000 // 10_000
        beklenen_usd_avans -= beklenen_usd_avans % (100 * TL)
        self.assertEqual(tl_f["avans_onizleme"]["avans_kurus"], beklenen_tl_avans)
        self.assertEqual(usd_f["avans_onizleme"]["avans_kurus"], beklenen_usd_avans)
        self.assertLess(usd_f["avans_onizleme"]["avans_kurus"], tl_f["avans_onizleme"]["avans_kurus"])
        self.assertEqual(oz["doviz_faturalar"]["acik"][0]["birim"], "USD")
        self.assertEqual(oz["doviz_faturalar"]["acik"][0]["tutar_sent"], 200_000)

        # Vade + 15 gün ilerle (geç ödeme olasılığı dahil); fatura ödeme gününün alış kuruyla tahsil edilir.
        self.saat.zaman += 46 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        oz = self._al("/api/ben/serbest")
        usd_f = {f["id"]: f for f in oz["faturalar"]}[usd_id]
        self.assertEqual(usd_f["durum"], "ODENDI")
        odeme_zamani = usd_f["odeme_zamani"]
        alis_kuru = doviz.kurlar("USD", odeme_zamani)[0]
        beklenen_tahsil = 200_000 * alis_kuru // 100

        tahsilat = self.sim.db.execute(
            "SELECT tutar_kurus FROM serbest_tahsilatlar WHERE kaynak_adi = 'Kuzey Yazilim fatura ödemesi'"
        ).fetchone()
        self.assertIsNotNone(tahsilat)
        self.assertEqual(tahsilat[0], beklenen_tahsil)

        satir = self.sim.db.execute(
            "SELECT birim, tutar_sent, tahsil_kuru_kurus, tahsil_tutar_kurus"
            " FROM serbest_doviz_faturalari WHERE fatura_id = ?",
            (usd_id,),
        ).fetchone()
        self.assertEqual(tuple(satir), ("USD", 200_000, alis_kuru, beklenen_tahsil))

        bildirimler = [
            r[0] for r in self.sim.db.execute(
                "SELECT mesaj FROM bildirimler WHERE musteri_id = ?", (self.ben["id"],)
            ) if "kur farkı" in r[0]
        ]
        self.assertGreaterEqual(len(bildirimler), 1)

        # Olay günlüğü yeniden oynatıldığında serbest_doviz_faturalari tablosu birebir aynı oluşur.
        once = [
            tuple(r) for r in self.sim.db.execute(
                "SELECT * FROM serbest_doviz_faturalari ORDER BY fatura_id"
            ).fetchall()
        ]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(
            [
                tuple(r) for r in yeniden.db.execute(
                    "SELECT * FROM serbest_doviz_faturalari ORDER BY fatura_id"
                ).fetchall()
            ],
            once,
        )
        self.sim = yeniden

    def test_kmh(self):
        import kmh
        from para import gun_baslangici, istanbul_saati
        oz = self._al("/api/ben/kmh")
        self.assertEqual((oz["acik"], oz["uygun"]), (False, False))
        self.assertEqual(oz["yillik_maliyet_onbinde"], 9_066)  # (1 + 0,0425 * 1,3)^12 - 1
        self.assertIn("gelir", oz["neden"] + " gelir")
        self._gonder("/api/ben/kmh", {"limit_kurus": 10_000 * TL}, 422)

        orijinal = kmh.en_yuksek_limit
        kmh.en_yuksek_limit = lambda db, m, simdi: (20_000 * TL, None)
        self.addCleanup(setattr, kmh, "en_yuksek_limit", orijinal)
        self._gonder("/api/ben/kmh", {"limit_kurus": 25_000 * TL}, 422)
        self._gonder("/api/ben/kmh", {"limit_kurus": 10_250 * TL}, 422)
        self._gonder("/api/ben/kmh", {"limit_kurus": 10_000 * TL}, 204)
        bakiye = self._bakiye(self.vadesiz["id"])
        self.assertEqual(self._al("/api/ben/kmh")["kullanilabilir_kurus"], 10_000 * TL)

        # Bakiyenin 4.000 TL üstü havale edilir; vadesiz eksiye iner, limit dışına çıkılamaz.
        self.assertIn(self._havale(bakiye + 4_000 * TL)["karar"], ("ONAY", "UYARI"))
        self.assertEqual(self._bakiye(self.vadesiz["id"]), -4_000 * TL)
        self.assertEqual(self._havale(6_001 * TL)["karar"], "RET")
        ret = self._gonder("/api/ben/yatirim/gonder", {"kimlik": str(uuid.uuid4()), "tutar_kurus": 100 * TL})
        self.assertEqual((ret["karar"], ret["kural_sonuclari"][0]["kural"]), ("RET", "KMH_YATIRIM"))
        self._gonder("/api/ben/kmh", {"limit_kurus": 3_000 * TL}, 422)  # kullanılanın altına inemez
        self._gonder("/api/ben/kmh", {"limit_kurus": 0}, 422)
        oz = self._al("/api/ben/kmh")
        self.assertEqual((oz["kullanilan_kurus"], oz["kullanilabilir_kurus"]), (4_000 * TL, 6_000 * TL))
        net = self._al("/api/ben/net-varlik")
        self.assertIn({"grup": "KMH", "ad": "Kredili mevduat (ek hesap)", "kurus": 4_000 * TL, "hesap_id": self.vadesiz["id"]},
                      net["borclar"])
        self.assertIn("ek hesap", next(b for b in self._al("/api/ben/kredi")["kredi_notu"]["bilesenler"]
                                       if b["kod"] == "LIMIT")["aciklama"])

        # Ayın ilk gününe kadar ilerlenir; faiz geçen ayın gün sonu borçlarından hesaplanır.
        yerel = istanbul_saati(int(self.saat.zaman))
        sonraki_ay = (yerel.replace(day=28) + __import__("datetime").timedelta(days=4)).replace(day=1, hour=1, minute=0)
        self.saat.zaman = int(sonraki_ay.timestamp())
        self.sim.ilerle(int(self.saat.zaman))
        satir = self.sim.db.execute("SELECT * FROM kmh_faizleri").fetchone()
        ay_basi = gun_baslangici(int(sonraki_ay.timestamp()))
        gun = (ay_basi - gun_baslangici(int(sonraki_ay.timestamp()) - 40 * GUN)) // GUN
        borclar = kmh.gun_sonu_borclari(self.sim.db, self.vadesiz["id"], ay_basi - gun * GUN, ay_basi)
        self.assertGreater(sum(borclar), 0)
        faiz = sum(borclar) * kmh.AYLIK_FAIZ_ONBINDE // (10_000 * 30)
        self.assertEqual((satir["faiz_kurus"], satir["vergi_kurus"], satir["alinan_kurus"]),
                         (faiz, faiz * 3 // 10, faiz + faiz * 3 // 10))
        self.assertGreaterEqual(satir["faiz_kurus"], 4_000 * TL * 425 // (10_000 * 30))  # en az bir gün borç
        self.assertEqual([tuple(r) for r in self.sim.db.execute(
            "SELECT tur, tutar_kurus FROM islemler WHERE gonderen_hesap_id = ? AND aciklama LIKE 'KMH faizi%' ORDER BY id",
            (self.vadesiz["id"],))], [("KREDI_FAIZI", faiz), ("KREDI_VERGISI", faiz * 3 // 10)])
        self.assertIn("KMH faizi", self.sim.db.execute("SELECT mesaj FROM bildirimler ORDER BY id DESC").fetchone()[0])
        self.assertEqual(self._al("/api/ben/kmh")["gecmis"][0]["faiz_kurus"], faiz)

        # Limitin dibine inilirse sonraki ayın faizi alınamaz, bekler; bekleyen faiz varken KMH kapatılamaz.
        kalan = self._al("/api/ben/kmh")["kullanilabilir_kurus"]
        sonuc = self._havale(kalan)
        if sonuc["karar"] == "ONAY_BEKLIYOR":  # aynı alıcıya tekrarlı havale onaya düşer
            sonuc = self._gonder(f"/api/ben/bekleyen-islemler/{sonuc['bekleyen_id']}/onayla")
        self.assertIn(sonuc["karar"], ("ONAY", "UYARI"))
        self.saat.zaman = int((sonraki_ay.replace(day=28) + __import__("datetime").timedelta(days=4)).replace(day=1, hour=1)
                              .timestamp())
        self.sim.ilerle(int(self.saat.zaman))
        oz = self._al("/api/ben/kmh")
        self.assertEqual(oz["kullanilan_kurus"], 10_000 * TL)
        self.assertGreater(oz["bekleyen_kurus"], 0)
        self._gonder("/api/ben/kmh", {"limit_kurus": 0}, 422)

        tablolar = ("kmh_hesaplari", "kmh_faizleri")
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in tablolar]), once)
        self.sim = yeniden

    def test_kmh_limit_hesabi(self):
        import kmh
        import kredi
        orijinal = kredi.kredi_notu
        self.addCleanup(setattr, kredi, "kredi_notu", orijinal)
        for skor, gelir, beklenen in ((1800, 30_000 * TL, 50_000 * TL), (1600, 10_300 * TL, 15_000 * TL),
                                      (1200, 10_300 * TL, 10_000 * TL), (1000, 50_000 * TL, 0), (1800, 0, 0),
                                      (1200, 900 * TL, 0)):
            kredi.kredi_notu = lambda db, m, simdi, s=skor, g=gelir: {"skor": s, "aylik_gelir_kurus": g}
            self.assertEqual(kmh.en_yuksek_limit(self.sim.db, 1, 0)[0], beklenen, (skor, gelir))
        self.assertEqual(kmh.faiz_hesapla([3_000 * TL] * 30), (12_750 * TL // 100, 3_825 * TL // 100))


    # Statik ve dinamik karekodla ödeme, doğrulama hataları ve günlükten yeniden kurulum testi.
    def test_karekod_ile_odeme(self):
        kasalar = self._al("/api/ben/karekod/kasalar")["kasalar"]
        self.assertGreater(len(kasalar), 0)
        self.assertTrue(all(k["kategori"] != "FATURA" for k in kasalar))
        kategori_sayilari = {}
        for k in kasalar:
            kategori_sayilari[k["kategori"]] = kategori_sayilari.get(k["kategori"], 0) + 1
        self.assertTrue(all(adet <= 2 for adet in kategori_sayilari.values()))

        kasa = kasalar[0]
        statik_cozum = self._gonder("/api/ben/karekod/coz", {"kod": kasa["statik_kod"]})
        self.assertEqual(
            (statik_cozum["is_yeri_id"], statik_cozum["ad"], statik_cozum["kategori"], statik_cozum["tutar_kurus"], statik_cozum["kod"]),
            (kasa["is_yeri_id"], kasa["ad"], kasa["kategori"], None, kasa["statik_kod"]),
        )

        # Statik karekodda tutar zorunludur; tutarla ödeme bakiyeyi düşürür ve hareketlerde görünür.
        self._gonder("/api/ben/karekod/ode", {"kod": kasa["statik_kod"], "kart_id": self.banka_karti["id"]}, 422)
        once = self._bakiye(self.vadesiz["id"])
        sonuc = self._gonder(
            "/api/ben/karekod/ode",
            {"kod": kasa["statik_kod"], "kart_id": self.banka_karti["id"], "tutar_kurus": 250 * TL},
        )
        self.assertEqual(sonuc["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once - 250 * TL)
        hareket = self._al("/api/ben/hareketler")[0]
        self.assertEqual((hareket["tur"], hareket["tutar_kurus"], hareket["aciklama"]), ("KART_HARCAMA", 250 * TL, kasa["ad"]))

        # Dinamik karekod (125,50 TL): farklı tutar reddedilir, tutarsız istek karekod tutarıyla onaylanır.
        dinamik = self._gonder(
            "/api/ben/karekod/olustur",
            {"is_yeri_id": kasa["is_yeri_id"], "tutar_kurus": 12_550},
        )["kod"]
        self.assertEqual(self._gonder("/api/ben/karekod/coz", {"kod": dinamik})["tutar_kurus"], 12_550)
        self._gonder(
            "/api/ben/karekod/ode",
            {"kod": dinamik, "kart_id": self.banka_karti["id"], "tutar_kurus": 10_000},
            422,
        )
        once_dinamik = self._bakiye(self.vadesiz["id"])
        sonuc_dinamik = self._gonder("/api/ben/karekod/ode", {"kod": dinamik, "kart_id": self.banka_karti["id"]})
        self.assertEqual(sonuc_dinamik["karar"], "ONAY")
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once_dinamik - 12_550)

        # Kontrol hanesi bozuk kod reddedilir; küçük harfli ve boşluklu kod çözülür.
        bozuk = dinamik[:-1] + ("0" if dinamik[-1] != "0" else "1")
        self._gonder("/api/ben/karekod/coz", {"kod": bozuk}, 422)
        self._gonder("/api/ben/karekod/ode", {"kod": bozuk, "kart_id": self.banka_karti["id"]}, 422)
        kucuk = self._gonder("/api/ben/karekod/coz", {"kod": f"  {dinamik.lower()}  "})
        self.assertEqual((kucuk["is_yeri_id"], kucuk["tutar_kurus"], kucuk["kod"]), (kasa["is_yeri_id"], 12_550, dinamik))

        # FATURA kategorisindeki iş yeri için karekod oluşturulamaz.
        fatura = self._al("/api/is-yerleri?kategori=FATURA")[0]
        self._gonder("/api/ben/karekod/olustur", {"is_yeri_id": fatura["id"], "tutar_kurus": 0}, 422)

        # Olay günlüğünden yeniden kurulumda bakiye ve veritabanı özeti korunur.
        son_bakiye = self._bakiye(self.vadesiz["id"])
        once_ozet = _ozet(self.sim.db)
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual(_ozet(yeniden.db), once_ozet)
        self.sim = yeniden
        self.assertEqual(self._bakiye(self.vadesiz["id"]), son_bakiye)


    # Harcama itirazı açma, kart kapatma, 3 gün sonra kabul/iade, bildirim ve yeniden oynatma.
    def test_harcama_itirazi_kabul_ve_iade(self):
        once_bakiye = self._bakiye(self.vadesiz["id"])
        harcama_oncesi_zaman = int(self.saat.zaman)
        harcama = self._gonder("/api/ben/kart-harcama", {
            "kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 400 * TL,
        })
        self.assertEqual(harcama["karar"], "ONAY")
        islem_id = harcama["islem_id"]
        self.assertEqual(self._bakiye(self.vadesiz["id"]), once_bakiye - 400 * TL)

        # TANIMIYORUM ile itiraz açılır ve istenirse kart kapatılır; aynı işleme ikinci itiraz reddedilir.
        itiraz_id = self._gonder("/api/ben/itirazlar", {
            "islem_id": islem_id, "neden": "TANIMIYORUM", "aciklama": "Bu harcamayı yapmadım", "karti_kapat": True,
        }, 201)["itiraz_id"]
        self._gonder("/api/ben/itirazlar", {"islem_id": islem_id, "neden": "TANIMIYORUM"}, 422)
        kart_durumu = self.sim.db.execute("SELECT durum FROM kartlar WHERE id = ?", (self.banka_karti["id"],)).fetchone()[0]
        self.assertEqual(kart_durumu, "BLOKE")

        # Hareketlerde itiraz dolu, itiraz_edilebilir ise False görünür.
        hareketler = {h["id"]: h for h in self._al(f"/api/ben/hareketler?hesap_id={self.vadesiz['id']}")}
        self.assertEqual(hareketler[islem_id]["itiraz"], {"id": itiraz_id, "durum": "INCELEMEDE"})
        self.assertFalse(hareketler[islem_id]["itiraz_edilebilir"])

        # 3 gün + bir süre ilerlenince karar verilir, tutar vadesize iade edilir ve bildirim yazılır.
        self.saat.zaman += 4 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        liste = self._al("/api/ben/itirazlar")["itirazlar"]
        kayit = next(k for k in liste if k["id"] == itiraz_id)
        self.assertEqual(kayit["durum"], "KABUL")
        self.assertIsNotNone(kayit["iade_islem_id"])
        diger_gelen = self.sim.db.execute(
            "SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler"
            " WHERE alan_hesap_id = ? AND tur = 'HAVALE' AND kaynak = 'SIMULASYON' AND karar <> 'RET' AND zaman > ?",
            (self.vadesiz["id"], harcama_oncesi_zaman),
        ).fetchone()[0]
        self.assertEqual(self._bakiye(self.vadesiz["id"]) - diger_gelen, once_bakiye)
        mesajlar = [b["mesaj"] for b in self._al("/api/ben/bildirimler")]
        self.assertTrue(any("itirazınız kabul edildi" in m and "iade edildi" in m for m in mesajlar))

        # Olay günlüğünden yeniden kurulumda harcama_itirazlari tablosu birebir aynı kalır.
        once = [tuple(r) for r in self.sim.db.execute("SELECT * FROM harcama_itirazlari ORDER BY id").fetchall()]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        sonra = [tuple(r) for r in yeniden.db.execute("SELECT * FROM harcama_itirazlari ORDER BY id").fetchall()]
        self.assertEqual(sonra, once)
        self.sim = yeniden

    # Harcama itirazı kuralları: RET/başkası/havale, TUTAR_FARKLI, MUKERRER, iptal ve 5 açık sınırı.
    def test_harcama_itirazi_kurallari(self):
        # RET işlem, başkasının işlemi ve havale için itiraz reddedilir.
        ret_islem = self._gonder("/api/ben/kart-harcama", {
            "kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 99_000 * TL,
        })
        self.assertEqual(ret_islem["karar"], "RET")
        self._gonder("/api/ben/itirazlar", {"islem_id": ret_islem["islem_id"], "neden": "TANIMIYORUM"}, 422)

        baska_islem = self.sim.db.execute(
            "SELECT id FROM islemler WHERE tur = 'KART_HARCAMA' AND karar <> 'RET' AND musteri_id <> ? LIMIT 1",
            (self.ben["id"],),
        ).fetchone()[0]
        self._gonder("/api/ben/itirazlar", {"islem_id": baska_islem, "neden": "TANIMIYORUM"}, 422)

        havale_id = self._havale(100 * TL)["islem_id"]
        self._gonder("/api/ben/itirazlar", {"islem_id": havale_id, "neden": "TANIMIYORUM"}, 422)

        # TUTAR_FARKLI doğru tutarsız ya da işlem tutarından büyük/eşit olamaz.
        harca = lambda tutar: self._gonder("/api/ben/kart-harcama", {  # noqa: E731
            "kart_id": self.banka_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": tutar,
        })["islem_id"]
        tek_id = harca(111 * TL)
        self._gonder("/api/ben/itirazlar", {"islem_id": tek_id, "neden": "TUTAR_FARKLI"}, 422)
        self._gonder("/api/ben/itirazlar", {
            "islem_id": tek_id, "neden": "TUTAR_FARKLI", "dogru_tutar_kurus": 150 * TL,
        }, 422)
        self._gonder("/api/ben/itirazlar", {
            "islem_id": tek_id, "neden": "TUTAR_FARKLI", "dogru_tutar_kurus": 111 * TL,
        }, 422)

        # MUKERRER tek harcamada RED, aynı tutarda iki harcamada KABUL alır.
        tek_itiraz = self._gonder("/api/ben/itirazlar", {"islem_id": tek_id, "neden": "MUKERRER"}, 201)["itiraz_id"]
        cift_1 = harca(222 * TL)
        harca(222 * TL)
        cift_itiraz = self._gonder("/api/ben/itirazlar", {"islem_id": cift_1, "neden": "MUKERRER"}, 201)["itiraz_id"]
        self.saat.zaman += 4 * GUN
        self.sim.ilerle(int(self.saat.zaman))
        durumlar = {k["id"]: k["durum"] for k in self._al("/api/ben/itirazlar")["itirazlar"]}
        self.assertEqual(durumlar[tek_itiraz], "RED")
        self.assertEqual(durumlar[cift_itiraz], "KABUL")

        # İncelemedeki itiraz geri çekilince IPTAL olur ve aynı işleme yeniden açılabilir.
        iptal_islem = harca(50 * TL)
        ilk_id = self._gonder("/api/ben/itirazlar", {"islem_id": iptal_islem, "neden": "URUN_GELMEDI"}, 201)["itiraz_id"]
        self._gonder(f"/api/ben/itirazlar/{ilk_id}/iptal", None, 204)
        durumlar = {k["id"]: k["durum"] for k in self._al("/api/ben/itirazlar")["itirazlar"]}
        self.assertEqual(durumlar[ilk_id], "IPTAL")
        self._gonder("/api/ben/itirazlar", {"islem_id": iptal_islem, "neden": "URUN_GELMEDI"}, 201)

        # En fazla 5 açık itiraz olabilir; 6. açık itiraz reddedilir.
        for sira in range(4):
            yeni_islem = harca((60 + sira) * TL)
            self._gonder("/api/ben/itirazlar", {"islem_id": yeni_islem, "neden": "IADE_YAPILMADI"}, 201)
        altinci = harca(70 * TL)
        self._gonder("/api/ben/itirazlar", {"islem_id": altinci, "neden": "IADE_YAPILMADI"}, 422)

        # Taksitli harcama itiraz düğmesi almaz ve itiraz açılamaz.
        taksitli = self._gonder("/api/ben/kart-harcama", {
            "kart_id": self.kredi_karti["id"], "is_yeri_id": self.market["id"], "tutar_kurus": 900 * TL, "taksit": 3,
        })
        self.assertNotEqual(taksitli["karar"], "RET")
        hareket = next(h for h in self._al("/api/ben/hareketler") if h["id"] == taksitli["islem_id"])
        self.assertFalse(hareket["itiraz_edilebilir"])
        self._gonder("/api/ben/itirazlar", {"islem_id": taksitli["islem_id"], "neden": "TANIMIYORUM"}, 422)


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
