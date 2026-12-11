# Banka panelinin okuma uçları ve canlı işlem akışı.
import asyncio
import json
import sqlite3
from typing import Iterator

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StrictInt

import aml  # kara para senaryoları ve para akış ağı.
import koruma
import kural_laboratuvari
import sorgular
from veritabani import ISLEM_TURLERI, KARARLAR, IS_YERI_KATEGORILERI

router = APIRouter(prefix="/api")
# Canlı akışa yeni bağlanan istemciye gönderilen son işlem sayısı.
AKIS_ILK_ISLEM = 15
# Kural laboratuvarı denemesi birkaç saniye işlemci harcayabilir; adres başına dakikada sınırlıdır.
lab_siniri = koruma.HizSiniri(sinir=12, pencere=60)


def simulasyon(request: Request):
    sim = getattr(request.app.state, "simulasyon", None)
    if sim is None:
        raise HTTPException(503, "Simülasyon verisi hazır değil")
    return sim


def okuma_db(request: Request, sim=Depends(simulasyon)) -> Iterator[sqlite3.Connection]:
    """Her istek kendi okuma bağlantısını açar; simülasyonun yazma bağlantısıyla çakışmaz."""
    db = sorgular.okuma_baglantisi(request.app.state.veritabani_yolu)
    try:
        yield db
    finally:
        db.close()


def _secim(deger: str | None, secenekler: tuple[str, ...], ad: str) -> str | None:
    if deger is not None and deger not in secenekler:
        raise HTTPException(422, f"Geçersiz {ad}: {deger}")
    return deger


@router.get("/durum")
def get_durum(sim=Depends(simulasyon)):
    return {"hazir": sim.hazir, "ziyaretci_acik": sim.ziyaretci_acik, "simulasyon_zamani": sim.imlec, "baslangic": sim.ayar.baslangic,
            "gecmis_baslangici": sim.ayar.gecmis_baslangici}


@router.get("/panel/ozet")
def get_panel_ozeti(db=Depends(okuma_db)):
    return sorgular.panel_ozeti(db)


@router.get("/panel/islemler")
def get_panel_islemleri(
    db=Depends(okuma_db),
    karar: str | None = None,
    tur: str | None = None,
    musteri_id: int | None = None,
    sadece_uyarili: bool = False,
    once: int | None = None,
    adet: int = Query(50, ge=1, le=100),
):
    return sorgular.islemler(db, karar=_secim(karar, KARARLAR, "karar"), tur=_secim(tur, ISLEM_TURLERI, "işlem türü"),
                             musteri_id=musteri_id, sadece_uyarili=sadece_uyarili, once=once, adet=adet)


@router.get("/panel/musteriler")
def get_musteriler(db=Depends(okuma_db), ara: str = Query("", max_length=60), adet: int = Query(50, ge=1, le=100)):
    return sorgular.musteri_ara(db, ara, adet)


@router.get("/panel/musteriler/{musteri_id}")
def get_musteri(musteri_id: int, db=Depends(okuma_db)):
    detay = sorgular.musteri_detayi(db, musteri_id)
    if detay is None:
        raise HTTPException(404, "Müşteri bulunamadı")
    detay["son_islemler"] = sorgular.islemler(db, musteri_id=musteri_id, adet=25)
    # Panelde müşterinin kredi notu ve bileşenleri de gösterilir.
    import kredi
    detay["kredi_notu"] = kredi.kredi_notu(db, musteri_id, sorgular.simulasyon_zamani(db))
    return detay


@router.get("/is-yerleri")
def get_is_yerleri(db=Depends(okuma_db), kategori: str | None = None):
    return sorgular.is_yerleri(db, _secim(kategori, IS_YERI_KATEGORILERI, "kategori"))


def akis_mesajlari(db: sqlite3.Connection, son_id: int) -> tuple[list[str], int]:
    """Son gönderilen işlemden sonraki yeni işlemleri Server-Sent Events biçiminde hazırlar."""
    mesajlar = []
    for islem in sorgular.islemler(db, sonra=son_id, adet=100):
        mesajlar.append(f"id: {islem['id']}\nevent: islem\ndata: {json.dumps(islem, ensure_ascii=False)}\n\n")
        son_id = islem["id"]
    return mesajlar, son_id


@router.get("/akis")
async def get_akis(request: Request, sim=Depends(simulasyon), son: int | None = None):
    """Canlı işlem akışı. Bağlantı açık kaldıkça her saniye yeni işlemleri gönderir.
    Bağlantı koparsa tarayıcı son aldığı kimliği Last-Event-ID başlığıyla bildirir ve akış kaldığı yerden sürer."""
    yol = request.app.state.veritabani_yolu
    son_kimlik = request.headers.get("last-event-id")
    if son_kimlik and son_kimlik.isdigit():
        son = int(son_kimlik)

    async def uret():
        db = sorgular.okuma_baglantisi(yol)
        try:
            # Başlangıç noktası verilmezse akış son birkaç işlemle başlar, ekran boş açılmaz.
            son_id = son if son is not None else max(
                db.execute("SELECT COALESCE(MAX(id), 0) FROM islemler").fetchone()[0] - AKIS_ILK_ISLEM, 0)
            yield "retry: 3000\n\n"
            sessiz = 0
            while not await request.is_disconnected():
                mesajlar, son_id = akis_mesajlari(db, son_id)
                for mesaj in mesajlar:
                    yield mesaj
                sessiz = 0 if mesajlar else sessiz + 1
                if sessiz >= 15:
                    # Ara sunucular boşta kalan bağlantıyı kapatmasın diye arada yorum satırı gönderilir.
                    yield ": canli\n\n"
                    sessiz = 0
                await asyncio.sleep(1)
        finally:
            db.close()

    return StreamingResponse(uret(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# Kural laboratuvarı. Eşikler değiştirilirse geçmiş işlemlerde kaç uyarı çıkacağı hesaplanır;
# bankanın çalışan kuralları değişmez.
class LabIstegi(BaseModel):
    gun: int = 3
    # Sıkı tam sayı: true/false gibi değerler sayıya çevrilip kabul edilmez.
    ayarlar: dict[str, StrictInt] = Field(default_factory=dict, max_length=len(kural_laboratuvari.ALANLAR))


# Müşteri profillerinin karşılaştırması.
@router.get("/panel/musteri-gruplari")
def get_musteri_gruplari(db=Depends(okuma_db)):
    return sorgular.musteri_gruplari(db)


# Kuralların son 30 günlük raporu.
@router.get("/panel/kural-raporu")
def get_kural_raporu(db=Depends(okuma_db)):
    return sorgular.kural_raporu(db)


@router.get("/panel/kural-laboratuvari")
def get_kural_laboratuvari(sim=Depends(simulasyon)):
    return kural_laboratuvari.ayar_tanimlari(sim.motor.ayarlar)


@router.post("/panel/kural-laboratuvari")
def post_kural_laboratuvari(istek: LabIstegi, request: Request, db=Depends(okuma_db), sim=Depends(simulasyon)):
    adres = koruma.istemci_adresi(request.headers, request.client.host if request.client else "")
    if not lab_siniri.izin_ver(adres):
        raise HTTPException(429, "Kısa sürede çok fazla deneme yapıldı, biraz sonra tekrar deneyin")
    try:
        return kural_laboratuvari.dene(db, sim.motor.ayarlar, istek.gun, istek.ayarlar)
    except kural_laboratuvari.GecersizAyar as hata:
        raise HTTPException(422, str(hata)) from hata


# Kara para örüntüleri (gerçek veri ya da örnek senaryo) ve bir hesabın para akış ağı.
# Analiz birkaç saniye sürebilir; kural laboratuvarıyla aynı adres sınırını kullanır.
@router.get("/panel/aml")
def get_aml(request: Request, db=Depends(okuma_db), gun: int = Query(7), ornek: bool = False):
    if not ornek:
        adres = koruma.istemci_adresi(request.headers, request.client.host if request.client else "")
        if not lab_siniri.izin_ver(adres):
            raise HTTPException(429, "Kısa sürede çok fazla deneme yapıldı, biraz sonra tekrar deneyin")
    try:
        return aml.analiz(db, sorgular.simulasyon_zamani(db), gun, ornek)
    except ValueError as hata:
        raise HTTPException(422, str(hata)) from hata


@router.get("/panel/aml/ag/{hesap_id}")
def get_aml_agi(hesap_id: int, db=Depends(okuma_db), gun: int = Query(7)):
    try:
        return aml.hesap_agi(db, sorgular.simulasyon_zamani(db), hesap_id, gun)
    except ValueError as hata:
        raise HTTPException(422, str(hata)) from hata
    except LookupError as hata:
        raise HTTPException(404, str(hata)) from hata
