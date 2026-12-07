# Serbest çalışan programı (gelir havuzu, aylık maaş ve vergi kumbarası).
#
# Düzensiz kazanan müşteri (içerik üreticisi, serbest meslek sahibi, yurt dışına hizmet veren) programa katılınca iki hesap
# açılır: Gelir Havuzu ve Vergi ve Prim Kumbarası. Müşterinin iş gelirleri havuza girer; her gelirden vergi ve prim payı
# anında kumbaraya ayrılır. Ayın seçilen gününde havuzdan vadesiz hesaba sabit bir maaş aktarılır.
#
# Havuzda kalan para tampondur ve maaşın kaç haftasını karşıladığıyla ölçülür. Hedef en az 6 haftalık tampondur.
# Maaş ödendikten sonra tampon 2 haftanın altına inecekse o ay maaş %20 düşük ödenir; havuz boşsa maaş ödenmez.
# Maaş bir kredi değildir, müşterinin kendi parasının düzenli dağıtımıdır.
#
# Önerilen maaş, son tam takvim aylarındaki net iş gelirinin (vergi payı düşülmüş) en düşük %20'lik diliminden hesaplanır.
# Üç tam aydan az geçmiş varsa müşterinin beyan ettiği ortalama aylık gelirden tahmin edilir.
import math
import random
import sqlite3
from datetime import timedelta

from islem_motoru import SAAT, GecersizIstek, IslemIstegi, IslemMotoru, IslemSonucu
from para import istanbul_saati, kurus_bicimle

TL = 100

# Kullanıcı türleri: varsayılan vergi ve prim payı (on binde) ve açıklaması.
TURLER = {
    "ICERIK_URETICISI": (1_500, "İçerik üreticisi", "Özel hesapta %15 stopaj nihai vergidir."),
    "SERBEST_MESLEK": (2_000, "Serbest meslek", "Geçici vergi, KDV ve Bağ-Kur primi için pay ayrılır."),
    "HIZMET_IHRACATI": (1_000, "Yurt dışına hizmet", "Kazanç indirimi nedeniyle pay düşüktür; Bağ-Kur primi için ayrılır."),
}
VERGI_ORANI_ARALIGI = (500, 4_000)  # %5 ile %40 arası
MAAS_ARALIGI_KURUS = (1_000 * TL, 250_000 * TL)
BEKLENEN_GELIR_EN_FAZLA_KURUS = 1_000_000 * TL
TAHSILAT_ARALIGI_KURUS = (100 * TL, 250_000 * TL)
GUNLUK_EN_FAZLA_TAHSILAT = 5

TAMPON_HEDEF_HAFTA = 6
TAMPON_ALT_HAFTA = 2
DUSUK_MAAS_ONBINDE = 8_000  # tampon azaldığında maaşın ödenen kısmı

# İş gelirlerinin geldiği sistem hesabı; ilk kullanımda açılır.
ODEME_HESABI = "Serbest Çalışma Ödemeleri"
# Gelir kaynakları. Planlanan gelirde kaynak, kullanıcı türüne göre ağırlıklı seçilir.
KAYNAKLAR = ("Video platformu reklam geliri", "Sponsorluk anlaşması", "Yurt dışı müşteri ödemesi", "Ajans proje ödemesi",
             "Bireysel müşteri ödemesi")
KAYNAK_AGIRLIKLARI = {
    "ICERIK_URETICISI": (5, 4, 0, 1, 0),
    "SERBEST_MESLEK": (0, 0, 1, 5, 3),
    "HIZMET_IHRACATI": (0, 0, 6, 1, 1),
}

# Planlanan gelirin sıklığı (iş günü başına olasılık) ve tutar dağılımı.
GELIR_OLASILIGI = 0.13
GELIR_DAGILIMI = 0.6
MAAS_SAATI = 8
SERBEST_GELIR_SIRA_ARALIGI = 7_000_000
SERBEST_MAAS_SIRA_ARALIGI = 7_500_000


def haftalik(maas_kurus: int) -> int:
    return maas_kurus * 12 // 52


def tampon_hafta_onda(havuz_kurus: int, maas_kurus: int) -> int:
    """Havuzdaki paranın maaşın kaç haftasını karşıladığı, onda bir hassasiyetle (ör. 63 = 6,3 hafta)."""
    h = haftalik(maas_kurus)
    return max(havuz_kurus, 0) * 10 // h if h > 0 else 0


def katilim(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT s.*, h.bakiye_kurus AS havuz_kurus, v.bakiye_kurus AS vergi_kurus FROM serbest_calisanlar s"
                      " JOIN hesaplar h ON h.id = s.havuz_hesap_id JOIN hesaplar v ON v.id = s.vergi_hesap_id"
                      " WHERE s.musteri_id = ?", (musteri_id,)).fetchone()


def ayar_denetimi(veri: dict) -> None:
    if veri.get("tur") not in TURLER:
        raise GecersizIstek("Geçersiz kullanıcı türü")
    oran = veri.get("vergi_orani_onbinde")
    if not isinstance(oran, int) or not VERGI_ORANI_ARALIGI[0] <= oran <= VERGI_ORANI_ARALIGI[1]:
        raise GecersizIstek("Vergi ve prim payı %5 ile %40 arasında olmalı")
    maas = veri.get("maas_kurus")
    if not isinstance(maas, int) or not MAAS_ARALIGI_KURUS[0] <= maas <= MAAS_ARALIGI_KURUS[1]:
        raise GecersizIstek(f"Maaş {kurus_bicimle(MAAS_ARALIGI_KURUS[0])} ile {kurus_bicimle(MAAS_ARALIGI_KURUS[1])} arasında olmalı")
    gun = veri.get("maas_gunu")
    if not isinstance(gun, int) or not 1 <= gun <= 28:
        raise GecersizIstek("Maaş günü 1 ile 28 arasında olmalı")
    beklenen = veri.get("beklenen_gelir_kurus")
    if not isinstance(beklenen, int) or not 0 <= beklenen <= BEKLENEN_GELIR_EN_FAZLA_KURUS:
        raise GecersizIstek(f"Beklenen aylık gelir en fazla {kurus_bicimle(BEKLENEN_GELIR_EN_FAZLA_KURUS)} olabilir")


def _bildir(db: sqlite3.Connection, musteri_id: int, zaman: int, mesaj: str, islem_id: int | None = None) -> None:
    with db:
        db.execute("INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
                   (musteri_id, islem_id, zaman, mesaj))


def tahsil_et(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, kaynak_adi: str, tutar: int,
              kaynak: str) -> IslemSonucu:
    """İş gelirini havuza alır ve vergi payını kumbaraya ayırır. kaynak, işlemi başlatanı (ZIYARETCI/SIMULASYON) belirtir."""
    from uretici import acik_sistem_hesabi
    s = katilim(db, musteri_id)
    odeyen = acik_sistem_hesabi(db, ODEME_HESABI, zaman)
    sonuc = motor.isle(IslemIstegi(zaman, "MAAS", kaynak, odeyen, s["havuz_hesap_id"], tutar, kaynak_adi))
    if sonuc.karar == "RET":
        return sonuc
    pay = tutar * s["vergi_orani_onbinde"] // 10_000
    if pay > 0:
        motor.isle(IslemIstegi(zaman, "KUMBARA", kaynak, s["havuz_hesap_id"], s["vergi_hesap_id"], pay,
                               "Vergi ve prim payı", musteri_id=musteri_id))
    with db:
        db.execute("INSERT INTO serbest_tahsilatlar (musteri_id, zaman, islem_id, kaynak_adi, tutar_kurus, vergi_payi_kurus,"
                   " elle) VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (musteri_id, zaman, sonuc.islem_id, kaynak_adi, tutar, pay, int(kaynak == "ZIYARETCI")))
    _bildir(db, musteri_id, zaman, f"Gelir Havuzu'na {kurus_bicimle(tutar)} geldi ({kaynak_adi}); "
                                   f"{kurus_bicimle(pay)} vergi ve prim kumbarasına ayrıldı.", sonuc.islem_id)
    return sonuc


def maas_ode(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int,
             kaynak: str = "SIMULASYON") -> IslemSonucu | None:
    """Ayın maaşını havuzdan vadesiz hesaba aktarır. Tampon azalmışsa maaş düşük, havuz boşsa hiç ödenmez."""
    s = katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        return None
    maas, havuz = s["maas_kurus"], s["havuz_kurus"]
    odenecek, durum = maas, "TAM"
    if havuz - maas < TAMPON_ALT_HAFTA * haftalik(maas):
        odenecek, durum = maas * DUSUK_MAAS_ONBINDE // 10_000, "DUSURULDU"
    odenecek = min(odenecek, max(havuz, 0))
    vadesiz = db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (musteri_id,)).fetchone()[0]
    sonuc = None
    if odenecek > 0:
        sonuc = motor.isle(IslemIstegi(zaman, "KUMBARA", kaynak, s["havuz_hesap_id"], vadesiz, odenecek,
                                       "Aylık maaş (Gelir Havuzu)", musteri_id=musteri_id))
        if sonuc.karar == "RET":
            odenecek = 0
    if odenecek == 0:
        durum = "ODENMEDI"
    elif odenecek < maas and durum == "TAM":
        durum = "DUSURULDU"
    with db:
        db.execute("INSERT INTO serbest_maaslar (musteri_id, zaman, istenen_kurus, odenen_kurus, durum) VALUES (?, ?, ?, ?, ?)",
                   (musteri_id, zaman, maas, odenecek, durum))
    if durum == "TAM":
        mesaj = f"Aylık maaşınız {kurus_bicimle(odenecek)} hesabınıza yattı."
    elif durum == "DUSURULDU":
        mesaj = (f"Tampon {TAMPON_ALT_HAFTA} haftanın altına inmesin diye bu ay maaşınız {kurus_bicimle(odenecek)} "
                 f"olarak ödendi (planlanan {kurus_bicimle(maas)}).")
    else:
        mesaj = "Gelir Havuzu'nda para olmadığı için bu ay maaş ödenemedi."
    _bildir(db, musteri_id, zaman, mesaj, sonuc.islem_id if sonuc is not None and odenecek else None)
    return sonuc


def aylik_ozet(db: sqlite3.Connection, musteri_id: int, simdi: int, ay_sayisi: int = 6) -> list[dict]:
    """Son ay_sayisi takvim ayının (bu ay dahil) iş geliri, vergi payı ve ödenen maaşı."""
    bu_ay = istanbul_saati(simdi)
    aylar = []
    yil, ay = bu_ay.year, bu_ay.month
    for _ in range(ay_sayisi):
        aylar.append(f"{yil:04d}-{ay:02d}")
        yil, ay = (yil - 1, 12) if ay == 1 else (yil, ay - 1)
    aylar.reverse()
    ozet = {a: {"ay": a, "gelir_kurus": 0, "vergi_kurus": 0, "maas_kurus": 0} for a in aylar}
    for zaman, tutar, pay in db.execute("SELECT zaman, tutar_kurus, vergi_payi_kurus FROM serbest_tahsilatlar"
                                        " WHERE musteri_id = ?", (musteri_id,)):
        a = istanbul_saati(zaman).strftime("%Y-%m")
        if a in ozet:
            ozet[a]["gelir_kurus"] += tutar
            ozet[a]["vergi_kurus"] += pay
    for zaman, odenen in db.execute("SELECT zaman, odenen_kurus FROM serbest_maaslar WHERE musteri_id = ?", (musteri_id,)):
        a = istanbul_saati(zaman).strftime("%Y-%m")
        if a in ozet:
            ozet[a]["maas_kurus"] += odenen
    return [ozet[a] for a in aylar]


def onerilen_maas(db: sqlite3.Connection, musteri_id: int, simdi: int, beklenen_kurus: int, oran_onbinde: int) -> dict:
    """Taban gelir kuralıyla önerilen maaş ve dayanağı."""
    aylar = aylik_ozet(db, musteri_id, simdi, 13)[:-1]  # bu ay henüz bitmedi
    katilma = db.execute("SELECT katilma FROM serbest_calisanlar WHERE musteri_id = ?", (musteri_id,)).fetchone()
    if katilma is None:
        aylar = []  # henüz katılmamış müşterinin program geçmişi yoktur
    else:
        ilk = istanbul_saati(katilma[0]).strftime("%Y-%m")
        aylar = [a for a in aylar if a["ay"] > ilk]  # katıldığı ay tam değildir
    netler = sorted(a["gelir_kurus"] - a["vergi_kurus"] for a in aylar)
    if len(netler) >= 3:
        taban = netler[math.floor(0.2 * (len(netler) - 1))]
        dayanak = f"Son {len(netler)} ayın en düşük %20'lik dilimindeki net gelir"
    else:
        taban = beklenen_kurus * (10_000 - oran_onbinde) // 10_000 * 7 // 10
        dayanak = "Henüz 3 aylık geçmiş yok; beyan ettiğiniz gelirin vergi payı düşülmüş halinin %70'i"
    tutar = max(min(taban // (100 * TL) * (100 * TL), MAAS_ARALIGI_KURUS[1]), 0)
    return {"tutar_kurus": tutar, "dayanak": dayanak, "ay_sayisi": len(netler)}


def ozet(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    turler = [{"kod": k, "ad": ad, "aciklama": aciklama, "vergi_orani_onbinde": oran} for k, (oran, ad, aciklama) in TURLER.items()]
    sabitler = {"turler": turler, "kaynaklar": list(KAYNAKLAR), "tampon_hedef_hafta": TAMPON_HEDEF_HAFTA,
                "tampon_alt_hafta": TAMPON_ALT_HAFTA, "dusuk_maas_onbinde": DUSUK_MAAS_ONBINDE,
                "vergi_orani_araligi": list(VERGI_ORANI_ARALIGI), "maas_araligi_kurus": list(MAAS_ARALIGI_KURUS),
                "tahsilat_araligi_kurus": list(TAHSILAT_ARALIGI_KURUS)}
    s = katilim(db, musteri_id)
    if s is None:
        return {"katildi": False, "aktif": False, **sabitler,
                "onerilen_maas": onerilen_maas(db, musteri_id, simdi, 40_000 * TL, TURLER["SERBEST_MESLEK"][0])}
    tahsilatlar = [dict(t) for t in db.execute(
        "SELECT zaman, kaynak_adi, tutar_kurus, vergi_payi_kurus, elle FROM serbest_tahsilatlar WHERE musteri_id = ?"
        " ORDER BY zaman DESC, id DESC LIMIT 10", (musteri_id,))]
    maaslar = [dict(m) for m in db.execute(
        "SELECT zaman, istenen_kurus, odenen_kurus, durum FROM serbest_maaslar WHERE musteri_id = ?"
        " ORDER BY zaman DESC, id DESC LIMIT 6", (musteri_id,))]
    yerel = istanbul_saati(simdi)
    sonraki = yerel.replace(day=s["maas_gunu"], hour=MAAS_SAATI, minute=0, second=0, microsecond=0)
    if sonraki.timestamp() <= simdi:
        sonraki = (sonraki.replace(day=1) + timedelta(days=32)).replace(day=s["maas_gunu"])
    return {
        "katildi": True, "aktif": bool(s["aktif"]), **sabitler,
        "ayar": {"tur": s["tur"], "vergi_orani_onbinde": s["vergi_orani_onbinde"], "maas_kurus": s["maas_kurus"],
                 "maas_gunu": s["maas_gunu"], "beklenen_gelir_kurus": s["beklenen_gelir_kurus"]},
        "katilma": s["katilma"],
        "havuz": {"hesap_id": s["havuz_hesap_id"], "bakiye_kurus": s["havuz_kurus"]},
        "vergi": {"hesap_id": s["vergi_hesap_id"], "bakiye_kurus": s["vergi_kurus"]},
        "tampon_hafta_onda": tampon_hafta_onda(s["havuz_kurus"], s["maas_kurus"]),
        "sonraki_maas": int(sonraki.timestamp()) if s["aktif"] else None,
        "onerilen_maas": onerilen_maas(db, musteri_id, simdi, s["beklenen_gelir_kurus"], s["vergi_orani_onbinde"]),
        "aylar": aylik_ozet(db, musteri_id, simdi),
        "son_tahsilatlar": tahsilatlar,
        "son_maaslar": maaslar,
    }


# ---------- nakit akışı ve kredi notu ----------
# Programdaki müşterinin kredi değerlendirmesi. Gelir Havuzu'na gelen iş geliri, vergi payı düşülerek
# düzenli gelir sayılır; böylece maaş bordrosu olmayan müşteri de gelir kanıtlayabilir. Etkin üyede not, havuzun nasıl
# yönetildiğine de bakar: tampon zayıfsa ya da vergi kumbarasında son üç ayda ayrılan payın yarısı bile kalmadıysa
# düzenli gelir puanı düşer.
NAKIT_PENCERESI_GUN = 93
TAMPON_ZAYIF_CEZASI = 95  # tampon alt sınırın altında
TAMPON_ORTA_CEZASI = 45  # tampon hedefin altında
VERGI_CEZASI = 95
VERGI_KORUMA_ONBINDE = 5_000  # ayrılan payın en az yarısı kumbarada durmalı


def aylik_net_gelirler(db: sqlite3.Connection, musteri_id: int, bas: int, bit: int) -> dict[tuple[int, int], int]:
    """(bas, bit] aralığında havuza gelen iş gelirinin vergi payı düşülmüş tutarı, takvim ayına göre."""
    aylar: dict[tuple[int, int], int] = {}
    for zaman, tutar, pay in db.execute("SELECT zaman, tutar_kurus, vergi_payi_kurus FROM serbest_tahsilatlar"
                                        " WHERE musteri_id = ? AND zaman > ? AND zaman <= ?", (musteri_id, bas, bit)):
        yerel = istanbul_saati(zaman)
        aylar[(yerel.year, yerel.month)] = aylar.get((yerel.year, yerel.month), 0) + tutar - pay
    return aylar


def nakit_akisi(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict | None:
    """Etkin üyenin tampon ve vergi kumbarası durumu ile düzenli gelir puanına uygulanacak düzeltme."""
    s = katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        return None
    from islem_motoru import GUN
    tampon = tampon_hafta_onda(s["havuz_kurus"], s["maas_kurus"])
    ayrilan = db.execute("SELECT COALESCE(SUM(vergi_payi_kurus), 0) FROM serbest_tahsilatlar WHERE musteri_id = ?"
                         " AND zaman > ? AND zaman <= ?", (musteri_id, simdi - NAKIT_PENCERESI_GUN * GUN, simdi)).fetchone()[0]
    notlar, ceza = [], 0
    if tampon < TAMPON_ALT_HAFTA * 10:
        ceza += TAMPON_ZAYIF_CEZASI
        notlar.append(f"Gelir Havuzu'ndaki tampon {TAMPON_ALT_HAFTA} haftalık maaşın altında.")
    elif tampon < TAMPON_HEDEF_HAFTA * 10:
        ceza += TAMPON_ORTA_CEZASI
        notlar.append(f"Gelir Havuzu'ndaki tampon {TAMPON_HEDEF_HAFTA} haftalık hedefin altında.")
    vergi_korunuyor = ayrilan == 0 or s["vergi_kurus"] * 10_000 >= ayrilan * VERGI_KORUMA_ONBINDE
    if not vergi_korunuyor:
        ceza += VERGI_CEZASI
        notlar.append("Vergi ve Prim Kumbarası'nda son 3 ayda ayrılan payın yarısı bile kalmadı.")
    return {"tampon_hafta_onda": tampon, "tampon_hedef_hafta": TAMPON_HEDEF_HAFTA, "vergi_bakiye_kurus": s["vergi_kurus"],
            "son_uc_ay_vergi_payi_kurus": ayrilan, "vergi_korunuyor": vergi_korunuyor, "puan_dusumu": ceza, "notlar": notlar}


# ---------- planlama ----------

def gunu_planla(db: sqlite3.Connection, tohum, gun_baslangici: int, rng_ureteci, ekle_sahip) -> None:
    """Programa gün başlamadan önce katılmış, etkin müşteriler için günün iş gelirlerini ve maaşını planlar.
    Ayarı gün içinde değişen müşteri o gün planlanmaz; yeni ayar ertesi günden geçerlidir.
    ekle_sahip(sahip, saniye, tur, musteri_id, *veri) planlayıcının olay ekleme işlevidir."""
    yerel = istanbul_saati(gun_baslangici)
    for s in db.execute("SELECT musteri_id, tur, beklenen_gelir_kurus, maas_gunu FROM serbest_calisanlar"
                        " WHERE aktif = 1 AND guncelleme < ? ORDER BY musteri_id", (gun_baslangici,)).fetchall():
        m = s["musteri_id"]
        rng: random.Random = rng_ureteci(tohum, "serbest", gun_baslangici, m)
        if yerel.day == s["maas_gunu"]:
            ekle_sahip(SERBEST_MAAS_SIRA_ARALIGI + m, MAAS_SAATI * SAAT, "SERBEST_MAAS", m)
        beklenen = s["beklenen_gelir_kurus"]
        if beklenen > 0 and yerel.weekday() < 5 and rng.random() < GELIR_OLASILIGI:
            ortalama = beklenen / (GELIR_OLASILIGI * 21.7)
            tutar = ortalama * math.exp(rng.gauss(0, GELIR_DAGILIMI) - GELIR_DAGILIMI ** 2 / 2)
            tutar = min(max(tutar, beklenen * 0.05), beklenen * 2.5, TAHSILAT_ARALIGI_KURUS[1])
            tutar = max(int(tutar) // (10 * TL) * (10 * TL), TAHSILAT_ARALIGI_KURUS[0])
            kaynak = rng.choices(KAYNAKLAR, weights=KAYNAK_AGIRLIKLARI[s["tur"]])[0]
            ekle_sahip(SERBEST_GELIR_SIRA_ARALIGI + m, rng.randrange(10 * SAAT, 18 * SAAT), "SERBEST_GELIR", m, kaynak, tutar)

