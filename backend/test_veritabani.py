# Veritabanı şemasının testleri. Kısıtların hatalı veriyi veritabanı düzeyinde durdurduğu denetlenir.
import os
import sqlite3
import tempfile
import unittest

import veritabani

ZAMAN = 1_767_225_600  # 2026-01-01 00:00 UTC


class SemaTestleri(unittest.TestCase):
    def setUp(self):
        self.db = veritabani.baglan()
        self.musteri = self._musteri()
        self.vadesiz = self._hesap("SIM-0001-0001", "VADESIZ", musteri_id=self.musteri, alt_sinir=0)
        self.isveren = self._hesap("SIM-9000-0001", "SISTEM", sahip_turu="SISTEM")

    def tearDown(self):
        self.db.close()

    def _musteri(self, anahtar_ozeti=None):
        return self.db.execute(
            "INSERT INTO musteriler (ad, soyad, sehir, dogum_yili, profil, ziyaretci_anahtar_ozeti, olusturma)"
            " VALUES ('Deniz', 'Kaya', 'İzmir', 1990, 'BEYAZ_YAKA', ?, ?)",
            (anahtar_ozeti, ZAMAN),
        ).lastrowid

    def _hesap(self, numara, tur, sahip_turu="MUSTERI", musteri_id=None, alt_sinir=None, bakiye=0):
        return self.db.execute(
            "INSERT INTO hesaplar (numara, ad, tur, sahip_turu, musteri_id, bakiye_kurus, alt_sinir_kurus, acilis)"
            " VALUES (?, 'Hesap', ?, ?, ?, ?, ?, ?)",
            (numara, tur, sahip_turu, musteri_id, bakiye, alt_sinir, ZAMAN),
        ).lastrowid

    def _islem(self, **degisen):
        alanlar = {
            "zaman": ZAMAN, "tur": "MAAS", "kaynak": "SIMULASYON", "musteri_id": None,
            "gonderen_hesap_id": self.isveren, "alan_hesap_id": self.vadesiz, "kart_id": None,
            "tutar_kurus": 100, "aciklama": "Maaş", "karar": "ONAY",
        }
        alanlar.update(degisen)
        sutunlar = ", ".join(alanlar)
        yerler = ", ".join("?" for _ in alanlar)
        return self.db.execute(f"INSERT INTO islemler ({sutunlar}) VALUES ({yerler})", tuple(alanlar.values())).lastrowid

    def test_butun_tablolar_kurulur(self):
        tablolar = {s[0] for s in self.db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        self.assertEqual(
            tablolar,
            {"musteriler", "hesaplar", "kartlar", "is_yerleri", "tanidiklar", "islemler", "kayitlar", "uyarilar", "bildirimler",
             "simulasyon_durumu", "yatirim_aktarimlari", "kart_ayarlari",
             # Kumbara, para isteği ve talimat tabloları.
             "kumbaralar", "para_istekleri", "talimatlar",
             # takma_adlar tablosu kurulu tablo kümesinde doğrulanır.
             "takma_adlar",
             # Vadeli mevduat tablosu.
             "vadeli_hesaplar",
             # Kategori bütçeleri.
             "butceler",
             # Onay bekleyen havaleler.
             "bekleyen_islemler",
             # Otomatik yatırım izni, giriş geçmişi, döviz ve altın tabloları.
             "otomatik_yatirim_izinleri", "otomatik_aktarimlar", "oturumlar", "doviz_hesaplari", "doviz_islemleri",
             # Kredi kartı ekstreleri ve taksitler.
             "ekstreler", "taksitler",
             # Ziyaretçiye devredilmiş müşteriler.
             "devralinan_musteriler",
             # Krediler, ödeme planları ve başvurular.
             "krediler", "kredi_taksitleri", "kredi_basvurulari",
             # Kredi kartı limit talepleri.
             "kart_limit_talepleri",
             # Serbest çalışan programı tabloları.
             "serbest_calisanlar", "serbest_tahsilatlar", "serbest_maaslar",
             # Serbest çalışanın faturaları.
             "serbest_faturalar",
             # tampon fazlasını yatırıma aktarma.
             "serbest_yatirim_ayarlari", "havuz_aktarimlari",
             # kredili mevduat hesabı.
             "kmh_hesaplari", "kmh_faizleri",
             # gece kilidi ve izin fonu.
             "gece_kilitleri", "serbest_izin_fonlari", "serbest_izinler",
             "serbest_doviz_faturalari",
             # Gider etiketleri ve alıcı kuralları.
             "islem_etiketleri", "etiket_kurallari",
             # Ortak hesap tabloları.
             "ortak_hesaplar", "ortak_hesap_uyeleri", "ortak_hesap_hareketleri",
             # Harcama itirazları tablosu.
             "harcama_itirazlari"},
        )

    def test_sema_surumu_yazilir_ve_tekrar_kurulum_zararsizdir(self):
        self.assertEqual(self.db.execute("PRAGMA user_version").fetchone()[0], veritabani.SEMA_SURUMU)
        veritabani.semayi_kur(self.db)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM musteriler").fetchone()[0], 1)

    # Yalnızca tablo ekleyen eski sürüm reddedilmez, eksik tablo eklenerek yükseltilir.
    def test_eski_surum_yukseltilir(self):
        # Şu an yükseltilebilen sürüm yoksa denenecek bir şey de yoktur.
        if not veritabani.YUKSELTILEBILIR_SURUMLER:
            self.skipTest("Yükseltilebilen eski sürüm yok")
        self.db.execute("DROP TABLE kart_ayarlari")
        # Sürüm 5 dosyasında onay bekleyen işlemler tablosu yoktur; yükseltmede eklenir.
        self.db.execute("DROP TABLE bekleyen_islemler")
        # Sürüm 8 dosyasında devralınan müşteriler tablosu yoktur; yükseltmede eklenir.
        self.db.execute("DROP TABLE devralinan_musteriler")
        # Sürüm 10 dosyasında kart limit talepleri tablosu yoktur; yükseltmede eklenir.
        self.db.execute("DROP TABLE kart_limit_talepleri")
        # Sürüm 12 dosyasında serbest_faturalar tablosu yoktur; yükseltmede eklenir.
        self.db.execute("DROP TABLE serbest_faturalar")
        self.db.execute(f"PRAGMA user_version = {veritabani.YUKSELTILEBILIR_SURUMLER[-1]}")
        veritabani.semayi_kur(self.db)
        self.assertEqual(self.db.execute("PRAGMA user_version").fetchone()[0], veritabani.SEMA_SURUMU)
        self.db.execute("SELECT * FROM kart_ayarlari")
        self.db.execute("SELECT * FROM bekleyen_islemler")
        self.db.execute("SELECT * FROM devralinan_musteriler")
        self.db.execute("SELECT * FROM kart_limit_talepleri")
        self.db.execute("SELECT * FROM serbest_faturalar")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM musteriler").fetchone()[0], 1)

    # Sürüm 3 dosyasında yeni hesap türünü kabul etmeyen CHECK kısıtı vardır, yükseltilmeden reddedilir.
    def test_surum_3_reddedilir(self):
        # Sürüm 4 de yeni türler yüzünden yükseltilemez; ikisi birlikte denenir.
        # Sürüm 5 ve 6 da yeni döviz işlem türleri yüzünden yükseltilemez.
        # Sürüm 7 de kredi kartı faizi işlem türleri yüzünden yükseltilemez.
        for surum in (3, 4, 5, 6, 7, 8, 9):  # Sürüm 8 ve 9 da yükseltilemez.
            self.db.execute(f"PRAGMA user_version = {surum}")
            with self.assertRaises(veritabani.SemaSurumuHatasi):
                veritabani.semayi_kur(self.db)
        self.db.execute("PRAGMA user_version = 3")
        with self.assertRaises(veritabani.SemaSurumuHatasi):
            veritabani.semayi_kur(self.db)

    # takma_adlar tablosunda ad birincil anahtar, hesap_id ise tekil olmalıdır.
    def test_takma_ad_kisitlari(self):
        diger_hesap = self._hesap("SIM-0001-0099", "VADESIZ", musteri_id=self.musteri, alt_sinir=0)
        self.db.execute("INSERT INTO takma_adlar (ad, hesap_id) VALUES ('deniz.kaya', ?)", (self.vadesiz,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO takma_adlar (ad, hesap_id) VALUES ('deniz.kaya', ?)", (diger_hesap,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO takma_adlar (ad, hesap_id) VALUES ('ikinci_ad', ?)", (self.vadesiz,))

    def test_farkli_sema_surumu_reddedilir(self):
        self.db.execute("PRAGMA user_version = 99")
        with self.assertRaises(veritabani.SemaSurumuHatasi):
            veritabani.semayi_kur(self.db)

    def test_yabanci_anahtar_denetimi_acik(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._hesap("SIM-0001-0002", "VADESIZ", musteri_id=999, alt_sinir=0)

    def test_vadesiz_hesap_eksiye_dusemez(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE hesaplar SET bakiye_kurus = -1 WHERE id = ?", (self.vadesiz,))

    def test_kredi_karti_limitine_kadar_eksiye_iner(self):
        kredi = self._hesap("SIM-0001-0003", "KREDI_KARTI", musteri_id=self.musteri, alt_sinir=-50_000)
        self.db.execute("UPDATE hesaplar SET bakiye_kurus = -50000 WHERE id = ?", (kredi,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE hesaplar SET bakiye_kurus = -50001 WHERE id = ?", (kredi,))

    def test_sistem_hesabi_sinirsizdir(self):
        self.db.execute("UPDATE hesaplar SET bakiye_kurus = -999999999 WHERE id = ?", (self.isveren,))

    def test_hesap_sahibi_tutarli_olmali(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._hesap("SIM-0001-0004", "VADESIZ", sahip_turu="MUSTERI", musteri_id=None)
        with self.assertRaises(sqlite3.IntegrityError):
            self._hesap("SIM-9000-0002", "SISTEM", sahip_turu="SISTEM", musteri_id=self.musteri)

    def test_hesap_numarasi_gercek_iban_bicimine_benzemez(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._hesap("TR000000000000000000000000", "VADESIZ", musteri_id=self.musteri, alt_sinir=0)

    def test_tanimsiz_degerler_reddedilir(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._hesap("SIM-0001-0005", "ALTIN", musteri_id=self.musteri)
        with self.assertRaises(sqlite3.IntegrityError):
            self._islem(karar="BELKI")

    def test_kart_numarasi_16_rakam_olmali(self):
        ekle = "INSERT INTO kartlar (musteri_id, hesap_id, tur, numara, son_kullanma, gunluk_limit_kurus) VALUES (?, ?, 'BANKA', ?, '2029-08', 1000)"
        self.db.execute(ekle, (self.musteri, self.vadesiz, "1234567812345678"))
        for hatali in ("123456781234567", "12345678123456AB", "1234 5678 1234 5"):
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(ekle, (self.musteri, self.vadesiz, hatali))

    def test_islem_tutari_pozitif_ve_hesaplar_farkli_olmali(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._islem(tutar_kurus=0)
        with self.assertRaises(sqlite3.IntegrityError):
            self._islem(alan_hesap_id=self.isveren)

    def test_kart_harcamasinda_kart_zorunlu(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self._islem(tur="KART_HARCAMA")

    def test_ziyaretci_anahtari_tekildir(self):
        self._musteri("ozet-1")
        with self.assertRaises(sqlite3.IntegrityError):
            self._musteri("ozet-1")

    def test_musteri_kendisiyle_tanidik_olamaz(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO tanidiklar VALUES (?, ?, 'AILE')", (self.musteri, self.musteri))

    def test_kayit_tutari_sifir_olamaz(self):
        islem = self._islem()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO kayitlar (islem_id, hesap_id, tutar_kurus, zaman) VALUES (?, ?, 0, ?)", (islem, self.vadesiz, ZAMAN))


class DosyaVeritabaniTestleri(unittest.TestCase):
    def test_dosya_veritabani_wal_ile_acilir_ve_yeniden_acilabilir(self):
        with tempfile.TemporaryDirectory() as klasor:
            yol = os.path.join(klasor, "banka.sqlite")
            db = veritabani.baglan(yol)
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            db.close()
            db = veritabani.baglan(yol)
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], veritabani.SEMA_SURUMU)
            db.close()


if __name__ == "__main__":
    unittest.main()
