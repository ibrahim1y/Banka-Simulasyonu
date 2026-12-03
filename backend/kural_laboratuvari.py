# Kural laboratuvarı. Uyarı kurallarının eşikleri değiştirilirse geçmiş işlemlerde kaç uyarı çıkacağını hesaplar.
#
# Her işlem için kuralların baktığı ölçüler (gece saati, son dakikalardaki işlem sayısı, aynı alıcıya havale sayısı,
# geçmiş ortalama) bir kez ölçülür; eşikler bu ölçülere uygulanır. Ölçüler, işlemin kaydedildiği andaki gibi
# yalnızca ondan önce kaydedilmiş işlemlere bakar. Böylece mevcut eşiklerle hesaplanan sonuç, işlemlerin kayıtlı
# uyarılarıyla aynı çıkar.
#
# Deneme yalnızca okur; bankanın çalışan kuralları değişmez. Pencere uzunlukları ve geçmiş gün sayısı sabittir,
# yalnızca eşikler değiştirilebilir.
import sqlite3
import threading
from dataclasses import asdict, dataclass, replace

from islem_motoru import GUN, MUSTERI_CIKISLARI, KuralAyarlari
from para import istanbul_saati

GUN_SECENEKLERI = (1, 3, 7)
ORNEK_SAYISI = 10
OLAGANDISI_TURLERI = ("KART_HARCAMA", "HAVALE", "YATIRIM_GONDER")


@dataclass(frozen=True)
class Alan:
    anahtar: str
    ad: str
    kural: str
    birim: str  # "kat", "kurus", "adet" veya "saat"
    en_az: int
    en_cok: int


ALANLAR = (
    Alan("olagandisi_carpan", "Olağandışı tutar çarpanı (aynı kategori)", "OLAGANDISI_TUTAR", "kat", 1, 50),
    Alan("olagandisi_genel_carpan", "Olağandışı tutar çarpanı (genel)", "OLAGANDISI_TUTAR", "kat", 1, 100),
    Alan("olagandisi_en_az_tutar_kurus", "Olağandışı sayılacak en düşük tutar", "OLAGANDISI_TUTAR", "kurus", 0, 1_000_000_00),
    Alan("olagandisi_en_az_gecmis_islem", "Karşılaştırma için gereken geçmiş işlem", "OLAGANDISI_TUTAR", "adet", 1, 50),
    Alan("sik_islem_siniri", "10 dakikada izin verilen işlem", "SIK_ISLEM", "adet", 1, 50),
    Alan("gece_baslangic_saati", "Gece başlangıcı", "GECE_YUKSEK_TUTAR", "saat", 0, 23),
    Alan("gece_bitis_saati", "Gece bitişi", "GECE_YUKSEK_TUTAR", "saat", 1, 24),
    Alan("gece_yuksek_tutar_kurus", "Gece yüksek tutar eşiği", "GECE_YUKSEK_TUTAR", "kurus", 0, 1_000_000_00),
    Alan("tekrarli_havale_siniri", "1 saatte aynı alıcıya izin verilen havale", "TEKRARLI_HAVALE", "adet", 1, 20),
)
KURAL_ADLARI = {"OLAGANDISI_TUTAR": "Olağandışı tutar", "SIK_ISLEM": "Sık işlem", "GECE_YUKSEK_TUTAR": "Gece yüksek tutar",
                "TEKRARLI_HAVALE": "Tekrarlı havale"}


class GecersizAyar(ValueError):
    pass


def ayarlari_birlestir(mevcut: KuralAyarlari, degisen: dict) -> KuralAyarlari:
    """Değişen eşikleri sınırlarına göre denetleyip mevcut ayarların üzerine yazar."""
    alanlar = {a.anahtar: a for a in ALANLAR}
    for anahtar, deger in degisen.items():
        alan = alanlar.get(anahtar)
        if alan is None:
            raise GecersizAyar(f"Bilinmeyen ayar: {anahtar}")
        if isinstance(deger, bool) or not isinstance(deger, int) or not alan.en_az <= deger <= alan.en_cok:
            raise GecersizAyar(f"{alan.ad} {alan.en_az} ile {alan.en_cok} arasında bir tam sayı olmalı")
    yeni = replace(mevcut, **degisen)
    if yeni.gece_baslangic_saati >= yeni.gece_bitis_saati:
        raise GecersizAyar("Gece başlangıcı bitişinden önce olmalı")
    return yeni


def _olcumler(db: sqlite3.Connection, a: KuralAyarlari, bas: int, bit: int) -> list[dict]:
    """Aralıktaki müşteri çıkışlarının ölçüleri. Her ölçü yalnızca işlemden önce kaydedilmiş işlemlere bakar (daha küçük id).
    Müşterilerin geçmiş işlemleri bir kez okunur ve ölçüler bellekte hesaplanır; işlem başına sorgu atmaktan çok daha hızlıdır."""
    turler = ",".join("?" * len(MUSTERI_CIKISLARI))
    satirlar = db.execute(
        "SELECT i.id, i.zaman, i.tur, i.musteri_id, i.gonderen_hesap_id, i.alan_hesap_id, i.is_yeri_id, i.tutar_kurus,"
        " m.ad || ' ' || m.soyad AS musteri_ad FROM islemler i LEFT JOIN musteriler m ON m.id = i.musteri_id"
        f" WHERE i.musteri_id IS NOT NULL AND i.tur IN ({turler}) AND i.zaman > ? AND i.zaman <= ? ORDER BY i.id",
        (*MUSTERI_CIKISLARI, bas, bit)).fetchall()
    # Geçmiş ortalama için gereken en eski andan bu yana, müşterisi olan bütün işlemler (müşteri başına, id sırasıyla).
    gecmis: dict[int, list] = {}
    for g in db.execute(
            "SELECT i.id, i.zaman, i.tur, i.musteri_id, i.karar, i.tutar_kurus, y.kategori FROM islemler i"
            " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id WHERE i.musteri_id IS NOT NULL AND i.zaman >= ? ORDER BY i.id",
            (bas - a.olagandisi_gecmis_gun * GUN - GUN,)):
        gecmis.setdefault(g["musteri_id"], []).append(g)
    kategoriler = dict(db.execute("SELECT id, kategori FROM is_yerleri").fetchall())

    sonuc = []
    for s in satirlar:
        o = dict(s)
        t = s["zaman"]
        o["saat"] = istanbul_saati(t).hour
        onceki = [g for g in gecmis.get(s["musteri_id"], ()) if g["id"] < s["id"]]
        o["sik"] = sum(1 for g in onceki if t - a.sik_islem_pencere_sn < g["zaman"] <= t)
        # Aynı alıcıya havale, gönderen hesaba göre sayılır; müşterinin işlemlerinden bağımsız olabileceği için sorgulanır.
        o["tekrar"] = db.execute(
            "SELECT COUNT(*) FROM islemler WHERE gonderen_hesap_id = ? AND alan_hesap_id = ? AND tur = 'HAVALE'"
            " AND karar <> 'RET' AND zaman > ? AND zaman <= ? AND id < ?",
            (s["gonderen_hesap_id"], s["alan_hesap_id"], t - a.tekrarli_havale_pencere_sn, t, s["id"]),
        ).fetchone()[0] if s["tur"] == "HAVALE" else 0
        o["kategori"] = o["genel"] = (0, None)
        if s["tur"] in OLAGANDISI_TURLERI:
            alt = t - a.olagandisi_gecmis_gun * GUN
            uygun = [g for g in onceki if g["tur"] == s["tur"] and g["karar"] != "RET" and alt <= g["zaman"] < t]
            if s["tur"] == "KART_HARCAMA" and s["is_yeri_id"] is not None:
                kategori = kategoriler.get(s["is_yeri_id"])
                o["kategori"] = _ortalama([g["tutar_kurus"] for g in uygun if g["kategori"] == kategori])
            o["genel"] = _ortalama([g["tutar_kurus"] for g in uygun])
        sonuc.append(o)
    return sonuc


def _ortalama(tutarlar: list[int]) -> tuple[int, float | None]:
    return len(tutarlar), (sum(tutarlar) / len(tutarlar) if tutarlar else None)


def kurallari_uygula(o: dict, a: KuralAyarlari) -> list[str]:
    """Bir işlemin ölçülerine eşikleri uygular; işlem motorundaki uyarı kurallarıyla aynı kararı verir."""
    kurallar = []
    if o["tur"] in OLAGANDISI_TURLERI and o["tutar_kurus"] >= a.olagandisi_en_az_tutar_kurus:
        adet, ortalama = o["kategori"]
        carpan = a.olagandisi_carpan
        if adet < a.olagandisi_en_az_gecmis_islem:
            adet, ortalama = o["genel"]
            carpan = a.olagandisi_genel_carpan if o["tur"] == "KART_HARCAMA" else a.olagandisi_carpan
        if adet >= a.olagandisi_en_az_gecmis_islem and o["tutar_kurus"] > ortalama * carpan:
            kurallar.append("OLAGANDISI_TUTAR")
    if o["sik"] >= a.sik_islem_siniri:
        kurallar.append("SIK_ISLEM")
    if a.gece_baslangic_saati <= o["saat"] < a.gece_bitis_saati and o["tutar_kurus"] >= a.gece_yuksek_tutar_kurus:
        kurallar.append("GECE_YUKSEK_TUTAR")
    if o["tur"] == "HAVALE" and o["tekrar"] >= a.tekrarli_havale_siniri:
        kurallar.append("TEKRARLI_HAVALE")
    return kurallar


# Son ölçüm saklanır; aynı aralık için eşikler art arda denenirken ölçüm tekrarlanmaz.
_onbellek: dict = {}
_onbellek_kilidi = threading.Lock()


def dene(db: sqlite3.Connection, mevcut: KuralAyarlari, gun: int, degisen: dict) -> dict:
    if gun not in GUN_SECENEKLERI:
        raise GecersizAyar(f"Gün {', '.join(map(str, GUN_SECENEKLERI))} değerlerinden biri olmalı")
    yeni = ayarlari_birlestir(mevcut, degisen)
    bit = int(db.execute("SELECT deger FROM simulasyon_durumu WHERE anahtar = 'son_islenen_zaman'").fetchone()[0])
    son_id = db.execute("SELECT COALESCE(MAX(id), 0) FROM islemler").fetchone()[0]
    anahtar = (gun, bit, son_id)
    with _onbellek_kilidi:
        if _onbellek.get("anahtar") != anahtar:
            _onbellek.clear()
            _onbellek.update(anahtar=anahtar, olcumler=_olcumler(db, mevcut, bit - gun * GUN, bit))
        olcumler = _onbellek["olcumler"]

    sayilar = {k: [0, 0] for k in KURAL_ADLARI}
    isaretli = [0, 0]
    yeni_isaretlenen, artik_isaretlenmeyen = [], []
    for o in olcumler:
        once, sonra = kurallari_uygula(o, mevcut), kurallari_uygula(o, yeni)
        for k in once:
            sayilar[k][0] += 1
        for k in sonra:
            sayilar[k][1] += 1
        isaretli[0] += bool(once)
        isaretli[1] += bool(sonra)
        ornek = {"id": o["id"], "zaman": o["zaman"], "tur": o["tur"], "tutar_kurus": o["tutar_kurus"],
                 "musteri_ad": o["musteri_ad"]}
        if sonra and not once:
            yeni_isaretlenen.append({**ornek, "kurallar": sonra})
        elif once and not sonra:
            artik_isaretlenmeyen.append({**ornek, "kurallar": once})
    return {
        "gun": gun, "islem_sayisi": len(olcumler),
        "kurallar": [{"kural": k, "ad": ad, "mevcut": sayilar[k][0], "yeni": sayilar[k][1]} for k, ad in KURAL_ADLARI.items()],
        "isaretli": {"mevcut": isaretli[0], "yeni": isaretli[1]},
        # En yeni örnekler önce gösterilir.
        "yeni_isaretlenen": yeni_isaretlenen[::-1][:ORNEK_SAYISI],
        "artik_isaretlenmeyen": artik_isaretlenmeyen[::-1][:ORNEK_SAYISI],
    }


def ayar_tanimlari(mevcut: KuralAyarlari) -> dict:
    degerler = asdict(mevcut)
    return {"ayarlar": {a.anahtar: degerler[a.anahtar] for a in ALANLAR}, "alanlar": [asdict(a) for a in ALANLAR],
            "gun_secenekleri": list(GUN_SECENEKLERI)}
