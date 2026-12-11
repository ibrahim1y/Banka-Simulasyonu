# Kredi notu, ihtiyaç kredisi başvurusu, kullandırım ve taksit tahsilatı.
#
# Kredi notu 1 ile 1900 arasında, müşterinin bankadaki verisinden hesaplanır ve beş bileşenden oluşur: düzenli gelir,
# ödeme geçmişi (kredi kartı ekstreleri ve kredi taksitleri), kart limiti kullanımı, bankayla ilişki süresi ve mevcut
# kredi borcu yükü. Not bankanın kendi değerlendirmesidir; herhangi bir kurumun puanlamasını taklit etmez.
#
# Başvuru nota, son üç aydaki gelire ve mevcut taksitlere göre değerlendirilir. Taksitlerin toplamı aylık gelirin
# yüzde 40'ını geçemez; kredi tutarı da gelirin nota bağlı katıyla sınırlıdır. İstenen tutar verilemiyorsa verilebilecek
# en yüksek tutar karşı teklif olarak sunulur. Onaylanan kredi hemen vadesiz hesaba yatar.
#
# Taksitler eşit taksitlidir; faize yüzde 30 vergi (KKDF ve BSMV) eklenir. Taksit, vade günü sabahı vadesiz hesaptan
# alınır; bakiye yetmezse her sabah yeniden denenir ve geciken gün başına gecikme faizi işler. Kredi istenirse kalan
# anapara ve o güne kadar işleyen faizle erken kapatılabilir. Oranlar kurgusaldır.
import json
import math
import sqlite3
from datetime import datetime

from islem_motoru import GUN, GecersizIstek, IslemIstegi, IslemMotoru
from para import ISTANBUL, gun_baslangici, istanbul_saati, kurus_bicimle

KREDI_EN_AZ_KURUS = 5_000_00
KREDI_EN_COK_KURUS = 250_000_00
VADELER = (3, 6, 12, 24, 36)
EN_FAZLA_AKTIF_KREDI = 2
# Taksitlerin aylık gelire oranı en fazla yüzde 40 olabilir.
GELIR_TAKSIT_PAYI_ONBINDE = 4_000
# Faizin üstüne eklenen vergi ve geciken taksite işleyen aylık faiz, on binde bir.
VERGI_ONBINDE = 3_000
GECIKME_FAIZ_ONBINDE = 405
# Not aralıkları: (en düşük not, etiket, aylık faiz on binde, gelirin en fazla kaç katı kredi verilir).
# Aralıklar Türkiye'de yaygın kullanılan 1-1900 risk sınıflarına göre kurulmuştur; notu "Az riskli" sınıfının altında
# kalana kredi verilmez.
NOT_EN_COK = 1900
NOT_ARALIKLARI = (
    (1700, "Çok iyi", 279, 12),
    (1500, "İyi", 329, 8),
    (1100, "Az riskli", 389, 4),
    (700, "Orta riskli", None, 0),
    (1, "En riskli", None, 0),
)
FAIZ_GELIRI_HESABI = "Kredi Faiz Gelirleri"
VERGI_HESABI = "Vergi Dairesi (KKDF ve BSMV)"


# ---------- kredi notu ----------

def _vadesiz(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT * FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (musteri_id,)).fetchone()


def aylik_gelir(db: sqlite3.Connection, musteri_id: int, simdi: int) -> tuple[int, int]:
    """Son 93 günde vadesiz hesaba gelen maaş ve işletme gelirlerinin aylık ortalaması ile gelir gelen takvim ayı sayısı.
    Gelir gelen en yeni üç takvim ayı sayılır; ayın aynı gününe yatan maaş 28-31 günlük ay farkından etkilenmez."""
    vadesiz = _vadesiz(db, musteri_id)
    if vadesiz is None:
        return 0, 0
    aylik: dict[tuple[int, int], int] = {}
    for zaman, tutar in db.execute(
            "SELECT zaman, tutar_kurus FROM islemler WHERE alan_hesap_id = ? AND tur = 'MAAS' AND karar <> 'RET'"
            " AND zaman > ? AND zaman <= ?", (vadesiz["id"], simdi - 93 * GUN, simdi)):
        yerel = istanbul_saati(zaman)
        aylik[(yerel.year, yerel.month)] = aylik.get((yerel.year, yerel.month), 0) + tutar
    # Serbest çalışan programında Gelir Havuzu'na gelen iş geliri de, vergi payı düşülerek, gelir sayılır.
    import serbest
    for ay, tutar in serbest.aylik_net_gelirler(db, musteri_id, simdi - 93 * GUN, simdi).items():
        aylik[ay] = aylik.get(ay, 0) + tutar
    son_uc = sorted(aylik)[-3:]
    return sum(aylik[a] for a in son_uc) // 3, len(son_uc)


def mevcut_taksitler(db: sqlite3.Connection, musteri_id: int) -> int:
    return db.execute("SELECT COALESCE(SUM(taksit_kurus), 0) FROM krediler WHERE musteri_id = ? AND durum = 'AKTIF'",
                      (musteri_id,)).fetchone()[0]


def not_araligi(skor: int) -> tuple:
    return next(a for a in NOT_ARALIKLARI if skor >= a[0])


def kredi_notu(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    import ekstre

    gelir, gelir_aylari = aylik_gelir(db, musteri_id, simdi)
    bilesenler = []

    puan = (0, 150, 320, 475)[gelir_aylari]
    aciklama = (f"Son 3 ayın {gelir_aylari} ayında hesabınıza maaş veya işletme geliri geldi."
                if gelir_aylari else "Son 3 ayda hesabınıza maaş veya işletme geliri gelmedi.")
    # Serbest çalışan programındaki müşteride düzenli gelir puanı havuzun yönetimine göre düşebilir.
    import serbest
    nakit = serbest.nakit_akisi(db, musteri_id, simdi)
    if nakit is not None and gelir_aylari:
        puan = max(puan - nakit["puan_dusumu"], 0)
        aciklama = " ".join([aciklama.replace("hesabınıza", "hesabınıza veya Gelir Havuzu'nuza"), *nakit["notlar"]])
    bilesenler.append({"kod": "GELIR", "ad": "Düzenli gelir", "puan": puan, "en_cok": 475, "aciklama": aciklama})

    # Ödeme geçmişi: son ödeme tarihi geçmiş ekstreler ve vadesi gelmiş kredi taksitleri.
    ozet = ekstre.ekstre_ozeti(db, musteri_id, simdi)
    ekstreler = [e for e in (ozet["ekstreler"] if ozet else []) if e["son_odeme"] < simdi and e["donem_borcu_kurus"] > 0]
    ceza = {"GECIKMEDE": 140, "GEC_ODENDI": 75, "ASGARI_ODENDI": 30}
    geciken_ekstre = sum(e["durum"] in ("GECIKMEDE", "GEC_ODENDI") for e in ekstreler)
    taksitler = db.execute(
        "SELECT t.vade, t.odeme_zamani FROM kredi_taksitleri t JOIN krediler k ON k.id = t.kredi_id"
        " WHERE k.musteri_id = ? AND t.erken_kapandi = 0 AND (t.odeme_zamani IS NOT NULL OR t.vade + ? <= ?)",
        (musteri_id, GUN, simdi)).fetchall()
    geciken_taksit = sum((t["odeme_zamani"] or simdi) >= t["vade"] + GUN for t in taksitler)
    if not ekstreler and not taksitler:
        puan, aciklama = 230, "Henüz ödeme geçmişiniz yok; düzenli ödedikçe bu puan yükselir."
    else:
        puan = max(570 - sum(ceza.get(e["durum"], 0) for e in ekstreler) - 115 * geciken_taksit, 0)
        aciklama = (f"Son {len(ekstreler)} kart ekstresinin {geciken_ekstre} tanesi ve {len(taksitler)} kredi taksitinin "
                    f"{geciken_taksit} tanesi gecikti.")
    bilesenler.append({"kod": "ODEME", "ad": "Ödeme geçmişi", "puan": puan, "en_cok": 570, "aciklama": aciklama})

    kart = db.execute("SELECT bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'",
                      (musteri_id,)).fetchone()
    # Açık KMH varsa kullanımı kart limitiyle birlikte değerlendirilir.
    kmh_hesabi = db.execute("SELECT bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'"
                            " AND alt_sinir_kurus < 0 ORDER BY id LIMIT 1", (musteri_id,)).fetchone()
    limitler = [h for h in (kart, kmh_hesabi) if h is not None and h["alt_sinir_kurus"]]
    if not limitler:
        puan, aciklama = 190, "Kredi kartınız yok."
    else:
        oran = sum(max(-h["bakiye_kurus"], 0) for h in limitler) * 100 // sum(-h["alt_sinir_kurus"] for h in limitler)
        puan = 380 if oran < 30 else 285 if oran < 50 else 190 if oran < 70 else 95 if oran < 90 else 0
        aciklama = (f"Kart limitinizin %{oran} kadarı kullanılıyor; %30'un altı en iyisidir." if kmh_hesabi is None else
                    f"Kart ve ek hesap (KMH) limitlerinizin %{oran} kadarı kullanılıyor; %30'un altı en iyisidir.")
    bilesenler.append({"kod": "LIMIT", "ad": "Kart limiti kullanımı", "puan": puan, "en_cok": 380, "aciklama": aciklama})

    olusturma = db.execute("SELECT olusturma FROM musteriler WHERE id = ?", (musteri_id,)).fetchone()[0]
    ay = max((simdi - olusturma) // (30 * GUN), 0)
    bilesenler.append({"kod": "SURE", "ad": "Bankayla ilişki süresi", "puan": min(ay, 24) * 285 // 24, "en_cok": 285,
                       "aciklama": f"{ay} aydır müşterimizsiniz; 24 ay ve üstü tam puan alır."})

    taksit = mevcut_taksitler(db, musteri_id)
    if taksit == 0:
        puan, aciklama = 190, "Açık krediniz yok."
    else:
        oran = taksit * 100 // gelir if gelir else 100
        puan = 135 if oran < 20 else 75 if oran < 35 else 0
        aciklama = f"Kredi taksitleriniz aylık gelirinizin %{oran} kadarı."
    bilesenler.append({"kod": "BORC", "ad": "Mevcut kredi borcu", "puan": puan, "en_cok": 190, "aciklama": aciklama})

    skor = max(sum(b["puan"] for b in bilesenler), 1)
    return {"skor": skor, "etiket": not_araligi(skor)[1], "en_cok": NOT_EN_COK, "bilesenler": bilesenler,
            "aylik_gelir_kurus": gelir, "mevcut_taksit_kurus": taksit, "nakit_akisi": nakit}


# ---------- ödeme planı ----------

def _etkin_oran(aylik_faiz_onbinde: int) -> float:
    return aylik_faiz_onbinde / 10_000 * (1 + VERGI_ONBINDE / 10_000)


def taksit_tutari(anapara: int, vade: int, aylik_faiz_onbinde: int) -> int:
    r = _etkin_oran(aylik_faiz_onbinde)
    return math.ceil(anapara * r * (1 + r) ** vade / ((1 + r) ** vade - 1))


def en_yuksek_anapara(taksit: int, vade: int, aylik_faiz_onbinde: int) -> int:
    r = _etkin_oran(aylik_faiz_onbinde)
    return math.floor(taksit * ((1 + r) ** vade - 1) / (r * (1 + r) ** vade))


def vade_tarihi(baslangic: int, sira: int) -> int:
    """sira. taksitin vade günü başlangıcı: kullandırımdan sira ay sonra, ayın aynı günü (en çok 28)."""
    yerel = istanbul_saati(baslangic)
    toplam = yerel.year * 12 + yerel.month - 1 + sira
    return int(datetime(toplam // 12, toplam % 12 + 1, min(yerel.day, 28), tzinfo=ISTANBUL).timestamp())


def odeme_plani(anapara: int, vade: int, aylik_faiz_onbinde: int, baslangic: int) -> list[dict]:
    taksit = taksit_tutari(anapara, vade, aylik_faiz_onbinde)
    kalan, plan = anapara, []
    for sira in range(1, vade + 1):
        faiz = round(kalan * aylik_faiz_onbinde / 10_000)
        vergi = round(faiz * VERGI_ONBINDE / 10_000)
        ana = kalan if sira == vade else min(taksit - faiz - vergi, kalan)
        kalan -= ana
        plan.append({"sira": sira, "vade": vade_tarihi(baslangic, sira), "anapara_kurus": ana, "faiz_kurus": faiz,
                     "vergi_kurus": vergi, "taksit_kurus": ana + faiz + vergi, "kalan_anapara_kurus": kalan})
    return plan


def yillik_maliyet_onbinde(aylik_faiz_onbinde: int) -> int:
    return round(((1 + _etkin_oran(aylik_faiz_onbinde)) ** 12 - 1) * 10_000)


# ---------- değerlendirme ----------

def degerlendir(db: sqlite3.Connection, musteri_id: int, simdi: int, tutar: int, vade: int) -> dict:
    """Başvurunun sonucunu kaydetmeden hesaplar. Karar ONAY, KARSI_TEKLIF veya RET olur."""
    if vade not in VADELER:
        raise GecersizIstek("Vade " + ", ".join(map(str, VADELER)) + " aydan biri olmalı")
    if not KREDI_EN_AZ_KURUS <= tutar <= KREDI_EN_COK_KURUS:
        raise GecersizIstek(f"Kredi tutarı {kurus_bicimle(KREDI_EN_AZ_KURUS)} ile {kurus_bicimle(KREDI_EN_COK_KURUS)} arasında olmalı")
    notu = kredi_notu(db, musteri_id, simdi)
    _, _, faiz, carpan = not_araligi(notu["skor"])
    gelir, taksit_toplami = notu["aylik_gelir_kurus"], notu["mevcut_taksit_kurus"]
    nedenler, en_yuksek = [], 0
    aktif = db.execute("SELECT COUNT(*) FROM krediler WHERE musteri_id = ? AND durum = 'AKTIF'", (musteri_id,)).fetchone()[0]
    if aktif >= EN_FAZLA_AKTIF_KREDI:
        nedenler.append(f"En fazla {EN_FAZLA_AKTIF_KREDI} açık krediniz olabilir.")
    if gelir == 0:
        nedenler.append("Son 3 ayda hesabınıza düzenli gelir (maaş veya işletme geliri) gelmedi.")
    if faiz is None:
        nedenler.append(f"Kredi notunuz ({notu['skor']}) kredi için yeterli değil; en az {NOT_ARALIKLARI[2][0]} gerekir.")
    if not nedenler:
        kapasite = gelir * GELIR_TAKSIT_PAYI_ONBINDE // 10_000 - taksit_toplami
        if kapasite <= 0:
            nedenler.append("Mevcut kredi taksitleriniz gelirinize göre yüksek.")
        else:
            en_yuksek = min(KREDI_EN_COK_KURUS, gelir * carpan, en_yuksek_anapara(kapasite, vade, faiz))
            en_yuksek -= en_yuksek % 1_000_00
            if en_yuksek < KREDI_EN_AZ_KURUS:
                nedenler.append("Geliriniz bu vadede kredi kullanmak için yetersiz.")
                en_yuksek = 0
    sonuc = {"kredi_notu": notu, "aylik_faiz_onbinde": faiz, "vergi_onbinde": VERGI_ONBINDE,
             "en_yuksek_tutar_kurus": en_yuksek, "nedenler": nedenler, "tutar_kurus": tutar, "vade_ay": vade}
    if nedenler:
        return {**sonuc, "karar": "RET", "plan": []}
    verilen = tutar if tutar <= en_yuksek else en_yuksek
    plan = odeme_plani(verilen, vade, faiz, simdi)
    if tutar > en_yuksek:
        sonuc["nedenler"] = [f"Geliriniz ve notunuza göre bu vadede en fazla {kurus_bicimle(en_yuksek)} kredi verilebilir."]
    return {**sonuc, "karar": "ONAY" if tutar <= en_yuksek else "KARSI_TEKLIF", "teklif_tutar_kurus": verilen,
            "taksit_kurus": plan[0]["taksit_kurus"], "toplam_geri_odeme_kurus": sum(p["taksit_kurus"] for p in plan),
            "toplam_faiz_kurus": sum(p["faiz_kurus"] for p in plan), "toplam_vergi_kurus": sum(p["vergi_kurus"] for p in plan),
            "yillik_maliyet_onbinde": yillik_maliyet_onbinde(faiz), "plan": plan}


def basvur(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, tutar: int, vade: int) -> dict:
    """Başvuruyu kaydeder; onaylanırsa krediyi açar ve parayı vadesiz hesaba yatırır."""
    from uretici import hesap_ac

    d = degerlendir(db, musteri_id, zaman, tutar, vade)
    kredi_id = None
    with db:
        if d["karar"] == "ONAY":
            hesap_id = hesap_ac(db, "KREDI", f"İhtiyaç Kredisi ({vade} ay)", "MUSTERI", zaman, musteri_id, -tutar)
            kredi_id = db.execute(
                "INSERT INTO krediler (musteri_id, hesap_id, tutar_kurus, vade_ay, aylik_faiz_onbinde, taksit_kurus, skor,"
                " baslangic) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (musteri_id, hesap_id, tutar, vade, d["aylik_faiz_onbinde"], d["taksit_kurus"], d["kredi_notu"]["skor"],
                 zaman)).lastrowid
            db.executemany(
                "INSERT INTO kredi_taksitleri (kredi_id, sira, vade, anapara_kurus, faiz_kurus, vergi_kurus) VALUES (?, ?, ?, ?, ?, ?)",
                [(kredi_id, p["sira"], p["vade"], p["anapara_kurus"], p["faiz_kurus"], p["vergi_kurus"]) for p in d["plan"]])
        basvuru_id = db.execute(
            "INSERT INTO kredi_basvurulari (musteri_id, zaman, tutar_kurus, vade_ay, skor, karar, nedenler, teklif_tutar_kurus,"
            " kredi_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (musteri_id, zaman, tutar, vade, d["kredi_notu"]["skor"], d["karar"], json.dumps(d["nedenler"], ensure_ascii=False),
             d.get("teklif_tutar_kurus") if d["karar"] == "KARSI_TEKLIF" else None, kredi_id)).lastrowid
    if kredi_id is not None:
        vadesiz = _vadesiz(db, musteri_id)
        _isle(motor, IslemIstegi(zaman, "KREDI_KULLANDIRIM", "ZIYARETCI", hesap_id, vadesiz["id"], tutar,
                               "İhtiyaç kredisi kullandırımı"))
        with db:
            db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                       (musteri_id, zaman, f"{kurus_bicimle(tutar)} tutarındaki {vade} ay vadeli ihtiyaç krediniz vadesiz "
                                           f"hesabınıza yatırıldı. Aylık taksitiniz {kurus_bicimle(d['taksit_kurus'])}."))
    return {**d, "basvuru_id": basvuru_id, "kredi_id": kredi_id}


# ---------- tahsilat ----------

def _isle(motor: IslemMotoru, istek: IslemIstegi) -> None:
    # Bakiye önceden denetlendiği için ret beklenmez; olursa kayıtlar yarım kalmasın diye hemen durulur.
    sonuc = motor.isle(istek)
    if sonuc.karar == "RET":
        raise RuntimeError(f"{istek.tur} işlemi reddedildi: {[k.aciklama for k in sonuc.sonuclar]}")


def _ode(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, kredi, vadesiz_id: int, anapara: int, faiz: int, vergi: int,
         aciklama: str) -> None:
    from uretici import acik_sistem_hesabi

    if anapara > 0:
        _isle(motor, IslemIstegi(zaman, "KREDI_TAKSIT", "SIMULASYON", vadesiz_id, kredi["hesap_id"], anapara, aciklama))
    if faiz > 0:
        _isle(motor, IslemIstegi(zaman, "KREDI_FAIZI", "SIMULASYON", vadesiz_id, acik_sistem_hesabi(db, FAIZ_GELIRI_HESABI, zaman),
                               faiz, "İhtiyaç kredisi faizi"))
    if vergi > 0:
        _isle(motor, IslemIstegi(zaman, "KREDI_VERGISI", "SIMULASYON", vadesiz_id, acik_sistem_hesabi(db, VERGI_HESABI, zaman),
                               vergi, "Kredi faizi vergisi (KKDF ve BSMV)"))


def gecikme_faizi(taksit, zaman: int) -> tuple[int, int, int]:
    """Geciken gün sayısı ile o güne kadar işleyen gecikme faizi ve vergisi. Gecikme faizi taksitin anapara ve faizine
    işler; vergiye faiz işlemez."""
    gun = max((gun_baslangici(zaman) - taksit["vade"]) // GUN, 0)
    toplam = taksit["anapara_kurus"] + taksit["faiz_kurus"]
    faiz = toplam * GECIKME_FAIZ_ONBINDE * gun // (10_000 * 30)
    return gun, faiz, faiz * VERGI_ONBINDE // 10_000


def taksit_tahsil(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, kredi_id: int) -> None:
    """Vadesi gelmiş taksitleri en eskiden başlayarak bakiye yettikçe vadesiz hesaptan alır."""
    while _taksit_tahsil_bir(motor, db, zaman, kredi_id):
        pass


def _taksit_tahsil_bir(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, kredi_id: int) -> bool:
    """Vadesi gelmiş en eski taksiti almayı dener; alındıysa ve kredi açık kaldıysa True döner."""
    kredi = db.execute("SELECT * FROM krediler WHERE id = ?", (kredi_id,)).fetchone()
    if kredi is None or kredi["durum"] != "AKTIF":
        return False
    t = db.execute("SELECT * FROM kredi_taksitleri WHERE kredi_id = ? AND odeme_zamani IS NULL AND vade <= ? ORDER BY sira LIMIT 1",
                   (kredi_id, zaman)).fetchone()
    if t is None:
        return False
    gun, g_faiz, g_vergi = gecikme_faizi(t, zaman)
    toplam = t["anapara_kurus"] + t["faiz_kurus"] + t["vergi_kurus"] + g_faiz + g_vergi
    vadesiz = _vadesiz(db, kredi["musteri_id"])
    if vadesiz["bakiye_kurus"] < toplam:
        # Gecikmenin ilk günü ve sonra haftada bir müşteri uyarılır.
        if gun % 7 == 0:
            with db:
                db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                           (kredi["musteri_id"], zaman,
                            f"{t['sira']}. kredi taksitiniz ({kurus_bicimle(toplam)}) için vadesiz hesabınızda yeterli bakiye yok. "
                            "Taksit her sabah yeniden denenir; geciken her gün için gecikme faizi işler."))
        return False
    _ode(motor, db, zaman, kredi, vadesiz["id"], t["anapara_kurus"], t["faiz_kurus"] + g_faiz, t["vergi_kurus"] + g_vergi,
         f"İhtiyaç kredisi {t['sira']}/{kredi['vade_ay']}. taksit")
    with db:
        db.execute("UPDATE kredi_taksitleri SET odeme_zamani = ?, gecikme_faizi_kurus = ?, gecikme_vergisi_kurus = ?"
                   " WHERE kredi_id = ? AND sira = ?", (zaman, g_faiz, g_vergi, kredi_id, t["sira"]))
        kapandi = t["sira"] == kredi["vade_ay"]
        if kapandi:
            db.execute("UPDATE krediler SET durum = 'KAPANDI', kapanis = ? WHERE id = ?", (zaman, kredi_id))
        mesaj = f"{t['sira']}/{kredi['vade_ay']}. kredi taksitiniz ({kurus_bicimle(toplam)}) vadesiz hesabınızdan ödendi."
        if gun:
            mesaj += f" {gun} gün geciktiği için {kurus_bicimle(g_faiz + g_vergi)} gecikme faizi ve vergisi eklendi."
        if kapandi:
            mesaj += " Krediniz kapandı."
        db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (kredi["musteri_id"], zaman, mesaj))
    return not kapandi


def _erken_kapama_dokumu(db: sqlite3.Connection, kredi, zaman: int) -> tuple[dict, list]:
    """Vadesi geçmiş ödenmemiş taksitler kendi tutarları ve gecikme faiziyle ödenir. Vadesi gelmemiş taksitlerin
    anaparasına, en son geçen vade gününden (yoksa kullandırımdan) bu yana işleyen faiz eklenir."""
    odenmemis = db.execute("SELECT * FROM kredi_taksitleri WHERE kredi_id = ? AND odeme_zamani IS NULL ORDER BY sira",
                           (kredi["id"],)).fetchall()
    geciken = [(t, *gecikme_faizi(t, zaman)[1:]) for t in odenmemis if t["vade"] <= zaman]
    gelecek = [t for t in odenmemis if t["vade"] > zaman]
    kalan = sum(t["anapara_kurus"] for t in gelecek)
    onceki = db.execute("SELECT MAX(vade) FROM kredi_taksitleri WHERE kredi_id = ? AND vade <= ?",
                        (kredi["id"], zaman)).fetchone()[0] or kredi["baslangic"]
    gun = max((gun_baslangici(zaman) - gun_baslangici(onceki)) // GUN, 0)
    isleyen = kalan * kredi["aylik_faiz_onbinde"] * gun // (10_000 * 30)
    anapara = kalan + sum(t["anapara_kurus"] for t, _f, _v in geciken)
    faiz = isleyen + sum(t["faiz_kurus"] + f for t, f, _v in geciken)
    vergi = isleyen * VERGI_ONBINDE // 10_000 + sum(t["vergi_kurus"] + v for t, _f, v in geciken)
    return {"anapara_kurus": anapara, "faiz_kurus": faiz, "vergi_kurus": vergi, "toplam_kurus": anapara + faiz + vergi}, geciken


def erken_kapama_tutari(db: sqlite3.Connection, kredi, zaman: int) -> dict:
    return _erken_kapama_dokumu(db, kredi, zaman)[0]


def erken_kapat(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, musteri_id: int, kredi_id: int) -> dict:
    kredi = db.execute("SELECT * FROM krediler WHERE id = ? AND musteri_id = ?", (kredi_id, musteri_id)).fetchone()
    if kredi is None or kredi["durum"] != "AKTIF":
        raise GecersizIstek("Açık kredi bulunamadı")
    tutar, geciken = _erken_kapama_dokumu(db, kredi, zaman)
    vadesiz = _vadesiz(db, musteri_id)
    if vadesiz["bakiye_kurus"] < tutar["toplam_kurus"]:
        raise GecersizIstek(f"Krediyi kapatmak için vadesiz hesabınızda {kurus_bicimle(tutar['toplam_kurus'])} olmalı")
    _ode(motor, db, zaman, kredi, vadesiz["id"], tutar["anapara_kurus"], tutar["faiz_kurus"], tutar["vergi_kurus"],
         "İhtiyaç kredisi erken kapama")
    with db:
        # Geciken taksitler gecikmeli ödenmiş sayılır; ödeme geçmişinden silinmez.
        db.executemany("UPDATE kredi_taksitleri SET odeme_zamani = ?, gecikme_faizi_kurus = ?, gecikme_vergisi_kurus = ?"
                       " WHERE kredi_id = ? AND sira = ?", [(zaman, f, v, kredi_id, t["sira"]) for t, f, v in geciken])
        db.execute("UPDATE kredi_taksitleri SET odeme_zamani = ?, erken_kapandi = 1 WHERE kredi_id = ? AND odeme_zamani IS NULL",
                   (zaman, kredi_id))
        db.execute("UPDATE krediler SET durum = 'KAPANDI', kapanis = ?, kapama_faizi_kurus = ?, kapama_vergisi_kurus = ?"
                   " WHERE id = ?", (zaman, tutar["faiz_kurus"], tutar["vergi_kurus"], kredi_id))
        db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                   (musteri_id, zaman, f"İhtiyaç krediniz {kurus_bicimle(tutar['toplam_kurus'])} ödenerek erken kapatıldı."))
    return tutar


# ---------- özet ----------

def kredi_ozeti(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    krediler = []
    for k in db.execute("SELECT * FROM krediler WHERE musteri_id = ? ORDER BY baslangic DESC", (musteri_id,)).fetchall():
        taksitler = db.execute("SELECT * FROM kredi_taksitleri WHERE kredi_id = ? ORDER BY sira", (k["id"],)).fetchall()
        plan = []
        for t in taksitler:
            if t["odeme_zamani"] is not None:
                durum = "ERKEN_KAPANDI" if t["erken_kapandi"] else "ODENDI"
            else:
                durum = "GECIKMEDE" if t["vade"] + GUN <= simdi else "BEKLIYOR"
            gecikme = gecikme_faizi(t, simdi) if durum == "GECIKMEDE" else (0, 0, 0)
            plan.append({"sira": t["sira"], "vade": t["vade"], "anapara_kurus": t["anapara_kurus"], "faiz_kurus": t["faiz_kurus"],
                         "vergi_kurus": t["vergi_kurus"],
                         "taksit_kurus": t["anapara_kurus"] + t["faiz_kurus"] + t["vergi_kurus"],
                         "gecikme_faizi_kurus": t["gecikme_faizi_kurus"] + t["gecikme_vergisi_kurus"] + gecikme[1] + gecikme[2],
                         "odeme_zamani": t["odeme_zamani"], "durum": durum})
        acik = [p for p in plan if p["durum"] in ("BEKLIYOR", "GECIKMEDE")]
        krediler.append({
            "id": k["id"], "hesap_id": k["hesap_id"], "tutar_kurus": k["tutar_kurus"], "vade_ay": k["vade_ay"],
            "aylik_faiz_onbinde": k["aylik_faiz_onbinde"], "yillik_maliyet_onbinde": yillik_maliyet_onbinde(k["aylik_faiz_onbinde"]),
            "taksit_kurus": k["taksit_kurus"], "skor": k["skor"], "baslangic": k["baslangic"], "durum": k["durum"],
            "kapanis": k["kapanis"], "odenen_taksit": sum(p["durum"] == "ODENDI" for p in plan),
            "kalan_anapara_kurus": sum(p["anapara_kurus"] for p in acik),
            "sonraki_taksit": acik[0] if acik else None,
            "erken_kapama": erken_kapama_tutari(db, k, simdi) if k["durum"] == "AKTIF" else None,
            "plan": plan})
    basvurular = [{"id": b["id"], "zaman": b["zaman"], "tutar_kurus": b["tutar_kurus"], "vade_ay": b["vade_ay"], "skor": b["skor"],
                   "karar": b["karar"], "nedenler": json.loads(b["nedenler"]), "teklif_tutar_kurus": b["teklif_tutar_kurus"],
                   "kredi_id": b["kredi_id"]}
                  for b in db.execute("SELECT * FROM kredi_basvurulari WHERE musteri_id = ? ORDER BY zaman DESC, id DESC LIMIT 20",
                                      (musteri_id,))]
    return {"kredi_notu": kredi_notu(db, musteri_id, simdi), "krediler": krediler, "basvurular": basvurular,
            "secenekler": {"vadeler": list(VADELER), "en_az_kurus": KREDI_EN_AZ_KURUS, "en_cok_kurus": KREDI_EN_COK_KURUS,
                           "gelir_taksit_payi_onbinde": GELIR_TAKSIT_PAYI_ONBINDE, "vergi_onbinde": VERGI_ONBINDE,
                           "gecikme_faiz_onbinde": GECIKME_FAIZ_ONBINDE,
                           "not_araliklari": [{"en_az": a[0], "etiket": a[1], "aylik_faiz_onbinde": a[2], "gelir_carpani": a[3]}
                                              for a in NOT_ARALIKLARI]}}
