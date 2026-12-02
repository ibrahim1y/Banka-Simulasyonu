# Sentetik veri üreticisinin testleri. Küçük bir dünya üzerinde çalışır.
import hashlib
import random
import unittest

from islem_motoru import tutarlilik_denetimi
from isimler import ERKEK_ADLARI, KADIN_ADLARI, SEHIRLER, SOYADLARI
from uretici import (
    DunyaAyarlari, Planlayici, beklenen_kart_harcamasi, gecmisi_uret, harcama_katsayisi, kart_numarasi_uret, luhn_gecerli_mi,
    musteri_ozellikleri,
)

# Kasıtlı uygunsuz işlemler sık üretilsin ki küçük dünyada da her karar türü görülsün.
KUCUK = DunyaAyarlari(musteri_sayisi=60, gecmis_gun=45, kasitli_carpan=40)


def _ozet(db) -> str:
    """Veritabanındaki bütün işlemlerin ve kayıtların parmak izi."""
    ozet = hashlib.sha256()
    for tablo in ("musteriler", "hesaplar", "kartlar", "islemler", "kayitlar", "uyarilar", "tanidiklar"):
        for satir in db.execute(f"SELECT * FROM {tablo} ORDER BY 1, 2"):
            ozet.update(repr(tuple(satir)).encode())
    return ozet.hexdigest()


class UreticiTestleri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = gecmisi_uret(KUCUK)

    @classmethod
    def tearDownClass(cls):
        cls.db.close()

    def _sayi(self, sorgu, *parametreler):
        return self.db.execute(sorgu, parametreler).fetchone()[0]

    def test_defter_tutarli(self):
        self.assertEqual(tutarlilik_denetimi(self.db), [])

    def test_ayni_tohum_ayni_dunyayi_uretir(self):
        ikinci = gecmisi_uret(KUCUK)
        self.assertEqual(_ozet(ikinci), _ozet(self.db))
        ikinci.close()

    def test_farkli_tohum_farkli_dunya_uretir(self):
        diger = gecmisi_uret(DunyaAyarlari(tohum=7, musteri_sayisi=10, gecmis_gun=3))
        ayni_boyutta = gecmisi_uret(DunyaAyarlari(musteri_sayisi=10, gecmis_gun=3))
        self.assertNotEqual(_ozet(diger), _ozet(ayni_boyutta))

    def test_musteri_sayisi_ve_hesaplar(self):
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM musteriler"), KUCUK.musteri_sayisi)
        # her müşterinin bir vadesiz hesabı ve en az bir banka kartı vardır
        self.assertEqual(self._sayi("SELECT COUNT(*) FROM hesaplar WHERE tur = 'VADESIZ'"), KUCUK.musteri_sayisi)
        self.assertEqual(self._sayi("SELECT COUNT(DISTINCT musteri_id) FROM kartlar WHERE tur = 'BANKA'"), KUCUK.musteri_sayisi)

    def test_kisiler_listelerden_uretilir(self):
        adlar = set(ERKEK_ADLARI) | set(KADIN_ADLARI)
        sehirler = {s for s, _ in SEHIRLER}
        for satir in self.db.execute("SELECT ad, soyad, sehir FROM musteriler"):
            self.assertIn(satir["ad"], adlar)
            self.assertIn(satir["soyad"], SOYADLARI)
            self.assertIn(satir["sehir"], sehirler)

    def test_hesap_numaralari_sim_bicimindedir(self):
        for (numara,) in self.db.execute("SELECT numara FROM hesaplar"):
            self.assertRegex(numara, r"^SIM-\d{4}-\d{6}$")

    def test_kart_numaralari_luhn_kontrolunden_gecmez(self):
        for (numara,) in self.db.execute("SELECT numara FROM kartlar"):
            self.assertFalse(luhn_gecerli_mi(numara), numara)

    def test_her_tur_islem_uretilir(self):
        turler = {s[0] for s in self.db.execute("SELECT DISTINCT tur FROM islemler")}
        self.assertTrue({"ACILIS", "MAAS", "KART_HARCAMA", "HAVALE", "FATURA", "KIRA", "KREDI_KARTI_ODEME"} <= turler, turler)

    def test_her_karar_ve_kural_gorulur(self):
        kararlar = {s[0] for s in self.db.execute("SELECT DISTINCT karar FROM islemler")}
        self.assertEqual(kararlar, {"ONAY", "UYARI", "RET"})
        kurallar = {s[0] for s in self.db.execute("SELECT DISTINCT kural FROM uyarilar")}
        for kural in ("YETERSIZ_BAKIYE", "OLAGANDISI_TUTAR", "GECE_YUKSEK_TUTAR", "SIK_ISLEM"):
            self.assertIn(kural, kurallar)

    def test_islemler_gecmis_araliginda(self):
        en_erken, en_gec = self.db.execute("SELECT MIN(zaman), MAX(zaman) FROM islemler").fetchone()
        self.assertGreaterEqual(en_erken, KUCUK.gecmis_baslangici)
        self.assertLess(en_gec, KUCUK.baslangic)

    def test_musteri_bakiyeleri_sinirlarin_icinde(self):
        self.assertEqual(self._sayi(
            "SELECT COUNT(*) FROM hesaplar WHERE alt_sinir_kurus IS NOT NULL AND bakiye_kurus < alt_sinir_kurus"), 0)

    def test_ret_orani_dusuk(self):
        toplam = self._sayi("SELECT COUNT(*) FROM islemler")
        ret = self._sayi("SELECT COUNT(*) FROM islemler WHERE karar = 'RET'")
        self.assertLess(ret / toplam, 0.05)

    def test_simulasyon_durumu_yazilir(self):
        durum = dict(self.db.execute("SELECT anahtar, deger FROM simulasyon_durumu").fetchall())
        self.assertEqual(int(durum["son_islenen_zaman"]), KUCUK.baslangic - 1)
        self.assertEqual(int(durum["tohum"]), KUCUK.tohum)


class PlanlamaTestleri(unittest.TestCase):
    def test_ayni_gun_iki_kez_planlaninca_ayni_sonuc(self):
        db = gecmisi_uret(DunyaAyarlari(musteri_sayisi=20, gecmis_gun=2))
        planlayici = Planlayici(db, DunyaAyarlari(musteri_sayisi=20, gecmis_gun=2))
        gun = DunyaAyarlari().baslangic
        self.assertEqual(planlayici.gunu_planla(gun), planlayici.gunu_planla(gun))
        olaylar = planlayici.gunu_planla(gun)
        self.assertTrue(olaylar)
        self.assertEqual(olaylar, sorted(olaylar, key=lambda o: o.anahtar))
        self.assertTrue(all(gun <= o.zaman < gun + 86400 for o in olaylar))
        db.close()

    def test_sonradan_acilan_musteri_o_gun_planlanmaz(self):
        ayar = DunyaAyarlari(musteri_sayisi=5, gecmis_gun=1)
        db = gecmisi_uret(ayar)
        gun = ayar.baslangic
        with db:
            db.execute("UPDATE musteriler SET olusturma = ? WHERE id = 1", (gun + 10,))
        olaylar = Planlayici(db, ayar).gunu_planla(gun)
        self.assertNotIn(1, {o.musteri_id for o in olaylar if o.tur not in ("HAVALE",)})
        db.close()


class HarcamaDengesiTestleri(unittest.TestCase):
    """Harcama gelire ve eldeki paraya göre değişmeli."""

    def test_geliri_yuksek_olan_daha_cok_harcar(self):
        az = harcama_katsayisi("BEYAZ_YAKA", 40_000_00, 5_000_00, 40_000_00, 1.0)
        cok = harcama_katsayisi("BEYAZ_YAKA", 110_000_00, 5_000_00, 110_000_00, 1.0)
        self.assertGreater(cok, az * 2)

    def test_parasi_azalan_kisar_birikimi_olan_acar(self):
        katsayi = lambda varlik: harcama_katsayisi("MAVI_YAKA", 30_000_00, 8_000_00, varlik, 1.0)
        self.assertLess(katsayi(-10_000_00), katsayi(30_000_00))
        self.assertLess(katsayi(30_000_00), katsayi(90_000_00))

    def test_dengedeyken_harcanabilir_paranin_cogu_harcanir(self):
        katsayi = harcama_katsayisi("MAVI_YAKA", 30_000_00, 8_000_00, 30_000_00, 1.0)
        self.assertAlmostEqual(katsayi * beklenen_kart_harcamasi("MAVI_YAKA"), 0.95 * 22_000_00, delta=100)

    def test_bakiyeler_dengeli(self):
        # Bir yıl sonunda profillerin medyan bakiyesi ne sıfıra yapışmalı ne de gelirin katlarca üstüne çıkmalı.
        ayar = DunyaAyarlari(musteri_sayisi=80, gecmis_gun=365)
        db = gecmisi_uret(ayar)
        self.addCleanup(db.close)
        oranlar = {}
        for s in db.execute("SELECT m.id, m.profil, h.bakiye_kurus FROM musteriler m JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"):
            oranlar.setdefault(s[1], []).append(s[2] / musteri_ozellikleri(ayar.tohum, s[0], s[1]).aylik_gelir_kurus)
        for profil, liste in oranlar.items():
            medyan = sorted(liste)[len(liste) // 2]
            self.assertTrue(0.1 < medyan < 4, (profil, medyan))

    def test_bir_musterinin_bakiyesi_baskalarinin_planini_degistirmez(self):
        ayar = DunyaAyarlari(musteri_sayisi=40, gecmis_gun=3)
        db = gecmisi_uret(ayar)
        self.addCleanup(db.close)
        planlayici = Planlayici(db, ayar)
        gunler = [ayar.baslangic + g * 86400 for g in range(3)]
        once = [planlayici.gunu_planla(g) for g in gunler]
        with db:
            db.execute("UPDATE hesaplar SET bakiye_kurus = bakiye_kurus + 50000000 WHERE musteri_id = 5 AND tur = 'VADESIZ'")
        sonra = [planlayici.gunu_planla(g) for g in gunler]
        ayikla = lambda planlar: [[o for o in p if o.sira // 1000 != 5] for p in planlar]
        self.assertEqual(ayikla(once), ayikla(sonra))
        self.assertNotEqual(once, sonra)


class NumaraTestleri(unittest.TestCase):
    def test_luhn(self):
        self.assertTrue(luhn_gecerli_mi("4539578763621486"))
        self.assertFalse(luhn_gecerli_mi("4539578763621487"))

    def test_uretilen_kart_numaralari(self):
        rng = random.Random(1)
        for _ in range(500):
            numara = kart_numarasi_uret(rng)
            self.assertEqual(len(numara), 16)
            self.assertTrue(numara.startswith("9"))
            self.assertFalse(luhn_gecerli_mi(numara))

    def test_ozellikler_tekrarlanabilir(self):
        self.assertEqual(musteri_ozellikleri(1, 5, "EMEKLI"), musteri_ozellikleri(1, 5, "EMEKLI"))
        oz = musteri_ozellikleri(1, 5, "EMEKLI")
        self.assertEqual(oz.gelir_turu, "EMEKLI")
        self.assertTrue(17 <= oz.gelir_gunu <= 26)


if __name__ == "__main__":
    unittest.main()
