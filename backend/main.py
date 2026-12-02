# Banka Simülasyonu'nun sunucusu: API uçları, istek sınırları ve derlenmiş arayüzün sunulması.
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

import api_panel
import api_ziyaretci
import koruma
from olay_gunlugu import gunluk_ac, hata_ozeti
from simulasyon import Simulasyon, calisma_kopyasi_ac
from ziyaretci import ZiyaretciServisi

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s")
gunluk = logging.getLogger("banka")
logging.getLogger("httpx").setLevel(logging.WARNING)

BACKEND_KLASORU = Path(__file__).resolve().parent
# Derlemede üretilen temel veritabanı ve sunucunun üzerinde çalıştığı kopyası.
TEMEL_VERITABANI = Path(os.environ.get("TEMEL_VERITABANI", BACKEND_KLASORU / "banka.sqlite"))
CALISMA_VERITABANI = Path(os.environ.get("CALISMA_VERITABANI", BACKEND_KLASORU / "banka-calisma.sqlite"))
# DATABASE_URL tanımlı değilse ziyaretçi olayları bu yerel dosyada tutulur.
YEREL_OLAY_GUNLUGU = Path(os.environ.get("OLAY_GUNLUGU", BACKEND_KLASORU / "ziyaretci-olaylari.sqlite"))
# Açılıştaki yetişme varsayılan olarak bellekte yapılır (hızlı, ama veritabanı kadar ek bellek ister).
# Bellek sınırı dar bir sunucuda BELLEKTE_YETIS=0 verilirse yetişme doğrudan dosya üzerinde, daha yavaş ama az bellekle yapılır.
BELLEKTE_YETIS = os.environ.get("BELLEKTE_YETIS", "1") != "0"


@asynccontextmanager
async def omur(app: FastAPI):
    """Sunucu açılırken simülasyonu başlatır, kapanırken durdurur.
    Temel veritabanı yoksa (ör. geliştirmede henüz üretilmediyse) sunucu yalnızca arayüzü ve sağlık ucunu sunar."""
    simulasyon = None
    app.state.ziyaretci = None
    if TEMEL_VERITABANI.exists():
        db = calisma_kopyasi_ac(TEMEL_VERITABANI, CALISMA_VERITABANI)
        # Olay günlüğüne ulaşılamazsa site kapanmaz; panel çalışır, yalnızca ziyaretçi işlemleri durur.
        try:
            gunluk_deposu = gunluk_ac(YEREL_OLAY_GUNLUGU)
        except Exception as hata:  # noqa: BLE001 - nedeni ne olursa olsun panel açılmalı
            gunluk.error("Olay günlüğü açılamadı, ziyaretçi işlemleri kapalı: %s", hata_ozeti(hata))
            gunluk_deposu = None
        simulasyon = Simulasyon(db, gunluk_deposu)
        if gunluk_deposu is None:
            simulasyon.ziyaretcileri_kapat()
        # Ziyaretçi olay türleri, günlük yeniden oynatılmadan önce tanımlanmalı.
        app.state.ziyaretci = ZiyaretciServisi(simulasyon)
        # Açılıştaki yetişme bellekte yapılır, birkaç kat daha hızlıdır.
        simulasyon.baslat(bellekte=BELLEKTE_YETIS)
    else:
        gunluk.warning("%s bulunamadı; önce 'python uretici.py' ile geçmişi üretin", TEMEL_VERITABANI)
    app.state.simulasyon = simulasyon
    app.state.veritabani_yolu = CALISMA_VERITABANI
    yield
    if simulasyon is not None:
        simulasyon.durdur()


app = FastAPI(title="Banka Simülasyonu", lifespan=omur)

# Her API isteğinde gövde boyutu ve adres başına istek sayısı denetlenir. Sağlık kontrolü sayılmaz.
hiz_siniri = koruma.HizSiniri()


@app.middleware("http")
async def koruma_katmani(request: Request, call_next):
    yol = request.url.path
    if yol.startswith("/api/") and yol != "/api/saglik":
        if koruma.govde_cok_buyuk(request.headers):
            return JSONResponse(status_code=413, content={"detail": "İstek çok büyük"})
        adres = koruma.istemci_adresi(request.headers, request.client.host if request.client else "")
        if not hiz_siniri.izin_ver(adres):
            return JSONResponse(status_code=429, content={"detail": "Çok fazla istek, biraz sonra tekrar deneyin"})
    return await call_next(request)


# Barındırma servisi sunucunun ayakta olduğunu bu adresle kontrol eder.
@app.get("/api/saglik")
def get_saglik():
    return {"durum": "ok"}


# Banka paneli ve canlı akış uçları.
app.include_router(api_panel.router)
# Ziyaretçinin kendi müşterisiyle kullandığı uçlar.
app.include_router(api_ziyaretci.router)


# Tanımsız API adresleri arayüz sayfasına düşmesin, açık bir 404 dönsün.
# Adresler tanımlanma sırasıyla eşleştiği için bu uç bütün API uçlarından sonra gelmeli.
@app.api_route("/api/{yol:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_bulunamadi(yol: str):
    return JSONResponse(status_code=404, content={"detail": "Böyle bir API adresi yok"})


class TekSayfaDosyalari(StaticFiles):
    """Arayüz kendi yönlendiricisini kullandığı için /panel gibi adresler diskte dosya olarak yoktur.
    Bulunamayan sayfa adreslerinde index.html verilir, sayfa yenilenince de doğru ekran açılır.
    Uzantılı adresler (ör. eksik bir .js dosyası) yine 404 döner."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as hata:
            son_parca = path.rsplit("/", 1)[-1]
            if hata.status_code == 404 and "." not in son_parca:
                return await super().get_response("index.html", scope)
            raise


# Derlenmiş arayüz varsa site de buradan sunulur. Bu kısım en sonda kalmalı,
# yoksa kök adrese bağlanan dosyalar API adreslerinin önüne geçer.
ARAYUZ_KLASORU = Path(os.environ.get("ARAYUZ_KLASORU", Path(__file__).resolve().parent.parent / "frontend" / "dist"))
if ARAYUZ_KLASORU.is_dir():
    app.mount("/", TekSayfaDosyalari(directory=ARAYUZ_KLASORU, html=True), name="arayuz")
