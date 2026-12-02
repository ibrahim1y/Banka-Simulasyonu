# Uçtan uca testlerin sunucusu. Her seferinde temiz bir klasörde küçük bir dünya üretir; yereldeki gerçek
# veritabanına ve ziyaretçi günlüğüne dokunmaz.
import os
import shutil
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
VERI = Path(__file__).resolve().parent / ".veri"


def main() -> None:
    port = int(sys.argv[1])
    arayuz = KOK / "frontend" / "dist"
    if not (arayuz / "index.html").exists():
        sys.exit("Arayüz derlenmemiş: frontend klasöründe 'npm run build' çalıştırın")
    shutil.rmtree(VERI, ignore_errors=True)
    VERI.mkdir()
    os.environ["TEMEL_VERITABANI"] = str(VERI / "temel.sqlite")
    os.environ["CALISMA_VERITABANI"] = str(VERI / "calisma.sqlite")
    os.environ["OLAY_GUNLUGU"] = str(VERI / "olaylar.sqlite")
    os.environ["ARAYUZ_KLASORU"] = str(arayuz)
    os.environ.pop("DATABASE_URL", None)
    sys.path.insert(0, str(KOK / "backend"))

    import uvicorn

    from uretici import DunyaAyarlari, dosyaya_yaz, gecmisi_uret

    db = gecmisi_uret(DunyaAyarlari(musteri_sayisi=60, gecmis_gun=30, kasitli_carpan=10))
    dosyaya_yaz(db, VERI / "temel.sqlite")
    db.close()

    import main as sunucu

    uvicorn.run(sunucu.app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
