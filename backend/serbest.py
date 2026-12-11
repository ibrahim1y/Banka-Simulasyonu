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
# Önerilen maaş, son tam takvim aylarındaki net iş gelirinin (vergi payı düşülmüş) üçer aylık ortalamalarının en düşük
# %20'lik diliminden hesaplanır.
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
# Ayın ilk günü maaş önerisi gözden geçirilir; öneri en az 3 aylık geçmişe dayanıyor ve mevcut maaştan
# en az %10 farklıysa müşteriye bildirilir. Maaş kendiliğinden değiştirilmez.
SERBEST_ONERI_SIRA_ARALIGI = 7_250_000
ONERI_EN_AZ_AY = 3
ONERI_FARK_ONBINDE = 1_000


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
    # Tam maaş ödendiyse izin fonuna aylık pay ayrılır.
    if durum == "TAM":
        import izin_fonu
        izin_fonu.maas_sonrasi_pay(motor, db, zaman, musteri_id)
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
    netler = [a["gelir_kurus"] - a["vergi_kurus"] for a in aylar]
    if len(netler) >= 3:
        # Tek tek aylar yerine üçer aylık ortalamalara bakılır; geliri hiç gelmeyen tek bir ay öneriyi
        # sıfırlamaz, uzun geçmişte yine en zayıf dönemlere yakın bir tutar seçilir.
        ortalamalar = sorted(sum(netler[i:i + 3]) // 3 for i in range(len(netler) - 2))
        taban = ortalamalar[math.floor(0.2 * (len(ortalamalar) - 1))]
        dayanak = f"Son {len(netler)} ayın üçer aylık ortalama net gelirlerinin en zayıf %20'lik dilimi"
    else:
        taban = beklenen_kurus * (10_000 - oran_onbinde) // 10_000 * 7 // 10
        dayanak = "Henüz 3 aylık geçmiş yok; beyan ettiğiniz gelirin vergi payı düşülmüş halinin %70'i"
    tutar = max(min(taban // (100 * TL) * (100 * TL), MAAS_ARALIGI_KURUS[1]), 0)
    return {"tutar_kurus": tutar, "dayanak": dayanak, "ay_sayisi": len(netler)}


def maas_onerisi_bildir(db: sqlite3.Connection, zaman: int, musteri_id: int) -> None:
    """Geçmişe dayanan öneri mevcut maaştan belirgin farklıysa bildirim gönderir."""
    s = katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        return
    oneri = onerilen_maas(db, musteri_id, zaman, s["beklenen_gelir_kurus"], s["vergi_orani_onbinde"])
    maas, tutar = s["maas_kurus"], oneri["tutar_kurus"]
    if oneri["ay_sayisi"] < ONERI_EN_AZ_AY or tutar < MAAS_ARALIGI_KURUS[0]:
        return
    if abs(tutar - maas) * 10_000 < maas * ONERI_FARK_ONBINDE:
        return
    if tutar < maas:
        mesaj = (f"Son {oneri['ay_sayisi']} ayın gelirine göre önerilen maaşınız {kurus_bicimle(tutar)}; şu anki "
                 f"{kurus_bicimle(maas)} maaş tamponunuzu eritebilir. Serbest Çalışan sayfasından tek tıkla güncelleyebilirsiniz.")
    else:
        mesaj = (f"Gelirleriniz arttı: son {oneri['ay_sayisi']} aya göre maaşınızı {kurus_bicimle(tutar)} yapabilirsiniz "
                 f"(şu an {kurus_bicimle(maas)}). Serbest Çalışan sayfasından tek tıkla güncelleyebilirsiniz.")
    _bildir(db, musteri_id, zaman, mesaj)


def ozet(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    turler = [{"kod": k, "ad": ad, "aciklama": aciklama, "vergi_orani_onbinde": oran} for k, (oran, ad, aciklama) in TURLER.items()]
    sabitler = {"turler": turler, "kaynaklar": list(KAYNAKLAR), "tampon_hedef_hafta": TAMPON_HEDEF_HAFTA,
                "tampon_alt_hafta": TAMPON_ALT_HAFTA, "dusuk_maas_onbinde": DUSUK_MAAS_ONBINDE,
                "vergi_orani_araligi": list(VERGI_ORANI_ARALIGI), "maas_araligi_kurus": list(MAAS_ARALIGI_KURUS),
                "tahsilat_araligi_kurus": list(TAHSILAT_ARALIGI_KURUS),
                # Fatura avansı sınırları.
                "fatura": {"tutar_araligi_kurus": list(FATURA_ARALIGI_KURUS), "vade_araligi_gun": list(FATURA_VADE_ARALIGI_GUN),
                           "aylik_komisyon_onbinde": AVANS_AYLIK_KOMISYON_ONBINDE, "en_az_kalan_gun": AVANS_EN_AZ_KALAN_GUN,
                           "en_fazla_acik_avans": EN_FAZLA_ACIK_AVANS}}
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
    # İzin fonu özeti için yerel içe aktarım.
    import izin_fonu
    # Dövizli fatura özeti için yerel içe aktarım.
    import doviz_fatura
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
        "faturalar": faturalar(db, musteri_id, simdi),
        # gelir bağımlılığı ve tampon fazlasının yatırıma aktarımı.
        "bagimlilik": bagimlilik(db, musteri_id, simdi),
        "yatirim": yatirima_aktarilabilir(db, musteri_id, simdi),
        # İzin fonu ve planlı izinler özeti.
        "izin": izin_fonu.ozet(db, musteri_id, simdi),
        # Açık döviz faturaları ve günlük kurlar özeti.
        "doviz_faturalar": doviz_fatura.ozet(db, musteri_id, simdi),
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
    # Tampon hedefi gelirin tek kaynağa bağımlılığına göre 6, 8 veya 10 haftadır.
    hedef = bagimlilik(db, musteri_id, simdi)["tampon_hedef_hafta"]
    ayrilan = db.execute("SELECT COALESCE(SUM(vergi_payi_kurus), 0) FROM serbest_tahsilatlar WHERE musteri_id = ?"
                         " AND zaman > ? AND zaman <= ?", (musteri_id, simdi - NAKIT_PENCERESI_GUN * GUN, simdi)).fetchone()[0]
    notlar, ceza = [], 0
    if tampon < TAMPON_ALT_HAFTA * 10:
        ceza += TAMPON_ZAYIF_CEZASI
        notlar.append(f"Gelir Havuzu'ndaki tampon {TAMPON_ALT_HAFTA} haftalık maaşın altında.")
    elif tampon < hedef * 10:
        ceza += TAMPON_ORTA_CEZASI
        notlar.append(f"Gelir Havuzu'ndaki tampon {hedef} haftalık hedefin altında.")
    vergi_korunuyor = ayrilan == 0 or s["vergi_kurus"] * 10_000 >= ayrilan * VERGI_KORUMA_ONBINDE
    if not vergi_korunuyor:
        ceza += VERGI_CEZASI
        notlar.append("Vergi ve Prim Kumbarası'nda son 3 ayda ayrılan payın yarısı bile kalmadı.")
    return {"tampon_hafta_onda": tampon, "tampon_hedef_hafta": hedef, "vergi_bakiye_kurus": s["vergi_kurus"],
            "son_uc_ay_vergi_payi_kurus": ayrilan, "vergi_korunuyor": vergi_korunuyor, "puan_dusumu": ceza, "notlar": notlar}


# ---------- fatura avansı ----------
# Müşteri kestiği ama henüz tahsil edilmemiş faturayı kaydeder. Vadesine en az 3 gün olan faturaya karşılık
# tutarın bir kısmı avans olarak Gelir Havuzu'na yatırılır; komisyon avanstan peşin düşülür. Vade günü karşı taraf faturayı
# öder: ödeme normal iş geliri gibi havuza girer, vergi payı ayrılır, ardından avansın tamamı havuzdan geri alınır.
# Karşı taraf bazen birkaç gün geç öder; geç ödemede ek ücret alınmaz.
#
# Avans oranı en çok %70'tir ve vergi payı yüksekse düşer (avans + vergi payı faturanın %90'ını geçmez), böylece ödeme
# geldiğinde hem vergi payı hem avans karşılanır. Açık avansların toplamı, kredide sayılan aylık gelirin 3 katını geçemez.
# Komisyon ve oranlar kurgusaldır.
FATURA_ARALIGI_KURUS = (1_000 * TL, 500_000 * TL)
FATURA_VADE_ARALIGI_GUN = (7, 90)
EN_FAZLA_ACIK_FATURA = 10
AVANS_EN_FAZLA_ONBINDE = 7_000
AVANS_GUVENLIK_PAYI_ONBINDE = 1_000
AVANS_AYLIK_KOMISYON_ONBINDE = 250  # 30 gün için %2,5
AVANS_EN_AZ_KALAN_GUN = 3
AVANS_EN_AZ_KURUS = 1_000 * TL
EN_FAZLA_ACIK_AVANS = 3
AVANS_GELIR_CARPANI = 3
AVANS_EN_AZ_NOT = 700
AVANS_HESABI = "Fatura Avansları"
FATURA_SAATI = 10
FATURA_SIRA_ARALIGI = 8_000_000
GEC_ODEME_OLASILIGI = 0.15
GEC_ODEME_EN_FAZLA_GUN = 14


def avans_orani_onbinde(vergi_orani_onbinde: int) -> int:
    return min(AVANS_EN_FAZLA_ONBINDE, 10_000 - vergi_orani_onbinde - AVANS_GUVENLIK_PAYI_ONBINDE)


def _acik_avanslar(db: sqlite3.Connection, musteri_id: int) -> tuple[int, int]:
    return tuple(db.execute("SELECT COUNT(*), COALESCE(SUM(avans_kurus), 0) FROM serbest_faturalar WHERE musteri_id = ?"
                            " AND durum = 'BEKLIYOR' AND avans_kurus > 0", (musteri_id,)).fetchone())


def avans_degerlendir(db: sqlite3.Connection, musteri_id: int, simdi: int, fatura) -> dict:
    """Faturaya verilebilecek avansı ve komisyonu hesaplar; verilemiyorsa nedenleri döner."""
    import kredi
    from islem_motoru import GUN
    import doviz_fatura
    s = katilim(db, musteri_id)
    nedenler = []
    kalan_gun = max(math.ceil((fatura["vade"] - simdi) / GUN), 0)
    if s is None or not s["aktif"]:
        nedenler.append("Serbest çalışan programına katılmadınız.")
    if fatura["durum"] != "BEKLIYOR":
        nedenler.append("Fatura artık açık değil.")
    elif fatura["avans_kurus"] > 0:
        nedenler.append("Bu faturaya zaten avans alındı.")
    if kalan_gun < AVANS_EN_AZ_KALAN_GUN:
        nedenler.append(f"Vadesine en az {AVANS_EN_AZ_KALAN_GUN} gün olan faturaya avans verilir.")
    avans = 0
    if not nedenler:
        notu = kredi.kredi_notu(db, musteri_id, simdi)
        adet, toplam = _acik_avanslar(db, musteri_id)
        if notu["skor"] < AVANS_EN_AZ_NOT:
            nedenler.append(f"Kredi notunuz ({notu['skor']}) fatura avansı için yeterli değil; en az {AVANS_EN_AZ_NOT} gerekir.")
        if notu["aylik_gelir_kurus"] == 0:
            nedenler.append("Son 3 ayda Gelir Havuzu'na veya hesabınıza gelir gelmedi.")
        if adet >= EN_FAZLA_ACIK_AVANS:
            nedenler.append(f"Aynı anda en fazla {EN_FAZLA_ACIK_AVANS} açık avansınız olabilir.")
        if not nedenler:
            avans = fatura["tutar_kurus"] * avans_orani_onbinde(s["vergi_orani_onbinde"]) // 10_000
            # Dövizli faturada avansa kur riski payı uygulanır.
            avans = avans * doviz_fatura.avans_carpani_onbinde(db, fatura["id"]) // 10_000
            avans = min(avans, notu["aylik_gelir_kurus"] * AVANS_GELIR_CARPANI - toplam)
            avans -= avans % (100 * TL)
            if avans < AVANS_EN_AZ_KURUS:
                nedenler.append(f"Açık avanslarınız gelirinize göre yüksek; en az {kurus_bicimle(AVANS_EN_AZ_KURUS)} "
                                "avans verilebilmeli.")
                avans = 0
    kur_payi = 10_000 - doviz_fatura.avans_carpani_onbinde(db, fatura["id"])
    komisyon = avans * AVANS_AYLIK_KOMISYON_ONBINDE * kalan_gun // (10_000 * 30)
    return {"uygun": not nedenler, "nedenler": nedenler, "avans_kurus": avans, "komisyon_kurus": komisyon,
            "net_kurus": avans - komisyon, "kalan_gun": kalan_gun,
            "oran_onbinde": avans_orani_onbinde(s["vergi_orani_onbinde"]) if s is not None else 0,
            "kur_payi_onbinde": kur_payi}


def avans_ver(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, fatura_id: int) -> dict:
    from uretici import acik_sistem_hesabi
    fatura = db.execute("SELECT * FROM serbest_faturalar WHERE id = ? AND musteri_id = ?", (fatura_id, musteri_id)).fetchone()
    if fatura is None:
        raise GecersizIstek("Fatura bulunamadı")
    sonuc = avans_degerlendir(db, musteri_id, zaman, fatura)
    if not sonuc["uygun"]:
        raise GecersizIstek(sonuc["nedenler"][0])
    s = katilim(db, musteri_id)
    hesap = acik_sistem_hesabi(db, AVANS_HESABI, zaman)
    islem = motor.isle(IslemIstegi(zaman, "KREDI_KULLANDIRIM", "ZIYARETCI", hesap, s["havuz_hesap_id"], sonuc["net_kurus"],
                                   f"Fatura avansı ({fatura['karsi_taraf']})"))
    if islem.karar == "RET":
        raise GecersizIstek("Avans aktarılamadı")
    with db:
        db.execute("UPDATE serbest_faturalar SET avans_kurus = ?, komisyon_kurus = ?, avans_zamani = ? WHERE id = ?",
                   (sonuc["avans_kurus"], sonuc["komisyon_kurus"], zaman, fatura_id))
    _bildir(db, musteri_id, zaman, f"{fatura['karsi_taraf']} faturanız için {kurus_bicimle(sonuc['net_kurus'])} avans Gelir "
                                   f"Havuzu'na yattı. Fatura ödendiğinde {kurus_bicimle(sonuc['avans_kurus'])} geri alınacak.",
            islem.islem_id)
    return {**sonuc, "islem_id": islem.islem_id}


# Dövizli faturada ödeme gününün alış kuruyla TL tahsilatı ve kur farkı bildirimi.
def fatura_ode(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, fatura_id: int) -> IslemSonucu | None:
    """Karşı taraf faturayı öder: gelir havuza girer, varsa avans geri alınır."""
    import doviz_fatura
    from uretici import acik_sistem_hesabi
    fatura = db.execute("SELECT * FROM serbest_faturalar WHERE id = ?", (fatura_id,)).fetchone()
    if fatura is None or fatura["durum"] != "BEKLIYOR":
        return None
    m = fatura["musteri_id"]
    s = katilim(db, m)
    if s is None:
        return None
    doviz_tutar = doviz_fatura.tahsil_tutari(db, fatura_id, zaman)
    tahsil_tutar = doviz_tutar if doviz_tutar is not None else fatura["tutar_kurus"]
    sonuc = tahsil_et(motor, db, zaman, m, f"{fatura['karsi_taraf']} fatura ödemesi", tahsil_tutar, "SIMULASYON")
    if sonuc.karar == "RET":
        return sonuc
    with db:
        db.execute("UPDATE serbest_faturalar SET durum = 'ODENDI', odeme_zamani = ? WHERE id = ?", (zaman, fatura_id))
    if doviz_tutar is not None:
        doviz_fatura.tahsil_kaydet(db, fatura_id, zaman, tahsil_tutar)
        d = doviz_fatura.bilgi(db, fatura_id)
        fark = tahsil_tutar - fatura["tutar_kurus"]
        fark_metni = f"+{kurus_bicimle(fark)}" if fark > 0 else kurus_bicimle(fark)
        _bildir(
            db, m, zaman,
            f"{fatura['karsi_taraf']} faturası {doviz_fatura.sent_bicimle(d['tutar_sent'], d['birim'])} olarak ödendi; "
            f"{kurus_bicimle(d['tahsil_kuru_kurus'])} kurla {kurus_bicimle(tahsil_tutar)} havuza geçti "
            f"(kur farkı {fark_metni}).",
            sonuc.islem_id,
        )
    if fatura["avans_kurus"] > 0:
        geri = motor.isle(IslemIstegi(zaman, "KREDI_TAKSIT", "SIMULASYON", s["havuz_hesap_id"],
                                      acik_sistem_hesabi(db, AVANS_HESABI, zaman), fatura["avans_kurus"],
                                      f"Fatura avansı geri ödemesi ({fatura['karsi_taraf']})"))
        if geri.karar != "RET":
            _bildir(db, m, zaman, f"{fatura['karsi_taraf']} faturası ödendi; {kurus_bicimle(fatura['avans_kurus'])} avans "
                                  "Gelir Havuzu'ndan kapatıldı.", geri.islem_id)
    return sonuc


def faturalar(db: sqlite3.Connection, musteri_id: int, simdi: int) -> list[dict]:
    sonuc = []
    for f in db.execute("SELECT * FROM serbest_faturalar WHERE musteri_id = ? ORDER BY durum = 'BEKLIYOR' DESC, vade DESC,"
                        " id DESC LIMIT 20", (musteri_id,)).fetchall():
        satir = {k: f[k] for k in ("id", "karsi_taraf", "tutar_kurus", "olusturma", "vade", "durum", "avans_kurus",
                                   "komisyon_kurus", "avans_zamani", "odeme_zamani")}
        if f["durum"] == "BEKLIYOR" and f["avans_kurus"] == 0:
            satir["avans_onizleme"] = avans_degerlendir(db, musteri_id, simdi, f)
        # Döviz faturasıysa güncel kur ve kur farkı bilgilerini ekler.
        import doviz_fatura
        satir["doviz"] = doviz_fatura.liste_alanlari(db, f, simdi)
        sonuc.append(satir)
    return sonuc


# ---------- müşteri bağımlılığı riski ----------
# Son 6 ayda havuza gelen iş gelirinin büyük kısmı tek bir kaynaktan geliyorsa o kaynak gecikince ya da işi kesince
# gelir birden durur. Bu yüzden en büyük kaynağın payı %60'ı geçince tampon hedefi 8, %80'i geçince 10 haftaya çıkar.
# Kaynak adları boşluk ve harf büyüklüğü gözetilmeden karşılaştırılır; fatura ödemesi aynı karşı tarafın geliri sayılır.
# Değerlendirme için en az 3 tahsilat gerekir; daha azında hedef 6 hafta kalır.
BAGIMLILIK_PENCERESI_GUN = 182
BAGIMLILIK_EN_AZ_TAHSILAT = 3
BAGIMLILIK_ESIKLERI = ((8_000, 10), (6_000, 8))  # (en büyük kaynağın en az payı, onbinde) -> tampon hedefi (hafta)
FATURA_EKI = " fatura ödemesi"


def kaynak_anahtari(kaynak_adi: str) -> str:
    ad = " ".join(kaynak_adi.split())
    if ad.endswith(FATURA_EKI):
        ad = ad[:-len(FATURA_EKI)]
    return ad.casefold()


def bagimlilik(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    """Son 6 ayın gelirinde en büyük kaynağın payı ve buna göre tampon hedefi."""
    from islem_motoru import GUN
    toplamlar: dict[str, int] = {}
    adlar: dict[str, str] = {}
    adet = 0
    for kaynak_adi, tutar in db.execute(
            "SELECT kaynak_adi, tutar_kurus FROM serbest_tahsilatlar WHERE musteri_id = ? AND zaman > ? AND zaman <= ?"
            " ORDER BY zaman, id", (musteri_id, simdi - BAGIMLILIK_PENCERESI_GUN * GUN, simdi)):
        anahtar = kaynak_anahtari(kaynak_adi)
        toplamlar[anahtar] = toplamlar.get(anahtar, 0) + tutar
        adlar.setdefault(anahtar, " ".join(kaynak_adi.split()).removesuffix(FATURA_EKI))
        adet += 1
    toplam = sum(toplamlar.values())
    sonuc = {"degerlendirildi": False, "tahsilat_sayisi": adet, "kaynak_sayisi": len(toplamlar),
             "en_buyuk_kaynak": None, "pay_onbinde": 0, "tampon_hedef_hafta": TAMPON_HEDEF_HAFTA,
             "esikler": [{"pay_onbinde": e, "hafta": h} for e, h in BAGIMLILIK_ESIKLERI],
             "en_az_tahsilat": BAGIMLILIK_EN_AZ_TAHSILAT}
    if adet < BAGIMLILIK_EN_AZ_TAHSILAT or toplam <= 0:
        return sonuc
    # Eşit paylarda alfabetik ilk kaynak seçilir; sonuç her hesaplamada aynıdır.
    anahtar, tutar = min(toplamlar.items(), key=lambda k: (-k[1], k[0]))
    pay = tutar * 10_000 // toplam
    hedef = next((h for e, h in BAGIMLILIK_ESIKLERI if pay >= e), TAMPON_HEDEF_HAFTA)
    return {**sonuc, "degerlendirildi": True, "en_buyuk_kaynak": adlar[anahtar], "pay_onbinde": pay,
            "tampon_hedef_hafta": hedef}


# ---------- tampon fazlasını yatırıma aktarma ----------
# Müşteri isterse Gelir Havuzu'nda tampon hedefinin ve bir aylık maaşın üstünde kalan paranın seçtiği oranı
# (%25, %50 veya %100) ayda bir kez yatırım platformuna gönderilir. Açık fatura avansları havuzda dursa da müşterinin
# parası değildir, fazladan düşülür. Aktarım platform açıkken yapılır; platform parayı alamazsa iade havuza döner.
YATIRIM_ORANLARI = (2_500, 5_000, 10_000)
YATIRIM_EN_AZ_KURUS = 1_000 * TL


def yatirim_ayari(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT * FROM serbest_yatirim_ayarlari WHERE musteri_id = ?", (musteri_id,)).fetchone()


def yatirim_ayari_denetimi(veri: dict) -> None:
    if not isinstance(veri.get("aktif"), bool):
        raise GecersizIstek("Geçersiz ayar")
    if veri["aktif"] and veri.get("oran_onbinde") not in YATIRIM_ORANLARI:
        raise GecersizIstek("Aktarım oranı %25, %50 veya %100 olmalı")


def bu_ayki_havuz_aktarimi(db: sqlite3.Connection, musteri_id: int, simdi: int) -> int:
    """Bu takvim ayında havuzdan platforma gönderilen (bekleyen ya da tamamlanan) tutar."""
    yerel = istanbul_saati(simdi)
    ay_basi = int(yerel.replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    return db.execute("SELECT COALESCE(SUM(y.tutar_kurus), 0) FROM havuz_aktarimlari h JOIN yatirim_aktarimlari y"
                      " ON y.kimlik = h.kimlik WHERE h.musteri_id = ? AND h.zaman >= ? AND y.durum IN ('BEKLIYOR', 'TAMAM')",
                      (musteri_id, ay_basi)).fetchone()[0]


def yatirima_aktarilabilir(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    ayar = yatirim_ayari(db, musteri_id)
    aktif, oran = (bool(ayar["aktif"]), ayar["oran_onbinde"]) if ayar is not None else (False, YATIRIM_ORANLARI[1])
    sonuc = {"aktif": aktif, "oran_onbinde": oran, "oranlar": list(YATIRIM_ORANLARI), "en_az_kurus": YATIRIM_EN_AZ_KURUS,
             "korunan_kurus": 0, "fazla_kurus": 0, "aktarilabilir_kurus": 0, "bu_ay_aktarilan_kurus": 0}
    s = katilim(db, musteri_id)
    if s is None or not s["aktif"]:
        return sonuc
    hedef = bagimlilik(db, musteri_id, simdi)["tampon_hedef_hafta"]
    korunan = hedef * haftalik(s["maas_kurus"]) + s["maas_kurus"] + _acik_avanslar(db, musteri_id)[1]
    fazla = max(s["havuz_kurus"] - korunan, 0)
    aktarilan = bu_ayki_havuz_aktarimi(db, musteri_id, simdi)
    tutar = 0
    if aktif and aktarilan == 0:
        tutar = fazla * oran // 10_000
        tutar -= tutar % (100 * TL)
        if tutar < YATIRIM_EN_AZ_KURUS:
            tutar = 0
    return {**sonuc, "korunan_kurus": korunan, "fazla_kurus": fazla, "aktarilabilir_kurus": tutar,
            "bu_ay_aktarilan_kurus": aktarilan}


def havuz_aktarim_denetimi(db: sqlite3.Connection, musteri_id: int, simdi: int, tutar: int) -> None:
    """Havuzdan platforma gönderilecek tutar bu ayın aktarılabilir tutarına eşit olmalı."""
    durum = yatirima_aktarilabilir(db, musteri_id, simdi)
    if not durum["aktif"]:
        raise GecersizIstek("Tampon fazlasını yatırıma aktarma kapalı")
    if durum["bu_ay_aktarilan_kurus"] > 0:
        raise GecersizIstek("Bu ay tampon fazlası zaten yatırıma aktarıldı")
    if durum["aktarilabilir_kurus"] == 0:
        raise GecersizIstek("Tampon hedefinin üstünde aktarılacak fazla yok")
    if tutar != durum["aktarilabilir_kurus"]:
        raise GecersizIstek("Aktarım tutarı güncel değil, sayfayı yenileyin")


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
        # Ayın ilk günü maaş önerisi gözden geçirilir.
        if yerel.day == 1:
            ekle_sahip(SERBEST_ONERI_SIRA_ARALIGI + m, 9 * SAAT, "SERBEST_MAAS_ONERI", m)
        # Müşteri izindeyken simülasyon iş geliri üretmez.
        import izin_fonu
        beklenen = s["beklenen_gelir_kurus"]
        if (beklenen > 0 and yerel.weekday() < 5 and rng.random() < GELIR_OLASILIGI
                and not izin_fonu.izinde_mi(db, m, gun_baslangici)):
            ortalama = beklenen / (GELIR_OLASILIGI * 21.7)
            tutar = ortalama * math.exp(rng.gauss(0, GELIR_DAGILIMI) - GELIR_DAGILIMI ** 2 / 2)
            tutar = min(max(tutar, beklenen * 0.05), beklenen * 2.5, TAHSILAT_ARALIGI_KURUS[1])
            tutar = max(int(tutar) // (10 * TL) * (10 * TL), TAHSILAT_ARALIGI_KURUS[0])
            kaynak = rng.choices(KAYNAKLAR, weights=KAYNAK_AGIRLIKLARI[s["tur"]])[0]
            ekle_sahip(SERBEST_GELIR_SIRA_ARALIGI + m, rng.randrange(10 * SAAT, 18 * SAAT), "SERBEST_GELIR", m, kaynak, tutar)

    # Ödeme günü bugüne denk gelen faturalar. Karşı tarafın gecikip gecikmeyeceği faturaya özgü rastgele
    # sayıdan çıkar; fatura gün içinde kaydedildiyse ertesi günden itibaren planlanır.
    from islem_motoru import GUN
    for f in db.execute("SELECT id, musteri_id, vade FROM serbest_faturalar WHERE durum = 'BEKLIYOR' AND olusturma < ?"
                        " ORDER BY id", (gun_baslangici,)).fetchall():
        rng = rng_ureteci(tohum, "fatura", f["id"])
        gecikme = rng.randint(1, GEC_ODEME_EN_FAZLA_GUN) if rng.random() < GEC_ODEME_OLASILIGI else 0
        odeme = max(f["vade"] + gecikme * GUN, gun_baslangici)
        if odeme < gun_baslangici + GUN:
            ekle_sahip(FATURA_SIRA_ARALIGI + f["id"], odeme - gun_baslangici, "SERBEST_FATURA_ODEME", f["musteri_id"], f["id"])
    # Bugün başlayan planlı izinlerin fon aktarımını planlar.
    import izin_fonu
    izin_fonu.gunu_planla(db, gun_baslangici, ekle_sahip)

