# Ortak hesap.
#
# Bir müşteri ortak hesap açar; hesap sahibin adına açılan bir birikim hesabıdır. Sahip davet kodunu paylaşır, diğer
# müşteriler kodla katılır (sahip dahil en fazla 4 kişi). Her üye kendi vadesizinden para koyabilir, hesaptan kendi
# vadesizine para çekebilir ya da başka bir hesaba havale yapabilir. Sahip üyelere aylık harcama limiti koyabilir
# (çekme ve havale toplamı). Hesaptan çıkan para sahibin hesabından çıktığı için motorda müşteri belirtilmeden işlenir;
# işlemi kimin yaptığı ortak_hesap_hareketleri tablosunda tutulur. Sahip hesabı kapatınca kalan bakiye kendi vadesizine geçer.
import re
import sqlite3

from islem_motoru import GecersizIstek, IslemIstegi, IslemMotoru
from isimler import HAVALE_ACIKLAMALARI
from para import istanbul_saati
from uretici import hesap_ac

EN_FAZLA_UYE = 4
EN_FAZLA_HESAP = 2
DAVET_KODU = re.compile(r"ORT-[0-9A-Z]{6}")
HAREKET_TURLERI = ("KOYMA", "CEKME", "HAVALE")


def ad_denetle(ad) -> str:
    temiz = " ".join(str(ad or "").split())
    if not 1 <= len(temiz) <= 30:
        raise GecersizIstek("Hesap adı 1 ile 30 karakter arasında olmalı")
    return temiz


def _vadesiz(db: sqlite3.Connection, musteri_id: int) -> int:
    satir = db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ' ORDER BY id LIMIT 1", (musteri_id,)).fetchone()
    if satir is None:
        raise GecersizIstek("Vadesiz hesap bulunamadı")
    return satir[0]


def _hesap(db: sqlite3.Connection, hesap_id: int) -> sqlite3.Row:
    satir = db.execute("SELECT o.*, h.bakiye_kurus, h.numara FROM ortak_hesaplar o JOIN hesaplar h ON h.id = o.hesap_id"
                       " WHERE o.hesap_id = ? AND o.kapanis IS NULL", (hesap_id,)).fetchone()
    if satir is None:
        raise GecersizIstek("Ortak hesap bulunamadı")
    return satir


def _uye(db: sqlite3.Connection, hesap_id: int, musteri_id: int) -> sqlite3.Row:
    """Müşteri hesabın üyesi değilse hesabın varlığını da belli etmeden reddeder."""
    satir = db.execute("SELECT u.* FROM ortak_hesap_uyeleri u JOIN ortak_hesaplar o ON o.hesap_id = u.hesap_id"
                       " WHERE u.hesap_id = ? AND u.musteri_id = ? AND o.kapanis IS NULL", (hesap_id, musteri_id)).fetchone()
    if satir is None:
        raise GecersizIstek("Ortak hesap bulunamadı")
    return satir


def _sahip(db: sqlite3.Connection, hesap_id: int, musteri_id: int) -> sqlite3.Row:
    uye = _uye(db, hesap_id, musteri_id)
    if uye["rol"] != "SAHIP":
        raise GecersizIstek("Bu işlemi yalnızca hesap sahibi yapabilir")
    return uye


def _ay_basi(zaman: int) -> int:
    return int(istanbul_saati(zaman).replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())


def bu_ay_harcanan(db: sqlite3.Connection, hesap_id: int, musteri_id: int, zaman: int) -> int:
    return db.execute(
        "SELECT COALESCE(SUM(i.tutar_kurus), 0) FROM ortak_hesap_hareketleri r JOIN islemler i ON i.id = r.islem_id"
        " WHERE r.hesap_id = ? AND r.musteri_id = ? AND r.tur IN ('CEKME', 'HAVALE') AND i.karar <> 'RET'"
        " AND i.zaman >= ? AND i.zaman <= ?", (hesap_id, musteri_id, _ay_basi(zaman), zaman)).fetchone()[0]


def ac(db: sqlite3.Connection, zaman: int, musteri_id: int, ad: str, davet_kodu: str) -> int:
    ad = ad_denetle(ad)
    if not DAVET_KODU.fullmatch(davet_kodu or ""):
        raise GecersizIstek("Davet kodu geçersiz")
    sahip_olunan = db.execute("SELECT COUNT(*) FROM ortak_hesaplar WHERE sahip_id = ? AND kapanis IS NULL", (musteri_id,)).fetchone()[0]
    if sahip_olunan >= EN_FAZLA_HESAP:
        raise GecersizIstek(f"En fazla {EN_FAZLA_HESAP} ortak hesap açabilirsiniz")
    with db:
        hesap_id = hesap_ac(db, "BIRIKIM", ad, "MUSTERI", zaman, musteri_id, 0)
        db.execute("INSERT INTO ortak_hesaplar (hesap_id, sahip_id, davet_kodu, olusturma) VALUES (?, ?, ?, ?)",
                   (hesap_id, musteri_id, davet_kodu, zaman))
        db.execute("INSERT INTO ortak_hesap_uyeleri (hesap_id, musteri_id, rol, katilma) VALUES (?, ?, 'SAHIP', ?)",
                   (hesap_id, musteri_id, zaman))
    return hesap_id


def katil(db: sqlite3.Connection, zaman: int, musteri_id: int, davet_kodu: str) -> int:
    kod = "".join(str(davet_kodu or "").split()).upper()
    satir = db.execute("SELECT hesap_id FROM ortak_hesaplar WHERE davet_kodu = ? AND kapanis IS NULL", (kod,)).fetchone()
    if satir is None:
        raise GecersizIstek("Bu davet koduyla açık bir ortak hesap yok")
    hesap_id = satir[0]
    uyeler = [s[0] for s in db.execute("SELECT musteri_id FROM ortak_hesap_uyeleri WHERE hesap_id = ?", (hesap_id,))]
    if musteri_id in uyeler:
        raise GecersizIstek("Zaten bu hesabın üyesisiniz")
    if len(uyeler) >= EN_FAZLA_UYE:
        raise GecersizIstek(f"Ortak hesapta en fazla {EN_FAZLA_UYE} kişi olabilir")
    with db:
        db.execute("INSERT INTO ortak_hesap_uyeleri (hesap_id, musteri_id, rol, katilma) VALUES (?, ?, 'UYE', ?)",
                   (hesap_id, musteri_id, zaman))
    return hesap_id


def _kaydet(db: sqlite3.Connection, sonuc, hesap_id: int, musteri_id: int, tur: str):
    with db:
        db.execute("INSERT INTO ortak_hesap_hareketleri (islem_id, hesap_id, musteri_id, tur) VALUES (?, ?, ?, ?)",
                   (sonuc.islem_id, hesap_id, musteri_id, tur))
    return sonuc


def _limit_denetimi(db: sqlite3.Connection, uye: sqlite3.Row, zaman: int, tutar_kurus: int) -> None:
    limit = uye["aylik_limit_kurus"]
    if limit is not None and bu_ay_harcanan(db, uye["hesap_id"], uye["musteri_id"], zaman) + tutar_kurus > limit:
        raise GecersizIstek("Bu tutar ortak hesaptaki aylık harcama limitinizi aşıyor")


def para_koy(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, hesap_id: int, tutar_kurus: int):
    _uye(db, hesap_id, musteri_id)
    sonuc = motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", _vadesiz(db, musteri_id), hesap_id, tutar_kurus,
                                   "Ortak hesaba para", musteri_id=musteri_id))
    return _kaydet(db, sonuc, hesap_id, musteri_id, "KOYMA")


def cek(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, hesap_id: int, tutar_kurus: int):
    uye = _uye(db, hesap_id, musteri_id)
    _limit_denetimi(db, uye, zaman, tutar_kurus)
    sonuc = motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", hesap_id, _vadesiz(db, musteri_id), tutar_kurus,
                                   "Ortak hesaptan para"))
    return _kaydet(db, sonuc, hesap_id, musteri_id, "CEKME")


def havale(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, hesap_id: int, alici_hesap_no: str,
           tutar_kurus: int, aciklama: str):
    uye = _uye(db, hesap_id, musteri_id)
    if aciklama not in HAVALE_ACIKLAMALARI:
        raise GecersizIstek("Açıklama listeden seçilmeli")
    alici = db.execute("SELECT id, tur FROM hesaplar WHERE numara = ?", ((alici_hesap_no or "").strip().upper(),)).fetchone()
    if alici is None or alici["tur"] != "VADESIZ":
        raise GecersizIstek("Alıcı hesap bulunamadı")
    _limit_denetimi(db, uye, zaman, tutar_kurus)
    sonuc = motor.isle(IslemIstegi(zaman, "HAVALE", "ZIYARETCI", hesap_id, alici["id"], tutar_kurus, aciklama))
    return _kaydet(db, sonuc, hesap_id, musteri_id, "HAVALE")


def limit_ver(db: sqlite3.Connection, musteri_id: int, hesap_id: int, uye_id: int, limit_kurus: int | None) -> None:
    _sahip(db, hesap_id, musteri_id)
    hedef = _uye(db, hesap_id, uye_id)
    if hedef["rol"] == "SAHIP":
        raise GecersizIstek("Hesap sahibine limit konmaz")
    if limit_kurus is not None and not 0 <= limit_kurus <= 1_000_000_00:
        raise GecersizIstek("Limit 0 ile 1.000.000 TL arasında olmalı")
    with db:
        db.execute("UPDATE ortak_hesap_uyeleri SET aylik_limit_kurus = ? WHERE hesap_id = ? AND musteri_id = ?",
                   (limit_kurus, hesap_id, uye_id))


def uye_cikar(db: sqlite3.Connection, musteri_id: int, hesap_id: int, uye_id: int) -> None:
    _sahip(db, hesap_id, musteri_id)
    if _uye(db, hesap_id, uye_id)["rol"] == "SAHIP":
        raise GecersizIstek("Hesap sahibi çıkarılamaz; hesabı kapatabilirsiniz")
    with db:
        db.execute("DELETE FROM ortak_hesap_uyeleri WHERE hesap_id = ? AND musteri_id = ?", (hesap_id, uye_id))


def ayril(db: sqlite3.Connection, musteri_id: int, hesap_id: int) -> None:
    if _uye(db, hesap_id, musteri_id)["rol"] == "SAHIP":
        raise GecersizIstek("Hesap sahibi ayrılamaz; hesabı kapatabilirsiniz")
    with db:
        db.execute("DELETE FROM ortak_hesap_uyeleri WHERE hesap_id = ? AND musteri_id = ?", (hesap_id, musteri_id))


def kapat(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, hesap_id: int) -> None:
    _sahip(db, hesap_id, musteri_id)
    bakiye = _hesap(db, hesap_id)["bakiye_kurus"]
    if bakiye > 0:
        sonuc = motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", hesap_id, _vadesiz(db, musteri_id), bakiye,
                                       "Ortak hesap kapanışı"))
        if sonuc.karar == "RET":
            raise GecersizIstek("Kalan bakiye aktarılamadı, hesap kapatılmadı")
        _kaydet(db, sonuc, hesap_id, musteri_id, "CEKME")
    with db:
        db.execute("UPDATE ortak_hesaplar SET kapanis = ? WHERE hesap_id = ?", (zaman, hesap_id))
        db.execute("DELETE FROM ortak_hesap_uyeleri WHERE hesap_id = ?", (hesap_id,))


def ozet(db: sqlite3.Connection, musteri_id: int, zaman: int) -> dict:
    ay_basi = _ay_basi(zaman)
    hesaplar = []
    for o in db.execute("SELECT o.*, h.bakiye_kurus, h.numara, h.ad, u.rol FROM ortak_hesap_uyeleri u"
                        " JOIN ortak_hesaplar o ON o.hesap_id = u.hesap_id JOIN hesaplar h ON h.id = o.hesap_id"
                        " WHERE u.musteri_id = ? AND o.kapanis IS NULL ORDER BY o.hesap_id", (musteri_id,)).fetchall():
        uyeler = []
        for u in db.execute("SELECT u.musteri_id, u.rol, u.aylik_limit_kurus, m.ad || ' ' || m.soyad AS ad FROM ortak_hesap_uyeleri u"
                            " JOIN musteriler m ON m.id = u.musteri_id WHERE u.hesap_id = ? ORDER BY u.rol = 'UYE', u.katilma",
                            (o["hesap_id"],)).fetchall():
            koydu = db.execute(
                "SELECT COALESCE(SUM(i.tutar_kurus), 0) FROM ortak_hesap_hareketleri r JOIN islemler i ON i.id = r.islem_id"
                " WHERE r.hesap_id = ? AND r.musteri_id = ? AND r.tur = 'KOYMA' AND i.karar <> 'RET' AND i.zaman >= ? AND i.zaman <= ?",
                (o["hesap_id"], u["musteri_id"], ay_basi, zaman)).fetchone()[0]
            uyeler.append({"musteri_id": u["musteri_id"], "ad": u["ad"], "rol": u["rol"], "aylik_limit_kurus": u["aylik_limit_kurus"],
                           "bu_ay_koydu_kurus": koydu, "bu_ay_harcadi_kurus": bu_ay_harcanan(db, o["hesap_id"], u["musteri_id"], zaman)})
        hareketler = [{
            "islem_id": h["islem_id"], "zaman": h["zaman"], "tur": h["tur"], "tutar_kurus": h["tutar_kurus"], "kim": h["kim"],
            "karsi_taraf": h["karsi_taraf"] if h["tur"] == "HAVALE" else None, "aciklama": h["aciklama"], "karar": h["karar"],
        } for h in db.execute(
            "SELECT r.islem_id, r.tur, i.zaman, i.tutar_kurus, i.aciklama, i.karar, m.ad || ' ' || m.soyad AS kim,"
            " COALESCE(am.ad || ' ' || am.soyad, ah.ad) AS karsi_taraf FROM ortak_hesap_hareketleri r"
            " JOIN islemler i ON i.id = r.islem_id JOIN musteriler m ON m.id = r.musteri_id"
            " JOIN hesaplar ah ON ah.id = i.alan_hesap_id LEFT JOIN musteriler am ON am.id = ah.musteri_id"
            " WHERE r.hesap_id = ? ORDER BY r.islem_id DESC LIMIT 20", (o["hesap_id"],))]
        hesaplar.append({
            "hesap_id": o["hesap_id"], "numara": o["numara"], "ad": o["ad"], "bakiye_kurus": o["bakiye_kurus"], "rol": o["rol"],
            "davet_kodu": o["davet_kodu"] if o["rol"] == "SAHIP" else None, "ben_musteri_id": musteri_id,
            "uyeler": uyeler, "hareketler": hareketler,
        })
    return {"hesaplar": hesaplar, "en_fazla_uye": EN_FAZLA_UYE, "en_fazla_hesap": EN_FAZLA_HESAP,
            "havale_aciklamalari": list(HAVALE_ACIKLAMALARI)}
