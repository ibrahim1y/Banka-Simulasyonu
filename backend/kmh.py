# Kredili mevduat hesabı (KMH, ek hesap).
#
# Vadesiz hesap, açılan limite kadar eksiye inebilir. Bunun için hesabın alt sınırı eksi limit yapılır; işlem
# motorunun bakiye kuralı başka bir değişiklik gerektirmez. Limit kredi notuna ve düzenli gelire göre belirlenir.
#
# Faiz her ayın ilk günü, geçen ayın gün sonu eksi bakiyeleri üzerinden günlük işletilerek hesaplanır ve faizin
# üstüne KKDF ve BSMV eklenir. Hesap limitin dibindeyse faiz sığdığı kadar alınır; kalanı bekleyen faiz olarak
# tutulur ve sonraki ay ilk iş olarak alınır. Faiz oranları kurgusaldır.
import sqlite3
from datetime import timedelta

from islem_motoru import GUN, GecersizIstek, IslemIstegi, IslemMotoru
from para import istanbul_saati, kurus_bicimle

TL = 100
# Kurgusal aylık akdi faiz ve faizin üstüne eklenen vergiler (on binde bir).
AYLIK_FAIZ_ONBINDE = 425
VERGI_ONBINDE = 3_000
# Not sınıfına göre limitin aylık gelirin kaç katı olabileceği (yüzde). Notu "Az riskli" sınıfının altında kalana
# ya da düzenli geliri olmayana KMH açılmaz.
LIMIT_KATLARI = ((1700, 200), (1500, 150), (1100, 100))
EN_AZ_LIMIT_KURUS = 1_000 * TL
EN_COK_LIMIT_KURUS = 50_000 * TL
LIMIT_ADIMI_KURUS = 500 * TL
FAIZ_GELIRI_HESABI = "KMH Faiz Gelirleri"
VERGI_HESABI = "Vergi Dairesi (KKDF ve BSMV)"
FAIZ_SAATI_SANIYE = 20 * 60
KMH_SIRA_ARALIGI = 9_000_000


def _vadesiz(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT id, bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'"
                      " ORDER BY id LIMIT 1", (musteri_id,)).fetchone()


def kayit(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT * FROM kmh_hesaplari WHERE musteri_id = ?", (musteri_id,)).fetchone()


def en_yuksek_limit(db: sqlite3.Connection, musteri_id: int, simdi: int) -> tuple[int, str | None]:
    """Açılabilecek en yüksek limit ve açılamıyorsa nedeni."""
    import kredi
    notu = kredi.kredi_notu(db, musteri_id, simdi)
    gelir = notu["aylik_gelir_kurus"]
    kat = next((k for alt, k in LIMIT_KATLARI if notu["skor"] >= alt), None)
    if kat is None:
        return 0, f"Kredi notunuz ({notu['skor']}) KMH için yeterli değil; en az 1100 gerekir."
    if gelir <= 0:
        return 0, "Son 3 ayda hesabınıza düzenli gelir gelmediği için KMH açılamıyor."
    limit = min(gelir * kat // 100, EN_COK_LIMIT_KURUS) // LIMIT_ADIMI_KURUS * LIMIT_ADIMI_KURUS
    if limit < EN_AZ_LIMIT_KURUS:
        return 0, f"Gelirinize göre hesaplanan limit {kurus_bicimle(EN_AZ_LIMIT_KURUS)} altında kalıyor."
    return limit, None


def limit_denetimi(db: sqlite3.Connection, musteri_id: int, simdi: int, limit: int) -> None:
    """Yeni limit geçersizse GecersizIstek. Limit düşürmek her zaman serbesttir, yeter ki kullanılan tutarın altına inmesin."""
    if limit < 0 or limit % LIMIT_ADIMI_KURUS:
        raise GecersizIstek(f"Limit {kurus_bicimle(LIMIT_ADIMI_KURUS)} ve katları olmalı")
    vadesiz = _vadesiz(db, musteri_id)
    if vadesiz is None:
        raise GecersizIstek("Vadesiz hesap bulunamadı")
    if vadesiz["bakiye_kurus"] < -limit:
        raise GecersizIstek(f"Kullanılan KMH tutarı ({kurus_bicimle(-vadesiz['bakiye_kurus'])}) yeni limitten büyük")
    if limit == 0:
        return
    if limit < EN_AZ_LIMIT_KURUS:
        raise GecersizIstek(f"Limit en az {kurus_bicimle(EN_AZ_LIMIT_KURUS)} olmalı")
    eski = kayit(db, musteri_id)
    mevcut = eski["limit_kurus"] if eski is not None else 0
    if limit > mevcut:
        en_cok, neden = en_yuksek_limit(db, musteri_id, simdi)
        if neden:
            raise GecersizIstek(neden)
        if limit > en_cok:
            raise GecersizIstek(f"Size açılabilecek en yüksek limit {kurus_bicimle(en_cok)}")


def limit_ayarla(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, limit: int) -> None:
    """KMH'yi açar, limitini değiştirir ya da 0 ile kapatır. Kapatırken bekleyen faiz varsa önce alınır."""
    limit_denetimi(db, musteri_id, zaman, limit)
    eski = kayit(db, musteri_id)
    if limit == 0 and eski is not None and eski["bekleyen_faiz_kurus"] + eski["bekleyen_vergi_kurus"] > 0:
        _bekleyeni_al(motor, db, zaman, musteri_id)
        eski = kayit(db, musteri_id)
        if eski["bekleyen_faiz_kurus"] + eski["bekleyen_vergi_kurus"] > 0:
            raise GecersizIstek("Bekleyen KMH faizi ödenmeden KMH kapatılamaz")
    vadesiz = _vadesiz(db, musteri_id)
    with db:
        db.execute("UPDATE hesaplar SET alt_sinir_kurus = ? WHERE id = ?", (-limit, vadesiz["id"]))
        db.execute("INSERT INTO kmh_hesaplari (musteri_id, limit_kurus, acilis, guncelleme) VALUES (?, ?, ?, ?)"
                   " ON CONFLICT(musteri_id) DO UPDATE SET limit_kurus = excluded.limit_kurus, guncelleme = excluded.guncelleme",
                   (musteri_id, limit, zaman, zaman))


def gun_sonu_borclari(db: sqlite3.Connection, hesap_id: int, bas: int, bit: int) -> list[int]:
    """[bas, bit) aralığındaki her günün sonundaki eksi bakiye (borç olarak, artı sayı). Kayıtlar sondan geri sarılır."""
    bakiye = db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0]
    kayitlar = db.execute("SELECT i.zaman, k.tutar_kurus FROM kayitlar k JOIN islemler i ON i.id = k.islem_id"
                          " WHERE k.hesap_id = ? AND i.zaman >= ? ORDER BY i.zaman DESC", (hesap_id, bas)).fetchall()
    borclar, j = [], 0
    for gun_sonu in reversed([bas + (g + 1) * GUN - 1 for g in range((bit - bas) // GUN)]):
        while j < len(kayitlar) and kayitlar[j]["zaman"] > gun_sonu:
            bakiye -= kayitlar[j]["tutar_kurus"]
            j += 1
        borclar.append(max(-bakiye, 0))
    return borclar[::-1]


def faiz_hesapla(borclar: list[int]) -> tuple[int, int]:
    """Günlük borçlara işleyen faiz ve vergisi. Aylık oran 30 güne bölünerek günlük uygulanır."""
    faiz = sum(borclar) * AYLIK_FAIZ_ONBINDE // (10_000 * 30)
    return faiz, faiz * VERGI_ONBINDE // 10_000


def _ay_araligi(zaman: int) -> tuple[int, int, str]:
    """Zamanın içinde bulunduğu ayın başı, bir önceki ayın başı ve önceki ayın adı (YYYY-AA)."""
    bu_ay = istanbul_saati(zaman).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    gecen = (bu_ay - timedelta(days=1)).replace(day=1)
    return int(gecen.timestamp()), int(bu_ay.timestamp()), gecen.strftime("%Y-%m")


def _al(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, vadesiz_id: int, faiz: int, vergi: int) -> tuple[int, int]:
    """Faizi, sonra vergisini hesabın alt sınırına kadar alır. Alınan faiz ve vergiyi döner."""
    from uretici import acik_sistem_hesabi
    h = db.execute("SELECT bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE id = ?", (vadesiz_id,)).fetchone()
    yer = max(h["bakiye_kurus"] - (h["alt_sinir_kurus"] or 0), 0)
    alinan_faiz = min(faiz, yer)
    alinan_vergi = min(vergi, yer - alinan_faiz)
    for tutar, tur, hesap, aciklama in ((alinan_faiz, "KREDI_FAIZI", FAIZ_GELIRI_HESABI, "KMH faizi"),
                                        (alinan_vergi, "KREDI_VERGISI", VERGI_HESABI, "KMH faizi vergisi (KKDF ve BSMV)")):
        if tutar > 0:
            sonuc = motor.isle(IslemIstegi(zaman, tur, "SIMULASYON", vadesiz_id, acik_sistem_hesabi(db, hesap, zaman),
                                           tutar, aciklama))
            if sonuc.karar == "RET":
                raise RuntimeError(f"{tur} reddedildi")
    return alinan_faiz, alinan_vergi


def _bekleyeni_al(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int) -> None:
    k = kayit(db, musteri_id)
    faiz, vergi = _al(motor, db, zaman, _vadesiz(db, musteri_id)["id"], k["bekleyen_faiz_kurus"], k["bekleyen_vergi_kurus"])
    with db:
        db.execute("UPDATE kmh_hesaplari SET bekleyen_faiz_kurus = bekleyen_faiz_kurus - ?,"
                   " bekleyen_vergi_kurus = bekleyen_vergi_kurus - ? WHERE musteri_id = ?", (faiz, vergi, musteri_id))


def gunu_planla(db: sqlite3.Connection, gun_baslangici: int, ekle_sahip) -> None:
    """Ayın ilk günü, geçen ay KMH'si açık olan ya da bekleyen faizi bulunan müşterilere faiz işlenir."""
    if istanbul_saati(gun_baslangici).day != 1:
        return
    for k in db.execute("SELECT musteri_id FROM kmh_hesaplari WHERE acilis < ? ORDER BY musteri_id", (gun_baslangici,)):
        ekle_sahip(KMH_SIRA_ARALIGI + k["musteri_id"], FAIZ_SAATI_SANIYE, "KMH_FAIZ", k["musteri_id"])


def faiz_isle(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int) -> None:
    k = kayit(db, musteri_id)
    vadesiz = _vadesiz(db, musteri_id)
    if k is None or vadesiz is None:
        return
    bas, bit, donem = _ay_araligi(zaman)
    if db.execute("SELECT 1 FROM kmh_faizleri WHERE musteri_id = ? AND donem = ?", (musteri_id, donem)).fetchone():
        return
    borclar = gun_sonu_borclari(db, vadesiz["id"], bas, bit)
    faiz, vergi = faiz_hesapla(borclar)
    if faiz == 0 and k["bekleyen_faiz_kurus"] + k["bekleyen_vergi_kurus"] == 0:
        return
    toplam_faiz, toplam_vergi = faiz + k["bekleyen_faiz_kurus"], vergi + k["bekleyen_vergi_kurus"]
    alinan_faiz, alinan_vergi = _al(motor, db, zaman, vadesiz["id"], toplam_faiz, toplam_vergi)
    kalan = toplam_faiz - alinan_faiz + toplam_vergi - alinan_vergi
    ortalama = sum(borclar) // len(borclar) if borclar else 0
    mesaj = (f"{donem} dönemi KMH faizi: {kurus_bicimle(faiz)} faiz ve {kurus_bicimle(vergi)} vergi"
             f" (ortalama kullanım {kurus_bicimle(ortalama)}).")
    if kalan:
        mesaj += f" Limitiniz dolu olduğu için {kurus_bicimle(kalan)} bekleyen faiz olarak bir sonraki aya kaldı."
    with db:
        db.execute("UPDATE kmh_hesaplari SET bekleyen_faiz_kurus = ?, bekleyen_vergi_kurus = ? WHERE musteri_id = ?",
                   (toplam_faiz - alinan_faiz, toplam_vergi - alinan_vergi, musteri_id))
        db.execute("INSERT INTO kmh_faizleri (musteri_id, donem, zaman, ortalama_borc_kurus, faiz_kurus, vergi_kurus,"
                   " alinan_kurus) VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (musteri_id, donem, zaman, ortalama, faiz, vergi, alinan_faiz + alinan_vergi))
        db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (musteri_id, zaman, mesaj))


def ozet(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    import kredi
    k = kayit(db, musteri_id)
    vadesiz = _vadesiz(db, musteri_id)
    limit = k["limit_kurus"] if k is not None else 0
    kullanilan = max(-vadesiz["bakiye_kurus"], 0) if vadesiz else 0
    en_cok, neden = en_yuksek_limit(db, musteri_id, simdi)
    ay_basi = int(istanbul_saati(simdi).replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    gun_sayisi = (simdi - ay_basi) // GUN
    bu_ay_faiz, bu_ay_vergi = faiz_hesapla(gun_sonu_borclari(db, vadesiz["id"], ay_basi, ay_basi + gun_sayisi * GUN)) \
        if vadesiz and gun_sayisi else (0, 0)
    # Serbest çalışan, Gelir Havuzu'nda para dururken KMH kullanıyorsa uyarılır.
    havuz = db.execute("SELECT h.bakiye_kurus FROM serbest_calisanlar s JOIN hesaplar h ON h.id = s.havuz_hesap_id"
                       " WHERE s.musteri_id = ? AND s.aktif = 1", (musteri_id,)).fetchone()
    return {
        "acik": limit > 0,
        "limit_kurus": limit,
        "kullanilan_kurus": kullanilan,
        "kullanilabilir_kurus": max(limit - kullanilan, 0),
        "en_yuksek_limit_kurus": max(en_cok, limit),
        "uygun": neden is None,
        "neden": neden,
        "limit_adimi_kurus": LIMIT_ADIMI_KURUS,
        "en_az_limit_kurus": EN_AZ_LIMIT_KURUS,
        "aylik_faiz_onbinde": AYLIK_FAIZ_ONBINDE,
        "vergi_onbinde": VERGI_ONBINDE,
        # Vergi yardımcı işlevin içinde eklenir; burada yalnızca akdi faiz verilir.
        "yillik_maliyet_onbinde": kredi.yillik_maliyet_onbinde(AYLIK_FAIZ_ONBINDE),
        "bekleyen_kurus": (k["bekleyen_faiz_kurus"] + k["bekleyen_vergi_kurus"]) if k else 0,
        "bu_ay_tahakkuk_kurus": bu_ay_faiz + bu_ay_vergi,
        "havuz_uyarisi": bool(havuz and kullanilan and havuz["bakiye_kurus"] > 0),
        "havuz_kurus": havuz["bakiye_kurus"] if havuz else None,
        "gecmis": [dict(r) for r in db.execute(
            "SELECT donem, zaman, ortalama_borc_kurus, faiz_kurus, vergi_kurus, alinan_kurus FROM kmh_faizleri"
            " WHERE musteri_id = ? ORDER BY zaman DESC LIMIT 12", (musteri_id,))],
    }
