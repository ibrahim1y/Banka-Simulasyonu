# Ziyaretçinin kendi sanal müşterisiyle kullandığı uçlar.
# Kimlik, tarayıcıda saklanan anahtarla X-Ziyaretci-Anahtar başlığında gönderilir.
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
# Dövizli fatura isteği doğrulaması için model_validator eklendi.
from pydantic import BaseModel, Field, model_validator

import doviz
import ekstre
import kart_limiti  # Kredi kartı limit talepleri.
import kredi  # Kredi notu, başvuru ve kredi özeti.
import koruma
import serbest  # Serbest çalışan programı.
import sorgular
from api_panel import okuma_db, simulasyon
from isimler import HAVALE_ACIKLAMALARI
from islem_motoru import GecersizIstek, IslemSonucu
from simulasyon import SimulasyonHazirDegil
from ziyaretci import (KART_LIMIT_ALT_SINIRI_KURUS, ONAY_SURESI_SN, VADELI_EN_AZ_KURUS,
                       VADELI_SECENEKLERI, BekleyenSonuc, ZiyaretciServisi, anahtar_ozeti, vadeli_stopaji,
                       kart_limit_ust_sinirlari)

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
    # 1 peşin demektir; diğer seçenekleri servis denetler.
    taksit: int = Field(default=1, ge=1, le=12)


class KrediKartiOdemeIstegi(BaseModel):
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class AktarimIstegi(BaseModel):
    kimlik: str = Field(min_length=36, max_length=36)
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    # Platformun düzenli yatırım için istediği para otomatik izinle gönderilir.
    otomatik: bool = False
    # Tampon fazlası Gelir Havuzu'ndan gönderilir.
    havuz: bool = False


# Yatırım platformunda tetiklenen fiyat alarmı.
class FiyatAlarmiIstegi(BaseModel):
    sembol: str = Field(pattern=r"^[A-Z0-9.]{1,12}$")
    hedef_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    fiyat_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    yon: Literal["UST", "ALT"]


# aylik_limit_kurus boşsa izin kaldırılır.
class OtomatikIzinIstegi(BaseModel):
    aylik_limit_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)


# miktar birimin yüzde biri cinsindendir (gram altında 0,01 gram).
class DovizIstegi(BaseModel):
    birim: Literal["USD", "EUR", "XAU"]
    miktar: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class KartDurumuIstegi(BaseModel):
    durum: Literal["AKTIF", "BLOKE"]


# Verilmeyen alan değişmez. Limitin alt ve üst sınırını servis denetler.
class KartAyariIstegi(BaseModel):
    internet_izni: bool | None = None
    gunluk_limit_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)


# Vadesiz hesaba takma ad tanımlama, değiştirme veya kaldırma (None) isteği.
class TakmaAdIstegi(BaseModel):
    ad: str | None = Field(default=None, max_length=100)


# Kumbara ayarı; hedef_kurus boşsa hedef kaldırılır.
class KumbaraAyariIstegi(BaseModel):
    para_ustu: bool
    hedef_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class KumbaraAktarimIstegi(BaseModel):
    yon: Literal["YATIR", "CEK"]
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)



# Serbest çalışan programı istekleri. Sınırların ayrıntısı serbest.py'de denetlenir.
class SerbestAyarIstegi(BaseModel):
    tur: Literal["ICERIK_URETICISI", "SERBEST_MESLEK", "HIZMET_IHRACATI"]
    vergi_orani_onbinde: int = Field(ge=0, le=10_000)
    maas_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    maas_gunu: int = Field(ge=1, le=28)
    beklenen_gelir_kurus: int = Field(ge=0, le=EN_YUKSEK_TUTAR_KURUS)


class SerbestTahsilatIstegi(BaseModel):
    kaynak_adi: str = Field(min_length=1, max_length=60)
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class SerbestAktarimIstegi(BaseModel):
    yon: Literal["HAVUZA", "HAVUZDAN", "VERGIDEN"]
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


# Kesilen fatura; vade_gun gün sonra ödenmesi beklenir.
# Tutar TL ise tutar_kurus, döviz ise doviz_tutar_sent (birimin 1/100'ü) gönderilir.
class SerbestFaturaIstegi(BaseModel):
    karsi_taraf: str = Field(min_length=1, max_length=60)
    tutar_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    vade_gun: int = Field(ge=1, le=365)
    birim: Literal["TRY", "USD", "EUR"] = "TRY"
    doviz_tutar_sent: int | None = Field(default=None, gt=0, le=10_000_000_00)

    @model_validator(mode="after")
    def _tutar_denetimi(self):
        if self.birim == "TRY":
            if self.tutar_kurus is None:
                raise ValueError("TL fatura için tutar_kurus gerekli")
        else:
            if self.doviz_tutar_sent is None:
                raise ValueError("Döviz fatura için doviz_tutar_sent gerekli")
        return self

# Bir veya birden çok hesaptan para isteme; kendisi_dahil ise toplam isteyenle birlikte bölünür.
class ParaIstegi(BaseModel):
    hesap_nolar: list[str] = Field(min_length=1, max_length=10)
    toplam_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    aciklama: str = Field(max_length=40)
    kendisi_dahil: bool = False


class IstekYanitiIstegi(BaseModel):
    ode: bool


# HAVALE talimatı alıcı, tutar ve açıklama ister; FATURA talimatı fatura kurumunu ister.
class TalimatIstegi(BaseModel):
    tur: Literal["HAVALE", "FATURA"]
    gun: int = Field(ge=1, le=28)
    alici_hesap_no: str | None = Field(default=None, max_length=30)
    tutar_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    aciklama: str | None = Field(default=None, max_length=40)
    is_yeri_id: int | None = None


# Vadeli hesap açma isteği; vade, sunulan seçeneklerden biri olmalı.
class VadeliIstegi(BaseModel):
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    vade_gun: int


# Kategori bütçesi; limit_kurus boşsa bütçe kaldırılır.
class ButceIstegi(BaseModel):
    kategori: str = Field(max_length=20)
    limit_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)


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
    yanit = {"islem_id": sonuc.islem_id, "karar": sonuc.karar,
             "kural_sonuclari": [{"kural": k.kural, "seviye": k.seviye, "mesaj": k.mesaj} for k in sonuc.kural_sonuclari]}
    # Onaya bırakılan havalede bekleyen kaydın kimliği de döner.
    if isinstance(sonuc, BekleyenSonuc):
        yanit["bekleyen_id"] = sonuc.bekleyen_id
    return yanit


# Gövde verilmezse boş müşteri açılır; hazir_gecmis ile geçmişi hazır bir müşteri devralınır.
class ZiyaretciIstegi(BaseModel):
    hazir_gecmis: bool = False


@router.post("/ziyaretci", status_code=201)
def post_ziyaretci(request: Request, istek: ZiyaretciIstegi | None = None, s: ZiyaretciServisi = Depends(servis)):
    adres = koruma.istemci_adresi(request.headers, request.client.host if request.client else "")
    if not musteri_acma_siniri.izin_ver(adres):
        raise HTTPException(429, "Bu adresten kısa sürede çok fazla müşteri açıldı, daha sonra tekrar deneyin")
    anahtar, musteri_id = _calistir(s.musteri_ac, bool(istek and istek.hazir_gecmis))
    return {"anahtar": anahtar, "musteri_id": musteri_id}


@router.get("/ben")
def get_ben(db=Depends(okuma_db), m: int = Depends(musteri)):
    detay = sorgular.musteri_detayi(db, m)
    detay["okunmamis_bildirim"] = db.execute(
        "SELECT COUNT(*) FROM bildirimler WHERE musteri_id = ? AND okundu = 0", (m,)).fetchone()[0]
    detay["havale_aciklamalari"] = list(HAVALE_ACIKLAMALARI)
    # Arayüz kart limiti alanını bu aralıkla sınırlar.
    # Üst sınırlar müşterinin kart limitine göre verilir.
    detay["kart_limit_araligi"] = {"en_az_kurus": KART_LIMIT_ALT_SINIRI_KURUS, "en_cok_kurus": kart_limit_ust_sinirlari(db, m)}
    # Kumbara henüz açılmadıysa None döner.
    detay["kumbara"] = sorgular.kumbara(db, m)
    # Bütçeler, bu ayki harcamayla birlikte.
    detay["butceler"] = sorgular.butceler(db, m)
    # Onay bekleyen havale sayısı ve kalan sürenin hesaplanması için simülasyonun şimdiki anı.
    detay["simdi"] = sorgular.simulasyon_zamani(db)
    detay["bekleyen_islem_sayisi"] = db.execute(
        "SELECT COUNT(*) FROM bekleyen_islemler WHERE musteri_id = ? AND durum = 'BEKLIYOR' AND olusturma >= ?",
        (m, detay["simdi"] - ONAY_SURESI_SN)).fetchone()[0]
    return detay


# Aylık gelir-gider ve kategorilere göre harcamalar.
@router.get("/ben/harcama-analizi")
def get_harcama_analizi(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.harcama_analizi(db, m)


@router.get("/ben/hareketler")
def get_hareketler(db=Depends(okuma_db), m: int = Depends(musteri), hesap_id: int | None = None, once: int | None = None,
                   adet: int = Query(30, ge=1, le=100), kart_id: int | None = None):
    # kart_id verilirse yalnız o kartla yapılan harcamalar gelir; müşteri süzgeci başkasının kartını engeller.
    # Giderlere müşterinin etiketi eklenir.
    import etiket
    # Kart harcamalarına itiraz uygunluğu ve mevcut itiraz durumu eklenir.
    import itiraz
    hareketler = etiket.islemlere_ekle(db, m, sorgular.islemler(db, musteri_id=m, hesap_id=hesap_id, once=once, adet=adet, kart_id=kart_id))
    return itiraz.islemlere_ekle(db, m, hareketler, sorgular.simulasyon_zamani(db))


# Ortak hesap: açma, davet koduyla katılma, para koyma, çekme, havale, üye limiti ve üyelik.
class OrtakAcIstegi(BaseModel):
    ad: str = Field(min_length=1, max_length=60)


class OrtakKatilIstegi(BaseModel):
    davet_kodu: str = Field(min_length=1, max_length=20)


class OrtakTutarIstegi(BaseModel):
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


class OrtakHavaleIstegi(BaseModel):
    alici_hesap_no: str = Field(min_length=1, max_length=40)
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    aciklama: str = Field(max_length=40)


class OrtakLimitIstegi(BaseModel):
    musteri_id: int
    aylik_limit_kurus: int | None = Field(default=None, ge=0, le=100_000_000)


class OrtakUyeIstegi(BaseModel):
    musteri_id: int


@router.get("/ben/ortak-hesaplar")
def get_ortak_hesaplar(m: int = Depends(musteri), db=Depends(okuma_db)):
    import ortak_hesap
    return ortak_hesap.ozet(db, m, sorgular.simulasyon_zamani(db))


@router.post("/ben/ortak-hesaplar")
def post_ortak_hesap(istek: OrtakAcIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"hesap_id": _calistir(lambda: s.ortak_hesap(m, "AC", ad=istek.ad))}


@router.post("/ben/ortak-hesaplar/katil")
def post_ortak_katil(istek: OrtakKatilIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"hesap_id": _calistir(lambda: s.ortak_hesap(m, "KATIL", davet_kodu=istek.davet_kodu))}


@router.post("/ben/ortak-hesaplar/{hesap_id}/para-koy")
def post_ortak_koy(hesap_id: int, istek: OrtakTutarIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(lambda: s.ortak_hesap(m, "KOY", hesap_id=hesap_id, tutar_kurus=istek.tutar_kurus)))


@router.post("/ben/ortak-hesaplar/{hesap_id}/cek")
def post_ortak_cek(hesap_id: int, istek: OrtakTutarIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(lambda: s.ortak_hesap(m, "CEK", hesap_id=hesap_id, tutar_kurus=istek.tutar_kurus)))


@router.post("/ben/ortak-hesaplar/{hesap_id}/havale")
def post_ortak_havale(hesap_id: int, istek: OrtakHavaleIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(lambda: s.ortak_hesap(m, "HAVALE", hesap_id=hesap_id, alici_hesap_no=istek.alici_hesap_no,
                            tutar_kurus=istek.tutar_kurus, aciklama=istek.aciklama)))


@router.post("/ben/ortak-hesaplar/{hesap_id}/limit", status_code=204)
def post_ortak_limit(hesap_id: int, istek: OrtakLimitIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(lambda: s.ortak_hesap(m, "LIMIT", hesap_id=hesap_id, uye_id=istek.musteri_id, aylik_limit_kurus=istek.aylik_limit_kurus))


@router.post("/ben/ortak-hesaplar/{hesap_id}/uye-cikar", status_code=204)
def post_ortak_cikar(hesap_id: int, istek: OrtakUyeIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(lambda: s.ortak_hesap(m, "CIKAR", hesap_id=hesap_id, uye_id=istek.musteri_id))


@router.post("/ben/ortak-hesaplar/{hesap_id}/ayril", status_code=204)
def post_ortak_ayril(hesap_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(lambda: s.ortak_hesap(m, "AYRIL", hesap_id=hesap_id))


@router.post("/ben/ortak-hesaplar/{hesap_id}/kapat", status_code=204)
def post_ortak_kapat(hesap_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(lambda: s.ortak_hesap(m, "KAPAT", hesap_id=hesap_id))


# Gider etiketleri: etiket başına bu ay ve geçen ayın gideri, kurallar.
class EtiketIstegi(BaseModel):
    etiket: str | None = Field(default=None, max_length=60)
    kural: bool = False


@router.get("/ben/etiketler")
def get_etiketler(m: int = Depends(musteri), db=Depends(okuma_db)):
    import etiket
    return etiket.ozet(db, m, sorgular.simulasyon_zamani(db))


@router.post("/ben/islemler/{islem_id}/etiket", status_code=204)
def post_islem_etiketi(islem_id: int, istek: EtiketIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.etiket, m, islem_id, istek.etiket, istek.kural)


@router.post("/ben/etiket-kurallari/{alan_hesap_id}/sil", status_code=204)
def delete_etiket_kurali(alan_hesap_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.etiket_kurali_sil, m, alan_hesap_id)
# Harcama itirazı açma, listeleme ve geri çekme uçları.
class ItirazIstegi(BaseModel):
    islem_id: int
    neden: Literal["TANIMIYORUM", "MUKERRER", "URUN_GELMEDI", "IADE_YAPILMADI", "TUTAR_FARKLI"]
    aciklama: str | None = Field(default=None, max_length=280)
    dogru_tutar_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    karti_kapat: bool = False


@router.get("/ben/itirazlar")
def get_itirazlar(db=Depends(okuma_db), m: int = Depends(musteri)):
    import itiraz
    return {
        "itirazlar": itiraz.liste(db, m),
        "nedenler": [{"kod": kod, "ad": itiraz.NEDEN_ADLARI[kod]} for kod in itiraz.ITIRAZ_NEDENLERI],
    }


@router.post("/ben/itirazlar", status_code=201)
def post_itiraz(istek: ItirazIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"itiraz_id": _calistir(
        s.itiraz_ac, m, istek.islem_id, istek.neden, istek.aciklama, istek.dogru_tutar_kurus, istek.karti_kapat,
    )}


@router.post("/ben/itirazlar/{itiraz_id}/iptal", status_code=204)
def post_itiraz_iptal(itiraz_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.itiraz_iptal, m, itiraz_id)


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
    return _sonuc(_calistir(s.kart_harcamasi, m, istek.kart_id, istek.is_yeri_id, istek.tutar_kurus, istek.taksit))
# Karekod ile ödeme istek modelleri ve uçları.
class KarekodCozIstegi(BaseModel):
    kod: str = Field(min_length=1, max_length=64)


class KarekodOlusturIstegi(BaseModel):
    is_yeri_id: int
    tutar_kurus: int = Field(default=0, ge=0, le=EN_YUKSEK_TUTAR_KURUS)


class KarekodOdemeIstegi(BaseModel):
    kod: str = Field(min_length=1, max_length=64)
    kart_id: int
    tutar_kurus: int | None = Field(default=None, gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    taksit: int = Field(default=1, ge=1, le=12)


@router.get("/ben/karekod/kasalar")
def get_karekod_kasalar(db=Depends(okuma_db), _m: int = Depends(musteri)):
    import karekod
    return {"kasalar": karekod.kasa_listesi(db)}


@router.post("/ben/karekod/olustur")
def post_karekod_olustur(istek: KarekodOlusturIstegi, db=Depends(okuma_db), _m: int = Depends(musteri)):
    import karekod
    return {"kod": _calistir(karekod.kasa_kodu_olustur, db, istek.is_yeri_id, istek.tutar_kurus)}


@router.post("/ben/karekod/coz")
def post_karekod_coz(istek: KarekodCozIstegi, db=Depends(okuma_db), _m: int = Depends(musteri)):
    import karekod
    return _calistir(karekod.kod_coz, db, istek.kod)


@router.post("/ben/karekod/ode")
def post_karekod_ode(istek: KarekodOdemeIstegi, db=Depends(okuma_db), m: int = Depends(musteri),
                     s: ZiyaretciServisi = Depends(servis)):
    import karekod
    cozum = _calistir(karekod.kod_coz, db, istek.kod)
    tutar = _calistir(karekod.odeme_tutari, cozum, istek.tutar_kurus)
    return _sonuc(_calistir(s.kart_harcamasi, m, istek.kart_id, cozum["is_yeri_id"], tutar, istek.taksit))


# Kredi kartı ekstreleri, bu dönemki harcamalar, taksitler ve faiz oranları.
@router.get("/ben/ekstre")
def get_ekstre(db=Depends(okuma_db), m: int = Depends(musteri)):
    ozet = ekstre.ekstre_ozeti(db, m, sorgular.simulasyon_zamani(db))
    if ozet is None:
        raise HTTPException(404, "Kredi kartı hesabı yok")
    return ozet


# Kredi notu, açık ve kapanmış krediler, başvurular ve başvuru seçenekleri.
@router.get("/ben/kredi")
def get_kredi(db=Depends(okuma_db), m: int = Depends(musteri)):
    return kredi.kredi_ozeti(db, m, sorgular.simulasyon_zamani(db))



# Serbest çalışan programının özeti: havuz, vergi kumbarası, tampon, maaş ve aylık gelir.
# Birleşik net varlık.
@router.get("/ben/net-varlik")
def get_net_varlik(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.net_varlik(db, m, sorgular.simulasyon_zamani(db))


@router.get("/ben/serbest")
def get_serbest(db=Depends(okuma_db), m: int = Depends(musteri)):
    return serbest.ozet(db, m, sorgular.simulasyon_zamani(db))


@router.post("/ben/serbest/ayar", status_code=204)
def post_serbest_ayar(istek: SerbestAyarIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_ayar, m, istek.tur, istek.vergi_orani_onbinde, istek.maas_kurus, istek.maas_gunu,
              istek.beklenen_gelir_kurus)


@router.post("/ben/serbest/tahsilat")
def post_serbest_tahsilat(istek: SerbestTahsilatIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.serbest_tahsilat, m, istek.kaynak_adi, istek.tutar_kurus))


@router.post("/ben/serbest/aktar")
def post_serbest_aktar(istek: SerbestAktarimIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.serbest_aktar, m, istek.yon, istek.tutar_kurus))


# Tampon fazlasını yatırıma aktarma ayarı.
# Gece kilidi.
class GeceKilidiIstegi(BaseModel):
    aktif: bool
    baslangic_saat: int = Field(ge=0, le=23)
    bitis_saat: int = Field(ge=0, le=23)
    esik_kurus: int = Field(ge=0, le=10_000_000)


@router.get("/ben/gece-kilidi")
def get_gece_kilidi(m: int = Depends(musteri), db=Depends(okuma_db)):
    import gece_kilidi
    return gece_kilidi.ozet(db, m, sorgular.simulasyon_zamani(db))


@router.post("/ben/gece-kilidi", status_code=204)
def post_gece_kilidi(istek: GeceKilidiIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.gece_kilidi, m, istek.aktif, istek.baslangic_saat, istek.bitis_saat, istek.esik_kurus)


# Kredili mevduat hesabı (ek hesap).
class KmhIstegi(BaseModel):
    limit_kurus: int = Field(ge=0, le=10_000_000)


@router.get("/ben/kmh")
def get_kmh(m: int = Depends(musteri), db=Depends(okuma_db)):
    import kmh
    return kmh.ozet(db, m, sorgular.simulasyon_zamani(db))


@router.post("/ben/kmh", status_code=204)
def post_kmh(istek: KmhIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.kmh_limit, m, istek.limit_kurus)


class SerbestYatirimAyarIstegi(BaseModel):
    aktif: bool
    oran_onbinde: int = Field(ge=1, le=10_000)


@router.post("/ben/serbest/yatirim-ayar", status_code=204)
def post_serbest_yatirim_ayar(istek: SerbestYatirimAyarIstegi, m: int = Depends(musteri),
                              s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_yatirim_ayar, m, istek.aktif, istek.oran_onbinde)


@router.post("/ben/serbest/ayril", status_code=204)
def post_serbest_ayril(m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_ayril, m)


# Fatura kaydı, iptali ve faturaya karşılık avans.
@router.post("/ben/serbest/faturalar", status_code=201)
def post_serbest_fatura(istek: SerbestFaturaIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"fatura_id": _calistir(s.serbest_fatura_ekle, m, istek.karsi_taraf, istek.tutar_kurus, istek.vade_gun,
                                   istek.birim, istek.doviz_tutar_sent)}


@router.post("/ben/serbest/faturalar/{fatura_id}/iptal", status_code=204)
def post_serbest_fatura_iptal(fatura_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_fatura_iptal, m, fatura_id)


@router.post("/ben/serbest/faturalar/{fatura_id}/avans")
def post_serbest_avans(fatura_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _calistir(s.serbest_avans, m, fatura_id)


# Serbest çalışan izin fonu ayarı, izin planlama ve iptal uçları.
class SerbestIzinAyarIstegi(BaseModel):
    aktif: bool
    hedef_hafta: int = Field(ge=1, le=6)


class SerbestIzinIstegi(BaseModel):
    baslangic_gun: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    hafta: int = Field(ge=1, le=6)


@router.post("/ben/serbest/izin-ayar", status_code=204)
def post_serbest_izin_ayar(istek: SerbestIzinAyarIstegi, m: int = Depends(musteri),
                           s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_izin_ayar, m, istek.aktif, istek.hedef_hafta)


@router.post("/ben/serbest/izinler", status_code=201)
def post_serbest_izin(istek: SerbestIzinIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _calistir(s.serbest_izin_planla, m, istek.baslangic_gun, istek.hafta)


@router.post("/ben/serbest/izinler/{izin_id}/iptal", status_code=204)
def post_serbest_izin_iptal(izin_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.serbest_izin_iptal, m, izin_id)

# Kredi kartı limiti, artış uygunluğu ve geçmiş talepler.
@router.get("/ben/kredi-karti/limit")
def get_kart_limiti(db=Depends(okuma_db), m: int = Depends(musteri)):
    try:
        return kart_limiti.limit_ozeti(db, m, sorgular.simulasyon_zamani(db))
    except GecersizIstek as hata:
        raise HTTPException(404, str(hata)) from hata


# Limit talebinin kaydetmeden önizlemesi.
@router.get("/ben/kredi-karti/limit/on-degerlendirme")
def get_kart_limiti_on_degerlendirme(yeni_limit_kurus: int = Query(gt=0, le=EN_YUKSEK_TUTAR_KURUS), db=Depends(okuma_db),
                                     m: int = Depends(musteri)):
    try:
        return kart_limiti.degerlendir(db, m, sorgular.simulasyon_zamani(db), yeni_limit_kurus)
    except GecersizIstek as hata:
        raise HTTPException(422, str(hata)) from hata


class KartLimitTalebi(BaseModel):
    yeni_limit_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)


@router.post("/ben/kredi-karti/limit/talep", status_code=201)
def post_kart_limit_talebi(istek: KartLimitTalebi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _calistir(s.kart_limit_talebi, m, istek.yeni_limit_kurus)


# Başvurmadan önce sonucun ve ödeme planının önizlemesi; hiçbir şey kaydedilmez.
@router.get("/ben/kredi/on-degerlendirme")
def get_kredi_on_degerlendirme(tutar_kurus: int = Query(gt=0, le=EN_YUKSEK_TUTAR_KURUS), vade_ay: int = Query(gt=0, le=120),
                               db=Depends(okuma_db), m: int = Depends(musteri)):
    try:
        return kredi.degerlendir(db, m, sorgular.simulasyon_zamani(db), tutar_kurus, vade_ay)
    except GecersizIstek as hata:
        raise HTTPException(422, str(hata)) from hata


class KrediBasvuruIstegi(BaseModel):
    tutar_kurus: int = Field(gt=0, le=EN_YUKSEK_TUTAR_KURUS)
    vade_ay: int = Field(gt=0, le=120)


@router.post("/ben/kredi/basvuru", status_code=201)
def post_kredi_basvuru(istek: KrediBasvuruIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _calistir(s.kredi_basvur, m, istek.tutar_kurus, istek.vade_ay)


@router.post("/ben/kredi/{kredi_id}/kapat")
def post_kredi_kapat(kredi_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _calistir(s.kredi_kapat, m, kredi_id)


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
    return _aktarim_sonucu(_calistir(s.yatirim_gonder, m, istek.kimlik, istek.tutar_kurus, istek.otomatik,
                                    istek.havuz))


# Otomatik yatırım izni ve bu ay kullanılan kısmı.
@router.get("/ben/yatirim/otomatik-izin")
def get_otomatik_izin(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.otomatik_izin(db, m)


@router.post("/ben/yatirim/otomatik-izin", status_code=204)
def post_otomatik_izin(istek: OtomatikIzinIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.otomatik_izin, m, istek.aylik_limit_kurus)


# Platformdaki fiyat alarmı müşterinin bildirimlerine yazılır.
@router.post("/ben/bildirimler/fiyat-alarmi", status_code=204)
def post_fiyat_alarmi(istek: FiyatAlarmiIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.fiyat_alarmi, m, istek.sembol, istek.hedef_kurus, istek.fiyat_kurus, istek.yon)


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


# Müşterinin kendi vadesiz hesabına takma ad tanımlar, değiştirir veya kaldırır.
@router.post("/ben/takma-ad", status_code=204)
def post_takma_ad(istek: TakmaAdIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.takma_ad, m, istek.ad)


# Havale öncesi takma adın kime ait olduğunu maskeli ad ve son 4 haneyle döner.
@router.get("/ben/takma-ad/{ad}")
def get_takma_ad(ad: str, db=Depends(okuma_db), _m: int = Depends(musteri)):
    bilgi = sorgular.takma_ad_sorgula(db, ad)
    if bilgi is None:
        raise HTTPException(404, "Bu takma ada sahip alıcı bulunamadı")
    return bilgi


# Kumbara ayarı ve kumbaraya ya da kumbaradan aktarım.
@router.post("/ben/kumbara/ayar", status_code=204)
def post_kumbara_ayari(istek: KumbaraAyariIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.kumbara_ayari, m, istek.para_ustu, istek.hedef_kurus)


@router.post("/ben/kumbara/aktar")
def post_kumbara_aktar(istek: KumbaraAktarimIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.kumbara_aktar, m, istek.yon, istek.tutar_kurus))


# Gelen ve giden para istekleri, yeni istek, yanıtlama ve geri alma.
@router.get("/ben/istekler")
def get_istekler(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.para_istekleri(db, m)


@router.post("/ben/istekler", status_code=201)
def post_istek(istek: ParaIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"istek_idleri": _calistir(s.para_iste, m, istek.hesap_nolar, istek.toplam_kurus, istek.aciklama,
                                      istek.kendisi_dahil)}


@router.post("/ben/istekler/{istek_id}/yanitla")
def post_istek_yanitla(istek_id: int, istek: IstekYanitiIstegi, m: int = Depends(musteri),
                       s: ZiyaretciServisi = Depends(servis)):
    sonuc = _calistir(s.istek_yanitla, m, istek_id, istek.ode)
    return None if sonuc is None else _sonuc(sonuc)


@router.post("/ben/istekler/{istek_id}/iptal", status_code=204)
def post_istek_iptal(istek_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.istek_iptal, m, istek_id)


# Düzenli ödeme talimatlarının listesi, yeni talimat ve talimatı kaldırma.
@router.get("/ben/talimatlar")
def get_talimatlar(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.talimatlar(db, m)


@router.post("/ben/talimatlar", status_code=201)
def post_talimat(istek: TalimatIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"talimat_id": _calistir(s.talimat_ekle, m, istek.tur, istek.gun, istek.alici_hesap_no, istek.tutar_kurus,
                                    istek.aciklama, istek.is_yeri_id)}


@router.post("/ben/talimatlar/{talimat_id}/sil", status_code=204)
def post_talimat_sil(talimat_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.talimat_sil, m, talimat_id)


# Vadeli hesap seçenekleri ve müşterinin vadeli hesapları; hesap açma ve vadesinden önce bozma.
@router.get("/ben/vadeli")
def get_vadeli(db=Depends(okuma_db), m: int = Depends(musteri)):
    return {"en_az_kurus": VADELI_EN_AZ_KURUS,
            "secenekler": [{"vade_gun": g, "yillik_faiz_onbinde": f, "stopaj_onbinde": vadeli_stopaji(g)}
                           for g, f in VADELI_SECENEKLERI.items()],
            "hesaplar": sorgular.vadeli_hesaplar(db, m)}


@router.post("/ben/vadeli", status_code=201)
def post_vadeli(istek: VadeliIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    hesap_id, sonuc = _calistir(s.vadeli_ac, m, istek.tutar_kurus, istek.vade_gun)
    return {"hesap_id": hesap_id, **_sonuc(sonuc)}


@router.post("/ben/vadeli/{hesap_id}/boz")
def post_vadeli_boz(hesap_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.vadeli_boz, m, hesap_id))


# Sanal kart açma ve silme.
@router.post("/ben/sanal-kart", status_code=201)
def post_sanal_kart(m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return {"kart_id": _calistir(s.sanal_kart_ac, m)}


@router.post("/ben/sanal-kart/{kart_id}/sil", status_code=204)
def post_sanal_kart_sil(kart_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.sanal_kart_sil, m, kart_id)


# Kategori bütçesi belirleme veya kaldırma.
@router.post("/ben/butce", status_code=204)
def post_butce(istek: ButceIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.butce_ayari, m, istek.kategori, istek.limit_kurus)


# Onay bekleyen havaleler; onaylama ve iptal.
@router.get("/ben/bekleyen-islemler")
def get_bekleyen_islemler(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.bekleyen_islemler(db, m, ONAY_SURESI_SN)


@router.post("/ben/bekleyen-islemler/{bekleyen_id}/onayla")
def post_bekleyen_onayla(bekleyen_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _sonuc(_calistir(s.bekleyen_onayla, m, bekleyen_id))


@router.post("/ben/bekleyen-islemler/{bekleyen_id}/iptal", status_code=204)
def post_bekleyen_iptal(bekleyen_id: int, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    _calistir(s.bekleyen_iptal, m, bekleyen_id)


# Tarayıcı bilgisinden yalnızca tarayıcının ve işletim sisteminin adı alınır; sürüm ve adres saklanmaz.
_TARAYICILAR = (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari"))
_SISTEMLER = (("Android", "Android"), ("iPhone", "iOS"), ("iPad", "iPadOS"), ("Windows", "Windows"),
              ("Mac OS X", "macOS"), ("Linux", "Linux"))


def cihaz_adi(tarayici_bilgisi: str) -> str:
    tarayici = next((ad for iz, ad in _TARAYICILAR if iz in tarayici_bilgisi), "Bilinmeyen tarayıcı")
    sistem = next((ad for iz, ad in _SISTEMLER if iz in tarayici_bilgisi), "bilinmeyen sistem")
    return f"{tarayici} · {sistem}"


@router.post("/ben/oturum", status_code=204)
def post_oturum(m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis),
                user_agent: str = Header(default="", max_length=1000)):
    _calistir(s.oturum, m, cihaz_adi(user_agent))


@router.get("/ben/oturumlar")
def get_oturumlar(db=Depends(okuma_db), m: int = Depends(musteri)):
    return sorgular.oturumlar(db, m)


# Döviz ve altın kurları, müşterinin varlıkları ve alış-satış.
@router.get("/ben/doviz")
def get_doviz(db=Depends(okuma_db), m: int = Depends(musteri)):
    return {"kurlar": doviz.kur_tablosu(sorgular.simulasyon_zamani(db)), **sorgular.doviz_ozeti(db, m)}


def _doviz_sonucu(yanit: dict) -> dict:
    return {**_sonuc(yanit["sonuc"]), "kur_kurus": yanit["kur_kurus"], "tl_kurus": yanit["tl_kurus"]}


@router.post("/ben/doviz/al")
def post_doviz_al(istek: DovizIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _doviz_sonucu(_calistir(s.doviz_al, m, istek.birim, istek.miktar))


@router.post("/ben/doviz/sat")
def post_doviz_sat(istek: DovizIstegi, m: int = Depends(musteri), s: ZiyaretciServisi = Depends(servis)):
    return _doviz_sonucu(_calistir(s.doviz_sat, m, istek.birim, istek.miktar))
