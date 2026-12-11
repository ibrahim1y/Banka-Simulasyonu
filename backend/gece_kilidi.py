# Gece kilidi.
#
# Müşteri bir saat aralığı ve tutar eşiği seçer. Aralık içinde eşiği aşan havaleler ve internet alışverişleri
# reddedilir. Gece yarısını aşan aralıklar (ör. 23:00-07:00) desteklenir. Kural işlem motorunda uygulanır; ayarın
# değişmesi bir ziyaretçi olayı olduğu için günlükten yeniden kurulumda sonuç aynı kalır.
import sqlite3

from islem_motoru import GUN, GecersizIstek
from para import istanbul_saati, kurus_bicimle

TL = 100
VARSAYILAN = {"aktif": False, "baslangic_saat": 0, "bitis_saat": 7, "esik_kurus": 1_000 * TL}
ESIK_ARALIGI_KURUS = (0, 100_000 * TL)
KURAL = "GECE_KILIDI"


def ayar(db: sqlite3.Connection, musteri_id: int) -> dict:
    satir = db.execute("SELECT aktif, baslangic_saat, bitis_saat, esik_kurus FROM gece_kilitleri WHERE musteri_id = ?",
                       (musteri_id,)).fetchone()
    if satir is None:
        return dict(VARSAYILAN)
    return {"aktif": bool(satir["aktif"]), "baslangic_saat": satir["baslangic_saat"], "bitis_saat": satir["bitis_saat"],
            "esik_kurus": satir["esik_kurus"]}


def denetle(veri: dict) -> None:
    if not isinstance(veri.get("aktif"), bool):
        raise GecersizIstek("Gece kilidinin açık ya da kapalı olduğu belirtilmeli")
    for alan in ("baslangic_saat", "bitis_saat"):
        if not isinstance(veri.get(alan), int) or not 0 <= veri[alan] <= 23:
            raise GecersizIstek("Saatler 0 ile 23 arasında olmalı")
    if veri["baslangic_saat"] == veri["bitis_saat"]:
        raise GecersizIstek("Başlangıç ve bitiş saati aynı olamaz")
    if not ESIK_ARALIGI_KURUS[0] <= veri.get("esik_kurus", -1) <= ESIK_ARALIGI_KURUS[1]:
        raise GecersizIstek(f"Eşik 0 ile {kurus_bicimle(ESIK_ARALIGI_KURUS[1])} arasında olmalı")


def aralikta(baslangic: int, bitis: int, saat: int) -> bool:
    """Saat [baslangic, bitis) aralığında mı? Aralık gece yarısını aşabilir."""
    return baslangic <= saat < bitis if baslangic < bitis else saat >= baslangic or saat < bitis


def engeller_mi(db: sqlite3.Connection, musteri_id: int | None, zaman: int, tutar: int) -> str | None:
    """İşlem gece kilidine takılıyorsa ret mesajı, takılmıyorsa None."""
    if musteri_id is None:
        return None
    a = ayar(db, musteri_id)
    if not a["aktif"] or tutar <= a["esik_kurus"]:
        return None
    if not aralikta(a["baslangic_saat"], a["bitis_saat"], istanbul_saati(zaman).hour):
        return None
    return (f"Gece kilidi: {a['baslangic_saat']:02d}:00-{a['bitis_saat']:02d}:00 arasında "
            f"{kurus_bicimle(a['esik_kurus'])} üstü işlem yapılamaz")


def ozet(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    a = ayar(db, musteri_id)
    engellenenler = db.execute(
        "SELECT i.zaman, i.tur, i.tutar_kurus, i.aciklama FROM uyarilar u JOIN islemler i ON i.id = u.islem_id"
        " JOIN hesaplar h ON h.id = i.gonderen_hesap_id WHERE u.kural = ? AND h.musteri_id = ? AND i.zaman >= ?"
        " ORDER BY i.zaman DESC", (KURAL, musteri_id, simdi - 30 * GUN)).fetchall()
    return {**a, "su_an_kilitli": a["aktif"] and aralikta(a["baslangic_saat"], a["bitis_saat"], istanbul_saati(simdi).hour),
            "esik_araligi_kurus": list(ESIK_ARALIGI_KURUS), "son_30_gun_engellenen": len(engellenenler),
            "son_engellenenler": [dict(r) for r in engellenenler[:5]]}
