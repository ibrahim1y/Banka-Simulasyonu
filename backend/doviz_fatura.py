# Serbest çalışan için dövizli fatura (USD/EUR) desteği.
#
# Yurt dışına hizmet veren serbest çalışan faturayı dolar veya avro cinsinden kesebilir.
# serbest_faturalar tablosundaki TL tutarı kesim günündeki orta kurla hesaplanır; avans bu TL tutarı
# üstünden belirlenir ancak kur riski nedeniyle oran ayrıca %10 azaltılır. Ödeme günü fatura bankanın
# alış kuruyla TL'ye çevrilerek Gelir Havuzu'na aktarılır ve kur farkı kaydedilir.
import sqlite3

import doviz
from islem_motoru import GecersizIstek

# Dövizli fatura sabitleri.
BIRIMLER = ("USD", "EUR")
TUTAR_ARALIGI_SENT = (20_00, 100_000_00)
AVANS_KUR_PAYI_ONBINDE = 1_000


# Sent cinsinden döviz tutarını binlik nokta ve ondalık virgülle biçimler.
def sent_bicimle(sent: int, birim: str) -> str:
    """200000, 'USD' -> '2.000,00 USD', -2550, 'EUR' -> '-25,50 EUR'"""
    isaret = "-" if sent < 0 else ""
    tam, kalan = divmod(abs(sent), 100)
    return f"{isaret}{tam:,}".replace(",", ".") + f",{kalan:02d} {birim}"


# Döviz birimi ve sent aralığını denetler.
def _denetle(birim: str, tutar_sent: int) -> None:
    if birim not in BIRIMLER:
        raise GecersizIstek("Geçersiz döviz birimi; USD veya EUR olmalı")
    if isinstance(tutar_sent, bool) or not isinstance(tutar_sent, int) or not (
        TUTAR_ARALIGI_SENT[0] <= tutar_sent <= TUTAR_ARALIGI_SENT[1]
    ):
        raise GecersizIstek(
            f"Döviz fatura tutarı {sent_bicimle(TUTAR_ARALIGI_SENT[0], birim)} ile "
            f"{sent_bicimle(TUTAR_ARALIGI_SENT[1], birim)} arasında olmalı"
        )


# Verilen faturanın döviz bilgisini döner; TL faturasıysa None.
def bilgi(db: sqlite3.Connection, fatura_id: int):
    return db.execute(
        "SELECT * FROM serbest_doviz_faturalari WHERE fatura_id = ?",
        (fatura_id,),
    ).fetchone()


# Fatura açılmadan önce kesim günündeki orta kurla TL karşılığını hesaplar.
def tl_karsiligi(birim: str, tutar_sent: int, zaman: int) -> int:
    _denetle(birim, tutar_sent)
    return tutar_sent * doviz.orta_kur(birim, zaman) // 100


# Dövizli fatura satırını kesim günündeki orta kurla veritabanına kaydeder.
def kes(db: sqlite3.Connection, zaman: int, fatura_id: int, birim: str, tutar_sent: int) -> int:
    _denetle(birim, tutar_sent)
    kur = doviz.orta_kur(birim, zaman)
    sorgu = (
        "INSERT INTO serbest_doviz_faturalari (fatura_id, birim, tutar_sent, kesim_kuru_kurus)"
        " VALUES (?, ?, ?, ?)"
    )
    if db.in_transaction:
        db.execute(sorgu, (fatura_id, birim, tutar_sent, kur))
    else:
        with db:
            db.execute(sorgu, (fatura_id, birim, tutar_sent, kur))
    return tutar_sent * kur // 100


# Ödeme günü bankanın alış kuruyla tahsil edilecek TL tutarını hesaplar.
def tahsil_tutari(db: sqlite3.Connection, fatura_id: int, zaman: int) -> int | None:
    d = bilgi(db, fatura_id)
    if d is None:
        return None
    alis, _ = doviz.kurlar(d["birim"], zaman)
    return d["tutar_sent"] * alis // 100


# Tahsil edilen dövizli faturanın alış kurunu ve TL tutarını kaydeder.
def tahsil_kaydet(db: sqlite3.Connection, fatura_id: int, zaman: int, tahsil_kurus: int) -> None:
    d = bilgi(db, fatura_id)
    if d is None:
        return
    alis, _ = doviz.kurlar(d["birim"], zaman)
    sorgu = (
        "UPDATE serbest_doviz_faturalari SET tahsil_kuru_kurus = ?, tahsil_tutar_kurus = ?"
        " WHERE fatura_id = ?"
    )
    if db.in_transaction:
        db.execute(sorgu, (alis, tahsil_kurus, fatura_id))
    else:
        with db:
            db.execute(sorgu, (alis, tahsil_kurus, fatura_id))


# Dövizli faturalarda kur riski payı düşülmüş avans çarpanını döner.
def avans_carpani_onbinde(db: sqlite3.Connection, fatura_id: int) -> int:
    return 10_000 - AVANS_KUR_PAYI_ONBINDE if bilgi(db, fatura_id) is not None else 10_000


# Fatura listesi satırı için döviz, güncel kur ve kur farkı alanlarını üretir.
def liste_alanlari(db: sqlite3.Connection, fatura, simdi: int) -> dict | None:
    d = bilgi(db, fatura["id"])
    if d is None:
        return None
    if fatura["durum"] == "ODENDI" and d["tahsil_kuru_kurus"] is not None:
        guncel_kur = d["tahsil_kuru_kurus"]
        guncel_tl = (
            d["tahsil_tutar_kurus"]
            if d["tahsil_tutar_kurus"] is not None
            else d["tutar_sent"] * guncel_kur // 100
        )
    else:
        guncel_kur = doviz.kurlar(d["birim"], simdi)[0]
        guncel_tl = d["tutar_sent"] * guncel_kur // 100
    return {
        "birim": d["birim"],
        "tutar_sent": d["tutar_sent"],
        "kesim_kuru_kurus": d["kesim_kuru_kurus"],
        "guncel_kur_kurus": guncel_kur,
        "guncel_tl_kurus": guncel_tl,
        "kur_farki_kurus": guncel_tl - fatura["tutar_kurus"],
        "tahsil_kuru_kurus": d["tahsil_kuru_kurus"],
        "tahsil_tutar_kurus": d["tahsil_tutar_kurus"],
    }


# Açık döviz faturalarının birim bazında toplamını ve günlük kurları döner.
def ozet(db: sqlite3.Connection, m: int, simdi: int) -> dict:
    kurlar_listesi = []
    alis_kurlari: dict[str, int] = {}
    for birim in BIRIMLER:
        alis, satis = doviz.kurlar(birim, simdi)
        alis_kurlari[birim] = alis
        kurlar_listesi.append({"birim": birim, "alis_kurus": alis, "satis_kurus": satis})

    toplamlar: dict[str, dict[str, int]] = {}
    for satir in db.execute(
        "SELECT d.birim, d.tutar_sent, f.tutar_kurus"
        " FROM serbest_doviz_faturalari d"
        " JOIN serbest_faturalar f ON f.id = d.fatura_id"
        " WHERE f.musteri_id = ? AND f.durum = 'BEKLIYOR'"
        " ORDER BY d.fatura_id",
        (m,),
    ).fetchall():
        birim = satir["birim"]
        hedef = toplamlar.setdefault(birim, {"tutar_sent": 0, "kesim_tl_kurus": 0, "guncel_tl_kurus": 0})
        hedef["tutar_sent"] += satir["tutar_sent"]
        hedef["kesim_tl_kurus"] += satir["tutar_kurus"]
        hedef["guncel_tl_kurus"] += satir["tutar_sent"] * alis_kurlari[birim] // 100

    acik = []
    for birim in BIRIMLER:
        if birim in toplamlar:
            t = toplamlar[birim]
            acik.append({
                "birim": birim,
                "tutar_sent": t["tutar_sent"],
                "kesim_tl_kurus": t["kesim_tl_kurus"],
                "guncel_tl_kurus": t["guncel_tl_kurus"],
                "kur_farki_kurus": t["guncel_tl_kurus"] - t["kesim_tl_kurus"],
            })
    return {"acik": acik, "kurlar": kurlar_listesi}
