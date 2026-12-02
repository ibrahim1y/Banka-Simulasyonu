# İşlem motorunun ve uygunluk kurallarının testleri.
import random
import sqlite3
import unittest

import veritabani
from islem_motoru import GecersizIstek, IslemIstegi, IslemMotoru, KuralAyarlari, tutarlilik_denetimi
from para import gun_baslangici, kurus_bicimle

# 2026-03-10 12:00 İstanbul saati (09:00 UTC). Gece kuralına takılmayan bir öğle vakti.
OGLE = 1_773_133_200
TL = 100


class MotorTemeli(unittest.TestCase):
    def setUp(self):
        self.db = veritabani.baglan()
        self.motor = IslemMotoru(self.db)
        self._hesap_sayaci = 0
        self.banka = self._hesap("SISTEM", sahip_turu="SISTEM")
        self.ali = self._musteri("Ali")
        self.ayse = self._musteri("Ayşe")
        self.ali_vadesiz = self._hesap("VADESIZ", musteri_id=self.ali, alt_sinir=0)
        self.ayse_vadesiz = self._hesap("VADESIZ", musteri_id=self.ayse, alt_sinir=0)
        self.market = self._hesap("IS_YERI", sahip_turu="IS_YERI")
        self.ali_kart = self._kart(self.ali, self.ali_vadesiz, gunluk_limit=10_000 * TL)
        # Başlangıç parası da motordan geçer, böylece defter ilk andan itibaren tutarlıdır.
        self._yatir(self.ali_vadesiz, 20_000 * TL)
        self._yatir(self.ayse_vadesiz, 5_000 * TL)

    def tearDown(self):
        self.assertEqual(tutarlilik_denetimi(self.db), [])
        self.db.close()

    # ---------- yardımcılar ----------

    def _musteri(self, ad):
        return self.db.execute(
            "INSERT INTO musteriler (ad, soyad, sehir, dogum_yili, profil, olusturma)"
            " VALUES (?, 'Deneme', 'Ankara', 1990, 'BEYAZ_YAKA', 0)", (ad,)).lastrowid

    def _hesap(self, tur, sahip_turu="MUSTERI", musteri_id=None, alt_sinir=None):
        self._hesap_sayaci += 1
        return self.db.execute(
            "INSERT INTO hesaplar (numara, ad, tur, sahip_turu, musteri_id, alt_sinir_kurus, acilis)"
            " VALUES (?, 'Hesap', ?, ?, ?, ?, 0)",
            (f"SIM-0000-{self._hesap_sayaci:04d}", tur, sahip_turu, musteri_id, alt_sinir)).lastrowid

    def _kart(self, musteri_id, hesap_id, tur="BANKA", gunluk_limit=10_000 * TL, son_kullanma="2029-12", durum="AKTIF"):
        numara = f"{random.randrange(10**15, 10**16)}"
        return self.db.execute(
            "INSERT INTO kartlar (musteri_id, hesap_id, tur, numara, son_kullanma, gunluk_limit_kurus, durum)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)", (musteri_id, hesap_id, tur, numara, son_kullanma, gunluk_limit, durum)).lastrowid

    def _yatir(self, hesap_id, tutar, zaman=OGLE - 30 * 86400):
        return self.motor.isle(IslemIstegi(zaman, "ACILIS", "SIMULASYON", self.banka, hesap_id, tutar, "Açılış bakiyesi"))

    def _harca(self, tutar, zaman=OGLE, kart=None, musteri=None, hesap=None):
        return self.motor.isle(IslemIstegi(
            zaman, "KART_HARCAMA", "SIMULASYON", hesap or self.ali_vadesiz, self.market, tutar, "Market alışverişi",
            musteri_id=musteri or self.ali, kart_id=kart or self.ali_kart))

    def _havale(self, tutar, zaman=OGLE, gonderen=None, alan=None, musteri=None):
        return self.motor.isle(IslemIstegi(
            zaman, "HAVALE", "ZIYARETCI", gonderen or self.ali_vadesiz, alan or self.ayse_vadesiz, tutar, "Borç",
            musteri_id=musteri or self.ali))

    def _bakiye(self, hesap_id):
        return self.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0]

    def _kurallar(self, sonuc):
        return {s.kural for s in sonuc.kural_sonuclari}

    def _sayi(self, sorgu, *parametreler):
        return self.db.execute(sorgu, parametreler).fetchone()[0]


class OnayTestleri(MotorTemeli):
    def test_havale_iki_hesabi_da_gunceller(self):
        sonuc = self._havale(1_500 * TL)
        self.assertEqual(sonuc.karar, "ONAY")
        self.assertEqual(self._bakiye(self.ali_vadesiz), 18_500 * TL)
        self.assertEqual(self._bakiye(self.ayse_vadesiz), 6_500 * TL)
        kayitlar = self.db.execute("SELECT hesap_id, tutar_kurus FROM kayitlar WHERE islem_id = ? ORDER BY tutar_kurus", (sonuc.islem_id,)).fetchall()
        self.assertEqual([tuple(k) for k in kayitlar], [(self.ali_vadesiz, -1_500 * TL), (self.ayse_vadesiz, 1_500 * TL)])

    def test_aliciya_gelen_para_bildirimi_gider(self):
        sonuc = self._havale(250 * TL)
        mesaj = self._sayi("SELECT mesaj FROM bildirimler WHERE islem_id = ? AND musteri_id = ?", sonuc.islem_id, self.ayse)
        self.assertEqual(mesaj, f"Hesabınıza {kurus_bicimle(250 * TL)} geldi: Borç")

    def test_kart_harcamasi_is_yerine_gider(self):
        self._harca(300 * TL)
        self.assertEqual(self._bakiye(self.market), 300 * TL)

    def test_bakiyenin_tamami_harcanabilir(self):
        self.assertEqual(self._havale(5_000 * TL).karar, "ONAY")
        self.assertEqual(self._harca(10_000 * TL).karar, "ONAY")
        self.assertEqual(self._havale(5_000 * TL, zaman=OGLE + 3600).karar, "ONAY")
        self.assertEqual(self._bakiye(self.ali_vadesiz), 0)


class RetTestleri(MotorTemeli):
    def test_yetersiz_bakiye_reddedilir_ve_para_hareket_etmez(self):
        sonuc = self._havale(20_000 * TL + 1)
        self.assertEqual(sonuc.karar, "RET")
        self.assertEqual(self._kurallar(sonuc), {"YETERSIZ_BAKIYE"})
        self.assertEqual(self._bakiye(self.ali_vadesiz), 20_000 * TL)
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM kayitlar WHERE islem_id = ?", sonuc.islem_id), 0)
        self.assertEqual(self._sayi("SELECT karar FROM islemler WHERE id = ?", sonuc.islem_id), "RET")
        self.assertEqual(self._sayi("SELECT kural FROM uyarilar WHERE islem_id = ?", sonuc.islem_id), "YETERSIZ_BAKIYE")

    def test_reddedilen_isleme_musteriye_bildirim_gider_aliciya_gitmez(self):
        sonuc = self._havale(30_000 * TL)
        mesaj = self._sayi("SELECT mesaj FROM bildirimler WHERE islem_id = ? AND musteri_id = ?", sonuc.islem_id, self.ali)
        self.assertIn("reddedildi", mesaj)
        self.assertIn("Yetersiz bakiye", mesaj)
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM bildirimler WHERE musteri_id = ?", self.ayse), 0)

    def test_kredi_karti_limite_kadar_harcar(self):
        kredi = self._hesap("KREDI_KARTI", musteri_id=self.ali, alt_sinir=-3_000 * TL)
        kart = self._kart(self.ali, kredi, tur="KREDI")
        self.assertEqual(self._harca(3_000 * TL, kart=kart, hesap=kredi).karar, "ONAY")
        self.assertEqual(self._bakiye(kredi), -3_000 * TL)
        sonuc = self._harca(1, kart=kart, hesap=kredi, zaman=OGLE + 3600)
        self.assertEqual(self._kurallar(sonuc), {"KREDI_LIMITI"})

    def test_kredi_karti_borcu_odenince_limit_acilir(self):
        kredi = self._hesap("KREDI_KARTI", musteri_id=self.ali, alt_sinir=-3_000 * TL)
        kart = self._kart(self.ali, kredi, tur="KREDI")
        self._harca(3_000 * TL, kart=kart, hesap=kredi)
        odeme = self.motor.isle(IslemIstegi(OGLE + 60, "KREDI_KARTI_ODEME", "SIMULASYON", self.ali_vadesiz, kredi,
                                            3_000 * TL, "Kart borcu ödemesi", musteri_id=self.ali))
        self.assertEqual(odeme.karar, "ONAY")
        self.assertEqual(self._bakiye(kredi), 0)
        self.assertEqual(self._harca(100 * TL, kart=kart, hesap=kredi, zaman=OGLE + 3600).karar, "ONAY")

    def test_bloke_kart_reddedilir(self):
        kart = self._kart(self.ali, self.ali_vadesiz, durum="BLOKE")
        self.assertEqual(self._kurallar(self._harca(10 * TL, kart=kart)), {"KART_BLOKE"})

    def test_suresi_dolmus_kart_reddedilir(self):
        kart = self._kart(self.ali, self.ali_vadesiz, son_kullanma="2026-02")
        self.assertEqual(self._kurallar(self._harca(10 * TL, kart=kart)), {"KART_SURESI_DOLMUS"})

    def test_kart_son_kullanma_ayinin_sonuna_kadar_gecerli(self):
        kart = self._kart(self.ali, self.ali_vadesiz, son_kullanma="2026-03")
        self.assertEqual(self._harca(10 * TL, kart=kart).karar, "ONAY")

    def test_kart_gunluk_limiti(self):
        self.assertEqual(self._harca(6_000 * TL).karar, "ONAY")
        sonuc = self._harca(4_000 * TL + 1, zaman=OGLE + 3600)
        self.assertEqual(self._kurallar(sonuc), {"KART_GUNLUK_LIMIT"})
        self.assertIn(kurus_bicimle(4_000 * TL), sonuc.kural_sonuclari[0].mesaj)

    def test_reddedilen_harcama_gunluk_limitten_dusmez(self):
        self._harca(50_000 * TL)  # yetersiz bakiye ve limit nedeniyle reddedilir
        self.assertEqual(self._harca(10_000 * TL, zaman=OGLE + 3600).karar, "ONAY")

    def test_gunluk_limit_istanbul_gece_yarisinda_sifirlanir(self):
        gece_yarisi = gun_baslangici(OGLE) + 86400  # 11 Mart 00:00 İstanbul = 10 Mart 21:00 UTC
        self.assertEqual(self._harca(9_000 * TL, zaman=gece_yarisi - 60).karar, "ONAY")
        self.assertEqual(self._kurallar(self._harca(2_000 * TL, zaman=gece_yarisi - 30)), {"KART_GUNLUK_LIMIT"})
        self.assertEqual(self._harca(2_000 * TL, zaman=gece_yarisi + 6 * 3600 + 60).karar, "ONAY")

    def test_havale_gunluk_limiti(self):
        self.motor = IslemMotoru(self.db, KuralAyarlari(havale_gunluk_limit_kurus=1_000 * TL))
        self.assertEqual(self._havale(600 * TL).karar, "ONAY")
        self.assertEqual(self._kurallar(self._havale(500 * TL, zaman=OGLE + 60)), {"HAVALE_GUNLUK_LIMIT"})

    def test_birden_fazla_ret_nedeni_kaydedilir(self):
        kart = self._kart(self.ali, self.ali_vadesiz, durum="BLOKE", son_kullanma="2025-01")
        sonuc = self._harca(25_000 * TL, kart=kart)
        self.assertEqual(self._kurallar(sonuc), {"YETERSIZ_BAKIYE", "KART_BLOKE", "KART_SURESI_DOLMUS", "KART_GUNLUK_LIMIT"})
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM uyarilar WHERE islem_id = ?", sonuc.islem_id), 4)


class UyariTestleri(MotorTemeli):
    def _gecmis_harcamalar(self, adet=5, tutar=100 * TL):
        for gun in range(1, adet + 1):
            self._harca(tutar, zaman=OGLE - gun * 86400)

    def test_olagandisi_tutar_uyari_alir_ama_gerceklesir(self):
        self._gecmis_harcamalar()
        sonuc = self._harca(2_000 * TL)
        self.assertEqual(sonuc.karar, "UYARI")
        self.assertEqual(self._kurallar(sonuc), {"OLAGANDISI_TUTAR"})
        self.assertEqual(self._bakiye(self.ali_vadesiz), 20_000 * TL - 500 * TL - 2_000 * TL)
        mesaj = self._sayi("SELECT mesaj FROM bildirimler WHERE islem_id = ?", sonuc.islem_id)
        self.assertIn("olağandışı", mesaj)

    def test_gecmisi_az_olan_musteride_olagandisi_kurali_uygulanmaz(self):
        self._gecmis_harcamalar(adet=4)
        self.assertEqual(self._harca(2_000 * TL).karar, "ONAY")

    def test_kucuk_tutarlar_olagandisi_sayilmaz(self):
        self._gecmis_harcamalar(tutar=10 * TL)
        self.assertEqual(self._harca(900 * TL).karar, "ONAY")

    def _is_yeri(self, kategori):
        hesap = self._hesap("IS_YERI", sahip_turu="IS_YERI")
        return hesap, self.db.execute("INSERT INTO is_yerleri (ad, kategori, sehir, hesap_id) VALUES ('Deneme', ?, 'Ankara', ?)",
                                      (kategori, hesap)).lastrowid

    def _kategoride_harca(self, yer, tutar, zaman):
        return self.motor.isle(IslemIstegi(zaman, "KART_HARCAMA", "SIMULASYON", self.ali_vadesiz, yer[0], tutar, "Deneme",
                                           musteri_id=self.ali, kart_id=self.ali_kart, is_yeri_id=yer[1]))

    def test_olagandisi_tutar_ayni_kategoriyle_karsilastirilir(self):
        # Ucuz market alışverişleri, olağan bir giyim harcamasını olağandışı göstermemeli.
        market, giyim = self._is_yeri("MARKET"), self._is_yeri("GIYIM")
        for gun in range(1, 11):
            self._kategoride_harca(market, 100 * TL, OGLE - gun * 86400)
        for gun in range(1, 6):
            self._kategoride_harca(giyim, 1_000 * TL, OGLE - gun * 86400 + 7200)
        self.assertEqual(self._kategoride_harca(giyim, 3_000 * TL, OGLE).karar, "ONAY")
        sonuc = self._kategoride_harca(market, 1_200 * TL, OGLE + 3600)
        self.assertEqual(self._kurallar(sonuc), {"OLAGANDISI_TUTAR"})
        self.assertIn("aynı kategorideki", sonuc.kural_sonuclari[0].mesaj)

    def test_kategoride_gecmis_yoksa_butun_harcamalara_daha_gevsek_bakilir(self):
        market, giyim = self._is_yeri("MARKET"), self._is_yeri("GIYIM")
        for gun in range(1, 11):
            self._kategoride_harca(market, 200 * TL, OGLE - gun * 86400)
        self.assertEqual(self._kategoride_harca(giyim, 1_900 * TL, OGLE).karar, "ONAY")  # 10 katın altında
        self.assertEqual(self._kurallar(self._kategoride_harca(giyim, 6_000 * TL, OGLE + 3600)), {"OLAGANDISI_TUTAR"})

    def test_kisa_surede_cok_islem(self):
        for i in range(5):
            self.assertEqual(self._harca(10 * TL, zaman=OGLE + i * 60).karar, "ONAY")
        sonuc = self._harca(10 * TL, zaman=OGLE + 5 * 60)
        self.assertEqual(self._kurallar(sonuc), {"SIK_ISLEM"})
        # Pencere kayınca ilk işlemler sayılmaz.
        self.assertEqual(self._harca(10 * TL, zaman=OGLE + 15 * 60).karar, "ONAY")

    def test_reddedilen_denemeler_de_sik_islemde_sayilir(self):
        for i in range(5):
            self._havale(100_000 * TL, zaman=OGLE + i * 30)
        self.assertEqual(self._kurallar(self._harca(10 * TL, zaman=OGLE + 200)), {"SIK_ISLEM"})

    def test_gece_yuksek_tutar(self):
        gece = gun_baslangici(OGLE) + 2 * 3600  # 02:00 İstanbul
        # İki harcamanın toplamı kartın 10.000 TL'lik günlük limitine tam sığar.
        self.assertEqual(self._kurallar(self._harca(5_000 * TL, zaman=gece)), {"GECE_YUKSEK_TUTAR"})
        self.assertEqual(self._harca(5_000 * TL, zaman=gece + 4 * 3600).karar, "ONAY")  # 06:00

    def test_gece_kucuk_tutar_uyari_almaz(self):
        gece = gun_baslangici(OGLE) + 3 * 3600
        self.assertEqual(self._harca(100 * TL, zaman=gece).karar, "ONAY")

    def test_ayni_aliciya_tekrarli_havale(self):
        self.assertEqual(self._havale(10 * TL).karar, "ONAY")
        self.assertEqual(self._havale(10 * TL, zaman=OGLE + 15 * 60).karar, "ONAY")
        self.assertEqual(self._kurallar(self._havale(10 * TL, zaman=OGLE + 30 * 60)), {"TEKRARLI_HAVALE"})
        self.assertEqual(self._havale(10 * TL, zaman=OGLE + 3 * 3600).karar, "ONAY")

    def test_ret_ve_uyari_birlikteyse_karar_ret(self):
        gece = gun_baslangici(OGLE) + 2 * 3600
        sonuc = self._havale(30_000 * TL, zaman=gece)
        self.assertEqual(sonuc.karar, "RET")
        self.assertEqual(self._kurallar(sonuc), {"YETERSIZ_BAKIYE", "GECE_YUKSEK_TUTAR"})

    def test_maas_gibi_gelen_paralar_uyari_kurallarina_takilmaz(self):
        gece = gun_baslangici(OGLE) + 2 * 3600
        sonuc = self.motor.isle(IslemIstegi(gece, "MAAS", "SIMULASYON", self.banka, self.ali_vadesiz, 90_000 * TL, "Maaş"))
        self.assertEqual(sonuc.karar, "ONAY")


class GecersizIstekTestleri(MotorTemeli):
    def _hicbir_sey_yazilmadi(self, istek):
        once = self._sayi("SELECT COUNT(*) FROM islemler")
        with self.assertRaises(GecersizIstek):
            self.motor.isle(istek)
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM islemler"), once)

    def _istek(self, **degisen):
        alanlar = dict(zaman=OGLE, tur="HAVALE", kaynak="ZIYARETCI", gonderen_hesap_id=self.ali_vadesiz,
                       alan_hesap_id=self.ayse_vadesiz, tutar_kurus=100, aciklama="Deneme", musteri_id=self.ali)
        alanlar.update(degisen)
        return IslemIstegi(**alanlar)

    def test_gecersiz_istekler_kaydedilmez(self):
        diger_kart = self._kart(self.ayse, self.ayse_vadesiz)
        for degisen in (
            dict(tutar_kurus=0),
            dict(tutar_kurus=-5),
            dict(tutar_kurus=1.5),
            dict(aciklama="  "),
            dict(tur="KUMAR"),
            dict(kaynak="BILINMEYEN"),
            dict(alan_hesap_id=self.ali_vadesiz),
            dict(alan_hesap_id=999),
            dict(gonderen_hesap_id=self.ayse_vadesiz),
            dict(tur="KART_HARCAMA"),
            dict(tur="KART_HARCAMA", kart_id=diger_kart),
            dict(kart_id=self.ali_kart),
        ):
            with self.subTest(degisen=degisen):
                self._hicbir_sey_yazilmadi(self._istek(**degisen))


class TutarlilikTestleri(MotorTemeli):
    def test_rastgele_cok_sayida_islemden_sonra_defter_tutarli(self):
        rastgele = random.Random(42)
        musteriler = [(self.ali, self.ali_vadesiz), (self.ayse, self.ayse_vadesiz)]
        for i in range(3):
            m = self._musteri(f"Kişi{i}")
            h = self._hesap("VADESIZ", musteri_id=m, alt_sinir=0)
            self._yatir(h, rastgele.randrange(0, 10_000) * TL)
            musteriler.append((m, h))
        kararlar = set()
        for adim in range(1_500):
            (musteri, gonderen), (_, alan) = rastgele.sample(musteriler, 2)
            sonuc = self.motor.isle(IslemIstegi(
                OGLE + adim * 97, "HAVALE", "SIMULASYON", gonderen, alan, rastgele.randrange(1, 5_000) * TL, "Rastgele",
                musteri_id=musteri))
            kararlar.add(sonuc.karar)
        self.assertEqual(kararlar, {"ONAY", "UYARI", "RET"})
        for _, hesap in musteriler:
            self.assertGreaterEqual(self._bakiye(hesap), 0)

    def test_denetim_bozulmayi_yakalar(self):
        self.db.execute("UPDATE hesaplar SET bakiye_kurus = bakiye_kurus + 1 WHERE id = ?", (self.ali_vadesiz,))
        sorunlar = tutarlilik_denetimi(self.db)
        self.assertEqual(len(sorunlar), 2)  # hesap bakiyesi ve genel toplam
        self.db.execute("UPDATE hesaplar SET bakiye_kurus = bakiye_kurus - 1 WHERE id = ?", (self.ali_vadesiz,))

    def test_kisitlara_takilan_islem_tamamen_geri_alinir(self):
        # Kurallar atlatılsa bile şemadaki CHECK kısıtı bakiyenin eksiye düşmesini engeller.
        self.motor._ret_kurallari = lambda *a: []
        once = self._sayi("SELECT COUNT(*) FROM islemler")
        with self.assertRaises(sqlite3.IntegrityError):
            self._havale(30_000 * TL)
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM islemler"), once)
        self.assertEqual(self._bakiye(self.ali_vadesiz), 20_000 * TL)


class ParaBicimiTestleri(unittest.TestCase):
    def test_kurus_bicimle(self):
        self.assertEqual(kurus_bicimle(150000), "1.500,00 TL")
        self.assertEqual(kurus_bicimle(5), "0,05 TL")
        self.assertEqual(kurus_bicimle(-2550), "-25,50 TL")
        self.assertEqual(kurus_bicimle(123456789), "1.234.567,89 TL")


if __name__ == "__main__":
    unittest.main()
