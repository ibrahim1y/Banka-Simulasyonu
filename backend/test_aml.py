# Kara para örüntüleri ve para akış ağı.
import unittest

import aml

SIMDI = 1_800_000_000


class AmlTestleri(unittest.TestCase):
    def test_ornek_senaryoda_uc_oruntu_bulunur(self):
        sonuc = aml.analiz(None, SIMDI, 7, True)
        self.assertEqual(sonuc["sayilar"], {"PARCALAMA": 1, "KATIR": 1, "HIZLI_GECIS": 1})
        self.assertEqual(sonuc, aml.analiz(None, SIMDI, 7, True))  # her çağrıda aynı
        for b in sonuc["bulgular"]:
            self.assertTrue(b["ag"]["dugumler"] and b["ag"]["kenarlar"])
            self.assertTrue(any(d["vurgulu"] for d in b["ag"]["dugumler"]))

    def test_esikler(self):
        esik = aml.BILDIRIM_ESIGI_KURUS
        h = lambda i, z, k, t, tutar: {"id": i, "zaman": z, "kaynak": k, "hedef": t, "tutar": tutar}
        # İki havale yetmez; üçüncüsü 24 saati geçerse sayılmaz.
        iki = [h(1, 0, 1, 2, esik - 100), h(2, 3600, 1, 2, esik - 100), h(3, 25 * 3600, 1, 2, esik - 100)]
        self.assertEqual(aml._parcalama(iki), [])
        uc = [h(1, 0, 1, 2, esik - 100), h(2, 3600, 1, 2, esik - 100), h(3, 7200, 1, 2, esik - 100)]
        self.assertEqual(len(aml._parcalama(uc)), 1)
        # Katır: 4 göndericiden toplanıp aynısı çıkarsa bulunur, hesabın kendi parasıyla çok fazlası çıkarsa bulunmaz.
        giris = [h(i, i * 3600, 10 + i, 1, 10_000_00) for i in range(4)]
        self.assertEqual(len(aml._katir(giris + [h(9, 5 * 3600, 1, 50, 38_000_00)])), 1)
        self.assertEqual(aml._katir(giris + [h(9, 5 * 3600, 1, 50, 90_000_00)]), [])
        # Hızlı geçiş: küçük tutar sayılmaz.
        zincir = [h(1, 0, 1, 2, 50_000_00), h(2, 1800, 2, 3, 48_000_00)]
        self.assertEqual(len(aml._hizli_gecis(zincir)), 1)
        self.assertEqual(aml._hizli_gecis([h(1, 0, 1, 2, 500_00), h(2, 1800, 2, 3, 480_00)]), [])

    def test_gecersiz_gun(self):
        with self.assertRaises(ValueError):
            aml.analiz(None, SIMDI, 5, True)


if __name__ == "__main__":
    unittest.main()
