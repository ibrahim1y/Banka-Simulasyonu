# Kurgusal kurların testleri. Kurlar zamana bağlı ve her çalıştırmada aynıdır; yeniden oynatmada
# aynı işlem aynı kurla gerçekleşir.
import threading
import unittest

import doviz

ZAMAN = int(doviz.BASLANGIC.timestamp()) + 400 * 86400


class DovizTestleri(unittest.TestCase):
    def test_kurlar_belirlenimci_ve_makul(self):
        for birim in doviz.BIRIMLER:
            alis, satis = doviz.kurlar(birim, ZAMAN)
            self.assertLess(alis, satis)
            doviz._onbellek.clear()
            self.assertEqual(doviz.kurlar(birim, ZAMAN), (alis, satis))
        self.assertGreater(doviz.orta_kur("EUR", ZAMAN), doviz.orta_kur("USD", ZAMAN))
        self.assertGreater(doviz.orta_kur("XAU", ZAMAN), doviz.orta_kur("EUR", ZAMAN))

    def test_eszamanli_uzatma_seriyi_kaydirmaz(self):
        doviz._onbellek.clear()
        beklenen = doviz.orta_kur("USD", ZAMAN)
        doviz._onbellek.clear()
        sonuclar = []
        is_parcaciklari = [threading.Thread(target=lambda: sonuclar.append(doviz.orta_kur("USD", ZAMAN))) for _ in range(8)]
        for t in is_parcaciklari:
            t.start()
        for t in is_parcaciklari:
            t.join()
        self.assertEqual(set(sonuclar), {beklenen})

    def test_kur_tablosu(self):
        tablo = doviz.kur_tablosu(ZAMAN)
        self.assertEqual([k["birim"] for k in tablo], ["USD", "EUR", "XAU"])
        self.assertTrue(all(len(k["gecmis"]) == 30 for k in tablo))


if __name__ == "__main__":
    unittest.main()
