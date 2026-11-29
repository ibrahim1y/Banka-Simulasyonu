# Sunucu testleri. Derlenmiş arayüz yerine geçici klasördeki sahte dosyalar kullanılır (bkz. deneme_ortami).
import unittest

from fastapi.testclient import TestClient

import deneme_ortami  # noqa: F401  # main'den önce yüklenmeli
import koruma  # noqa: E402
import main  # noqa: E402


class SunucuTestleri(unittest.TestCase):
    def setUp(self):
        main.hiz_siniri = koruma.HizSiniri()
        self.istemci = TestClient(main.app)

    def test_saglik(self):
        yanit = self.istemci.get("/api/saglik")
        self.assertEqual(yanit.status_code, 200)
        self.assertEqual(yanit.json(), {"durum": "ok"})

    def test_ana_sayfa_ve_dosyalar_sunulur(self):
        self.assertIn("Banka Simülasyonu", self.istemci.get("/").text)
        self.assertEqual(self.istemci.get("/assets/uygulama.js").status_code, 200)

    def test_arayuz_adresi_yenilenince_index_doner(self):
        yanit = self.istemci.get("/panel")
        self.assertEqual(yanit.status_code, 200)
        self.assertIn("Banka Simülasyonu", yanit.text)

    def test_eksik_dosya_404_doner(self):
        self.assertEqual(self.istemci.get("/assets/olmayan.js").status_code, 404)

    def test_tanimsiz_api_adresi_404_doner(self):
        yanit = self.istemci.get("/api/olmayan")
        self.assertEqual(yanit.status_code, 404)
        self.assertEqual(yanit.headers["content-type"], "application/json")

    def test_hiz_siniri_asilinca_429(self):
        main.hiz_siniri = koruma.HizSiniri(sinir=2)
        kodlar = [self.istemci.get("/api/olmayan").status_code for _ in range(3)]
        self.assertEqual(kodlar, [404, 404, 429])

    def test_saglik_kontrolu_hiz_sinirina_takilmaz(self):
        main.hiz_siniri = koruma.HizSiniri(sinir=1)
        kodlar = [self.istemci.get("/api/saglik").status_code for _ in range(3)]
        self.assertEqual(kodlar, [200, 200, 200])

    def test_buyuk_govde_reddedilir(self):
        yanit = self.istemci.post("/api/olmayan", content=b"x" * (koruma.GOVDE_SINIRI + 1))
        self.assertEqual(yanit.status_code, 413)


if __name__ == "__main__":
    unittest.main()
