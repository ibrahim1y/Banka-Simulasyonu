# Yatırım platformuyla aktarımların testleri. Asıl denetlenen: para ne kaybolur ne de iki kez hareket eder.
import sqlite3
import unittest
import uuid

import deneme_ortami
import ziyaretci
from islem_motoru import GUN, GecersizIstek, tutarlilik_denetimi
from olay_gunlugu import SqliteOlayGunlugu
from simulasyon import Simulasyon, calisma_kopyasi_ac
from test_simulasyon import SahteSaat
from test_uretici import _ozet
from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

AYAR = DunyaAyarlari(musteri_sayisi=30, gecmis_gun=3)
TL = 100


class YatirimTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temel = deneme_ortami.KLASOR / "yatirim-temel.sqlite"
        db = gecmisi_uret(AYAR)
        dosyaya_yaz(db, cls.temel)
        db.close()
        cls.sayac = 0

    def _sunucu(self):
        YatirimTestleri.sayac += 1
        sim = Simulasyon(calisma_kopyasi_ac(self.temel, deneme_ortami.KLASOR / f"yatirim{self.sayac}.sqlite"), self.gunluk, self.saat)
        self.addCleanup(sim.db.close)
        servis = ziyaretci.ZiyaretciServisi(sim)
        sim.yetis()
        return sim, servis

    def setUp(self):
        self.gunluk = SqliteOlayGunlugu()
        self.saat = SahteSaat(AYAR.baslangic + 10 * 3600)
        self.sim, self.servis = self._sunucu()
        _, self.ben = self.servis.musteri_ac()
        _, self.diger = self.servis.musteri_ac()

    def tearDown(self):
        self.assertEqual(tutarlilik_denetimi(self.sim.db), [])

    def _bakiye(self, musteri=None):
        return self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'",
                                   (musteri or self.ben,)).fetchone()[0]

    def _platform(self):
        s = self.sim.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE ad = ?", (ziyaretci.YATIRIM_HESABI,)).fetchone()
        return s[0] if s else 0

    def _gonder(self, tutar, kimlik=None, musteri=None):
        self.saat.zaman += 60
        kimlik = kimlik or str(uuid.uuid4())
        return kimlik, self.servis.yatirim_gonder(musteri or self.ben, kimlik, tutar)

    def _cek(self, tutar, kimlik=None):
        self.saat.zaman += 60
        kimlik = kimlik or str(uuid.uuid4())
        return kimlik, self.servis.yatirim_cek(self.ben, kimlik, tutar)

    def _kurallar(self, sonuc):
        return {k.kural for k in sonuc.kural_sonuclari}

    # ---------- gönderim ----------

    def test_gonderim_parayi_duser_onayla_tamamlanir(self):
        kimlik, sonuc = self._gonder(5_000 * TL)
        self.assertEqual((sonuc.karar, sonuc.durum), ("ONAY", "BEKLIYOR"))
        self.assertEqual((self._bakiye(), self._platform()), (20_000 * TL, 5_000 * TL))
        self.assertEqual(self.servis.yatirim_tamamla(self.ben, kimlik).durum, "TAMAM")
        self.assertEqual((self._bakiye(), self._platform()), (20_000 * TL, 5_000 * TL))

    def test_ayni_kimlikle_ikinci_gonderim_para_dusmez(self):
        kimlik, ilk = self._gonder(5_000 * TL)
        _, ikinci = self._gonder(5_000 * TL, kimlik)
        self.assertEqual((ikinci.islem_id, ikinci.durum), (ilk.islem_id, "BEKLIYOR"))
        self.servis.yatirim_tamamla(self.ben, kimlik)
        self.servis.yatirim_tamamla(self.ben, kimlik)
        self.assertEqual(self._gonder(5_000 * TL, kimlik)[1].durum, "TAMAM")
        self.assertEqual(self._bakiye(), 20_000 * TL)

    def test_platforma_ulasmayan_gonderim_bir_kez_iade_edilir(self):
        kimlik, _ = self._gonder(5_000 * TL)
        self.assertEqual(self.servis.yatirim_vazgec(self.ben, kimlik).durum, "IADE")
        self.assertEqual(self.servis.yatirim_vazgec(self.ben, kimlik).durum, "IADE")
        self.assertEqual((self._bakiye(), self._platform()), (25_000 * TL, 0))
        with self.assertRaises(GecersizIstek):
            self.servis.yatirim_tamamla(self.ben, kimlik)

    def test_tamamlanan_gonderim_iade_edilemez(self):
        kimlik, _ = self._gonder(5_000 * TL)
        self.servis.yatirim_tamamla(self.ben, kimlik)
        with self.assertRaises(GecersizIstek):
            self.servis.yatirim_vazgec(self.ben, kimlik)
        self.assertEqual(self._bakiye(), 20_000 * TL)

    def test_yetersiz_bakiye_reddedilir_ve_aktarim_acilmaz(self):
        kimlik, sonuc = self._gonder(30_000 * TL)
        self.assertEqual((sonuc.karar, sonuc.durum, self._kurallar(sonuc)), ("RET", None, {"YETERSIZ_BAKIYE"}))
        self.assertEqual(self._bakiye(), 25_000 * TL)
        with self.assertRaises(GecersizIstek):
            self.servis.yatirim_tamamla(self.ben, kimlik)

    # ---------- çekim ----------

    def test_cekim_ancak_platform_onaylayinca_hesaba_yazilir(self):
        kimlik, sonuc = self._cek(2_000 * TL)
        self.assertEqual((sonuc.islem_id, sonuc.durum), (None, "BEKLIYOR"))
        self.assertEqual(self._bakiye(), 25_000 * TL)
        self.servis.yatirim_tamamla(self.ben, kimlik)
        self.servis.yatirim_tamamla(self.ben, kimlik)
        self.assertEqual((self._bakiye(), self._platform()), (27_000 * TL, -2_000 * TL))
        mesaj = self.sim.db.execute("SELECT mesaj FROM bildirimler WHERE musteri_id = ? ORDER BY id DESC", (self.ben,)).fetchone()[0]
        self.assertIn("2.000,00 TL geldi", mesaj)

    def test_vazgecilen_cekim_para_yazmaz(self):
        kimlik, _ = self._cek(2_000 * TL)
        self.assertEqual(self.servis.yatirim_vazgec(self.ben, kimlik).durum, "IPTAL")
        with self.assertRaises(GecersizIstek):
            self.servis.yatirim_tamamla(self.ben, kimlik)
        self.assertEqual(self._bakiye(), 25_000 * TL)

    # ---------- limitler ----------

    def test_islem_limiti(self):
        _, sonuc = self._cek(300_000 * TL + 1)
        self.assertEqual(sonuc.karar, "RET")
        self.assertIn("YATIRIM_ISLEM_LIMITI", self._kurallar(sonuc))
        mesaj = self.sim.db.execute("SELECT mesaj FROM bildirimler WHERE musteri_id = ? ORDER BY id DESC", (self.ben,)).fetchone()[0]
        self.assertIn("reddedildi", mesaj)

    def test_bekleyen_cekimler_gunluk_limite_girer_iptal_edilen_girmez(self):
        kimlik, _ = self._cek(250_000 * TL)
        self.assertEqual(self._kurallar(self._cek(50_000 * TL + 1)[1]), {"YATIRIM_GUNLUK_LIMIT"})
        self.servis.yatirim_vazgec(self.ben, kimlik)
        self.assertEqual(self._cek(300_000 * TL)[1].durum, "BEKLIYOR")

    def test_gunluk_limit_ertesi_gun_acilir(self):
        self._cek(300_000 * TL)
        self.assertEqual(self._cek(1)[1].karar, "RET")
        self.saat.zaman += GUN
        self.assertEqual(self._cek(1)[1].durum, "BEKLIYOR")

    def test_limit_dolduktan_sonra_bekleyen_cekim_yine_tamamlanir(self):
        kimlik, _ = self._cek(300_000 * TL)
        self.saat.zaman += GUN
        self._cek(300_000 * TL)
        self.assertEqual(self.servis.yatirim_tamamla(self.ben, kimlik).durum, "TAMAM")

    # ---------- güvenlik ----------

    def test_kimlik_baskasi_veya_baska_tutarla_kullanilamaz(self):
        kimlik, _ = self._gonder(1_000 * TL)
        for islem in (lambda: self._gonder(2_000 * TL, kimlik), lambda: self._gonder(1_000 * TL, kimlik, self.diger),
                      lambda: self._cek(1_000 * TL, kimlik), lambda: self.servis.yatirim_tamamla(self.diger, kimlik),
                      lambda: self.servis.yatirim_vazgec(self.diger, kimlik), lambda: self._gonder(100, "kısa-kimlik")):
            with self.assertRaises(GecersizIstek):
                islem()
        self.assertEqual((self._bakiye(), self._bakiye(self.diger)), (24_000 * TL, 25_000 * TL))

    def test_sema_tutarsiz_aktarimi_reddeder(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.sim.db.execute("INSERT INTO yatirim_aktarimlari VALUES ('x', ?, 'GONDER', 5, 'BEKLIYOR', NULL, NULL, 0)", (self.ben,))

    # ---------- yeniden oynatma ----------

    def test_yeniden_acilinca_aktarimlar_ayni_durumda(self):
        tamam, _ = self._gonder(1_000 * TL)
        self.servis.yatirim_tamamla(self.ben, tamam)
        iade, _ = self._gonder(2_000 * TL)
        self.servis.yatirim_vazgec(self.ben, iade)
        self._gonder(3_000 * TL)
        cekim, _ = self._cek(700 * TL)
        self.servis.yatirim_tamamla(self.ben, cekim)
        self._gonder(90_000 * TL)
        self.saat.zaman += 3600
        self.sim.ilerle(int(self.saat.zaman))
        once = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM yatirim_aktarimlari ORDER BY kimlik").fetchall()
        self.sim, self.servis = self._sunucu()
        sonra = _ozet(self.sim.db), self.sim.db.execute("SELECT * FROM yatirim_aktarimlari ORDER BY kimlik").fetchall()
        self.assertEqual(once[0], sonra[0])
        self.assertEqual([tuple(s) for s in once[1]], [tuple(s) for s in sonra[1]])

    def test_yatirim_hesabi_onceki_hesap_kimliklerini_kaydirmaz(self):
        once = self.sim.db.execute("SELECT id, numara FROM hesaplar ORDER BY id").fetchall()
        self._gonder(100 * TL)
        sonra = self.sim.db.execute("SELECT id, numara FROM hesaplar ORDER BY id").fetchall()
        self.assertEqual([tuple(s) for s in once], [tuple(s) for s in sonra[:-1]])


if __name__ == "__main__":
    unittest.main()
