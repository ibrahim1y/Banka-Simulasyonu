# Sentetik veri üreticisi.
#
# Bütün banka tek bir tohum değerinden üretilir; aynı tohum her seferinde aynı müşterileri ve aynı işlemleri verir.
#
# Üretim iki parçadan oluşur:
# 1. dunyayi_kur: sistem hesapları, iş yerleri, müşteriler, hesaplar, kartlar, tanıdık ağı ve açılış bakiyeleri.
# 2. Her gün için gunu_planla + olayi_uygula:
#    - gunu_planla, bir günün olaylarını (maaş, fatura, kira, kart harcaması, havale...) zamanlarıyla birlikte çıkarır.
#      Sonuç yalnızca tohuma, güne ve o günün başındaki veritabanı durumuna bağlıdır.
#    - olayi_uygula, her olayı zamanı gelince işlem motorundan geçirir. Bakiye yetmiyorsa müşteri çoğu zaman
#      işlemi denemekten vazgeçer, bazen yine de dener ve işlem reddedilir.
#
# Aynı planlama ve uygulama canlı simülasyonda da kullanılır; geçmiş ve canlı akış aynı kurallarla üretilir.
import math
import random
import sqlite3
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path

import veritabani
from isimler import (
    ERKEK_ADLARI, FATURA_KURUMLARI, HAVALE_ACIKLAMALARI, ISVERENLER, IS_YERI_ONEKLERI, IS_YERI_SONEKLERI, KADIN_ADLARI,
    SEHIRLER, SOYADLARI,
)
from islem_motoru import GUN, SAAT, IslemIstegi, IslemMotoru, IslemSonucu
from para import ISTANBUL, istanbul_saati, kurus_bicimle

TL = 100

# Geçmişin bittiği ve canlı simülasyonun başladığı an. Sabittir; böylece yeniden kurulan her sunucu
# aynı geçmişten başlar ve ziyaretçi işlemleri aynı sırayla yeniden oynatılabilir.
VARSAYILAN_BASLANGIC = int(datetime(2026, 11, 1, tzinfo=ISTANBUL).timestamp())


@dataclass(frozen=True)
class DunyaAyarlari:
    tohum: int = 2026
    musteri_sayisi: int = 1000
    gecmis_gun: int = 365
    baslangic: int = VARSAYILAN_BASLANGIC
    # Kasıtlı uygunsuz işlemlerin (gece yüksek tutar, şüpheli seri...) sıklık çarpanı. Testlerde artırılır.
    kasitli_carpan: float = 1.0

    @property
    def gecmis_baslangici(self) -> int:
        return self.baslangic - self.gecmis_gun * GUN


# ---------------------------------------------------------------------------
# Profiller
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Profil:
    agirlik: int
    dogum_araligi: tuple[int, int]
    gelir_araligi_tl: tuple[int, int]  # aylık
    harcama_hizi: float  # günlük ortalama kart harcaması sayısı
    harcama_carpani: float
    kredi_karti_olasiligi: float
    kredi_limiti_tl: tuple[int, int]
    kiraci_olasiligi: float
    ev_sahibi_olasiligi: float
    p2p_olasiligi: float  # bir günde tanıdığa havale gönderme olasılığı
    kategori_agirliklari: dict[str, float] = field(default_factory=dict)


PROFILLER = {
    "OGRENCI": Profil(12, (2000, 2007), (6_000, 15_000), 1.2, 0.6, 0.10, (3_000, 8_000), 0.25, 0.0, 0.05,
                      {"MARKET": 25, "RESTORAN": 30, "ULASIM": 20, "EGLENCE": 15, "E_TICARET": 10}),
    "BEYAZ_YAKA": Profil(33, (1975, 2000), (35_000, 120_000), 2.0, 1.2, 0.80, (30_000, 150_000), 0.60, 0.10, 0.04,
                         {"MARKET": 28, "RESTORAN": 20, "AKARYAKIT": 10, "GIYIM": 10, "E_TICARET": 15, "EGLENCE": 10,
                          "ULASIM": 4, "SAGLIK": 3}),
    "MAVI_YAKA": Profil(27, (1970, 2002), (22_000, 40_000), 1.6, 0.8, 0.40, (10_000, 30_000), 0.70, 0.05, 0.03,
                        {"MARKET": 40, "AKARYAKIT": 15, "ULASIM": 15, "RESTORAN": 10, "GIYIM": 8, "E_TICARET": 8,
                         "SAGLIK": 4}),
    "ESNAF": Profil(13, (1960, 1995), (30_000, 100_000), 1.6, 1.1, 0.70, (20_000, 80_000), 0.30, 0.40, 0.04,
                    {"MARKET": 30, "AKARYAKIT": 20, "RESTORAN": 15, "GIYIM": 8, "E_TICARET": 12, "EGLENCE": 5,
                     "SAGLIK": 5, "ULASIM": 5}),
    "EMEKLI": Profil(15, (1945, 1965), (15_000, 30_000), 1.1, 0.8, 0.30, (10_000, 25_000), 0.20, 0.50, 0.05,
                     {"MARKET": 45, "SAGLIK": 15, "RESTORAN": 10, "GIYIM": 8, "E_TICARET": 7, "ULASIM": 10, "EGLENCE": 5}),
}

# Kategoriye göre harcama tutarının ortanca değeri (TL) ve yayılımı (lognormal dağılım).
TUTAR_DAGILIMI = {
    "MARKET": (350, 0.7), "AKARYAKIT": (1_200, 0.4), "RESTORAN": (450, 0.6), "GIYIM": (1_500, 0.7),
    "E_TICARET": (900, 0.9), "ULASIM": (60, 0.8), "EGLENCE": (500, 0.6), "SAGLIK": (400, 0.8),
}

# Kategoriye göre harcamanın yapıldığı saat aralıkları (İstanbul saati) ve ağırlıkları.
SAAT_DAGILIMI = {
    "MARKET": ((9, 13, 3), (13, 18, 4), (18, 22, 5)),
    "AKARYAKIT": ((7, 10, 3), (10, 17, 4), (17, 22, 3)),
    "RESTORAN": ((12, 14, 5), (14, 19, 1), (19, 23, 5)),
    "GIYIM": ((11, 15, 3), (15, 21, 5)),
    "E_TICARET": ((10, 18, 4), (18, 24, 6), (0, 2, 1)),
    "ULASIM": ((7, 10, 5), (10, 17, 2), (17, 20, 5), (20, 24, 1)),
    "EGLENCE": ((14, 18, 2), (18, 24, 5)),
    "SAGLIK": ((9, 12, 4), (12, 18, 4)),
}
HAFTA_SONU_ARTISI = {"RESTORAN": 1.4, "EGLENCE": 1.6, "GIYIM": 1.3, "ULASIM": 0.7}

# Aylık fatura ortalamaları (TL). Doğalgaz kışın artar.
FATURA_ORTALAMALARI = {"ELEKTRIK": 800, "SU": 350, "DOGALGAZ": 900, "INTERNET": 550, "TELEFON": 500}
DOGALGAZ_MEVSIM = {1: 2.6, 2: 2.3, 3: 1.8, 4: 1.1, 5: 0.5, 6: 0.3, 7: 0.25, 8: 0.25, 9: 0.35, 10: 0.8, 11: 1.6, 12: 2.4}

# Harcamanın gelire bağlanması.
# HEDEF_HARCAMA_ORANI: zorunlu giderlerden (fatura, kira, harçlık) sonra kalan paranın kartla harcanan kısmı.
# DENGE_AYLARI: müşterinin elinde tutmaya çalıştığı para, aylık gelirinin katı olarak (değer, ağırlık). Elinde bundan fazlası
# varsa daha çok, azı varsa daha az harcar; bakiyeler yıllar içinde sınırsız büyümez. Düşük değerler maaştan maaşa yaşayanlardır.
HEDEF_HARCAMA_ORANI = 0.95
DENGE_AYLARI = ((0.1, 25), (0.5, 25), (1.2, 30), (2.5, 20))
HARCAMA_KATSAYISI_SINIRI = (0.2, 6.0)
# Kredi kartı borcu ödenirken vadesiz hesapta bırakılan pay (aylık gelire oranla); faturalar karşılıksız kalmasın.
KK_ODEMEDE_KALAN_PAY = 0.15
# Aile, harçlığı ancak gelirinin bu oranını aşmıyorsa öder; aşıyorsa öğrenci burs alır.
HARCLIK_EN_FAZLA_PAY = 0.35

SISTEM_HESAPLARI = (("ACILIS", "Açılış Bakiyeleri"), ("EMEKLI", "Emekli Maaş Ödemeleri"),
                    ("BURS", "Burs ve Destek Ödemeleri"), ("POS", "POS Tahsilatları"))


def _rng(*parcalar) -> random.Random:
    """Parçalardan türetilen bağımsız ve tekrarlanabilir rastgele sayı üreticisi.
    Metinle tohumlama Python'un karma (hash) rastgeleliğinden etkilenmez, her çalıştırmada aynı sonucu verir."""
    return random.Random("-".join(str(p) for p in parcalar))


def _agirlikli(rng: random.Random, secenekler: dict[str, float] | tuple):
    if isinstance(secenekler, dict):
        return rng.choices(list(secenekler), weights=list(secenekler.values()))[0]
    return rng.choices([s[0] for s in secenekler], weights=[s[1] for s in secenekler])[0]


def _poisson(rng: random.Random, ortalama: float) -> int:
    sinir, k, p = math.exp(-ortalama), 0, 1.0
    while True:
        p *= rng.random()
        if p <= sinir:
            return k
        k += 1


def _kurus(tl: float) -> int:
    return max(1, round(tl * 100))


# ---------------------------------------------------------------------------
# Numara üretimi
# ---------------------------------------------------------------------------

# Kumbara hesapları 4000 önekini alır.
HESAP_ONEKLERI = {"VADESIZ": 1000, "KREDI_KARTI": 2000, "IS_YERI": 3000, "SISTEM": 9000, "BIRIKIM": 4000,
                  # Vadeli hesaplar 5000 önekini alır.
                  "VADELI": 5000,
                  # Kredi hesapları 6000 önekini alır.
                  "KREDI": 6000}


def hesap_numarasi(db: sqlite3.Connection, tur: str) -> str:
    """'SIM-1000-000123' biçiminde numara. Gerçek bir IBAN'a benzemez."""
    sira = db.execute("SELECT COUNT(*) FROM hesaplar WHERE tur = ?", (tur,)).fetchone()[0] + 1
    return f"SIM-{HESAP_ONEKLERI[tur]}-{sira:06d}"


def luhn_gecerli_mi(numara: str) -> bool:
    toplam = 0
    for i, rakam in enumerate(reversed(numara)):
        d = int(rakam)
        if i % 2 == 1:
            d = d * 2 - 9 if d > 4 else d * 2
        toplam += d
    return toplam % 10 == 0


def kart_numarasi_uret(rng: random.Random) -> str:
    """9 ile başlayan 16 haneli numara. Son hane Luhn kontrolünü bilerek bozacak şekilde seçilir,
    böylece üretilen numara hiçbir gerçek kart numarası olarak geçerli sayılmaz."""
    govde = "9" + "".join(str(rng.randrange(10)) for _ in range(14))
    for son in range(10):
        if luhn_gecerli_mi(govde + str(son)):
            return govde + str((son + 1 + rng.randrange(9)) % 10)
    raise AssertionError("Luhn hanesi bulunamadı")


def kart_ekle(db: sqlite3.Connection, rng: random.Random, musteri_id: int, hesap_id: int, tur: str,
              son_kullanma: str, gunluk_limit_kurus: int) -> int:
    while True:
        numara = kart_numarasi_uret(rng)
        if db.execute("SELECT 1 FROM kartlar WHERE numara = ?", (numara,)).fetchone() is None:
            break
    return db.execute(
        "INSERT INTO kartlar (musteri_id, hesap_id, tur, numara, son_kullanma, gunluk_limit_kurus) VALUES (?, ?, ?, ?, ?, ?)",
        (musteri_id, hesap_id, tur, numara, son_kullanma, gunluk_limit_kurus)).lastrowid


def _ay_ekle(yil: int, ay: int, eklenecek: int) -> str:
    toplam = yil * 12 + (ay - 1) + eklenecek
    return f"{toplam // 12:04d}-{toplam % 12 + 1:02d}"


def hesap_ac(db: sqlite3.Connection, tur: str, ad: str, sahip_turu: str, acilis: int,
             musteri_id: int | None = None, alt_sinir_kurus: int | None = None) -> int:
    return db.execute(
        "INSERT INTO hesaplar (numara, ad, tur, sahip_turu, musteri_id, alt_sinir_kurus, acilis) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (hesap_numarasi(db, tur), ad, tur, sahip_turu, musteri_id, alt_sinir_kurus, acilis)).lastrowid


def sistem_hesabi(db: sqlite3.Connection, ad: str) -> int:
    return db.execute("SELECT id FROM hesaplar WHERE tur = 'SISTEM' AND ad = ?", (ad,)).fetchone()[0]


# ---------------------------------------------------------------------------
# Müşteri özellikleri
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Ozellikler:
    """Müşterinin veritabanında tutulmayan, tohumdan her seferinde aynı çıkan alışkanlıkları."""

    aylik_gelir_kurus: int
    gelir_turu: str  # MAAS, EMEKLI, POS, AILE
    gelir_gunu: int  # ayın günü; POS için haftanın günü (0 = pazartesi)
    isveren: str | None
    kira_kurus: int
    kira_gunu: int
    kk_odeme_gunu: int
    faturalar: tuple[tuple[str, int], ...]  # (kurum kodu, ayın günü)
    denge_ay: float  # elinde tutmaya çalıştığı para (aylık gelirin katı)


@lru_cache(maxsize=None)
def musteri_ozellikleri(tohum: int, musteri_id: int, profil_adi: str) -> Ozellikler:
    rng = _rng(tohum, "ozellik", musteri_id)
    profil = PROFILLER[profil_adi]
    gelir = _kurus(rng.randint(*profil.gelir_araligi_tl))
    if profil_adi == "OGRENCI":
        gelir_turu, gelir_gunu, isveren = "AILE", rng.randint(1, 5), None
    elif profil_adi == "EMEKLI":
        gelir_turu, gelir_gunu, isveren = "EMEKLI", rng.randint(17, 26), None
    elif profil_adi == "ESNAF":
        gelir_turu, gelir_gunu, isveren = "POS", rng.randint(0, 4), None
    else:
        gelir_turu, gelir_gunu, isveren = "MAAS", rng.choice((1, 1, 5, 10, 15)), rng.choice(ISVERENLER)
    kira = _kurus(gelir / 100 * rng.uniform(0.22, 0.38))
    kurumlar = ("INTERNET", "TELEFON") if profil_adi == "OGRENCI" else tuple(k for k, _ in FATURA_KURUMLARI)
    faturalar = tuple((k, rng.randint(3, 25)) for k in kurumlar)
    return Ozellikler(gelir, gelir_turu, gelir_gunu, isveren, kira, rng.randint(1, 5), rng.randint(5, 25), faturalar,
                      _agirlikli(rng, DENGE_AYLARI))


@lru_cache(maxsize=None)
def beklenen_kart_harcamasi(profil_adi: str) -> float:
    """Profilin katsayısız (1.0) ortalama aylık kart harcaması, kuruş."""
    profil = PROFILLER[profil_adi]
    toplam_agirlik = sum(profil.kategori_agirliklari.values())
    ortalama_tl = sum(agirlik / toplam_agirlik * TUTAR_DAGILIMI[k][0] * math.exp(TUTAR_DAGILIMI[k][1] ** 2 / 2)
                      for k, agirlik in profil.kategori_agirliklari.items())
    return 30.4 * profil.harcama_hizi * ortalama_tl * profil.harcama_carpani * 100


def aylik_fatura(oz: "Ozellikler") -> float:
    mevsim = sum(DOGALGAZ_MEVSIM.values()) / 12
    return sum(FATURA_ORTALAMALARI[kod] * 1.025 * (mevsim if kod == "DOGALGAZ" else 1.0) for kod, _ in oz.faturalar) * 100


def harcama_katsayisi(profil_adi: str, gelir: float, zorunlu_gider: float, net_varlik: float,
                      denge_ay: float) -> float:
    """Müşterinin kart harcamasının, profilinin ortalamasına göre katı.
    gelir ve zorunlu_gider aylık; net_varlik vadesiz bakiye eksi kart borcudur (hepsi kuruş)."""
    en_az, en_cok = HARCAMA_KATSAYISI_SINIRI
    harcanabilir = max(gelir - zorunlu_gider, 0.1 * gelir)
    katsayi = HEDEF_HARCAMA_ORANI * harcanabilir / beklenen_kart_harcamasi(profil_adi)
    doluluk = net_varlik / max(denge_ay * gelir, 1.0)
    return min(max(katsayi * min(max(0.6 + 0.4 * doluluk, 0.5), 2.0), en_az), en_cok)


# ---------------------------------------------------------------------------
# Dünyanın kurulması
# ---------------------------------------------------------------------------

def dunyayi_kur(db: sqlite3.Connection, motor: IslemMotoru, ayar: DunyaAyarlari) -> None:
    rng = _rng(ayar.tohum, "dunya")
    t0 = ayar.gecmis_baslangici

    with db:
        for _, ad in SISTEM_HESAPLARI:
            hesap_ac(db, "SISTEM", ad, "SISTEM", t0)
        for ad in ISVERENLER:
            hesap_ac(db, "SISTEM", ad, "SISTEM", t0)

        sehirler = [s for s, _ in SEHIRLER]
        for kod, ad in FATURA_KURUMLARI:
            hesap = hesap_ac(db, "IS_YERI", ad, "IS_YERI", t0, alt_sinir_kurus=0)
            db.execute("INSERT INTO is_yerleri (ad, kategori, sehir, hesap_id) VALUES (?, 'FATURA', 'Türkiye geneli', ?)",
                       (ad, hesap))
        kullanilan = set()
        for kategori, sonekler in IS_YERI_SONEKLERI.items():
            adet = 12 if kategori == "E_TICARET" else 30
            for _ in range(adet):
                while True:
                    ad = f"{rng.choice(IS_YERI_ONEKLERI)} {rng.choice(sonekler)}"
                    sehir = "Online" if kategori == "E_TICARET" else _agirlikli(rng, SEHIRLER)
                    if (ad, sehir) not in kullanilan:
                        kullanilan.add((ad, sehir))
                        break
                hesap = hesap_ac(db, "IS_YERI", ad, "IS_YERI", t0, alt_sinir_kurus=0)
                db.execute("INSERT INTO is_yerleri (ad, kategori, sehir, hesap_id) VALUES (?, ?, ?, ?)",
                           (ad, kategori, sehir, hesap))
        # Her şehirde her kategoriden en az bir iş yeri olsun diye eksikler tamamlanır.
        for sehir in sehirler:
            for kategori, sonekler in IS_YERI_SONEKLERI.items():
                if kategori == "E_TICARET":
                    continue
                var = db.execute("SELECT 1 FROM is_yerleri WHERE kategori = ? AND sehir = ?", (kategori, sehir)).fetchone()
                if var is None:
                    ad = f"{rng.choice(IS_YERI_ONEKLERI)} {rng.choice(sonekler)}"
                    hesap = hesap_ac(db, "IS_YERI", ad, "IS_YERI", t0, alt_sinir_kurus=0)
                    db.execute("INSERT INTO is_yerleri (ad, kategori, sehir, hesap_id) VALUES (?, ?, ?, ?)",
                               (ad, kategori, sehir, hesap))

        musteriler = []
        profil_agirliklari = {ad: p.agirlik for ad, p in PROFILLER.items()}
        bas = istanbul_saati(t0)
        for _ in range(ayar.musteri_sayisi):
            profil_adi = _agirlikli(rng, profil_agirliklari)
            profil = PROFILLER[profil_adi]
            ad = rng.choice(ERKEK_ADLARI if rng.random() < 0.5 else KADIN_ADLARI)
            soyad = rng.choice(SOYADLARI)
            sehir = _agirlikli(rng, SEHIRLER)
            musteri_id = db.execute(
                "INSERT INTO musteriler (ad, soyad, sehir, dogum_yili, profil, olusturma) VALUES (?, ?, ?, ?, ?, ?)",
                (ad, soyad, sehir, rng.randint(*profil.dogum_araligi), profil_adi, t0)).lastrowid
            vadesiz = hesap_ac(db, "VADESIZ", "Vadesiz TL Hesabı", "MUSTERI", t0, musteri_id, 0)
            oz = musteri_ozellikleri(ayar.tohum, musteri_id, profil_adi)
            kart_ekle(db, rng, musteri_id, vadesiz, "BANKA", _ay_ekle(bas.year, bas.month, rng.randint(1, 48)),
                      _kurus(rng.choice((15_000, 20_000, 30_000, 50_000))))
            if rng.random() < profil.kredi_karti_olasiligi:
                limit = _kurus(round(rng.randint(*profil.kredi_limiti_tl), -3))
                kredi = hesap_ac(db, "KREDI_KARTI", "Kredi Kartı Hesabı", "MUSTERI", t0, musteri_id, -limit)
                kart_ekle(db, rng, musteri_id, kredi, "KREDI", _ay_ekle(bas.year, bas.month, rng.randint(1, 48)), limit)
            kiraci = rng.random() < profil.kiraci_olasiligi
            ev_sahibi = not kiraci and rng.random() < profil.ev_sahibi_olasiligi
            musteriler.append((musteri_id, soyad, sehir, profil_adi, oz, kiraci, ev_sahibi, vadesiz))

        _tanidiklari_kur(db, rng, musteriler)

    # Açılış bakiyeleri de işlem motorundan geçer; defter ilk andan itibaren tutarlıdır.
    acilis_hesabi = sistem_hesabi(db, "Açılış Bakiyeleri")
    for musteri_id, *_, oz, _, _, vadesiz in musteriler:
        tutar = _kurus(oz.aylik_gelir_kurus / 100 * rng.uniform(0.5, 2.5))
        motor.isle(IslemIstegi(t0, "ACILIS", "SIMULASYON", acilis_hesabi, vadesiz, tutar, "Hesap açılış bakiyesi"))

    with db:
        for anahtar, deger in (("tohum", ayar.tohum), ("musteri_sayisi", ayar.musteri_sayisi),
                               ("gecmis_gun", ayar.gecmis_gun), ("baslangic", ayar.baslangic),
                               ("son_islenen_zaman", t0)):
            db.execute("INSERT OR REPLACE INTO simulasyon_durumu VALUES (?, ?)", (anahtar, str(deger)))


def _tanidiklari_kur(db: sqlite3.Connection, rng: random.Random, musteriler: list) -> None:
    def ekle(a: int, b: int, iliski: str) -> None:
        if a != b:
            db.execute("INSERT OR IGNORE INTO tanidiklar VALUES (?, ?, ?)", (a, b, iliski))

    def karsilikli(a: int, b: int, iliski: str) -> None:
        ekle(a, b, iliski)
        ekle(b, a, iliski)

    soyada_gore, sehre_gore, isverene_gore, ev_sahipleri = {}, {}, {}, {}
    for m in musteriler:
        musteri_id, soyad, sehir, _, oz, _, ev_sahibi, _ = m
        soyada_gore.setdefault((soyad, sehir), []).append(musteri_id)
        sehre_gore.setdefault(sehir, []).append(musteri_id)
        if oz.isveren:
            isverene_gore.setdefault((oz.isveren, sehir), []).append(musteri_id)
        if ev_sahibi:
            ev_sahipleri.setdefault(sehir, []).append(musteri_id)
    hepsi = [m[0] for m in musteriler]
    butun_ev_sahipleri = [e for liste in ev_sahipleri.values() for e in liste]
    kiraci_sayisi: dict[int, int] = {}

    for musteri_id, soyad, sehir, profil_adi, oz, kiraci, _, _ in musteriler:
        # Aynı şehirde aynı soyadını taşıyanlar arasından aile bağları kurulur.
        aile = [m for m in soyada_gore[(soyad, sehir)] if m != musteri_id]
        for akraba in rng.sample(aile, min(len(aile), rng.randint(0, 2))):
            karsilikli(musteri_id, akraba, "AILE")
        ayni_sehir = sehre_gore[sehir]
        for arkadas in rng.sample(ayni_sehir, min(len(ayni_sehir), rng.randint(2, 4))):
            karsilikli(musteri_id, arkadas, "ARKADAS")
        for arkadas in rng.sample(hepsi, rng.randint(0, 2)):
            karsilikli(musteri_id, arkadas, "ARKADAS")
        if oz.isveren:
            ekip = [m for m in isverene_gore[(oz.isveren, sehir)] if m != musteri_id]
            for is_arkadasi in rng.sample(ekip, min(len(ekip), rng.randint(0, 3))):
                karsilikli(musteri_id, is_arkadasi, "IS_ARKADASI")
        if kiraci:
            adaylar = ev_sahipleri.get(sehir) or butun_ev_sahipleri
            adaylar = [a for a in adaylar if a != musteri_id]
            if adaylar:
                # Kiracılar ev sahiplerine dengeli dağılır; kira geliri birkaç kişide birikmez.
                en_az = min(kiraci_sayisi.get(a, 0) for a in adaylar)
                ev_sahibi = rng.choice([a for a in adaylar if kiraci_sayisi.get(a, 0) == en_az])
                kiraci_sayisi[ev_sahibi] = en_az + 1
                db.execute("INSERT OR REPLACE INTO tanidiklar VALUES (?, ?, 'EV_SAHIBI')", (musteri_id, ev_sahibi))
        if profil_adi == "OGRENCI" and not aile:
            # Ailesi bankada olmayan öğrenciye harçlık gönderen bir aile büyüğü atanır.
            adaylar = [m[0] for m in musteriler if m[3] in ("BEYAZ_YAKA", "ESNAF", "EMEKLI") and m[2] == sehir]
            if adaylar:
                karsilikli(musteri_id, rng.choice(adaylar), "AILE")


# ---------------------------------------------------------------------------
# Günlük planlama
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class PlanliOlay:
    zaman: int
    sira: int
    tur: str  # HARCAMA, HAVALE, MAAS, FATURA, KIRA, KK_ODEME, KART_YENILE, KART_KAYIP
    musteri_id: int
    veri: tuple = ()

    @property
    def anahtar(self) -> tuple[int, int]:
        return (self.zaman, self.sira)


class Planlayici:
    """Bir günün olaylarını çıkarır. Değişmeyen verileri (iş yerleri, sistem hesapları) bir kez okuyup saklar."""

    def __init__(self, db: sqlite3.Connection, ayar: DunyaAyarlari):
        self.db = db
        self.ayar = ayar
        self.is_yerleri: dict[tuple[str, str], list[int]] = {}
        self.online: dict[str, list[int]] = {}
        for satir in db.execute("SELECT id, kategori, sehir FROM is_yerleri ORDER BY id"):
            self.is_yerleri.setdefault((satir["kategori"], satir["sehir"]), []).append(satir["id"])
            self.online.setdefault(satir["kategori"], []).append(satir["id"])
        self.fatura_kurumlari = {kod: db.execute("SELECT id FROM is_yerleri WHERE ad = ?", (ad,)).fetchone()[0]
                                 for kod, ad in FATURA_KURUMLARI}

    def _is_yeri(self, rng: random.Random, kategori: str, sehir: str) -> int:
        yerel = self.is_yerleri.get((kategori, sehir))
        if kategori == "E_TICARET" or not yerel or rng.random() < 0.1:
            return rng.choice(self.online[kategori])
        return rng.choice(yerel)

    def gunu_planla(self, gun_baslangici: int) -> list[PlanliOlay]:
        a = self.ayar
        yerel = istanbul_saati(gun_baslangici)
        hafta_sonu = yerel.weekday() >= 5
        olaylar: list[PlanliOlay] = []

        # Harcama bakiyeye bağlı olduğu için her müşterinin kendi rastgele sayı dizisi ve sıra numarası vardır.
        # Bir müşterinin bakiyesindeki değişiklik (ör. ziyaretçiden gelen para) yalnızca onun planını etkiler.
        sahip, sayac, rng = 0, 0, _rng(a.tohum, "gun", gun_baslangici)

        def ekle(saniye: int, tur: str, musteri_id: int, *veri) -> None:
            nonlocal sayac
            olaylar.append(PlanliOlay(gun_baslangici + saniye, sahip * 1000 + sayac, tur, musteri_id, veri))
            sayac += 1

        def rastgele_an(bas_saat: float, bit_saat: float) -> int:
            return rng.randrange(int(bas_saat * SAAT), int(bit_saat * SAAT))

        # Yalnızca gün başlamadan önce açılmış müşteriler planlanır. Gün içinde açılan bir ziyaretçi
        # müşterisi ertesi günden itibaren hesaba katılır; böylece planın ne zaman yapıldığı sonucu değiştirmez.
        # Ziyaretçiye devredilmiş müşteriler ziyaretçi sayılmaz; hayatları planlanmaya devam eder.
        musteriler = self.db.execute(
            "SELECT id, profil, sehir, ziyaretci_anahtar_ozeti IS NOT NULL"
            " AND id NOT IN (SELECT musteri_id FROM devralinan_musteriler) AS ziyaretci FROM musteriler"
            " WHERE olusturma < ? ORDER BY id", (gun_baslangici,)).fetchall()
        tanidiklar: dict[int, list[tuple[int, str]]] = {}
        for satir in self.db.execute("SELECT musteri_id, tanidik_id, iliski FROM tanidiklar ORDER BY musteri_id, tanidik_id"):
            tanidiklar.setdefault(satir[0], []).append((satir[1], satir[2]))
        kredi_kartlilar = {s[0] for s in self.db.execute("SELECT DISTINCT musteri_id FROM hesaplar WHERE tur = 'KREDI_KARTI'")}
        ay = f"{yerel.year:04d}-{yerel.month:02d}"
        yenilenecek = self.db.execute(
            "SELECT k.id, k.musteri_id FROM kartlar k WHERE k.son_kullanma = ? AND k.durum = 'AKTIF'"
            " AND NOT EXISTS (SELECT 1 FROM kartlar y WHERE y.musteri_id = k.musteri_id AND y.tur = k.tur"
            " AND y.son_kullanma > k.son_kullanma) ORDER BY k.id", (ay,)).fetchall()
        if yerel.day == 20:
            for kart_id, musteri_id in yenilenecek:
                sahip, sayac, rng = musteri_id, 900, _rng(a.tohum, "yenile", gun_baslangici, kart_id)
                ekle(rastgele_an(9, 17), "KART_YENILE", musteri_id, kart_id)

        # Kişilerin düzenli gelir ve giderleri: kira alanlar, harçlık verenler ve net varlıklar.
        ozellikler = {m["id"]: musteri_ozellikleri(a.tohum, m["id"], m["profil"]) for m in musteriler if not m["ziyaretci"]}
        profiller = {m["id"]: m["profil"] for m in musteriler}
        kira_geliri: dict[int, int] = {}
        harclik_gideri: dict[int, int] = {}
        harclik_veren: dict[int, int] = {}
        for m_id, oz in ozellikler.items():
            for t, iliski in tanidiklar.get(m_id, []):
                if iliski == "EV_SAHIBI":
                    kira_geliri[t] = kira_geliri.get(t, 0) + oz.kira_kurus
            if oz.gelir_turu == "AILE":
                adaylar = [t for t, iliski in tanidiklar.get(m_id, []) if iliski == "AILE" and t in ozellikler
                           and profiller[t] != "OGRENCI"
                           and ozellikler[t].aylik_gelir_kurus * HARCLIK_EN_FAZLA_PAY >= oz.aylik_gelir_kurus]
                if adaylar:
                    veren = max(adaylar, key=lambda t: (ozellikler[t].aylik_gelir_kurus, -t))
                    harclik_veren[m_id] = veren
                    harclik_gideri[veren] = harclik_gideri.get(veren, 0) + oz.aylik_gelir_kurus
        net_varlik = dict(self.db.execute(
            "SELECT musteri_id, SUM(bakiye_kurus) FROM hesaplar WHERE musteri_id IS NOT NULL GROUP BY musteri_id").fetchall())

        k = a.kasitli_carpan
        for musteri in musteriler:
            musteri_id, profil_adi, sehir, ziyaretci = musteri
            if ziyaretci:
                continue  # ziyaretçinin hesabını yalnızca ziyaretçi kullanır
            profil = PROFILLER[profil_adi]
            oz = ozellikler[musteri_id]
            yakinlar = tanidiklar.get(musteri_id, [])
            sahip, sayac, rng = musteri_id, 0, _rng(a.tohum, "gun", gun_baslangici, musteri_id)

            # gelir
            if oz.gelir_turu in ("MAAS", "EMEKLI") and yerel.day == oz.gelir_gunu:
                kaynak = oz.isveren if oz.gelir_turu == "MAAS" else "Emekli Maaş Ödemeleri"
                ekle(rastgele_an(8, 11), "MAAS", musteri_id, kaynak, oz.aylik_gelir_kurus, "Maaş ödemesi")
            elif oz.gelir_turu == "POS" and yerel.weekday() == oz.gelir_gunu:
                tutar = _kurus(oz.aylik_gelir_kurus / 100 / 4.3 * rng.uniform(0.6, 1.4))
                ekle(rastgele_an(9, 12), "MAAS", musteri_id, "POS Tahsilatları", tutar, "İşletme geliri aktarımı")
            elif oz.gelir_turu == "AILE" and yerel.day == oz.gelir_gunu:
                if musteri_id in harclik_veren:
                    ekle(rastgele_an(10, 20), "HAVALE", harclik_veren[musteri_id], musteri_id, oz.aylik_gelir_kurus, "Harçlık", False)
                else:
                    ekle(rastgele_an(9, 12), "MAAS", musteri_id, "Burs ve Destek Ödemeleri", oz.aylik_gelir_kurus,
                         "Burs ödemesi")

            # faturalar, kira ve kredi kartı borcu
            for kod, gun in oz.faturalar:
                if yerel.day == gun:
                    tutar = FATURA_ORTALAMALARI[kod] * rng.uniform(0.75, 1.3)
                    if kod == "DOGALGAZ":
                        tutar *= DOGALGAZ_MEVSIM[yerel.month]
                    ekle(rastgele_an(7, 10), "FATURA", musteri_id, self.fatura_kurumlari[kod], _kurus(tutar))
            ev_sahibi = next((t for t, iliski in yakinlar if iliski == "EV_SAHIBI"), None)
            if ev_sahibi is not None and yerel.day == oz.kira_gunu:
                ekle(rastgele_an(9, 21), "KIRA", musteri_id, ev_sahibi, oz.kira_kurus)
            if musteri_id in kredi_kartlilar and yerel.day == oz.kk_odeme_gunu:
                ekle(rastgele_an(9, 22), "KK_ODEME", musteri_id)

            # kart harcamaları
            # Katsayının yarısı harcama sıklığına, yarısı tutara yansır.
            zorunlu = (aylik_fatura(oz) + (oz.kira_kurus if ev_sahibi is not None else 0) + harclik_gideri.get(musteri_id, 0)
                       + profil.p2p_olasiligi * 30.4 * 826_00)
            katsayi = math.sqrt(harcama_katsayisi(profil_adi, oz.aylik_gelir_kurus + kira_geliri.get(musteri_id, 0), zorunlu,
                                                  net_varlik.get(musteri_id, 0), oz.denge_ay))
            for _ in range(_poisson(rng, profil.harcama_hizi * katsayi * (1.15 if hafta_sonu else 1.0))):
                kategori = _agirlikli(rng, profil.kategori_agirliklari)
                if hafta_sonu and rng.random() > HAFTA_SONU_ARTISI.get(kategori, 1.0) / 1.6:
                    kategori = _agirlikli(rng, profil.kategori_agirliklari)
                ortanca, yayilim = TUTAR_DAGILIMI[kategori]
                tutar = _kurus(rng.lognormvariate(math.log(ortanca * profil.harcama_carpani * katsayi), yayilim))
                bas, bit, _ = rng.choices(SAAT_DAGILIMI[kategori], weights=[s[2] for s in SAAT_DAGILIMI[kategori]])[0]
                tercih = "KREDI" if musteri_id in kredi_kartlilar and rng.random() < 0.55 else "BANKA"
                if rng.random() < 0.004 * k:
                    tercih = "ESKI"  # kaybolmuş veya süresi dolmuş kartla deneme
                ekle(rastgele_an(bas, bit), "HARCAMA", musteri_id, self._is_yeri(rng, kategori, sehir), tutar, tercih, False)

            # tanıdığa havale
            gonderilebilir = [t for t, iliski in yakinlar if iliski != "EV_SAHIBI"]
            if gonderilebilir and rng.random() < profil.p2p_olasiligi:
                alici = rng.choice(gonderilebilir)
                tutar = _kurus(round(rng.lognormvariate(math.log(600), 0.8), -1) or 10)
                ekle(rastgele_an(8, 23), "HAVALE", musteri_id, alici, tutar, rng.choice(HAVALE_ACIKLAMALARI), False)

            # kasıtlı uygunsuz işlemler: kurallar ve uyarı akışı boş kalmasın diye
            if rng.random() < 0.0008 * k:
                ekle(rastgele_an(1, 5), "HARCAMA", musteri_id, rng.choice(self.online["E_TICARET"]),
                     _kurus(rng.uniform(5_000, 15_000)), "BANKA", True)
            if rng.random() < 0.0004 * k:
                bas = rastgele_an(10, 22)
                for i in range(rng.randint(6, 8)):
                    ekle(bas + i * rng.randint(30, 70), "HARCAMA", musteri_id, rng.choice(self.online["E_TICARET"]),
                         _kurus(rng.uniform(50, 300)), "BANKA", True)
            if rng.random() < 0.0008 * k:
                ekle(rastgele_an(11, 20), "HARCAMA", musteri_id, self._is_yeri(rng, rng.choice(("GIYIM", "E_TICARET")), sehir),
                     _kurus(rng.uniform(10_000, 25_000)), "BANKA", True)
            if gonderilebilir and rng.random() < 0.0003 * k:
                alici, bas = rng.choice(gonderilebilir), rastgele_an(9, 21)
                for i in range(3):
                    ekle(bas + i * rng.randint(600, 1200), "HAVALE", musteri_id, alici, _kurus(rng.uniform(200, 1_000)),
                         "Borç", True)
            if rng.random() < 0.05 / 365 * k:
                ekle(rastgele_an(8, 22), "KART_KAYIP", musteri_id)

        # Sanal müşteriden istenen para, istek açıldıktan sonraki ilk gün yanıtlanır. Yalnızca isteyeni
        # tanıyan kişi ödemeyi düşünür; tanımayan reddeder. Sıra numaraları müşterilerinkiyle çakışmasın diye ayrı aralıktadır.
        for istek in self.db.execute(
                "SELECT p.id, p.isteyen_musteri_id, p.odeyen_musteri_id FROM para_istekleri p"
                " JOIN musteriler m ON m.id = p.odeyen_musteri_id"
                " WHERE p.durum = 'BEKLIYOR' AND p.olusturma < ? AND m.ziyaretci_anahtar_ozeti IS NULL ORDER BY p.id",
                (gun_baslangici,)).fetchall():
            sahip, sayac, rng = ISTEK_SIRA_ARALIGI + istek["id"], 0, _rng(a.tohum, "istek", istek["id"])
            tanidik = any(t == istek["isteyen_musteri_id"] for t, _ in tanidiklar.get(istek["odeyen_musteri_id"], []))
            ekle(rastgele_an(9, 22), "ISTEK", istek["odeyen_musteri_id"], istek["id"],
                 tanidik and rng.random() < ISTEGI_ODEME_OLASILIGI)

        # Günü gelen düzenli ödeme talimatları sabah çalışır. Gün içinde verilen talimat ertesi günden geçerlidir.
        for talimat in self.db.execute(
                "SELECT id, musteri_id FROM talimatlar WHERE aktif = 1 AND gun = ? AND olusturma < ? ORDER BY id",
                (yerel.day, gun_baslangici)).fetchall():
            sahip, sayac = TALIMAT_SIRA_ARALIGI + talimat["id"], 0
            ekle(TALIMAT_SAATI * SAAT + talimat["id"] % 600, "TALIMAT", talimat["musteri_id"], talimat["id"])

        # Vadesi bu gün dolan vadeli hesaplar tam vade anında kapanır.
        for v in self.db.execute("SELECT hesap_id, musteri_id, vade_sonu FROM vadeli_hesaplar WHERE durum = 'ACIK'"
                                 " AND vade_sonu >= ? AND vade_sonu < ? ORDER BY hesap_id",
                                 (gun_baslangici, gun_baslangici + GUN)).fetchall():
            sahip, sayac = VADELI_SIRA_ARALIGI + v["hesap_id"], 0
            ekle(v["vade_sonu"] - gun_baslangici, "VADE", v["musteri_id"], v["hesap_id"])

        # Kesim günü gelen kredi kartlarının ekstresi günün başında kesilir; son ödeme günü sabahı
        # asgari tutarı ödenmemiş ekstreler için hatırlatma yapılır.
        import ekstre
        for kk in self.db.execute("SELECT h.id, h.musteri_id FROM hesaplar h JOIN musteriler m ON m.id = h.musteri_id"
                                  " WHERE h.tur = 'KREDI_KARTI' AND m.olusturma < ? ORDER BY h.id", (gun_baslangici,)).fetchall():
            oz = ozellikler.get(kk["musteri_id"])
            if yerel.day == ekstre.kesim_gunu(kk["id"], oz.kk_odeme_gunu if oz else None):
                sahip, sayac = EKSTRE_SIRA_ARALIGI + kk["id"], 0
                ekle(10 * 60, "EKSTRE", kk["musteri_id"], kk["id"])
        for e in self.db.execute("SELECT id, musteri_id FROM ekstreler WHERE son_odeme >= ? AND son_odeme < ?"
                                 " AND asgari_kurus > 0 ORDER BY id", (gun_baslangici, gun_baslangici + GUN)).fetchall():
            sahip, sayac = EKSTRE_SIRA_ARALIGI + 500_000 + e["id"], 0
            ekle(10 * SAAT, "SON_ODEME", e["musteri_id"], e["id"])

        # Vadesi bugün olan ya da geçmiş, ödenmemiş taksiti olan her kredi için sabah tahsilat denenir.
        for k in self.db.execute("SELECT DISTINCT k.id, k.musteri_id FROM krediler k JOIN kredi_taksitleri t ON t.kredi_id = k.id"
                                 " WHERE k.durum = 'AKTIF' AND t.odeme_zamani IS NULL AND t.vade < ? ORDER BY k.id",
                                 (gun_baslangici + GUN,)).fetchall():
            sahip, sayac = KREDI_SIRA_ARALIGI + k["id"], 0
            ekle(9 * SAAT, "KREDI_TAKSIT", k["musteri_id"], k["id"])

        # Ayın ilk günü kumbaralara geçen ayın ortalama gün sonu bakiyesi üzerinden faiz işlenir.
        if yerel.day == 1:
            for k in self.db.execute("SELECT musteri_id, hesap_id FROM kumbaralar ORDER BY musteri_id").fetchall():
                sahip, sayac = KUMBARA_FAIZ_SIRA_ARALIGI + k["musteri_id"], 0
                ekle(10 * 60, "KUMBARA_FAIZ", k["musteri_id"], k["hesap_id"])

        # Serbest çalışan programındaki müşterilerin iş gelirleri ve aylık maaşları.
        import serbest

        def ekle_sahip(yeni_sahip: int, saniye: int, tur: str, musteri_id: int, *veri) -> None:
            nonlocal sahip, sayac
            sahip, sayac = yeni_sahip, 0
            ekle(saniye, tur, musteri_id, *veri)
        serbest.gunu_planla(self.db, a.tohum, gun_baslangici, _rng, ekle_sahip)
        # Ayın ilk günü KMH faizi.
        import kmh
        kmh.gunu_planla(self.db, gun_baslangici, ekle_sahip)
        # Karar günü gelen harcama itirazlarının sonuçlandırılması.
        import itiraz
        itiraz.gunu_planla(self.db, gun_baslangici, ekle_sahip)

        olaylar.sort(key=lambda o: o.anahtar)
        return olaylar


# ---------------------------------------------------------------------------
# Olayların uygulanması
# ---------------------------------------------------------------------------

# Para isteğini tanıdığın ödeme olasılığı ve planlanan olayların sıra numarası aralıkları.
ISTEGI_ODEME_OLASILIGI = 0.8
ISTEK_SIRA_ARALIGI = 1_000_000
TALIMAT_SIRA_ARALIGI = 2_000_000
# Talimatların çalıştığı saat (İstanbul saatiyle).
TALIMAT_SAATI = 9


# Faiz ödemesinin kaynağı ve kesilen stopajın gittiği sistem hesapları; ilk kullanımda açılır.
FAIZ_HESABI = "Faiz Giderleri"
STOPAJ_HESABI = "Vergi Dairesi (Stopaj)"
VADELI_SIRA_ARALIGI = 3_000_000
KUMBARA_FAIZ_SIRA_ARALIGI = 4_000_000
# Hesap kesimi ve son ödeme hatırlatmalarının sıra numarası aralığı.
EKSTRE_SIRA_ARALIGI = 5_000_000
# Kredi taksiti tahsilatının sıra aralığı.
KREDI_SIRA_ARALIGI = 6_000_000
# Kumbaranın kurgusal yıllık faizi (on binde bir) ve vadesiz sayıldığı için uygulanan stopaj.
KUMBARA_FAIZI_ONBINDE = 3_000
KUMBARA_STOPAJI_ONBINDE = 1_750


def acik_sistem_hesabi(db: sqlite3.Connection, ad: str, zaman: int) -> int:
    satir = db.execute("SELECT id FROM hesaplar WHERE tur = 'SISTEM' AND ad = ?", (ad,)).fetchone()
    if satir is not None:
        return satir[0]
    with db:
        return hesap_ac(db, "SISTEM", ad, "SISTEM", zaman)


# Brüt faiz bankacılıktaki gibi yılı 365 gün sayarak, kuruşun altı atılarak hesaplanır.
def faiz_hesapla(anapara_kurus: int, yillik_onbinde: int, gun: int, stopaj_onbinde: int) -> tuple[int, int]:
    brut = anapara_kurus * yillik_onbinde * gun // (10_000 * 365)
    return brut, brut * stopaj_onbinde // 10_000


# Brüt faizi hesaba yatırır ve stopajı keser. Faiz sıfırsa işlem açılmaz. (brüt, stopaj) döner.
def faiz_ode(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, hesap_id: int, musteri_id: int, brut: int,
             stopaj: int, aciklama: str) -> tuple[int, int]:
    if brut <= 0:
        return 0, 0
    motor.isle(IslemIstegi(zaman, "FAIZ", "SIMULASYON", acik_sistem_hesabi(db, FAIZ_HESABI, zaman), hesap_id, brut,
                           aciklama))
    if stopaj > 0:
        motor.isle(IslemIstegi(zaman, "STOPAJ", "SIMULASYON", hesap_id, acik_sistem_hesabi(db, STOPAJ_HESABI, zaman),
                               stopaj, f"{aciklama} stopajı"))
    return brut, stopaj


# Hesabın verilen aralıktaki her günün sonundaki bakiyesinin ortalaması. Bakiye, sonraki kayıtlar
# şimdiki bakiyeden geri çıkarılarak bulunur.
def ortalama_gun_sonu_bakiyesi(db: sqlite3.Connection, hesap_id: int, bas: int, bit: int) -> int:
    bakiye = db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0]
    kayitlar = db.execute("SELECT i.zaman, k.tutar_kurus FROM kayitlar k JOIN islemler i ON i.id = k.islem_id"
                          " WHERE k.hesap_id = ? AND i.zaman >= ? ORDER BY i.zaman DESC", (hesap_id, bas)).fetchall()
    gunler = [bas + (g + 1) * GUN - 1 for g in range((bit - bas) // GUN)]
    toplam, j = 0, 0
    for gun_sonu in reversed(gunler):
        while j < len(kayitlar) and kayitlar[j]["zaman"] > gun_sonu:
            bakiye -= kayitlar[j]["tutar_kurus"]
            j += 1
        toplam += bakiye
    return toplam // len(gunler) if gunler else 0


# Fatura talimatının o ayki tutarı. Her talimatın kendi ortalaması vardır, aydan aya biraz değişir.
def talimat_faturasi(tohum: int, talimat_id: int, ay: str) -> int:
    ortalama = _rng(tohum, "talimat", talimat_id).uniform(250, 1_200)
    return _kurus(round(ortalama * _rng(tohum, "talimat", talimat_id, ay).uniform(0.85, 1.15), 2))


# Bakiyesi yetmeyen müşterinin işlemi yine de deneme olasılığı. Gerisi vazgeçer.
YETMEYEN_BAKIYEYLE_DENEME = 0.08


class Uygulayici:
    def __init__(self, db: sqlite3.Connection, motor: IslemMotoru, ayar: DunyaAyarlari):
        self.db = db
        self.motor = motor
        self.ayar = ayar
        self._sistem: dict[str, int] = {}

    def _sistem_hesabi(self, ad: str) -> int:
        if ad not in self._sistem:
            self._sistem[ad] = sistem_hesabi(self.db, ad)
        return self._sistem[ad]

    def _hesap(self, musteri_id: int, tur: str):
        return self.db.execute(
            "SELECT id, bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = ? ORDER BY id LIMIT 1",
            (musteri_id, tur)).fetchone()

    @staticmethod
    def _kullanilabilir(hesap) -> int:
        return hesap["bakiye_kurus"] - (hesap["alt_sinir_kurus"] or 0)

    def _denenir_mi(self, rng: random.Random, hesap, tutar: int, zorla: bool) -> bool:
        return zorla or self._kullanilabilir(hesap) >= tutar or rng.random() < YETMEYEN_BAKIYEYLE_DENEME

    def uygula(self, olay: PlanliOlay) -> IslemSonucu | None:
        rng = _rng(self.ayar.tohum, "olay", olay.zaman, olay.sira)
        m = olay.musteri_id
        if olay.tur == "HARCAMA":
            return self._harcama(rng, olay)
        if olay.tur == "HAVALE":
            alici, tutar, aciklama, zorla = olay.veri
            gonderen, alan = self._hesap(m, "VADESIZ"), self._hesap(alici, "VADESIZ")
            if gonderen is None or alan is None or not self._denenir_mi(rng, gonderen, tutar, zorla):
                return None
            return self.motor.isle(IslemIstegi(olay.zaman, "HAVALE", "SIMULASYON", gonderen["id"], alan["id"], tutar,
                                               aciklama, musteri_id=m))
        if olay.tur == "MAAS":
            kaynak, tutar, aciklama = olay.veri
            return self.motor.isle(IslemIstegi(olay.zaman, "MAAS", "SIMULASYON", self._sistem_hesabi(kaynak),
                                               self._hesap(m, "VADESIZ")["id"], tutar, aciklama))
        if olay.tur == "FATURA":
            is_yeri, tutar = olay.veri
            hesap = self.db.execute("SELECT hesap_id, ad FROM is_yerleri WHERE id = ?", (is_yeri,)).fetchone()
            # Fatura otomatik ödeme talimatıyla ödenir; bakiye yetmese de denenir ve reddedilebilir.
            return self.motor.isle(IslemIstegi(olay.zaman, "FATURA", "SIMULASYON", self._hesap(m, "VADESIZ")["id"],
                                               hesap["hesap_id"], tutar, f"{hesap['ad']} faturası", musteri_id=m,
                                               is_yeri_id=is_yeri))
        if olay.tur == "KIRA":
            ev_sahibi, tutar = olay.veri
            return self.motor.isle(IslemIstegi(olay.zaman, "KIRA", "SIMULASYON", self._hesap(m, "VADESIZ")["id"],
                                               self._hesap(ev_sahibi, "VADESIZ")["id"], tutar, "Kira ödemesi",
                                               musteri_id=m))
        if olay.tur == "KK_ODEME":
            vadesiz, kredi = self._hesap(m, "VADESIZ"), self._hesap(m, "KREDI_KARTI")
            profil_adi = self.db.execute("SELECT profil FROM musteriler WHERE id = ?", (m,)).fetchone()[0]
            kalan = int(musteri_ozellikleri(self.ayar.tohum, m, profil_adi).aylik_gelir_kurus * KK_ODEMEDE_KALAN_PAY)
            # Devralınan müşteride ziyaretçinin taksitli harcamaları olabilir; otomatik ödeme henüz
            # faturalanmamış taksitleri peşin kapatmaz, yalnız faturalanmış borcu öder.
            import ekstre
            borc = max(-kredi["bakiye_kurus"] - ekstre.gelecek_taksitler(self.db, kredi["id"]), 0)
            tutar = min(borc, vadesiz["bakiye_kurus"] - kalan)
            if tutar <= 0:
                return None
            return self.motor.isle(IslemIstegi(olay.zaman, "KREDI_KARTI_ODEME", "SIMULASYON", vadesiz["id"], kredi["id"],
                                               tutar, "Kredi kartı borç ödemesi", musteri_id=m))
        if olay.tur == "KART_YENILE":
            (kart_id,) = olay.veri
            eski = self.db.execute("SELECT * FROM kartlar WHERE id = ?", (kart_id,)).fetchone()
            yil, ay = map(int, eski["son_kullanma"].split("-"))
            with self.db:
                kart_ekle(self.db, rng, m, eski["hesap_id"], eski["tur"], _ay_ekle(yil, ay, 48), eski["gunluk_limit_kurus"])
            return None
        if olay.tur == "KART_KAYIP":
            kart = self.db.execute(
                "SELECT * FROM kartlar WHERE musteri_id = ? AND tur = 'BANKA' AND durum = 'AKTIF'"
                " ORDER BY son_kullanma DESC, id DESC LIMIT 1", (m,)).fetchone()
            if kart is None:
                return None
            yerel = istanbul_saati(olay.zaman)
            with self.db:
                self.db.execute("UPDATE kartlar SET durum = 'BLOKE' WHERE id = ?", (kart["id"],))
                kart_ekle(self.db, rng, m, kart["hesap_id"], "BANKA", _ay_ekle(yerel.year, yerel.month, 48),
                          kart["gunluk_limit_kurus"])
                self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                (m, olay.zaman, "Kayıp bildirdiğiniz kart kullanıma kapatıldı, yeni kartınız tanımlandı."))
            return None
        if olay.tur == "ISTEK":
            istek_id, ode = olay.veri
            istek = self.db.execute("SELECT * FROM para_istekleri WHERE id = ?", (istek_id,)).fetchone()
            # İstek bu arada geri alınmış olabilir. Ödemek isteyenin bakiyesi yetmezse istek reddedilir.
            if istek is None or istek["durum"] != "BEKLIYOR":
                return None
            # Planlandıktan sonra ödeyecek kişi bir ziyaretçiye devredildiyse isteği artık o yanıtlar.
            if self.db.execute("SELECT ziyaretci_anahtar_ozeti IS NOT NULL FROM musteriler WHERE id = ?",
                               (istek["odeyen_musteri_id"],)).fetchone()[0]:
                return None
            if ode:
                sonuc = istegi_ode(self.motor, self.db, istek, olay.zaman, "SIMULASYON")
                if sonuc.karar != "RET":
                    return sonuc
            istegi_reddet(self.db, istek, olay.zaman)
            return None
        if olay.tur == "TALIMAT":
            return self._talimat(olay)
        if olay.tur == "VADE":
            return vadeli_kapat(self.motor, self.db, olay.zaman, olay.veri[0], bozuldu=False)
        if olay.tur == "KUMBARA_FAIZ":
            return self._kumbara_faizi(olay)
        # Kredi kartı hesap kesimi ve son ödeme hatırlatması.
        if olay.tur in ("EKSTRE", "SON_ODEME"):
            import ekstre
            if olay.tur == "EKSTRE":
                ekstre.ekstre_kes(self.motor, self.db, olay.zaman, olay.veri[0])
            else:
                ekstre.son_odeme_hatirlat(self.db, olay.zaman, olay.veri[0])
            return None
        # Kredi taksiti tahsilatı.
        if olay.tur == "KREDI_TAKSIT":
            import kredi
            kredi.taksit_tahsil(self.motor, self.db, olay.zaman, olay.veri[0])
            return None
        # Serbest çalışan programı: planlanan iş geliri ve aylık maaş.
        if olay.tur == "SERBEST_GELIR":
            import serbest
            s = serbest.katilim(self.db, m)
            if s is None or not s["aktif"]:
                return None
            kaynak_adi, tutar = olay.veri
            return serbest.tahsil_et(self.motor, self.db, olay.zaman, m, kaynak_adi, tutar, "SIMULASYON")
        if olay.tur == "SERBEST_MAAS":
            import serbest
            return serbest.maas_ode(self.motor, self.db, olay.zaman, m)
        # Vadesi gelen faturanın karşı tarafça ödenmesi; alınmış avans ödemeden geri alınır.
        # Aylık maaş önerisi bildirimi.
        if olay.tur == "SERBEST_MAAS_ONERI":
            import serbest
            serbest.maas_onerisi_bildir(self.db, olay.zaman, m)
            return None
        if olay.tur == "SERBEST_FATURA_ODEME":
            import serbest
            return serbest.fatura_ode(self.motor, self.db, olay.zaman, olay.veri[0])
        # Planlı iznin başlangıç sabahında izin fonundan havuza aktarım.
        if olay.tur == "SERBEST_IZIN":
            import izin_fonu
            izin_fonu.izin_baslat(self.motor, self.db, olay.zaman, olay.veri[0])
            return None
        # Geçen ayın KMH kullanımına faiz.
        if olay.tur == "KMH_FAIZ":
            import kmh
            kmh.faiz_isle(self.motor, self.db, olay.zaman, m)
            return None
        # Harcama itirazı inceleme kararı ve gerekirse iade.
        if olay.tur == "ITIRAZ_KARAR":
            import itiraz
            itiraz.karar_ver(self.motor, self.db, olay.zaman, olay.veri[0])
            return None
        raise ValueError(f"Bilinmeyen olay türü: {olay.tur}")

    # Geçen ayın ortalama gün sonu bakiyesine aylık faiz. Açılmadan önceki günlerde bakiye sıfır sayılır.
    def _kumbara_faizi(self, olay: PlanliOlay) -> None:
        (hesap_id,) = olay.veri
        bu_ay = istanbul_saati(olay.zaman).replace(hour=0, minute=0, second=0, microsecond=0)
        gecen_ay = (bu_ay - timedelta(days=1)).replace(day=1)
        bas, bit = int(gecen_ay.timestamp()), int(bu_ay.timestamp())
        brut, stopaj = faiz_hesapla(ortalama_gun_sonu_bakiyesi(self.db, hesap_id, bas, bit), KUMBARA_FAIZI_ONBINDE,
                                    round((bit - bas) / GUN), KUMBARA_STOPAJI_ONBINDE)
        brut, stopaj = faiz_ode(self.motor, self.db, olay.zaman, hesap_id, olay.musteri_id, brut, stopaj, "Kumbara faizi")
        if brut:
            with self.db:
                self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                (olay.musteri_id, olay.zaman, f"Kumbaranıza {kurus_bicimle(brut - stopaj)} net faiz işlendi "
                                                              f"(brüt {kurus_bicimle(brut)}, stopaj {kurus_bicimle(stopaj)})."))

    # Talimatı çalıştırır ve sonucu müşteriye bildirir. Kaldırılmış talimat çalışmaz.
    def _talimat(self, olay: PlanliOlay) -> IslemSonucu | None:
        (talimat_id,) = olay.veri
        t = self.db.execute("SELECT * FROM talimatlar WHERE id = ?", (talimat_id,)).fetchone()
        if t is None or not t["aktif"]:
            return None
        vadesiz = self._hesap(t["musteri_id"], "VADESIZ")["id"]
        if t["tur"] == "HAVALE":
            istek = IslemIstegi(olay.zaman, "HAVALE", "ZIYARETCI", vadesiz, t["alan_hesap_id"], t["tutar_kurus"],
                                f"Düzenli ödeme: {t['aciklama']}", musteri_id=t["musteri_id"])
        else:
            kurum = self.db.execute("SELECT hesap_id FROM is_yerleri WHERE id = ?", (t["is_yeri_id"],)).fetchone()[0]
            tutar = talimat_faturasi(self.ayar.tohum, t["id"], istanbul_saati(olay.zaman).strftime("%Y-%m"))
            istek = IslemIstegi(olay.zaman, "FATURA", "ZIYARETCI", vadesiz, kurum, tutar, t["aciklama"],
                                musteri_id=t["musteri_id"], is_yeri_id=t["is_yeri_id"])
        sonuc = self.motor.isle(istek)
        tutar = kurus_bicimle(istek.tutar_kurus)
        if sonuc.karar == "RET":
            nedenler = "; ".join(s.mesaj for s in sonuc.kural_sonuclari if s.seviye == "RET")
            mesaj = f"Düzenli ödeme talimatınız ({t['aciklama']}, {tutar}) gerçekleşmedi: {nedenler}"
        else:
            mesaj = f"Düzenli ödeme talimatınızla {tutar} ödendi: {t['aciklama']}"
        with self.db:
            self.db.execute("INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
                            (t["musteri_id"], sonuc.islem_id, olay.zaman, mesaj))
        return sonuc

    def _harcama(self, rng: random.Random, olay: PlanliOlay) -> IslemSonucu | None:
        is_yeri, tutar, tercih, zorla = olay.veri
        ay = istanbul_saati(olay.zaman).strftime("%Y-%m")
        if tercih == "ESKI":
            # Müşteri cüzdanındaki eski kartla (bloke veya süresi dolmuş) ödeme dener; böyle bir kartı yoksa normal kartını kullanır.
            kart = self.db.execute(
                "SELECT * FROM kartlar WHERE musteri_id = ? AND (durum = 'BLOKE' OR son_kullanma < ?)"
                " ORDER BY id DESC LIMIT 1", (olay.musteri_id, ay)).fetchone()
            if kart is not None:
                zorla = True
        else:
            kart = None
        if kart is None:
            tur = "KREDI" if tercih == "KREDI" else "BANKA"
            kart = self.db.execute(
                "SELECT * FROM kartlar WHERE musteri_id = ? AND tur = ? AND durum = 'AKTIF' AND son_kullanma >= ?"
                " ORDER BY son_kullanma DESC, id DESC LIMIT 1", (olay.musteri_id, tur, ay)).fetchone()
            if kart is None:
                return None
        hesap = self.db.execute("SELECT id, bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE id = ?",
                                (kart["hesap_id"],)).fetchone()
        if not self._denenir_mi(rng, hesap, tutar, zorla):
            return None
        yer = self.db.execute("SELECT hesap_id, ad FROM is_yerleri WHERE id = ?", (is_yeri,)).fetchone()
        return self.motor.isle(IslemIstegi(olay.zaman, "KART_HARCAMA", "SIMULASYON", hesap["id"], yer["hesap_id"], tutar,
                                           yer["ad"], musteri_id=olay.musteri_id, kart_id=kart["id"], is_yeri_id=is_yeri))


# İsteği öder. Ziyaretçi yanıtladığında da sanal müşteri ödediğinde de aynı yoldan geçer.
# Havale reddedilirse istek beklemeye devam eder; sonuç çağırana döner.
def istegi_ode(motor: IslemMotoru, db: sqlite3.Connection, istek, zaman: int, kaynak: str) -> IslemSonucu:
    def vadesiz(musteri_id: int) -> int:
        return db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (musteri_id,)).fetchone()[0]
    sonuc = motor.isle(IslemIstegi(zaman, "HAVALE", kaynak, vadesiz(istek["odeyen_musteri_id"]),
                                   vadesiz(istek["isteyen_musteri_id"]), istek["tutar_kurus"],
                                   f"Para isteği: {istek['aciklama']}", musteri_id=istek["odeyen_musteri_id"]))
    if sonuc.karar != "RET":
        with db:
            db.execute("UPDATE para_istekleri SET durum = 'ODENDI', sonuc_zamani = ?, islem_id = ? WHERE id = ?",
                       (zaman, sonuc.islem_id, istek["id"]))
    return sonuc


# İsteği reddeder ve isteyene haber verir.
def istegi_reddet(db: sqlite3.Connection, istek, zaman: int) -> None:
    with db:
        db.execute("UPDATE para_istekleri SET durum = 'REDDEDILDI', sonuc_zamani = ? WHERE id = ?", (zaman, istek["id"]))
        db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                   (istek["isteyen_musteri_id"], zaman,
                    f"{kurus_bicimle(istek['tutar_kurus'])} tutarındaki para isteğiniz reddedildi."))



# Vadeli hesabı kapatır. Vadesinde kapanırsa faiz ödenir ve stopaj kesilir; bozulursa faiz ödenmez.
# Hesaptaki bütün para vadesiz hesaba döner.
def vadeli_kapat(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, hesap_id: int, bozuldu: bool) -> IslemSonucu | None:
    v = db.execute("SELECT * FROM vadeli_hesaplar WHERE hesap_id = ?", (hesap_id,)).fetchone()
    if v is None or v["durum"] != "ACIK":
        return None
    brut = stopaj = 0
    if not bozuldu:
        brut, stopaj = faiz_hesapla(v["anapara_kurus"], v["yillik_faiz_onbinde"], v["vade_gun"], v["stopaj_onbinde"])
        brut, stopaj = faiz_ode(motor, db, zaman, hesap_id, v["musteri_id"], brut, stopaj, "Vadeli hesap faizi")
    vadesiz = db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (v["musteri_id"],)).fetchone()[0]
    bakiye = db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0]
    sonuc = motor.isle(IslemIstegi(zaman, "VADELI", "SIMULASYON", hesap_id, vadesiz, bakiye,
                                   "Vadeli hesap bozuldu" if bozuldu else "Vadeli hesap vadesi doldu"))
    with db:
        db.execute("UPDATE vadeli_hesaplar SET durum = ?, brut_faiz_kurus = ?, stopaj_kurus = ?, kapanis = ? WHERE hesap_id = ?",
                   ("BOZULDU" if bozuldu else "KAPANDI", brut, stopaj, zaman, hesap_id))
        mesaj = (f"Vadeli hesabınız bozuldu, {kurus_bicimle(bakiye)} faizsiz olarak vadesiz hesabınıza döndü." if bozuldu
                 else f"Vadeli hesabınızın vadesi doldu: {kurus_bicimle(bakiye)} vadesiz hesabınıza geçti "
                      f"(net faiz {kurus_bicimle(brut - stopaj)}, stopaj {kurus_bicimle(stopaj)}).")
        db.execute("INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
                   (v["musteri_id"], sonuc.islem_id, zaman, mesaj))
    return sonuc


# ---------------------------------------------------------------------------
# Geçmişin üretilmesi
# ---------------------------------------------------------------------------

def gecmisi_uret(ayar: DunyaAyarlari, ilerleme=None) -> sqlite3.Connection:
    """Dünyayı kurar ve geçmiş günleri baştan sona işler. Bellekteki veritabanını döner.
    Bellekte çalışmak, her işlemde diske yazmaktan çok daha hızlıdır; sonuç istenirse dosyaya yedeklenir."""
    db = veritabani.baglan()
    motor = IslemMotoru(db)
    dunyayi_kur(db, motor, ayar)
    planlayici = Planlayici(db, ayar)
    uygulayici = Uygulayici(db, motor, ayar)
    for gun in range(ayar.gecmis_gun):
        gun_baslangici = ayar.gecmis_baslangici + gun * GUN
        for olay in planlayici.gunu_planla(gun_baslangici):
            uygulayici.uygula(olay)
        if ilerleme:
            ilerleme(gun + 1, ayar.gecmis_gun)
    # Başlangıç anının kendisi canlı simülasyona kalır; geçmiş ondan bir saniye öncesine kadar işlenmiştir.
    with db:
        db.execute("INSERT OR REPLACE INTO simulasyon_durumu VALUES ('son_islenen_zaman', ?)", (str(ayar.baslangic - 1),))
    return db


def dosyaya_yaz(db: sqlite3.Connection, yol: Path) -> None:
    yol = Path(yol)
    for ek in ("", "-wal", "-shm"):
        Path(str(yol) + ek).unlink(missing_ok=True)
    hedef = sqlite3.connect(yol)
    # Temel dosya yalnızca okunur ve kopyalanır; WAL günlüğüne gerek yoktur. Çalışma kopyası kendi WAL ayarını yapar.
    db.backup(hedef)
    hedef.execute("PRAGMA journal_mode = DELETE")
    hedef.close()


def main() -> None:
    import argparse

    # Windows konsolunda Türkçe karakterler bozulmasın.
    sys.stdout.reconfigure(encoding="utf-8")
    # Geliştirmede hızlı deneme için daha küçük bir dünya üretilebilir.
    secenekler = argparse.ArgumentParser(description="Bankanın sentetik geçmişini üretir.")
    secenekler.add_argument("cikti", nargs="?", default=str(Path(__file__).resolve().parent / "banka.sqlite"))
    secenekler.add_argument("--musteri", type=int, default=DunyaAyarlari.musteri_sayisi, help="müşteri sayısı (varsayılan 1000)")
    secenekler.add_argument("--gun", type=int, default=DunyaAyarlari.gecmis_gun, help="geçmiş gün sayısı (varsayılan 365)")
    argumanlar = secenekler.parse_args()
    cikti = Path(argumanlar.cikti)
    ayar = DunyaAyarlari(musteri_sayisi=argumanlar.musteri, gecmis_gun=argumanlar.gun)
    bas = time.monotonic()

    def ilerleme(gun: int, toplam: int) -> None:
        if gun % 30 == 0 or gun == toplam:
            print(f"  {gun}/{toplam} gün ({time.monotonic() - bas:.0f} sn)", flush=True)

    print(f"{ayar.musteri_sayisi} müşteri, {ayar.gecmis_gun} günlük geçmiş üretiliyor...", flush=True)
    db = gecmisi_uret(ayar, ilerleme)
    dosyaya_yaz(db, cikti)
    sayilar = {k: db.execute(f"SELECT COUNT(*) FROM {k}").fetchone()[0] for k in ("musteriler", "islemler", "kayitlar", "uyarilar")}
    kararlar = dict(db.execute("SELECT karar, COUNT(*) FROM islemler GROUP BY karar").fetchall())
    print(f"Bitti: {sayilar}, kararlar: {kararlar}, {time.monotonic() - bas:.0f} sn -> {cikti}")


if __name__ == "__main__":
    main()
