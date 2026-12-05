# Kredi kartı hesap kesimi, asgari ödeme, faiz ve taksitler.
#
# Her kredi kartı hesabının ayın belirli bir gününde hesap kesimi yapılır. Kesimde o ana kadarki borçtan henüz
# faturalanmamış taksitler düşülür, kalan dönem borcudur. Dönem borcunun limite göre yüzde 20'si veya 40'ı asgari
# ödemedir. Son ödeme tarihi kesimden 10 gün sonradır.
#
# Son ödeme tarihine kadar ödenmeyen kısma, son ödeme tarihinden bir sonraki kesime kadar gün gün faiz işlenir. Asgari
# tutarın ödenmeyen kısmına gecikme faizi, dönem borcunun geri kalanına akdi faiz uygulanır; son ödeme tarihinden sonra
# yapılan ödemeler önce gecikmedeki kısmı kapatır ve faizi ödeme gününden itibaren azaltır. Faizin üstüne vergi eklenir.
# Faiz ve vergi bir sonraki kesimde karta borç olarak yazılır, böylece yeni ekstrede görünür. Kart limitin altına
# inemediği için limit dolmuşsa yalnızca kullanılabilir limit kadarı yazılır. Oranlar kurgusaldır.
#
# Gelecek taksitler dahil borcun tamamı ödenirse fazlası taksitlerin henüz faturalanmamış kısmına sayılır; böylece
# sonraki ekstreye bu taksitler bir daha girmez.
#
# Bütün hesaplar simülasyonun olayı olarak, kesim gününün başında yapılır; aynı geçmiş her seferinde aynı ekstreleri üretir.
import sqlite3

from islem_motoru import GUN, IslemIstegi, IslemMotoru
from para import gun_baslangici, istanbul_saati, kurus_bicimle

SON_ODEME_GUNU = 10
# Aylık oranlar, on binde bir.
AKDI_FAIZ_ONBINDE = 375
GECIKME_FAIZ_ONBINDE = 405
# Faizin üstüne eklenen vergiler (kaynak kullanımı destekleme fonu ve banka sigorta muamele vergisi).
FAIZ_VERGISI_ONBINDE = 3_000
# Limiti bu tutara kadar olan kartlarda asgari ödeme dönem borcunun yüzde 20'si, üstünde yüzde 40'ıdır.
ASGARI_LIMIT_SINIRI_KURUS = 50_000_00
ASGARI_DUSUK_ONBINDE = 2_000
ASGARI_YUKSEK_ONBINDE = 4_000
# Taksit seçenekleri ve taksit yapılabilecek en düşük tutar.
TAKSIT_SECENEKLERI = (2, 3, 6, 9)
TAKSIT_EN_AZ_KURUS = 500_00
# Faiz ve verginin gittiği sistem hesapları; ilk kullanımda açılır.
FAIZ_GELIRI_HESABI = "Kredi Kartı Faiz Gelirleri"
VERGI_HESABI = "Vergi Dairesi (KKDF ve BSMV)"


def kesim_gunu(hesap_id: int, kk_odeme_gunu: int | None) -> int:
    """Simülasyondaki müşteriler borcunu her ay aynı gün öder; kesim o günden 4 gün öncedir ki ödeme dönem içinde kalsın.
    Ziyaretçi kartlarında gün hesap numarasından türetilir."""
    if kk_odeme_gunu is not None:
        return max(kk_odeme_gunu - 4, 1)
    return 1 + hesap_id % 28


def taksit_tutari(tutar: int, taksit_sayisi: int, sira: int) -> int:
    """sira. taksitin tutarı (1'den başlar). Bölmeden kalan kuruşlar ilk taksite eklenir."""
    return tutar // taksit_sayisi + (tutar % taksit_sayisi if sira == 1 else 0)


def faturalanan_tutar(tutar: int, taksit_sayisi: int, faturalanan: int) -> int:
    return sum(taksit_tutari(tutar, taksit_sayisi, s) for s in range(1, faturalanan + 1))


def kalan_taksit(t) -> int:
    """Taksitin henüz faturalanmamış ve önceden ödenmemiş kısmı."""
    kalan = t["tutar_kurus"] - faturalanan_tutar(t["tutar_kurus"], t["taksit_sayisi"], t["faturalanan"])
    return max(kalan - t["erken_odenen_kurus"], 0)


def gelecek_taksitler(db: sqlite3.Connection, hesap_id: int) -> int:
    return sum(kalan_taksit(t) for t in db.execute("SELECT * FROM taksitler WHERE hesap_id = ? AND faturalanan < taksit_sayisi",
                                                   (hesap_id,)))


def erken_odemeyi_isle(db: sqlite3.Connection, hesap_id: int) -> None:
    """Kart borcu gelecek taksitlerin altına indiyse aradaki fark taksitlere önceden ödenmiş sayılır, en eskisinden başlayarak.
    Tamamı ödenen taksit kapanır. Çağıran işlemin içinde çalışır."""
    borc = max(-db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0], 0)
    fazla = gelecek_taksitler(db, hesap_id) - borc
    for t in db.execute("SELECT * FROM taksitler WHERE hesap_id = ? AND faturalanan < taksit_sayisi ORDER BY zaman, islem_id",
                        (hesap_id,)).fetchall():
        if fazla <= 0:
            break
        pay = min(fazla, kalan_taksit(t))
        fazla -= pay
        if pay == kalan_taksit(t):
            db.execute("UPDATE taksitler SET faturalanan = taksit_sayisi, erken_odenen_kurus = erken_odenen_kurus + ?"
                       " WHERE islem_id = ?", (pay, t["islem_id"]))
        else:
            db.execute("UPDATE taksitler SET erken_odenen_kurus = erken_odenen_kurus + ? WHERE islem_id = ?", (pay, t["islem_id"]))


def odenen(db: sqlite3.Connection, hesap_id: int, bas: int, bit: int) -> int:
    """Hesaba (bas, bit] aralığında yapılan kart borcu ödemeleri."""
    return db.execute("SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler WHERE alan_hesap_id = ? AND tur = 'KREDI_KARTI_ODEME'"
                      " AND karar <> 'RET' AND zaman > ? AND zaman <= ?", (hesap_id, bas, bit)).fetchone()[0]


def faiz_hesapla(db: sqlite3.Connection, zaman: int, hesap_id: int, onceki) -> tuple[int, bool]:
    """Önceki ekstrenin son ödeme tarihine kadar ödenmeyen kısmının bu kesime kadarki faizi ve gecikme olup olmadığı.
    Ödenmeyen asgari kısım gecikme, geri kalanı akdi faizle gün gün işler. Son ödemeden sonraki ödemeler önce gecikmedeki
    kısmı kapatır; ödenen tutar ödeme gününden itibaren faize girmez."""
    zamaninda = odenen(db, hesap_id, onceki["kesim"], onceki["son_odeme"])
    kalan = onceki["donem_borcu_kurus"] - zamaninda
    if kalan <= 0:
        return 0, False
    gecikmede = min(max(onceki["asgari_kurus"] - zamaninda, 0), kalan)
    akdi = kalan - gecikmede
    ilk_gun = onceki["son_odeme"] + 1
    toplam_gun = max(round((zaman - onceki["son_odeme"]) / GUN), 1)
    gecikme_gun_kurus = akdi_gun_kurus = 0
    gecen = 0
    for o in db.execute("SELECT zaman, tutar_kurus FROM islemler WHERE alan_hesap_id = ? AND tur = 'KREDI_KARTI_ODEME'"
                        " AND karar <> 'RET' AND zaman > ? AND zaman <= ? ORDER BY zaman, id",
                        (hesap_id, onceki["son_odeme"], zaman)):
        gun = min(max((gun_baslangici(o["zaman"]) - ilk_gun) // GUN, gecen), toplam_gun)
        gecikme_gun_kurus += gecikmede * (gun - gecen)
        akdi_gun_kurus += akdi * (gun - gecen)
        gecen = gun
        tutar = o["tutar_kurus"]
        dus = min(tutar, gecikmede)
        gecikmede -= dus
        akdi -= min(tutar - dus, akdi)
        if gecikmede + akdi == 0:
            break
    gecikme_gun_kurus += gecikmede * (toplam_gun - gecen)
    akdi_gun_kurus += akdi * (toplam_gun - gecen)
    faiz = (gecikme_gun_kurus * GECIKME_FAIZ_ONBINDE + akdi_gun_kurus * AKDI_FAIZ_ONBINDE) // (10_000 * 30)
    return faiz, zamaninda < onceki["asgari_kurus"]


def _faiz_isle(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, hesap_id: int, onceki) -> tuple[int, int]:
    """Önceki ekstrenin son ödeme tarihine kadar ödenmeyen kısmının faizini ve vergisini karta borç yazar."""
    from uretici import acik_sistem_hesabi

    faiz, gecikmeli = faiz_hesapla(db, zaman, hesap_id, onceki)
    if faiz <= 0:
        return 0, 0
    vergi = faiz * FAIZ_VERGISI_ONBINDE // 10_000
    # Kart hesabı limitin altına inemez. Limit dolmuşsa faiz ve vergi kullanılabilir limit kadar yazılır.
    h = db.execute("SELECT bakiye_kurus, alt_sinir_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()
    kullanilabilir = max(h["bakiye_kurus"] - (h["alt_sinir_kurus"] or 0), 0)
    faiz = min(faiz, kullanilabilir)
    vergi = min(vergi, kullanilabilir - faiz)
    tur = "akdi ve gecikme" if gecikmeli else "akdi"
    if faiz > 0:
        motor.isle(IslemIstegi(zaman, "KART_FAIZI", "SIMULASYON", hesap_id, acik_sistem_hesabi(db, FAIZ_GELIRI_HESABI, zaman),
                               faiz, f"Kredi kartı {tur} faizi"))
    if vergi > 0:
        motor.isle(IslemIstegi(zaman, "KART_VERGISI", "SIMULASYON", hesap_id, acik_sistem_hesabi(db, VERGI_HESABI, zaman),
                               vergi, "Kredi kartı faizi vergisi (KKDF ve BSMV)"))
    return faiz, vergi


def ekstre_kes(motor: IslemMotoru, db: sqlite3.Connection, zaman: int, hesap_id: int) -> None:
    hesap = db.execute("SELECT * FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()
    if hesap is None or hesap["tur"] != "KREDI_KARTI":
        return
    onceki = db.execute("SELECT * FROM ekstreler WHERE hesap_id = ? ORDER BY kesim DESC LIMIT 1", (hesap_id,)).fetchone()
    if onceki is not None and onceki["kesim"] >= zaman:
        return
    faiz, vergi = _faiz_isle(motor, db, zaman, hesap_id, onceki) if onceki is not None else (0, 0)
    with db:
        # Kesimden önce yapılmış taksitli harcamaların bir taksiti daha bu ekstreye girer.
        db.execute("UPDATE taksitler SET faturalanan = faturalanan + 1 WHERE hesap_id = ? AND faturalanan < taksit_sayisi"
                   " AND zaman < ?", (hesap_id, zaman))
        # Kalanı önceden ödenmiş taksitler kapanır.
        for t in db.execute("SELECT * FROM taksitler WHERE hesap_id = ? AND faturalanan < taksit_sayisi", (hesap_id,)).fetchall():
            if kalan_taksit(t) == 0:
                db.execute("UPDATE taksitler SET faturalanan = taksit_sayisi WHERE islem_id = ?", (t["islem_id"],))
        borc = max(-db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()[0], 0)
        gelecek = gelecek_taksitler(db, hesap_id)
        donem = max(borc - gelecek, 0)
        limit = -(hesap["alt_sinir_kurus"] or 0)
        oran = ASGARI_DUSUK_ONBINDE if limit <= ASGARI_LIMIT_SINIRI_KURUS else ASGARI_YUKSEK_ONBINDE
        asgari = -(-donem * oran // 10_000)
        son_odeme = gun_baslangici(zaman) + (SON_ODEME_GUNU + 1) * GUN - 1
        db.execute("INSERT INTO ekstreler (hesap_id, musteri_id, kesim, son_odeme, donem_borcu_kurus, asgari_kurus,"
                   " gelecek_taksit_kurus, faiz_kurus, vergi_kurus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                   (hesap_id, hesap["musteri_id"], zaman, son_odeme, donem, asgari, gelecek, faiz, vergi))
        if donem > 0:
            tarih = istanbul_saati(son_odeme).strftime("%d.%m.%Y")
            db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                       (hesap["musteri_id"], zaman, f"Kredi kartı ekstreniz kesildi: dönem borcu {kurus_bicimle(donem)}, "
                                                    f"asgari ödeme {kurus_bicimle(asgari)}, son ödeme tarihi {tarih}."))


def son_odeme_hatirlat(db: sqlite3.Connection, zaman: int, ekstre_id: int) -> None:
    """Son ödeme günü sabahı asgari tutar henüz ödenmediyse müşteriye hatırlatılır."""
    e = db.execute("SELECT * FROM ekstreler WHERE id = ?", (ekstre_id,)).fetchone()
    if e is None:
        return
    kalan_asgari = e["asgari_kurus"] - odenen(db, e["hesap_id"], e["kesim"], zaman)
    if kalan_asgari <= 0:
        return
    with db:
        db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                   (e["musteri_id"], zaman, f"Bugün kredi kartınızın son ödeme günü. Asgari ödemeden {kurus_bicimle(kalan_asgari)} "
                                            "kaldı; ödenmezse gecikme faizi işler."))


def ekstre_durumu(e, odenen_kurus: int, zamaninda_kurus: int, simdi: int) -> str:
    """odenen_kurus ekstreye sayılan bütün ödemeler, zamaninda_kurus bunların son ödeme tarihine kadar yapılanlarıdır."""
    if odenen_kurus >= e["donem_borcu_kurus"]:
        return "ODENDI" if zamaninda_kurus >= e["donem_borcu_kurus"] else "GEC_ODENDI"
    if simdi <= e["son_odeme"]:
        return "ASGARI_ODENDI" if odenen_kurus >= e["asgari_kurus"] else "ACIK"
    return "ASGARI_ODENDI" if zamaninda_kurus >= e["asgari_kurus"] else "GECIKMEDE"


def ekstre_ozeti(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict | None:
    """Müşterinin kredi kartı hesabının ekstreleri, bu dönemki harcamaları ve taksitleri."""
    hesap = db.execute("SELECT * FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (musteri_id,)).fetchone()
    if hesap is None:
        return None
    ekstreler = db.execute("SELECT * FROM ekstreler WHERE hesap_id = ? ORDER BY kesim DESC LIMIT 12", (hesap["id"],)).fetchall()
    liste = []
    for i, e in enumerate(ekstreler):
        # Bir ekstreye sayılan ödemeler, ondan sonraki kesime (yoksa bugüne) kadar yapılanlardır.
        bit = ekstreler[i - 1]["kesim"] if i > 0 else simdi
        o = odenen(db, hesap["id"], e["kesim"], bit)
        zamaninda = odenen(db, hesap["id"], e["kesim"], min(e["son_odeme"], bit))
        liste.append({"id": e["id"], "kesim": e["kesim"], "son_odeme": e["son_odeme"], "donem_borcu_kurus": e["donem_borcu_kurus"],
                      "asgari_kurus": e["asgari_kurus"], "gelecek_taksit_kurus": e["gelecek_taksit_kurus"],
                      "faiz_kurus": e["faiz_kurus"], "vergi_kurus": e["vergi_kurus"], "odenen_kurus": o,
                      "durum": ekstre_durumu(e, o, zamaninda, simdi)})
    son_kesim = ekstreler[0]["kesim"] if ekstreler else hesap["acilis"]
    bu_donem = db.execute("SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler WHERE gonderen_hesap_id = ? AND tur = 'KART_HARCAMA'"
                          " AND karar <> 'RET' AND zaman >= ?", (hesap["id"], son_kesim)).fetchone()[0]
    taksitler = [{"islem_id": t["islem_id"], "aciklama": t["aciklama"], "zaman": t["zaman"], "tutar_kurus": t["tutar_kurus"],
                  "taksit_sayisi": t["taksit_sayisi"], "faturalanan": t["faturalanan"],
                  # Sıradaki taksitin tutarı; bölmeden kalan kuruşlar ilk taksitte olduğundan ilk taksit farklı olabilir.
                  "aylik_kurus": min(taksit_tutari(t["tutar_kurus"], t["taksit_sayisi"], t["faturalanan"] + 1), kalan_taksit(t)),
                  "kalan_kurus": kalan_taksit(t)}
                 for t in db.execute("SELECT t.*, i.aciklama FROM taksitler t JOIN islemler i ON i.id = t.islem_id"
                                     " WHERE t.hesap_id = ? AND t.faturalanan < t.taksit_sayisi ORDER BY t.zaman DESC LIMIT 50",
                                     (hesap["id"],))]
    musteri = db.execute("SELECT ziyaretci_anahtar_ozeti IS NOT NULL FROM musteriler WHERE id = ?", (musteri_id,)).fetchone()[0]
    gun = kesim_gunu(hesap["id"], None) if musteri else None
    # Kesim günü her ay aynıdır; geçmişi olan (ör. devralınmış) müşteride son kesimin gününden okunur.
    if ekstreler:
        gun = istanbul_saati(ekstreler[0]["kesim"]).day
    elif db.execute("SELECT 1 FROM devralinan_musteriler WHERE musteri_id = ?", (musteri_id,)).fetchone() is not None:
        # Henüz ekstresi kesilmemiş devralınan müşteride kesim, simülasyondaki ödeme alışkanlığından çıkar.
        from uretici import musteri_ozellikleri
        tohum = int(db.execute("SELECT deger FROM simulasyon_durumu WHERE anahtar = 'tohum'").fetchone()[0])
        profil = db.execute("SELECT profil FROM musteriler WHERE id = ?", (musteri_id,)).fetchone()[0]
        gun = kesim_gunu(hesap["id"], musteri_ozellikleri(tohum, musteri_id, profil).kk_odeme_gunu)
    limit = -(hesap["alt_sinir_kurus"] or 0)
    return {"hesap_id": hesap["id"], "limit_kurus": limit, "borc_kurus": max(-hesap["bakiye_kurus"], 0),
            "kullanilabilir_kurus": hesap["bakiye_kurus"] + limit, "kesim_gunu": gun, "bu_donem_harcama_kurus": bu_donem,
            "gelecek_taksit_kurus": gelecek_taksitler(db, hesap["id"]), "ekstreler": liste, "taksitler": taksitler,
            "oranlar": {"akdi_onbinde": AKDI_FAIZ_ONBINDE, "gecikme_onbinde": GECIKME_FAIZ_ONBINDE,
                        "vergi_onbinde": FAIZ_VERGISI_ONBINDE},
            "taksit_secenekleri": list(TAKSIT_SECENEKLERI), "taksit_en_az_kurus": TAKSIT_EN_AZ_KURUS}
