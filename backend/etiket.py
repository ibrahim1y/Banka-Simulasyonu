# Gider etiketleri.
#
# Müşteri hesabından çıkan bir işleme kendi etiketini verir (ör. "Kira", "Spor", "Tatil"). İsterse etiket aynı alıcıya
# giden eski ve yeni bütün işlemlere kural olarak uygulanır; kartla harcamada alıcı iş yerinin hesabı olduğu için kural aynı iş
# yerindeki harcamaları kapsar. İşleme elle verilen etiket kuraldan önce gelir. Etiketleme bir ziyaretçi olayıdır,
# günlükten yeniden kurulumda sonuç aynı kalır.
import sqlite3
from datetime import timedelta

from islem_motoru import GecersizIstek
from para import istanbul_saati

EN_FAZLA_ETIKET = 30
EN_UZUN_ETIKET = 24


def etiket_temizle(etiket: str | None) -> str | None:
    if etiket is None:
        return None
    if not isinstance(etiket, str):
        raise GecersizIstek("Etiket metin olmalı")
    temiz = " ".join(etiket.split())
    if not temiz:
        return None
    if len(temiz) > EN_UZUN_ETIKET:
        raise GecersizIstek(f"Etiket en fazla {EN_UZUN_ETIKET} karakter olabilir")
    return temiz


def _hesaplar(db: sqlite3.Connection, musteri_id: int) -> set[int]:
    return {s[0] for s in db.execute("SELECT id FROM hesaplar WHERE musteri_id = ?", (musteri_id,))}


def gider_islemi(db: sqlite3.Connection, musteri_id: int, islem_id: int) -> sqlite3.Row:
    """Müşterinin kendi hesabından başka birine giden, reddedilmemiş işlemi döner; değilse GecersizIstek."""
    satir = db.execute("SELECT id, gonderen_hesap_id, alan_hesap_id, karar FROM islemler WHERE id = ?", (islem_id,)).fetchone()
    hesaplar = _hesaplar(db, musteri_id)
    if satir is None or satir["gonderen_hesap_id"] not in hesaplar:
        raise GecersizIstek("İşlem bulunamadı")
    if satir["alan_hesap_id"] in hesaplar:
        raise GecersizIstek("Kendi hesaplarınız arasındaki aktarımlar etiketlenmez")
    if satir["karar"] == "RET":
        raise GecersizIstek("Reddedilen işlem etiketlenmez")
    return satir


def etiket_adlari(db: sqlite3.Connection, musteri_id: int) -> list[str]:
    return [s[0] for s in db.execute("SELECT etiket FROM islem_etiketleri WHERE musteri_id = ?"
                                     " UNION SELECT etiket FROM etiket_kurallari WHERE musteri_id = ? ORDER BY 1",
                                     (musteri_id, musteri_id))]


def uygula(db: sqlite3.Connection, musteri_id: int, islem_id: int, etiket: str | None, kural: bool) -> None:
    """İşlemin etiketini koyar ya da (etiket boşsa) kaldırır. kural True ise aynı alıcının kuralı da güncellenir."""
    islem = gider_islemi(db, musteri_id, islem_id)
    etiket = etiket_temizle(etiket)
    if etiket is not None and etiket not in etiket_adlari(db, musteri_id) and len(etiket_adlari(db, musteri_id)) >= EN_FAZLA_ETIKET:
        raise GecersizIstek(f"En fazla {EN_FAZLA_ETIKET} farklı etiket kullanılabilir")
    if etiket is None:
        db.execute("DELETE FROM islem_etiketleri WHERE musteri_id = ? AND islem_id = ?", (musteri_id, islem_id))
        if kural:
            db.execute("DELETE FROM etiket_kurallari WHERE musteri_id = ? AND alan_hesap_id = ?", (musteri_id, islem["alan_hesap_id"]))
        return
    db.execute("INSERT INTO islem_etiketleri (musteri_id, islem_id, etiket) VALUES (?, ?, ?)"
               " ON CONFLICT (musteri_id, islem_id) DO UPDATE SET etiket = excluded.etiket", (musteri_id, islem_id, etiket))
    if kural:
        db.execute("INSERT INTO etiket_kurallari (musteri_id, alan_hesap_id, etiket) VALUES (?, ?, ?)"
                   " ON CONFLICT (musteri_id, alan_hesap_id) DO UPDATE SET etiket = excluded.etiket",
                   (musteri_id, islem["alan_hesap_id"], etiket))


def kural_sil(db: sqlite3.Connection, musteri_id: int, alan_hesap_id: int) -> None:
    db.execute("DELETE FROM etiket_kurallari WHERE musteri_id = ? AND alan_hesap_id = ?", (musteri_id, alan_hesap_id))


def islemlere_ekle(db: sqlite3.Connection, musteri_id: int, islemler: list[dict]) -> list[dict]:
    """Biçimlenmiş işlem listesine 'etiket' ve 'etiket_kuraldan' alanlarını ekler. Yalnız müşterinin giderleri etiket alır."""
    if not islemler:
        return islemler
    hesaplar = _hesaplar(db, musteri_id)
    kimlikler = [i["id"] for i in islemler]
    yer = ",".join("?" * len(kimlikler))
    elle = dict(db.execute(f"SELECT islem_id, etiket FROM islem_etiketleri WHERE musteri_id = ? AND islem_id IN ({yer})",
                           (musteri_id, *kimlikler)).fetchall())
    kurallar = dict(db.execute("SELECT alan_hesap_id, etiket FROM etiket_kurallari WHERE musteri_id = ?", (musteri_id,)).fetchall())
    for i in islemler:
        gider = i["gonderen"]["hesap_id"] in hesaplar and i["alan"]["hesap_id"] not in hesaplar and i["karar"] != "RET"
        i["etiketlenebilir"] = gider
        etiket = elle.get(i["id"]) if gider else None
        kuraldan = etiket is None and gider and i["alan"]["hesap_id"] in kurallar
        i["etiket"] = kurallar[i["alan"]["hesap_id"]] if kuraldan else etiket
        i["etiket_kuraldan"] = kuraldan
    return islemler


def _ay_basi(zaman: int, geri: int = 0) -> int:
    yerel = istanbul_saati(zaman).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    for _ in range(geri):
        yerel = (yerel - timedelta(days=1)).replace(day=1)
    return int(yerel.timestamp())


def _toplamlar(db: sqlite3.Connection, musteri_id: int, bas: int, bit: int) -> tuple[dict[str, int], int]:
    hesaplar = sorted(_hesaplar(db, musteri_id)) or [-1]
    yer = ",".join("?" * len(hesaplar))
    satirlar = db.execute(
        f"SELECT COALESCE(e.etiket, k.etiket) AS etiket, SUM(i.tutar_kurus) FROM islemler i"
        f" LEFT JOIN islem_etiketleri e ON e.musteri_id = ? AND e.islem_id = i.id"
        f" LEFT JOIN etiket_kurallari k ON k.musteri_id = ? AND k.alan_hesap_id = i.alan_hesap_id"
        f" WHERE i.gonderen_hesap_id IN ({yer}) AND i.alan_hesap_id NOT IN ({yer}) AND i.karar <> 'RET'"
        f" AND i.zaman >= ? AND i.zaman < ? GROUP BY 1",
        (musteri_id, musteri_id, *hesaplar, *hesaplar, bas, bit)).fetchall()
    etiketli = {s[0]: s[1] for s in satirlar if s[0] is not None}
    etiketsiz = sum(s[1] for s in satirlar if s[0] is None)
    return etiketli, etiketsiz


def ozet(db: sqlite3.Connection, musteri_id: int, zaman: int) -> dict:
    """Bu ay ve geçen ay etiket başına gider, etiketsiz gider, kurallar ve etiket adları."""
    bu_ay_basi, gecen_ay_basi = _ay_basi(zaman), _ay_basi(zaman, 1)
    bu_ay, bu_ay_etiketsiz = _toplamlar(db, musteri_id, bu_ay_basi, zaman + 1)
    gecen_ay, gecen_ay_etiketsiz = _toplamlar(db, musteri_id, gecen_ay_basi, bu_ay_basi)
    adlar = etiket_adlari(db, musteri_id)
    satirlar = sorted(({"etiket": a, "bu_ay_kurus": bu_ay.get(a, 0), "gecen_ay_kurus": gecen_ay.get(a, 0)} for a in adlar),
                      key=lambda s: (-s["bu_ay_kurus"], -s["gecen_ay_kurus"], s["etiket"]))
    kurallar = [{"alan_hesap_id": s["alan_hesap_id"], "alici": s["alici"], "etiket": s["etiket"]} for s in db.execute(
        "SELECT k.alan_hesap_id, k.etiket, COALESCE(m.ad || ' ' || m.soyad, h.ad) AS alici FROM etiket_kurallari k"
        " JOIN hesaplar h ON h.id = k.alan_hesap_id LEFT JOIN musteriler m ON m.id = h.musteri_id"
        " WHERE k.musteri_id = ? ORDER BY k.etiket, alici", (musteri_id,))]
    return {"etiketler": satirlar, "etiketsiz": {"bu_ay_kurus": bu_ay_etiketsiz, "gecen_ay_kurus": gecen_ay_etiketsiz},
            "kurallar": kurallar, "en_fazla": EN_FAZLA_ETIKET, "en_uzun": EN_UZUN_ETIKET}
