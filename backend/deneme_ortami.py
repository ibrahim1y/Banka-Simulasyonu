# Sunucu testlerinin ortak hazırlığı. main modülü yüklenirken arayüz klasörüne ve veritabanı yollarına baktığı için
# bu modül, main'den önce içe aktarılmalıdır. Derlenmiş arayüz yerine geçici klasördeki sahte dosyalar kullanılır.
import logging
import os
import tempfile
from pathlib import Path

_gecici = tempfile.TemporaryDirectory()
KLASOR = Path(_gecici.name)
ARAYUZ = KLASOR / "arayuz"
(ARAYUZ / "assets").mkdir(parents=True)
(ARAYUZ / "index.html").write_text("<!doctype html><title>Banka Simülasyonu</title>", encoding="utf-8")
(ARAYUZ / "assets" / "uygulama.js").write_text("console.log('ok')", encoding="utf-8")
os.environ["ARAYUZ_KLASORU"] = str(ARAYUZ)
# Testler gerçek geçmiş dosyasına dokunmasın.
os.environ["TEMEL_VERITABANI"] = str(KLASOR / "olmayan-temel.sqlite")
os.environ["CALISMA_VERITABANI"] = str(KLASOR / "calisma.sqlite")
os.environ["OLAY_GUNLUGU"] = str(KLASOR / "olaylar.sqlite")
os.environ.pop("DATABASE_URL", None)
# Test çıktısı sunucu günlükleriyle dolmasın.
logging.basicConfig(level=logging.WARNING)
