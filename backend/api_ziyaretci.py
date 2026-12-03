# Ziyaretçinin kendi sanal müşterisiyle kullandığı uçlar.
# Kimlik, tarayıcıda saklanan anahtarla X-Ziyaretci-Anahtar başlığında gönderilir.
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field

import koruma
import sorgular
from api_panel import okuma_db, simulasyon
from isimler import HAVALE_ACIKLAMALARI
from islem_motoru import GecersizIstek, IslemSonucu
from simulasyon import SimulasyonHazirDegil
from ziyaretci import KART_LIMIT_ALT_SINIRI_KURUS, KART_LIMIT_UST_SINIRLARI, ZiyaretciServisi, anahtar_ozeti

router = APIRouter(prefix="/api")

# Bir adresten saatte en fazla birkaç müşteri açılabilir.
musteri_acma_siniri = koruma.HizSiniri(sinir=3, pencere=3600)
EN_YUKSEK_TUTAR_KURUS = 10_000_000_00  # 10 milyon TL; daha büyüğü yazım hatasıdır


class HavaleIstegi(BaseModel):
    gonderen_hesap_id: int
    alici_hesap_no: str = Field(min_length=1, max_length=30)
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    aciklama: str = Field(max_length=40)


class KartHarcamaIstegi(BaseModel):
    kart_id: int
    is_yeri_id: int
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class KrediKartiOdemeIstegi(BaseModel):
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class AktarimIstegi(BaseModel):
    kimlik: str = Field(min_length=36, max_length=36)
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class KartDurumuIstegi(BaseModel):
    durum: Literal["AKTIF", "BLOKE"]


# Verilmeyen alan değişmez. Limitin alt ve üst sınırını servis denetler.
class KartAyariIstegi(BaseModel):
    internet_izni: bool | None = None
    gunluk_limit_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)


def ziyaretci_acik(sim=Depends(simulasyon)) -> None:
    """Yetişme sürerken veya olay günlüğü yokken ziyaretçi müşterileri veritabanında bulunmaz. Bu durumda anahtar
    "tanınmadı" (401) denmez, "şu an hizmet verilemiyor" (503) denir; arayüz 401'de anahtarı sildiği için bu ayrım önemlidir."""
    try:
        sim.ziyaretci_denetimi()
    except SimulasyonHazirDegil as hata:
        raise HTTPException(503, str(hata)) from hata


def servis(request: Request, _=Depends(ziyaretci_acik)) -> ZiyaretciServisi:
    return request.app.state.ziyaretci


def musteri(_=Depends(ziyaretci_acik), db=Depends(okuma_db), x_ziyaretci_anahtar: str | None = Header(default=None)) -> int:
    if not x_ziyaretci_anahtar:
        raise HTTPException(401, "Ziyaretçi anahtarı gerekli")
    satir = db.execute("SELECT id FROM musteriler WHERE ziyaretci_anahtar_ozeti = ?",
                       (anahtar_ozeti(x_ziyaretci_anahtar),)).fetchone()
    if satir is None:
        raise HTTPException(401, "Ziyaretçi anahtarı tanınmadı")
    return satir[0]


def _calistir(islev, *argumanlar):
    """Servis hatalarını anlamlı HTTP yanıtlarına çevirir."""
    try:
        return islev(*argumanlar)
    except GecersizIstek as hata:
        raise HTTPException(422, str(hata)) from hata
    except SimulasyonHazirDegil as hata:
        raise HTTPException(503, str(hata)) from hata


def _sonuc(sonuc: IslemSonucu) -> dict:
    return {"islem_id": sonuc.islem_id, "karar": sonuc.karar,
            "kural_sonuclari": [{"kural": k.kural, "seviye": k.seviye, "mesaj": k.mesaj} for k in sonuc.kural_sonuclari]}


@router.post("/ziyaretci", status_code=201)
def post_ziyaretci(request: Request, s: ZiyaretciServisi = Depends(servis)):
    adres = koruma.istemci_adresi(request.headers, request.client.host if request.client else "")
    if not musteri_acma_siniri.izin_ver(adres):
        raise HTTPException(429, "Bu adresten kısa sürede çok fazla müşteri açıldı, daha sonra tekrar deneyin")
    anahtar, musteri_id = _calistir(s.musteri_ac)
    return {"anahtar": anahtar, "musteri_id": musteri_id}


@router.get("/ben")
def get_ben(db=Depends(okuma_db), m: int = Depends(musteri)):
    detay = sorgular.musteri_detayi(db, m)
    detay["okunmamis_bildirim"] = db.execute(
        "SELECT COUNT(*) FROM bildirimler WHERE musteri_id = ? AND okundu = 0", (m,)).fetchone()[0]
    detay["havale_aciklamalari"] = list(HAVALE_ACIKLAMALARI)
    # Arayüz kart limiti alanını bu aralıkla sınırlar.
    detay["kart_limit_araligi"] = {"en_az_kurus": KART_LIMIT_ALT_SINIRI_KURUS, "en_cok_kurus": KART_LIMIT_UST_SINIRLARI}
    return detay


# Aylık gelir-gider ve kategorilere göre harcamalar.
@router.get("/ben/harcama-analizi")
def get_harcama_analizi(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.harcama_analizi(db, m)


@router.get("/ben/hareketler")
def get_hareketler(db=Depends(okuma_db), m: int = Depends(musteri), hesap_id: int | None = None, once: int | None = None,
                   adet: int = Query(30, ge=1, le=100)):
    return sorgular.islemler(db, musteri_id=m, hesap_id=hesap_id, once=once, adet=adet)


@router.get("/ben/bildirimler")
def get_bildirimler(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.bildirimler(db, m)


@router.post("/ben/bildirimler/okundu", status_code=204)
def post_bildirimler_okundu(m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.bildirimler_okundu, m)


@router.post("/ben/havale")
def post_havale(istek: HavaleIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.havale, m, istek.gonderen_hesap_id, istek.alici_hesap_no, istek.tutar_kurus, istek.aciklama))


@router.post("/ben/kart-harcama")
def post_kart_harcamasi(istek: KartHarcamaIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.kart_harcamasi, m, istek.kart_id, istek.is_yeri_id, istek.tutar_kurus))


@router.post("/ben/kredi-karti-odeme")
def post_kredi_karti_odemesi(istek: KrediKartiOdemeIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.kredi_karti_odemesi, m, istek.tutar_kurus))


# Yatırım platformuyla aktarımlar. Aynı kimlikle tekrar gelen istek parayı ikinci kez hareket ettirmez.
def _aktarim_sonucu(sonuc) -> dict:
    return {**_sonuc(sonuc), "durum": sonuc.durum}


@router.get("/ben/yatirim")
def get_yatirim(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.yatirim_aktarimlari(db, m)


@router.post("/ben/yatirim/gonder")
def post_yatirim_gonder(istek: AktarimIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _aktarim_sonucu(_calistir(s.yatirim_gonder, m, istek.kimlik, istek.tutar_kurus))


@router.post("/ben/yatirim/cek")
def post_yatirim_cek(istek: AktarimIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _aktarim_sonucu(_calistir(s.yatirim_cek, m, istek.kimlik, istek.tutar_kurus))


@router.post("/ben/yatirim/{kimlik}/tamamla")
def post_yatirim_tamamla(kimlik: str, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _aktarim_sonucu(_calistir(s.yatirim_tamamla, m, kimlik))


@router.post("/ben/yatirim/{kimlik}/vazgec")
def post_yatirim_vazgec(kimlik: str, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _aktarim_sonucu(_calistir(s.yatirim_vazgec, m, kimlik))


@router.post("/ben/kartlar/{kart_id}/durum", status_code=204)
def post_kart_durumu(kart_id: int, istek: KartDurumuIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.kart_durumu, m, kart_id, istek.durum)


# Kartın internet alışverişi izni ve günlük limiti.
@router.post("/ben/kartlar/{kart_id}/ayar", status_code=204)
def post_kart_ayari(kart_id: int, istek: KartAyariIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.kart_ayari, m, kart_id, istek.internet_izni, istek.gunluk_limit_kurus)
