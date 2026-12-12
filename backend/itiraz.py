# Harcama itirazı (chargeback) arka uç modülü.
#
# Müşteri kendi kartıyla yaptığı bir kart harcamasına 120 gün içinde itiraz eder. Banka itirazı inceler,
# 3 simülasyon günü sonra sabah 11:00'de (İstanbul) deterministik olarak karar verir. Kabul edilen itirazda
# tutar iş yerinden (bakiyesi yetmezse bankanın "İtiraz İadeleri" sistem hesabından) alınıp kartın bağlı
# olduğu hesaba iade edilir.
import hashlib
import sqlite3

from islem_motoru import GUN, GecersizIstek, IslemIstegi, IslemMotoru
from para import gun_baslangici, istanbul_saati, kurus_bicimle
from veritabani import ITIRAZ_NEDENLERI

INCELEME_SURESI_GUN = 3
ITIRAZ_SURESI_GUN = 120
EN_FAZLA_ACIK = 5
EN_UZUN_ACIKLAMA = 280
KARAR_SAATI_SANIYE = 11 * 3600
ITIRAZ_SIRA_ARALIGI = 9_750_000
IADE_HESABI = "İtiraz İadeleri"

# İtiraz nedenlerinin ekranda gösterilen Türkçe karşılıkları.
NEDEN_ADLARI = {
    "TANIMIYORUM": "Bu harcamayı ben yapmadım",
    "MUKERRER": "İki kez çekildi",
    "URUN_GELMEDI": "Ürün veya hizmet gelmedi",
    "IADE_YAPILMADI": "İptal ettim ama iade gelmedi",
    "TUTAR_FARKLI": "Tutar farklı çekildi",
}


# Müşterinin kartlarının bağlı olduğu hesap kimliklerini döner.
def _kart_hesaplari(db: sqlite3.Connection, musteri_id: int) -> set[int]:
    return {s[0] for s in db.execute("SELECT DISTINCT hesap_id FROM kartlar WHERE musteri_id = ?", (musteri_id,))}


# Bir işlemin harcama itirazına uygun olup olmadığını denetler; uygunsa None, değilse Türkçe neden döner.
def itiraz_edilebilir_mi(db: sqlite3.Connection, musteri_id: int, islem, simdi: int) -> str | None:
    if islem["tur"] != "KART_HARCAMA":
        return "Yalnızca kart harcamalarına itiraz edilebilir."
    if islem["karar"] == "RET":
        return "Reddedilen işleme itiraz edilemez."
    gonderen_hesap_id = islem["gonderen"]["hesap_id"] if "gonderen" in islem else islem["gonderen_hesap_id"]
    if gonderen_hesap_id not in _kart_hesaplari(db, musteri_id):
        return "Yalnızca kendi kartınızla yaptığınız harcamalara itiraz edebilirsiniz."
    if "kart_id" in islem.keys():
        kart_id = islem["kart_id"]
        if kart_id is None:
            return "Yalnızca kendi kartınızla yaptığınız harcamalara itiraz edebilirsiniz."
        kart = db.execute("SELECT musteri_id FROM kartlar WHERE id = ?", (kart_id,)).fetchone()
        if kart is None or kart["musteri_id"] != musteri_id:
            return "Yalnızca kendi kartınızla yaptığınız harcamalara itiraz edebilirsiniz."
    if simdi - islem["zaman"] > ITIRAZ_SURESI_GUN * GUN:
        return f"İşlemin üzerinden en fazla {ITIRAZ_SURESI_GUN} gün geçmiş olmalıdır."
    # İade taksitleri geri almadığı için taksitli harcamalara itiraz açılmaz.
    if db.execute("SELECT 1 FROM taksitler WHERE islem_id = ?", (islem["id"],)).fetchone() is not None:
        return "Taksitli harcamalara itiraz edilemez."
    mevcut = db.execute(
        "SELECT 1 FROM harcama_itirazlari WHERE islem_id = ? AND durum <> 'IPTAL' LIMIT 1",
        (islem["id"],),
    ).fetchone()
    if mevcut is not None:
        return "Bu işlem için zaten bir itirazınız var."
    return None


# Yeni harcama itirazı açar, TANIMIYORUM'da istenirse kartı kapatır ve bildirim yazar.
def ac(
    db: sqlite3.Connection,
    zaman: int,
    musteri_id: int,
    islem_id: int,
    neden: str,
    aciklama: str | None = None,
    dogru_tutar_kurus: int | None = None,
    karti_kapat: bool = False,
) -> int:
    islem = db.execute(
        "SELECT i.*, COALESCE(y.ad, i.aciklama) AS is_yeri_adi FROM islemler i"
        " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id WHERE i.id = ?",
        (islem_id,),
    ).fetchone()
    if islem is None:
        raise GecersizIstek("İşlem bulunamadı")
    uygunsuz = itiraz_edilebilir_mi(db, musteri_id, islem, zaman)
    if uygunsuz is not None:
        raise GecersizIstek(uygunsuz)
    acik_sayisi = db.execute(
        "SELECT COUNT(*) FROM harcama_itirazlari WHERE musteri_id = ? AND durum = 'INCELEMEDE'",
        (musteri_id,),
    ).fetchone()[0]
    if acik_sayisi >= EN_FAZLA_ACIK:
        raise GecersizIstek(f"Aynı anda en fazla {EN_FAZLA_ACIK} açık itirazınız olabilir")
    if neden not in ITIRAZ_NEDENLERI:
        raise GecersizIstek("Geçersiz itiraz nedeni")

    if aciklama is not None:
        if not isinstance(aciklama, str):
            raise GecersizIstek("Açıklama metin olmalı")
        aciklama = aciklama.strip() or None
        if aciklama is not None and len(aciklama) > EN_UZUN_ACIKLAMA:
            raise GecersizIstek(f"Açıklama en fazla {EN_UZUN_ACIKLAMA} karakter olabilir")

    if neden == "TUTAR_FARKLI":
        if (
            isinstance(dogru_tutar_kurus, bool)
            or not isinstance(dogru_tutar_kurus, int)
            or not 0 < dogru_tutar_kurus < islem["tutar_kurus"]
        ):
            raise GecersizIstek("Doğru tutar sıfırdan büyük ve işlem tutarından küçük olmalı")
        iade_kurus = islem["tutar_kurus"] - dogru_tutar_kurus
    else:
        dogru_tutar_kurus = None
        iade_kurus = islem["tutar_kurus"]

    karar_zamani = gun_baslangici(zaman) + INCELEME_SURESI_GUN * GUN + KARAR_SAATI_SANIYE
    tarih = istanbul_saati(karar_zamani).strftime("%d.%m.%Y")
    mesaj = f"{islem['is_yeri_adi']} harcamanıza itirazınız alındı; sonuç {tarih} tarihinde bildirilecek."

    with db:
        itiraz_id = db.execute(
            "INSERT INTO harcama_itirazlari (musteri_id, islem_id, neden, aciklama, dogru_tutar_kurus,"
            " iade_kurus, durum, olusturma, karar_zamani) VALUES (?, ?, ?, ?, ?, ?, 'INCELEMEDE', ?, ?)",
            (musteri_id, islem_id, neden, aciklama, dogru_tutar_kurus, iade_kurus, zaman, karar_zamani),
        ).lastrowid
        if neden == "TANIMIYORUM" and karti_kapat and islem["kart_id"] is not None:
            kart = db.execute(
                "SELECT durum FROM kartlar WHERE id = ? AND musteri_id = ?",
                (islem["kart_id"], musteri_id),
            ).fetchone()
            if kart is not None and kart["durum"] != "BLOKE":
                db.execute("UPDATE kartlar SET durum = 'BLOKE' WHERE id = ?", (islem["kart_id"],))
        db.execute(
            "INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
            (musteri_id, islem_id, zaman, mesaj),
        )
    return itiraz_id


# İncelemedeki itirazı müşterinin isteğiyle geri çeker.
def iptal(db: sqlite3.Connection, zaman: int, musteri_id: int, itiraz_id: int) -> None:
    satir = db.execute(
        "SELECT id, durum FROM harcama_itirazlari WHERE id = ? AND musteri_id = ?",
        (itiraz_id, musteri_id),
    ).fetchone()
    if satir is None:
        raise GecersizIstek("İtiraz bulunamadı")
    if satir["durum"] != "INCELEMEDE":
        raise GecersizIstek("Yalnızca incelemedeki itirazlar geri çekilebilir")
    with db:
        db.execute(
            "UPDATE harcama_itirazlari SET durum = 'IPTAL', sonuc_zamani = ? WHERE id = ?",
            (zaman, itiraz_id),
        )


# Karar zamanı bugüne düşen incelemedeki itirazları günlük plana ekler.
def gunu_planla(db: sqlite3.Connection, gun_basi: int, ekle_sahip) -> None:
    for s in db.execute(
        "SELECT id, musteri_id, karar_zamani FROM harcama_itirazlari"
        " WHERE durum = 'INCELEMEDE' AND karar_zamani >= ? AND karar_zamani < ? ORDER BY id",
        (gun_basi, gun_basi + GUN),
    ):
        ekle_sahip(ITIRAZ_SIRA_ARALIGI + s["id"], s["karar_zamani"] - gun_basi, "ITIRAZ_KARAR", s["musteri_id"], s["id"])


# İtirazı deterministik kurallarla sonuçlandırır, kabulde iade yapar ve bildirim gönderir.
def karar_ver(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, itiraz_id: int) -> None:
    satir = db.execute(
        "SELECT h.*, i.zaman AS islem_zamani, i.gonderen_hesap_id AS kart_hesap_id,"
        " i.alan_hesap_id AS is_yeri_hesap_id, i.kart_id, i.is_yeri_id, i.tutar_kurus,"
        " COALESCE(y.ad, i.aciklama) AS is_yeri_adi"
        " FROM harcama_itirazlari h"
        " JOIN islemler i ON i.id = h.islem_id"
        " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id"
        " WHERE h.id = ?",
        (itiraz_id,),
    ).fetchone()
    if satir is None or satir["durum"] != "INCELEMEDE":
        return

    neden = satir["neden"]
    if neden == "MUKERRER":
        baska = db.execute(
            "SELECT 1 FROM islemler WHERE id <> ? AND gonderen_hesap_id = ? AND is_yeri_id = ?"
            " AND tutar_kurus = ? AND tur = 'KART_HARCAMA' AND karar <> 'RET'"
            " AND zaman >= ? AND zaman <= ? LIMIT 1",
            (
                satir["islem_id"],
                satir["kart_hesap_id"],
                satir["is_yeri_id"],
                satir["tutar_kurus"],
                satir["islem_zamani"] - GUN,
                satir["islem_zamani"] + GUN,
            ),
        ).fetchone()
        if baska is not None:
            kabul, sonuc_aciklama = True, "Mükerrer çekim doğrulandı; itiraz kabul edildi."
        else:
            kabul, sonuc_aciklama = False, "Aynı tutarda ikinci bir çekim bulunamadı."
    elif neden == "TANIMIYORUM":
        kabul, sonuc_aciklama = True, "Yetkisiz harcama itirazı kabul edildi."
    else:
        belge_sundu = int(hashlib.sha256(f"itiraz:{satir['islem_id']}".encode()).hexdigest(), 16) % 100 < 30
        if belge_sundu:
            kabul, sonuc_aciklama = False, "İş yeri teslimat/işlem belgesi sundu; itiraz reddedildi."
        else:
            kabul, sonuc_aciklama = True, "İnceleme sonucunda itirazınız kabul edildi."

    if kabul:
        from uretici import acik_sistem_hesabi

        aciklama = f"İtiraz iadesi: {satir['is_yeri_adi']}"
        sonuc = motor.isle(IslemIstegi(
            zaman, "KART_HARCAMA", "SIMULASYON", satir["is_yeri_hesap_id"], satir["kart_hesap_id"],
            satir["iade_kurus"], aciklama, musteri_id=None, kart_id=satir["kart_id"],
            is_yeri_id=satir["is_yeri_id"],
        ))
        if sonuc.karar == "RET":
            sonuc = motor.isle(IslemIstegi(
                zaman, "KART_HARCAMA", "SIMULASYON", acik_sistem_hesabi(db, IADE_HESABI, zaman),
                satir["kart_hesap_id"], satir["iade_kurus"], aciklama, musteri_id=None,
                kart_id=satir["kart_id"], is_yeri_id=satir["is_yeri_id"],
            ))
        iade_islem_id = sonuc.islem_id
        mesaj = (
            f"{satir['is_yeri_adi']} itirazınız kabul edildi, "
            f"{kurus_bicimle(satir['iade_kurus'])} hesabınıza iade edildi."
        )
        with db:
            db.execute(
                "UPDATE harcama_itirazlari SET durum = 'KABUL', sonuc_zamani = ?, sonuc_aciklama = ?,"
                " iade_islem_id = ? WHERE id = ?",
                (zaman, sonuc_aciklama, iade_islem_id, itiraz_id),
            )
            db.execute(
                "INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
                (satir["musteri_id"], iade_islem_id, zaman, mesaj),
            )
    else:
        mesaj = f"{satir['is_yeri_adi']} itirazınız reddedildi: {sonuc_aciklama}"
        with db:
            db.execute(
                "UPDATE harcama_itirazlari SET durum = 'RED', sonuc_zamani = ?, sonuc_aciklama = ? WHERE id = ?",
                (zaman, sonuc_aciklama, itiraz_id),
            )
            db.execute(
                "INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
                (satir["musteri_id"], satir["islem_id"], zaman, mesaj),
            )


# Müşterinin son 50 harcama itirazını işlem özetiyle birlikte döner.
def liste(db: sqlite3.Connection, musteri_id: int) -> list[dict]:
    satirlar = db.execute(
        "SELECT h.id, h.islem_id, h.neden, h.aciklama, h.dogru_tutar_kurus, h.iade_kurus,"
        " h.durum, h.olusturma, h.karar_zamani, h.sonuc_zamani, h.sonuc_aciklama, h.iade_islem_id,"
        " i.zaman AS islem_zamani, i.tutar_kurus AS islem_tutar_kurus,"
        " COALESCE(y.ad, i.aciklama) AS is_yeri_adi, k.numara AS kart_numara"
        " FROM harcama_itirazlari h"
        " JOIN islemler i ON i.id = h.islem_id"
        " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id"
        " LEFT JOIN kartlar k ON k.id = i.kart_id"
        " WHERE h.musteri_id = ? ORDER BY h.id DESC LIMIT 50",
        (musteri_id,),
    ).fetchall()
    return [
        {
            "id": s["id"],
            "islem_id": s["islem_id"],
            "neden": s["neden"],
            "neden_adi": NEDEN_ADLARI.get(s["neden"], s["neden"]),
            "aciklama": s["aciklama"],
            "dogru_tutar_kurus": s["dogru_tutar_kurus"],
            "iade_kurus": s["iade_kurus"],
            "durum": s["durum"],
            "olusturma": s["olusturma"],
            "karar_zamani": s["karar_zamani"],
            "sonuc_zamani": s["sonuc_zamani"],
            "sonuc_aciklama": s["sonuc_aciklama"],
            "iade_islem_id": s["iade_islem_id"],
            "islem_zamani": s["islem_zamani"],
            "islem_tutar_kurus": s["islem_tutar_kurus"],
            "is_yeri_adi": s["is_yeri_adi"],
            "kart_son_4": s["kart_numara"][-4:] if s["kart_numara"] else None,
        }
        for s in satirlar
    ]


# Biçimlenmiş hareket listesine itiraz_edilebilir ve itiraz alanlarını ekler.
def islemlere_ekle(db: sqlite3.Connection, musteri_id: int, hareketler: list[dict], simdi: int) -> list[dict]:
    if not hareketler:
        return hareketler
    kart_hesaplari = _kart_hesaplari(db, musteri_id)
    kimlikler = [h["id"] for h in hareketler]
    yer = ",".join("?" * len(kimlikler))
    itirazlar = {
        s["islem_id"]: {"id": s["id"], "durum": s["durum"]}
        for s in db.execute(
            f"SELECT id, islem_id, durum FROM harcama_itirazlari"
            f" WHERE musteri_id = ? AND durum <> 'IPTAL' AND islem_id IN ({yer}) ORDER BY id",
            (musteri_id, *kimlikler),
        )
    }
    # Taksitli harcamalar itiraz düğmesi almaz.
    taksitli = {s[0] for s in db.execute(f"SELECT islem_id FROM taksitler WHERE islem_id IN ({yer})", kimlikler)}
    for h in hareketler:
        kayit = itirazlar.get(h["id"])
        h["itiraz"] = kayit
        h["itiraz_edilebilir"] = (
            kayit is None
            and h["id"] not in taksitli
            and h["tur"] == "KART_HARCAMA"
            and h["karar"] != "RET"
            and h["gonderen"]["hesap_id"] in kart_hesaplari
            and simdi - h["zaman"] <= ITIRAZ_SURESI_GUN * GUN
        )
    return hareketler
