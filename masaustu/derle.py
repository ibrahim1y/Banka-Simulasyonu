# Masaüstü uygulamasını Windows için derler.
#
#   python masaustu/derle.py
#
# Sırasıyla: arayüzü derler, bankanın geçmişi yoksa üretir, uygulama simgesini çizer ve PyInstaller ile
# masaustu/dist/BankaSimulasyonu/BankaSimulasyonu.exe dosyasını oluşturur. Klasör tek parça halinde taşınabilir.
import os
import shutil
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
MASAUSTU = KOK / "masaustu"
BACKEND = KOK / "backend"
FRONTEND = KOK / "frontend"
CALISMA = MASAUSTU / "build"
CIKTI = MASAUSTU / "dist"
# Yatırım sayfasında gösterilen platformun adresi. Platform, masaüstü uygulamasının adresine izin vermiş olmalıdır.
YATIRIM_PLATFORMU = "https://bist-terminal-pif6.onrender.com"
AD = "BankaSimulasyonu"


def calistir(komut: list[str], klasor: Path) -> None:
    print("»", " ".join(komut), flush=True)
    subprocess.run(komut, cwd=klasor, check=True, shell=sys.platform == "win32")


def simge_ciz(yol: Path) -> None:
    """Arayüzdeki simgenin büyük boyutlu hali: yeşil zemin üzerinde sütunlu bina."""
    from PIL import Image, ImageDraw

    boyut = 256
    resim = Image.new("RGBA", (boyut, boyut), (0, 0, 0, 0))
    c = ImageDraw.Draw(resim)
    c.rounded_rectangle((0, 0, boyut - 1, boyut - 1), radius=56, fill=(15, 118, 110, 255))
    beyaz = (255, 255, 255, 255)
    c.polygon([(128, 44), (212, 92), (44, 92)], fill=beyaz)
    c.rectangle((52, 100, 204, 110), fill=beyaz)
    for x in (68, 112, 156):
        c.rectangle((x, 118, x + 32, 176), fill=beyaz)
    c.rectangle((44, 184, 212, 200), fill=beyaz)
    yol.parent.mkdir(parents=True, exist_ok=True)
    resim.save(yol, sizes=[(256, 256), (64, 64), (48, 48), (32, 32), (16, 16)])


def main() -> None:
    os.environ.setdefault("VITE_YATIRIM_PLATFORMU_ADRESI", YATIRIM_PLATFORMU)
    calistir(["npm", "run", "build"], FRONTEND)
    if not (BACKEND / "banka.sqlite").exists():
        calistir([sys.executable, "uretici.py"], BACKEND)
    simge = CALISMA / "simge.ico"
    simge_ciz(simge)
    shutil.rmtree(CIKTI / AD, ignore_errors=True)

    import PyInstaller.__main__

    ayrac = ";" if sys.platform == "win32" else ":"
    PyInstaller.__main__.run([
        str(MASAUSTU / "baslat.py"),
        "--name", AD,
        "--windowed",
        "--noconfirm",
        "--onedir",  # tek dosya yerine klasör: 180 MB'lık veritabanı her açılışta yeniden açılmasın diye
        "--icon", str(simge),
        "--paths", str(BACKEND),
        "--add-data", f"{BACKEND / 'banka.sqlite'}{ayrac}backend",
        "--add-data", f"{FRONTEND / 'dist'}{ayrac}frontend/dist",
        "--collect-submodules", "uvicorn",
        "--hidden-import", "main",
        # Masaüstünde ziyaretçi günlüğü yerel dosyadadır; Postgres sürücüsü pakete alınmaz.
        "--exclude-module", "psycopg",
        "--exclude-module", "psycopg_binary",
        "--distpath", str(CIKTI),
        "--workpath", str(CALISMA),
        "--specpath", str(CALISMA),
    ])
    print(f"\nHazır: {CIKTI / AD / (AD + '.exe')}")


if __name__ == "__main__":
    main()
