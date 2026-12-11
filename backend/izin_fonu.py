# Serbest çalışan izin fonu ve planlı izin yönetimi.
#
# Serbest çalışanın ücretli izni yoktur. İzin Fonu ayrı bir BIRIKIM hesabıdır; her ay maaş tam ödendiğinde
# Gelir Havuzu'ndan fona hedefe göre bir pay aktarılır. Müşteri ileri bir tarih için izin planladığında,
# iznin başladığı sabah izin haftalarının geliri fondan Gelir Havuzu'na aktarılır ve izin süresince
# simülasyon o müşteri için iş geliri üretmez.
import sqlite3
from datetime import datetime, timedelta

import serbest
from islem_motoru import GUN, GecersizIstek, IslemIstegi, IslemMotoru
from para import ISTANBUL, istanbul_saati, kurus_bicimle

# İzin fonu sabitleri ve planlama aralığı.
HEDEF_HAFTA_ARALIGI = (1, 6)
IZIN_EN_COK_ILERI_GUN = 365
IZIN_SAATI = 7
IZIN_SIRA_ARALIGI = 9_500_000
FON_ADI = "İzin Fonu"


# Müşterinin izin fonu kaydını güncel bakiyesiyle birlikte getirir.
def fon(db: sqlite3.Connection, musteri_id: int):
    return db.execute(
        "SELECT f.*, h.bakiye_kurus FROM serbest_izin_fonlari f"
        " JOIN hesaplar h ON h.id = f.hesap_id WHERE f.musteri_id = ?",
        (musteri_id,),
    ).fetchone()


# Maaş ve hedef haftaya göre toplam fon hedefi ve aylık ayrılacak pay.
def hedef_kurus(maas_kurus: int, hedef_hafta: int) -> int:
    return serbest.haftalik(maas_kurus) * hedef_hafta


def aylik_pay(maas_kurus: int, hedef_hafta: int) -> int:
    return serbest.haftalik(maas_kurus) * hedef_hafta // 12


# İzin fonu ayarını açar, günceller veya katkıyı durdurur.
def ayar_ver(db: sqlite3.Connection, zaman: int, musteri_id: int, veri: dict) -> None:
    from uretici import hesap_ac

    s = serbest.katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        raise GecersizIstek("Serbest çalışan programına katılmadınız")
    aktif = veri.get("aktif")
    if not isinstance(aktif, bool):
        raise GecersizIstek("Geçersiz izin fonu ayarı")
    hedef_hafta = veri.get("hedef_hafta")
    if isinstance(hedef_hafta, bool) or not isinstance(hedef_hafta, int) or not (
        HEDEF_HAFTA_ARALIGI[0] <= hedef_hafta <= HEDEF_HAFTA_ARALIGI[1]
    ):
        raise GecersizIstek(
            f"Hedef izin süresi {HEDEF_HAFTA_ARALIGI[0]} ile {HEDEF_HAFTA_ARALIGI[1]} hafta arasında olmalı"
        )
    eski = fon(db, musteri_id)
    with db:
        hesap_id = (
            eski["hesap_id"]
            if eski is not None
            else hesap_ac(db, "BIRIKIM", FON_ADI, "MUSTERI", zaman, musteri_id, 0)
        )
        db.execute(
            "INSERT INTO serbest_izin_fonlari (musteri_id, hesap_id, aktif, hedef_hafta, guncelleme)"
            " VALUES (?, ?, ?, ?, ?)"
            " ON CONFLICT(musteri_id) DO UPDATE SET aktif = excluded.aktif,"
            " hedef_hafta = excluded.hedef_hafta, guncelleme = excluded.guncelleme",
            (musteri_id, hesap_id, int(aktif), hedef_hafta, zaman),
        )


# Tam maaş ödendikten sonra tampon korunuyorsa havuzdan izin fonuna aylık pay aktarır.
def maas_sonrasi_pay(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int) -> None:
    f = fon(db, musteri_id)
    s = serbest.katilim(db, musteri_id)
    if f is None or not f["aktif"] or s is None or not s["aktif"]:
        return
    hedef = hedef_kurus(s["maas_kurus"], f["hedef_hafta"])
    pay = min(aylik_pay(s["maas_kurus"], f["hedef_hafta"]), hedef - f["bakiye_kurus"])
    if pay <= 0:
        return
    if s["havuz_kurus"] - pay < serbest.TAMPON_ALT_HAFTA * serbest.haftalik(s["maas_kurus"]):
        serbest._bildir(db, musteri_id, zaman, "Tampon korunması için bu ay izin fonuna pay ayrılmadı.")
        return
    sonuc = motor.isle(
        IslemIstegi(
            zaman, "KUMBARA", "SIMULASYON", s["havuz_hesap_id"], f["hesap_id"], pay,
            "İzin fonu payı", musteri_id=musteri_id,
        )
    )
    if sonuc.karar == "RET":
        return
    yeni_bakiye = f["bakiye_kurus"] + pay
    serbest._bildir(
        db, musteri_id, zaman,
        f"İzin fonunuza {kurus_bicimle(pay)} ayrıldı (fon: {kurus_bicimle(yeni_bakiye)} / hedef {kurus_bicimle(hedef)}).",
        sonuc.islem_id,
    )


# İleri tarihli yeni bir izin planlar; çakışma ve tarih sınırlarını denetler.
def izin_planla(db: sqlite3.Connection, zaman: int, musteri_id: int, veri: dict) -> dict:
    s = serbest.katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        raise GecersizIstek("Serbest çalışan programına katılmadınız")
    f = fon(db, musteri_id)
    if f is None:
        raise GecersizIstek("Önce izin fonunu açmalısınız")
    hafta = veri.get("hafta")
    if isinstance(hafta, bool) or not isinstance(hafta, int) or not 1 <= hafta <= f["hedef_hafta"]:
        raise GecersizIstek(f"İzin süresi 1 ile {f['hedef_hafta']} hafta arasında olmalı")
    tarih = veri.get("baslangic_gun")
    if not isinstance(tarih, str) or len(tarih) != 10:
        raise GecersizIstek("Geçersiz başlangıç tarihi")
    try:
        bas_dt = datetime.strptime(tarih, "%Y-%m-%d").replace(tzinfo=ISTANBUL)
    except ValueError as hata:
        raise GecersizIstek("Geçersiz başlangıç tarihi") from hata
    baslangic = int(bas_dt.timestamp())
    bugun_dt = istanbul_saati(zaman).replace(hour=0, minute=0, second=0, microsecond=0)
    yarin = int((bugun_dt + timedelta(days=1)).timestamp())
    en_son = int((bugun_dt + timedelta(days=IZIN_EN_COK_ILERI_GUN)).timestamp())
    if baslangic < yarin:
        raise GecersizIstek("İzin başlangıcı en erken yarın olabilir")
    if baslangic > en_son:
        raise GecersizIstek(f"İzin en fazla {IZIN_EN_COK_ILERI_GUN} gün ileriye planlanabilir")
    bitis = baslangic + hafta * 7 * GUN
    cakisan = db.execute(
        "SELECT 1 FROM serbest_izinler WHERE musteri_id = ? AND durum = 'PLANLI'"
        " AND baslangic < ? AND baslangic + hafta * 7 * ? > ? LIMIT 1",
        (musteri_id, bitis, GUN, baslangic),
    ).fetchone()
    if cakisan is not None:
        raise GecersizIstek("Bu tarihlerde zaten planlı bir izniniz var")
    with db:
        izin_id = db.execute(
            "INSERT INTO serbest_izinler (musteri_id, baslangic, hafta, durum, odenen_kurus, olusturma)"
            " VALUES (?, ?, ?, 'PLANLI', 0, ?)",
            (musteri_id, baslangic, hafta, zaman),
        ).lastrowid
    return {"izin_id": izin_id}


# Henüz başlamamış planlı izni iptal eder.
def izin_iptal(db: sqlite3.Connection, zaman: int, musteri_id: int, izin_id: int) -> None:
    izin = db.execute(
        "SELECT * FROM serbest_izinler WHERE id = ? AND musteri_id = ?",
        (izin_id, musteri_id),
    ).fetchone()
    if izin is None:
        raise GecersizIstek("İzin bulunamadı")
    if izin["durum"] != "PLANLI":
        raise GecersizIstek("İzin artık planlı değil")
    if zaman >= izin["baslangic"]:
        raise GecersizIstek("Başlamış izin iptal edilemez")
    with db:
        db.execute("UPDATE serbest_izinler SET durum = 'IPTAL' WHERE id = ?", (izin_id,))


# Bugün başlayacak ve gün başlamadan önce oluşturulmuş planlı izinleri planlar.
def gunu_planla(db: sqlite3.Connection, gun_baslangici: int, ekle_sahip) -> None:
    for izin in db.execute(
        "SELECT id, musteri_id FROM serbest_izinler"
        " WHERE baslangic = ? AND durum = 'PLANLI' AND olusturma < ? ORDER BY id",
        (gun_baslangici, gun_baslangici),
    ).fetchall():
        ekle_sahip(IZIN_SIRA_ARALIGI + izin["id"], IZIN_SAATI * 3600, "SERBEST_IZIN", izin["musteri_id"], izin["id"])


# İzin başladığı sabah izin haftalarının gelirini fondan Gelir Havuzu'na aktarır.
def izin_baslat(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, izin_id: int) -> None:
    izin = db.execute("SELECT * FROM serbest_izinler WHERE id = ?", (izin_id,)).fetchone()
    if izin is None or izin["durum"] != "PLANLI":
        return
    m = izin["musteri_id"]
    s = serbest.katilim(db, m)
    f = fon(db, m)
    if s is None or not s["aktif"] or f is None:
        with db:
            db.execute("UPDATE serbest_izinler SET durum = 'IPTAL' WHERE id = ?", (izin_id,))
        return
    istenen = izin["hafta"] * serbest.haftalik(s["maas_kurus"])
    odenecek = min(istenen, max(f["bakiye_kurus"], 0))
    sonuc = None
    if odenecek > 0:
        sonuc = motor.isle(
            IslemIstegi(
                zaman, "KUMBARA", "SIMULASYON", f["hesap_id"], s["havuz_hesap_id"], odenecek,
                "İzin haftalarının geliri (İzin Fonu)", musteri_id=m,
            )
        )
        if sonuc.karar == "RET":
            odenecek = 0
    with db:
        db.execute(
            "UPDATE serbest_izinler SET durum = 'KULLANILDI', odenen_kurus = ? WHERE id = ?",
            (odenecek, izin_id),
        )
    if odenecek >= istenen:
        mesaj = (
            f"İyi tatiller! {izin['hafta']} haftalık izniniz başladı; {kurus_bicimle(odenecek)} "
            "İzin Fonu'ndan Gelir Havuzu'na aktarıldı, maaşınız aksamaz."
        )
    else:
        mesaj = (
            f"İyi tatiller! {izin['hafta']} haftalık izniniz başladı; {kurus_bicimle(odenecek)} "
            f"İzin Fonu'ndan Gelir Havuzu'na aktarıldı (hedeflenen {kurus_bicimle(istenen)} tutarının "
            "tamamı fonda birikmediği için eksik kaldı)."
        )
    serbest._bildir(db, m, zaman, mesaj, sonuc.islem_id if sonuc is not None and odenecek > 0 else None)


# Müşterinin verilen gün başlangıcında izin aralığında olup olmadığını döner.
def izinde_mi(db: sqlite3.Connection, musteri_id: int, gun_baslangici: int) -> bool:
    satir = db.execute(
        "SELECT 1 FROM serbest_izinler WHERE musteri_id = ? AND durum IN ('KULLANILDI', 'PLANLI')"
        " AND baslangic <= ? AND baslangic + hafta * 7 * ? > ? LIMIT 1",
        (musteri_id, gun_baslangici, GUN, gun_baslangici),
    ).fetchone()
    return satir is not None


# Programdan ayrılırken fon bakiyesini vadesize döndürür, planlı izinleri iptal eder.
def kapanis(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, vadesiz_id: int) -> None:
    f = fon(db, musteri_id)
    if f is None:
        return
    if f["bakiye_kurus"] > 0:
        motor.isle(
            IslemIstegi(
                zaman, "KUMBARA", "ZIYARETCI", f["hesap_id"], vadesiz_id, f["bakiye_kurus"],
                "İzin Fonu kapanış aktarımı", musteri_id=musteri_id,
            )
        )
    with db:
        db.execute(
            "UPDATE serbest_izinler SET durum = 'IPTAL' WHERE musteri_id = ? AND durum = 'PLANLI'",
            (musteri_id,),
        )
        db.execute(
            "UPDATE serbest_izin_fonlari SET aktif = 0, guncelleme = ? WHERE musteri_id = ?",
            (zaman, musteri_id),
        )


# Serbest çalışan özeti için izin fonu ve son 10 izin bilgisini döner.
def ozet(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    f = fon(db, musteri_id)
    if f is None:
        return {"acik": False, "hedef_hafta_araligi": list(HEDEF_HAFTA_ARALIGI), "izinler": []}
    s = serbest.katilim(db, musteri_id)
    maas = s["maas_kurus"] if s is not None else 0
    h = serbest.haftalik(maas)
    bugun = int(istanbul_saati(simdi).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    izinler = [
        {
            "id": r["id"],
            "baslangic": r["baslangic"],
            "bitis": r["baslangic"] + r["hafta"] * 7 * GUN,
            "hafta": r["hafta"],
            "durum": r["durum"],
            "odenen_kurus": r["odenen_kurus"],
        }
        for r in db.execute(
            "SELECT id, baslangic, hafta, durum, odenen_kurus FROM serbest_izinler"
            " WHERE musteri_id = ? ORDER BY baslangic DESC, id DESC LIMIT 10",
            (musteri_id,),
        )
    ]
    return {
        "acik": True,
        "aktif": bool(f["aktif"]),
        "hedef_hafta": f["hedef_hafta"],
        "hesap_id": f["hesap_id"],
        "bakiye_kurus": f["bakiye_kurus"],
        "hedef_kurus": hedef_kurus(maas, f["hedef_hafta"]),
        "aylik_pay_kurus": aylik_pay(maas, f["hedef_hafta"]),
        "karsilanan_hafta_onda": max(f["bakiye_kurus"], 0) * 10 // h if h > 0 else 0,
        "hedef_hafta_araligi": list(HEDEF_HAFTA_ARALIGI),
        "izinde": izinde_mi(db, musteri_id, bugun),
        "izinler": izinler,
    }
