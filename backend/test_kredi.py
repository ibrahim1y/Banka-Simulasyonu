# Kredi notu, başvuru, taksit tahsilatı, gecikme ve erken kapama testleri.
# Kredi için son üç ayın geliri gerektiğinden 95 günlük geçmişi olan bir dünya kurulur ve geçmişi hazır bir müşteri devralınır.
import unittest

from fastapi.testclient import TestClient

import deneme_ortami
import api_ziyaretci
import koruma
import kart_limiti
import kredi
import main
import ziyaretci
from islem_motoru import GUN, tutarlilik_denetimi
from olay_gunlugu import SqliteOlayGunlugu
from simulasyon import Simulasyon, calisma_kopyasi_ac
from test_simulasyon import SahteSaat
from test_uretici import _ozet
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=95)
TL = 100
TABLOLAR = ("krediler", "kredi_taksitleri", "kredi_basvurulari", "bildirimler",
            # Kart limiti talepleri ve limitin yazıldığı hesaplar da yeniden oynatmada aynı olmalı.
            "kart_limit_talepleri", "hesaplar",
            # Limit değişince kısılan günlük kart limitleri.
            "kartlar")


class KrediTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temel = deneme_ortami.KLASOR / "kredi-temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, cls.temel)
        db.close()
        cls.sayac = 0

    def _sunucu(self, gunluk_deposu, saat):
        KrediTestleri.sayac += 1
        yol = deneme_ortami.KLASOR / f"kredi-calisma{KrediTestleri.sayac}.sqlite"
        sim = Simulasyon(calisma_kopyasi_ac(self.temel, yol), gunluk_deposu, saat)
        self.addCleanup(sim.db.close)
        servis = ziyaretci.ZiyaretciServisi(sim)
        sim.yetis()
        main.app.state.simulasyon = sim
        main.app.state.ziyaretci = servis
        main.app.state.veritabani_yolu = yol
        return sim

    def setUp(self):
        sayac = iter(range(1_000_000))
        orijinal = ziyaretci.secrets.token_hex
        ziyaretci.secrets.token_hex = lambda n=8: f"{next(sayac):0{2 * n}x}"
        self.addCleanup(setattr, ziyaretci.secrets, "token_hex", orijinal)
        main.hiz_siniri = koruma.HizSiniri()
        api_ziyaretci.musteri_acma_siniri = koruma.HizSiniri(sinir=10, pencere=3600)
        self.saat = SahteSaat(AYAR.baslangic + 10 * 3600)
        self.gunluk_deposu = SqliteOlayGunlugu()
        self.sim = self._sunucu(self.gunluk_deposu, self.saat)
        self.istemci = TestClient(main.app)

    def tearDown(self):
        self.assertEqual(tutarlilik_denetimi(self.sim.db), [])
        main.app.state.simulasyon = None
        main.app.state.ziyaretci = None

    # ---------- yardımcılar ----------

    def _musteri(self, hazir=True):
        self.saat.zaman += 60
        yanit = self.istemci.post("/api/ziyaretci", json={"hazir_gecmis": hazir})
        self.assertEqual(yanit.status_code, 201, yanit.text)
        self.basliklar = {"X-Ziyaretci-Anahtar": yanit.json()["anahtar"]}
        self.m = yanit.json()["musteri_id"]
        return self.m

    def _al(self, adres, kod=200):
        yanit = self.istemci.get(adres, headers=self.basliklar)
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json()

    def _gonder(self, adres, govde=None, kod=200):
        self.saat.zaman += 60
        yanit = self.istemci.post(adres, json=govde, headers=self.basliklar)
        self.assertEqual(yanit.status_code, kod, yanit.text)
        return yanit.json()

    def _ilerle(self, gun):
        self.saat.zaman += gun * GUN
        self.sim.ilerle(int(self.saat.zaman))

    def _hesap(self, tur):
        return self.sim.db.execute("SELECT * FROM hesaplar WHERE musteri_id = ? AND tur = ?", (self.m, tur)).fetchone()

    def _uygun_tutar(self, vade=12):
        """Müşteriye verilebilecek en yüksek tutarın yarısı (en az alt sınır)."""
        on = self._al(f"/api/ben/kredi/on-degerlendirme?tutar_kurus={kredi.KREDI_EN_AZ_KURUS}&vade_ay={vade}")
        self.assertEqual(on["karar"], "ONAY", on["nedenler"])
        return max(on["en_yuksek_tutar_kurus"] // 2 // (1_000 * TL) * 1_000 * TL, kredi.KREDI_EN_AZ_KURUS)

    def _yeniden_ac(self):
        once = _ozet(self.sim.db), [self.sim.db.execute(f"SELECT * FROM {t}").fetchall() for t in TABLOLAR]
        yeniden = self._sunucu(self.gunluk_deposu, self.saat)
        self.assertEqual((_ozet(yeniden.db), [yeniden.db.execute(f"SELECT * FROM {t}").fetchall() for t in TABLOLAR]), once)
        self.sim = yeniden

    # ---------- testler ----------

    def test_odeme_plani_tutarlidir(self):
        plan = kredi.odeme_plani(100_000 * TL, 12, 329, AYAR.baslangic)
        self.assertEqual(len(plan), 12)
        self.assertEqual(sum(p["anapara_kurus"] for p in plan), 100_000 * TL)
        self.assertEqual(plan[-1]["kalan_anapara_kurus"], 0)
        # Son taksit dışındakiler eşittir; faiz azalır, anapara artar.
        self.assertEqual({p["taksit_kurus"] for p in plan[:-1]}, {kredi.taksit_tutari(100_000 * TL, 12, 329)})
        self.assertGreater(plan[0]["faiz_kurus"], plan[-1]["faiz_kurus"])
        for p in plan:
            self.assertEqual(p["vergi_kurus"], round(p["faiz_kurus"] * 0.3))
        # Vadeler birer ay arayla gelir.
        self.assertTrue(all(28 * GUN <= b["vade"] - a["vade"] <= 31 * GUN for a, b in zip(plan, plan[1:])))

    def test_yeni_musteriye_gelir_olmadigi_icin_kredi_verilmez(self):
        self._musteri(hazir=False)
        notu = self._al("/api/ben/kredi")["kredi_notu"]
        self.assertEqual(sum(b["en_cok"] for b in notu["bilesenler"]), kredi.NOT_EN_COK)
        self.assertEqual(next(b for b in notu["bilesenler"] if b["kod"] == "GELIR")["puan"], 0)
        on = self._al("/api/ben/kredi/on-degerlendirme?tutar_kurus=1000000&vade_ay=12")
        self.assertEqual(on["karar"], "RET")
        self.assertTrue(any("düzenli gelir" in n for n in on["nedenler"]))
        sonuc = self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": 10_000 * TL, "vade_ay": 12}, 201)
        self.assertEqual((sonuc["karar"], sonuc["kredi_id"]), ("RET", None))
        self.assertEqual(self._al("/api/ben/kredi")["basvurular"][0]["karar"], "RET")
        self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": 10_000 * TL, "vade_ay": 5}, 422)
        self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": 1_000 * TL, "vade_ay": 12}, 422)

    def test_onaylanan_kredi_yatar_ve_taksit_vadesinde_alinir(self):
        self._musteri()
        tutar = self._uygun_tutar()
        vadesiz_once = self._hesap("VADESIZ")["bakiye_kurus"]
        sonuc = self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": tutar, "vade_ay": 12}, 201)
        self.assertEqual(sonuc["karar"], "ONAY")
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual((k["durum"], k["kalan_anapara_kurus"]), ("AKTIF", tutar))
        hesap = self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (k["hesap_id"],)).fetchone()[0]
        self.assertEqual(hesap, -tutar)
        self.assertGreaterEqual(self._hesap("VADESIZ")["bakiye_kurus"], vadesiz_once + tutar - 1_000 * TL)
        # Notun borç bileşeni yeni taksiti hesaba katar.
        self.assertLess(next(b for b in self._al("/api/ben/kredi")["kredi_notu"]["bilesenler"] if b["kod"] == "BORC")["puan"], 190)

        while self._al("/api/ben/kredi")["krediler"][0]["odenen_taksit"] == 0:
            self.assertLess(self.saat.zaman, k["plan"][0]["vade"] + 3 * GUN, "İlk taksit alınmadı")
            self._ilerle(1)
        k = self._al("/api/ben/kredi")["krediler"][0]
        ilk = k["plan"][0]
        self.assertEqual(ilk["durum"], "ODENDI")
        self.assertEqual(k["kalan_anapara_kurus"], tutar - ilk["anapara_kurus"])
        self.assertEqual(self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (k["hesap_id"],)).fetchone()[0],
                         -(tutar - ilk["anapara_kurus"]))
        self.assertTrue(any("1/12. kredi taksitiniz" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))
        self._yeniden_ac()

    def test_karsi_teklif_kredi_acmaz(self):
        self._musteri()
        on = self._al(f"/api/ben/kredi/on-degerlendirme?tutar_kurus={kredi.KREDI_EN_AZ_KURUS}&vade_ay=3")
        istenen = on["en_yuksek_tutar_kurus"] + 10_000 * TL
        if istenen > kredi.KREDI_EN_COK_KURUS:
            self.skipTest("Müşteriye en yüksek tutar veriliyor")
        sonuc = self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": istenen, "vade_ay": 3}, 201)
        self.assertEqual(sonuc["karar"], "KARSI_TEKLIF")
        self.assertEqual(sonuc["teklif_tutar_kurus"], on["en_yuksek_tutar_kurus"])
        self.assertEqual(self._al("/api/ben/kredi")["krediler"], [])
        # Teklif kabul edilince (teklif tutarıyla yeniden başvurulunca) kredi açılır.
        self.assertEqual(self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": sonuc["teklif_tutar_kurus"], "vade_ay": 3}, 201)["karar"],
                         "ONAY")

    def test_bakiye_yetmezse_taksit_gecikir_sonra_gecikme_faiziyle_alinir_ve_kredi_erken_kapanir(self):
        self._musteri()
        tutar = self._uygun_tutar(6)
        self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": tutar, "vade_ay": 6}, 201)
        k = self._al("/api/ben/kredi")["krediler"][0]
        # Vadesizdeki para vadeli hesaba konarak taksit günü bakiye bırakılmaz.
        while self.saat.zaman < k["plan"][0]["vade"] - GUN:
            self._ilerle(1)
        bakiye = self._hesap("VADESIZ")["bakiye_kurus"]
        vadeli = self._gonder("/api/ben/vadeli", {"tutar_kurus": bakiye - 10 * TL, "vade_gun": 32}, 201)
        self._ilerle(3)
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual(k["plan"][0]["durum"], "GECIKMEDE")
        self.assertGreater(k["plan"][0]["gecikme_faizi_kurus"], 0)
        self.assertTrue(any("yeterli bakiye yok" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))
        # Not, geciken taksiti ödeme geçmişinde cezalandırır.
        odeme = next(b for b in self._al("/api/ben/kredi")["kredi_notu"]["bilesenler"] if b["kod"] == "ODEME")
        self.assertIn("1 tanesi gecikti", odeme["aciklama"])

        self._gonder(f"/api/ben/vadeli/{vadeli['hesap_id']}/boz")
        self._ilerle(1)
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual(k["plan"][0]["durum"], "ODENDI")
        gecikme = self.sim.db.execute("SELECT gecikme_faizi_kurus FROM kredi_taksitleri WHERE kredi_id = ? AND sira = 1",
                                      (k["id"],)).fetchone()[0]
        self.assertGreater(gecikme, 0)

        kapama = k["erken_kapama"]
        self.assertEqual(kapama["anapara_kurus"], k["kalan_anapara_kurus"])
        self._gonder(f"/api/ben/kredi/{k['id']}/kapat")
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual((k["durum"], k["kalan_anapara_kurus"]), ("KAPANDI", 0))
        self.assertEqual(self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (k["hesap_id"],)).fetchone()[0], 0)
        self.assertTrue(all(p["durum"] in ("ODENDI", "ERKEN_KAPANDI") for p in k["plan"]))
        self._gonder(f"/api/ben/kredi/{k['id']}/kapat", kod=422)
        self._yeniden_ac()

    def _taksitleri_geri_al(self, kredi_id, gunler):
        """Yeniden oynatma denetlenmeyen testlerde taksit vadelerini geçmişe çeker: gunler[i], i+1. taksitin kaç gün
        önce vadesinin geldiği."""
        bugun = kredi.gun_baslangici(int(self.saat.zaman))
        with self.sim.db:
            for sira, gun in enumerate(gunler, 1):
                self.sim.db.execute("UPDATE kredi_taksitleri SET vade = ? WHERE kredi_id = ? AND sira = ?",
                                    (bugun - gun * GUN, kredi_id, sira))

    def test_geciken_birden_fazla_taksit_bakiye_yetince_ayni_gun_alinir(self):
        self._musteri()
        self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": kredi.KREDI_EN_AZ_KURUS, "vade_ay": 6}, 201)
        k = self._al("/api/ben/kredi")["krediler"][0]
        self._taksitleri_geri_al(k["id"], [40, 10])
        kredi.taksit_tahsil(self.sim.motor, self.sim.db, int(self.saat.zaman), k["id"])
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual([p["durum"] for p in k["plan"][:3]], ["ODENDI", "ODENDI", "BEKLIYOR"])
        # Gecikme faizi taksitin anapara ve faizine işler, vergiye işlemez.
        t = self.sim.db.execute("SELECT * FROM kredi_taksitleri WHERE kredi_id = ? AND sira = 1", (k["id"],)).fetchone()
        beklenen = (t["anapara_kurus"] + t["faiz_kurus"]) * kredi.GECIKME_FAIZ_ONBINDE * 40 // (10_000 * 30)
        self.assertEqual(t["gecikme_faizi_kurus"], beklenen)

    def test_geciken_taksitle_erken_kapamada_gecikme_gecmisi_korunur(self):
        self._musteri()
        self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": kredi.KREDI_EN_AZ_KURUS, "vade_ay": 6}, 201)
        k = self._al("/api/ben/kredi")["krediler"][0]
        self._taksitleri_geri_al(k["id"], [10])
        taksitler = self.sim.db.execute("SELECT * FROM kredi_taksitleri WHERE kredi_id = ? ORDER BY sira", (k["id"],)).fetchall()
        ilk = taksitler[0]
        _gun, g_faiz, g_vergi = kredi.gecikme_faizi(ilk, int(self.saat.zaman))
        kapama = self._al("/api/ben/kredi")["krediler"][0]["erken_kapama"]
        # Geciken taksit kendi tutarı ve gecikme faiziyle, kalan anapara da son vadeden bu yana işleyen faizle ödenir.
        kalan = sum(t["anapara_kurus"] for t in taksitler[1:])
        isleyen = kalan * k["aylik_faiz_onbinde"] * 10 // (10_000 * 30)
        self.assertEqual(kapama["anapara_kurus"], kredi.KREDI_EN_AZ_KURUS)
        self.assertEqual(kapama["faiz_kurus"], ilk["faiz_kurus"] + g_faiz + isleyen)
        self.assertEqual(kapama["vergi_kurus"], ilk["vergi_kurus"] + g_vergi + isleyen * kredi.VERGI_ONBINDE // 10_000)
        self._gonder(f"/api/ben/kredi/{k['id']}/kapat")
        k = self._al("/api/ben/kredi")["krediler"][0]
        self.assertEqual([p["durum"] for p in k["plan"]], ["ODENDI"] + ["ERKEN_KAPANDI"] * 5)
        self.assertGreater(k["plan"][0]["gecikme_faizi_kurus"], 0)
        odeme = next(b for b in self._al("/api/ben/kredi")["kredi_notu"]["bilesenler"] if b["kod"] == "ODEME")
        self.assertIn("1 tanesi gecikti", odeme["aciklama"])

    def test_en_fazla_iki_acik_kredi_ve_panelde_not(self):
        self._musteri()
        for _ in range(2):
            self._gonder("/api/ben/kredi/basvuru", {"tutar_kurus": kredi.KREDI_EN_AZ_KURUS, "vade_ay": 36}, 201)
        on = self._al(f"/api/ben/kredi/on-degerlendirme?tutar_kurus={kredi.KREDI_EN_AZ_KURUS}&vade_ay=36")
        self.assertEqual(on["karar"], "RET")
        self.assertTrue(any("En fazla 2" in n for n in on["nedenler"]))
        panel = self.istemci.get(f"/api/panel/musteriler/{self.m}").json()
        self.assertEqual(panel["kredi_notu"]["skor"], self._al("/api/ben/kredi")["kredi_notu"]["skor"])

    # ---------- kredi kartı limit talepleri ----------

    def test_gelirsiz_musteri_limitini_azaltabilir_artiramaz(self):
        self._musteri(hazir=False)
        ozet = self._al("/api/ben/kredi-karti/limit")
        self.assertFalse(ozet["artis_uygun"])
        self.assertTrue(any("düzenli gelir" in n for n in ozet["nedenler"]))
        limit = ozet["limit_kurus"]
        artis = self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": limit + 5_000 * TL}, 201)
        self.assertEqual(artis["karar"], "RET")
        azalt = self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": limit - 5_000 * TL}, 201)
        self.assertEqual((azalt["karar"], azalt["tur"]), ("ONAY", "AZALTMA"))
        self.assertEqual(self._hesap("KREDI_KARTI")["alt_sinir_kurus"], -(limit - 5_000 * TL))
        self.assertTrue(any("limitiniz" in b["mesaj"] for b in self._al("/api/ben/bildirimler")))
        # Kredi kartlarının günlük limiti yeni kart limitini aşmaz.
        enbuyuk = self.sim.db.execute("SELECT MAX(gunluk_limit_kurus) FROM kartlar WHERE hesap_id = ?",
                                      (self._hesap("KREDI_KARTI")["id"],)).fetchone()[0]
        self.assertLessEqual(enbuyuk, limit - 5_000 * TL)
        self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": 12_345 * TL + 50}, 422)
        self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": limit - 5_000 * TL}, 422)
        self.assertEqual(len(self._al("/api/ben/kredi-karti/limit")["talepler"]), 2)
        # Limit azaltma ve günlük limit kısıtı yeniden oynatmada aynı sonucu verir.
        self._yeniden_ac()

    def test_limit_borcun_altina_indirilemez(self):
        self._musteri()
        borc = self._al("/api/ben/kredi-karti/limit")["borc_kurus"]
        if borc < 2_000 * TL:
            self.skipTest("Müşterinin kart borcu az")
        yeni = max((borc - 1_000 * TL) // (100 * TL) * (100 * TL), kart_limiti.LIMIT_EN_AZ_KURUS)
        on = self._al(f"/api/ben/kredi-karti/limit/on-degerlendirme?yeni_limit_kurus={yeni}")
        self.assertEqual(on["karar"], "RET")
        self.assertIn("borcunuzun", on["nedenler"][0])

    def test_limit_artisi_karsi_teklif_onay_ve_bekleme(self):
        self._musteri()
        ozet = self._al("/api/ben/kredi-karti/limit")
        if not ozet["artis_uygun"]:
            self.skipTest(f"Müşteriye artış yapılamıyor: {ozet['nedenler']}")
        en_yuksek = ozet["en_yuksek_limit_kurus"]
        self.assertGreater(en_yuksek, ozet["limit_kurus"])
        if en_yuksek + 1_000 * TL <= kart_limiti.LIMIT_EN_COK_KURUS:
            teklif = self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": en_yuksek + 1_000 * TL}, 201)
            self.assertEqual((teklif["karar"], teklif["teklif_limit_kurus"]), ("KARSI_TEKLIF", en_yuksek))
            self.assertEqual(-self._hesap("KREDI_KARTI")["alt_sinir_kurus"], ozet["limit_kurus"])
        onay = self._gonder("/api/ben/kredi-karti/limit/talep", {"yeni_limit_kurus": en_yuksek}, 201)
        self.assertEqual((onay["karar"], onay["tur"]), ("ONAY", "ARTIS"))
        self.assertEqual(-self._hesap("KREDI_KARTI")["alt_sinir_kurus"], en_yuksek)
        # Kart limiti artınca kredi kartının günlük limit üst sınırı da artar.
        self.assertEqual(self._al("/api/ben")["kart_limit_araligi"]["en_cok_kurus"]["KREDI"], en_yuksek)
        # 30 gün dolmadan ikinci artış yapılmaz.
        tekrar = self._al(f"/api/ben/kredi-karti/limit/on-degerlendirme?yeni_limit_kurus={en_yuksek + 100 * TL}")
        self.assertEqual(tekrar["karar"], "RET")
        self.assertTrue(any("30 gün" in n for n in tekrar["nedenler"]))
        self._yeniden_ac()

    def test_banka_karti_hareketleri_kartla_suzulur(self):
        self._musteri()
        kart = self.sim.db.execute("SELECT id FROM kartlar WHERE musteri_id = ? AND tur = 'BANKA'", (self.m,)).fetchone()
        hareketler = self._al(f"/api/ben/hareketler?kart_id={kart['id']}&adet=100")
        self.assertTrue(hareketler)
        self.assertTrue(all(h["tur"] == "KART_HARCAMA" for h in hareketler))
        # Başka müşterinin kartı süzülürse hiçbir şey gelmez.
        baska = self.sim.db.execute("SELECT id FROM kartlar WHERE musteri_id <> ? LIMIT 1", (self.m,)).fetchone()
        self.assertEqual(self._al(f"/api/ben/hareketler?kart_id={baska['id']}"), [])


if __name__ == "__main__":
    unittest.main()
