# Banka Simülasyonu'nun Windows masaüstü uygulaması.
#
# Sunucuyu (FastAPI) aynı süreç içinde arka planda başlatır ve arayüzü kendi penceresinde açar (WebView2).
# Terminal komutu gerekmez; pencere kapanınca sunucu da durur.
#
# Veriler kullanıcının uygulama klasöründe tutulur (%LOCALAPPDATA%\BankaSimulasyonu):
# - banka-calisma.sqlite: her açılışta temel veritabanından yeniden kurulan çalışma kopyası
# - ziyaretci-olaylari.sqlite: ziyaretçi işlemlerinin günlüğü (açılışta yeniden oynatılır)
# - pencere/: pencerenin tarayıcı verileri (sanal müşterinin anahtarı burada saklanır)
# - gunluk.txt: paketlenmiş uygulamada sunucu günlükleri
import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

UYGULAMA_ADI = "Banka Simülasyonu"
# Adres sabit olmalı; tarayıcı verileri (müşteri anahtarı) adrese göre saklandığı için port değişirse anahtar kaybolur.
PORT = 47615
ADRES = f"http://127.0.0.1:{PORT}"

PAKETLENMIS = getattr(sys, "frozen", False)
# Paketlenmiş uygulamada dosyalar PyInstaller'ın açtığı klasördedir, geliştirmede deponun kökündedir.
KOK = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
BACKEND = KOK / "backend"
ARAYUZ = KOK / "frontend" / "dist"
VERI = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "BankaSimulasyonu"


def ortami_hazirla() -> None:
    VERI.mkdir(parents=True, exist_ok=True)
    if PAKETLENMIS:
        # Konsolsuz uygulamada standart çıktı yoktur; günlükler dosyaya yazılır.
        gunluk = open(VERI / "gunluk.txt", "a", encoding="utf-8", buffering=1)  # noqa: SIM115 - uygulama boyunca açık kalır
        sys.stdout = sys.stderr = gunluk
    os.environ["TEMEL_VERITABANI"] = str(BACKEND / "banka.sqlite")
    os.environ["CALISMA_VERITABANI"] = str(VERI / "banka-calisma.sqlite")
    os.environ["OLAY_GUNLUGU"] = str(VERI / "ziyaretci-olaylari.sqlite")
    os.environ["ARAYUZ_KLASORU"] = str(ARAYUZ)
    # Masaüstünde ziyaretçi günlüğü her zaman yerel dosyadadır.
    os.environ.pop("DATABASE_URL", None)
    sys.path.insert(0, str(BACKEND))


def port_kullaniliyor_mu() -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def sunucuyu_bekle(sure: float = 30.0) -> bool:
    bitis = time.monotonic() + sure
    while time.monotonic() < bitis:
        try:
            with urllib.request.urlopen(f"{ADRES}/api/saglik", timeout=1) as yanit:
                if yanit.status == 200:
                    return True
        except OSError:
            time.sleep(0.2)
    return False


def mesaj_penceresi(webview, baslik: str, metin: str) -> None:
    html = f"""<!doctype html><meta charset="utf-8"><body style="font-family:Segoe UI,sans-serif;padding:32px;line-height:1.5">
<h2 style="color:#0f766e">{baslik}</h2><p>{metin}</p></body>"""
    webview.create_window(UYGULAMA_ADI, html=html, width=520, height=260)
    webview.start()


def main() -> None:
    ortami_hazirla()
    import webview

    if port_kullaniliyor_mu():
        mesaj_penceresi(webview, "Uygulama zaten açık",
                        f"Banka Simülasyonu başka bir pencerede çalışıyor ya da {PORT} portunu başka bir program kullanıyor.")
        return
    if not (BACKEND / "banka.sqlite").exists():
        mesaj_penceresi(webview, "Veri bulunamadı",
                        "Bankanın geçmişi henüz üretilmemiş. Önce backend klasöründe <code>python uretici.py</code> çalıştırın.")
        return

    import uvicorn

    import main as sunucu_modulu

    # log_config=None, uvicorn'un konsola bağlı günlük ayarını kurmasını engeller (paketli uygulamada konsol yoktur).
    sunucu = uvicorn.Server(uvicorn.Config(sunucu_modulu.app, host="127.0.0.1", port=PORT, log_config=None, log_level="warning"))
    is_parcacigi = threading.Thread(target=sunucu.run, name="sunucu", daemon=True)
    is_parcacigi.start()
    if not sunucuyu_bekle():
        mesaj_penceresi(webview, "Sunucu başlatılamadı", f"Ayrıntılar için günlük dosyasına bakın: {VERI / 'gunluk.txt'}")
        return

    webview.create_window(UYGULAMA_ADI, ADRES, width=1280, height=860, min_size=(900, 600), text_select=True,
                          background_color="#f8fafc")
    # private_mode=False ile pencerenin tarayıcı verileri kalıcıdır; sanal müşteri bir sonraki açılışta da durur.
    webview.start(private_mode=False, storage_path=str(VERI / "pencere"))

    sunucu.should_exit = True
    is_parcacigi.join(timeout=10)


if __name__ == "__main__":
    main()
