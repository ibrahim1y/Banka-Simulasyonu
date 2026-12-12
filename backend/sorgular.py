# Arayüze veri hazırlayan okuma sorguları. Hepsi yalnızca okur; yazma işlem motorunun ve simülasyonun işidir.
import json
import sqlite3
from datetime import datetime
from pathlib import Path

from islem_motoru import GUN
from para import ISTANBUL, gun_baslangici, istanbul_saati
from uretici import KUMBARA_FAIZI_ONBINDE, KUMBARA_STOPAJI_ONBINDE, faiz_hesapla

# Bir işlemin listelerde gösterilmesi için gereken her şey tek sorguda toplanır.
_ISLEM_SORGUSU = """
SELECT i.id, i.zaman, i.tur, i.kaynak, i.karar, i.tutar_kurus, i.aciklama, i.musteri_id, i.kart_id,
       i.gonderen_hesap_id, gh.numara AS gonderen_no, gh.tur AS gonderen_tur, gh.musteri_id AS gonderen_musteri_id,
       COALESCE(gm.ad || ' ' || gm.soyad, gh.ad) AS gonderen_ad,
       i.alan_hesap_id, ah.numara AS alan_no, ah.tur AS alan_tur, ah.musteri_id AS alan_musteri_id,
       COALESCE(am.ad || ' ' || am.soyad, ah.ad) AS alan_ad,
       y.kategori
FROM islemler i
JOIN hesaplar gh ON gh.id = i.gonderen_hesap_id
LEFT JOIN musteriler gm ON gm.id = gh.musteri_id
JOIN hesaplar ah ON ah.id = i.alan_hesap_id
LEFT JOIN musteriler am ON am.id = ah.musteri_id
LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id
"""


def okuma_baglantisi(yol) -> sqlite3.Connection:
    """Yalnızca okuyan ayrı bir bağlantı. WAL sayesinde simülasyon yazarken de okuyabilir."""
    baglanti = sqlite3.connect(f"file:{Path(yol).as_posix()}?mode=ro", uri=True, check_same_thread=False)
    baglanti.row_factory = sqlite3.Row
    return baglanti


def kart_maskele(numara: str) -> str:
    """Kart numarasının yalnızca son dört hanesi gösterilir."""
    return f"•••• •••• •••• {numara[-4:]}"


# Alıcının ad ve soyadını havale önizlemesi için baş harfleri kalacak biçimde maskeler.
def ad_maskele(ad: str, soyad: str) -> str:
    parcalar = [p for p in f"{ad} {soyad}".split() if p]
    return " ".join(f"{p[0]}***" for p in parcalar)


# Takma adın bağlı olduğu alıcının maskeli adını ve maskeli hesap numarasını döner.
def takma_ad_sorgula(db: sqlite3.Connection, ad: str) -> dict | None:
    temiz = ad.strip().lstrip("@").lower()
    satir = db.execute(
        "SELECT t.ad, m.ad AS musteri_ad, m.soyad AS musteri_soyad, h.numara AS hesap_no"
        " FROM takma_adlar t"
        " JOIN hesaplar h ON h.id = t.hesap_id"
        " JOIN musteriler m ON m.id = h.musteri_id"
        " WHERE t.ad = ? AND h.tur = 'VADESIZ'",
        (temiz,),
    ).fetchone()
    if satir is None:
        return None
    return {
        "ad": satir["ad"],
        "alici_ad": ad_maskele(satir["musteri_ad"], satir["musteri_soyad"]),
        "hesap_no": f"•••• {satir['hesap_no'][-4:]}",
    }


def _islemleri_bicimle(db: sqlite3.Connection, satirlar: list[sqlite3.Row]) -> list[dict]:
    if not satirlar:
        return []
    kimlikler = [s["id"] for s in satirlar]
    yer = ",".join("?" * len(kimlikler))
    uyarilar: dict[int, list[dict]] = {}
    for u in db.execute(f"SELECT islem_id, kural, seviye, mesaj FROM uyarilar WHERE islem_id IN ({yer}) ORDER BY id", kimlikler):
        uyarilar.setdefault(u["islem_id"], []).append({"kural": u["kural"], "seviye": u["seviye"], "mesaj": u["mesaj"]})
    sonuc = []
    for s in satirlar:
        sonuc.append({
            "id": s["id"], "zaman": s["zaman"], "tur": s["tur"], "kaynak": s["kaynak"], "karar": s["karar"],
            "tutar_kurus": s["tutar_kurus"], "aciklama": s["aciklama"], "kategori": s["kategori"],
            "gonderen": {"hesap_id": s["gonderen_hesap_id"], "no": s["gonderen_no"], "ad": s["gonderen_ad"],
                         "tur": s["gonderen_tur"], "musteri_id": s["gonderen_musteri_id"]},
            "alan": {"hesap_id": s["alan_hesap_id"], "no": s["alan_no"], "ad": s["alan_ad"], "tur": s["alan_tur"],
                     "musteri_id": s["alan_musteri_id"]},
            "uyarilar": uyarilar.get(s["id"], []),
        })
    return sonuc


def islemler(db: sqlite3.Connection, *, karar: str | None = None, tur: str | None = None, musteri_id: int | None = None,
             hesap_id: int | None = None, sadece_uyarili: bool = False, once: int | None = None, sonra: int | None = None,
             adet: int = 50, kart_id: int | None = None) -> list[dict]:
    """Son işlemler, yeniden eskiye. 'once' verilirse o kimlikten eski olanlar gelir (sayfalama);
    'sonra' verilirse o kimlikten yeni olanlar eskiden yeniye gelir (canlı akış)."""
    kosullar, parametreler = [], []
    if karar:
        kosullar.append("i.karar = ?")
        parametreler.append(karar)
    if tur:
        kosullar.append("i.tur = ?")
        parametreler.append(tur)
    # Müşteri filtresi hesap kimliklerine çevrilir; böylece gönderen ve alan hesap indeksleri kullanılır.
    hesaplar = []
    if musteri_id is not None:
        hesaplar = [s[0] for s in db.execute("SELECT id FROM hesaplar WHERE musteri_id = ?", (musteri_id,))] or [-1]
    if hesap_id is not None:
        hesaplar = [h for h in hesaplar if h == hesap_id] if musteri_id is not None else [hesap_id]
        hesaplar = hesaplar or [-1]
    if hesaplar:
        yer = ",".join("?" * len(hesaplar))
        kosullar.append(f"(i.gonderen_hesap_id IN ({yer}) OR i.alan_hesap_id IN ({yer}))")
        parametreler += hesaplar + hesaplar
    # Bir kartla yapılan harcamalar (banka kartı hareketleri) kart kimliğiyle süzülür.
    if kart_id is not None:
        kosullar.append("i.kart_id = ?")
        parametreler.append(kart_id)
        # Müşteri süzgecinde yalnız müşterinin kendi kartı sorgulanabilir.
        if musteri_id is not None:
            kosullar.append("i.kart_id IN (SELECT id FROM kartlar WHERE musteri_id = ?)")
            parametreler.append(musteri_id)
    if sadece_uyarili:
        kosullar.append("i.karar <> 'ONAY'")
    if once is not None:
        kosullar.append("i.id < ?")
        parametreler.append(once)
    if sonra is not None:
        kosullar.append("i.id > ?")
        parametreler.append(sonra)
    where = f"WHERE {' AND '.join(kosullar)}" if kosullar else ""
    sira = "ASC" if sonra is not None else "DESC"
    satirlar = db.execute(f"{_ISLEM_SORGUSU} {where} ORDER BY i.id {sira} LIMIT ?", [*parametreler, adet]).fetchall()
    return _islemleri_bicimle(db, satirlar)


def simulasyon_zamani(db: sqlite3.Connection) -> int:
    return int(db.execute("SELECT deger FROM simulasyon_durumu WHERE anahtar = 'son_islenen_zaman'").fetchone()[0])


def panel_ozeti(db: sqlite3.Connection) -> dict:
    """Banka panelinin üst kısmındaki rakamlar ve grafiklerin verisi."""
    simdi = simulasyon_zamani(db)
    bugun = gun_baslangici(simdi)
    otuz_gun_once = bugun - 29 * GUN

    musteri_sayisi = db.execute("SELECT COUNT(*) FROM musteriler").fetchone()[0]
    mevduat = db.execute("SELECT COALESCE(SUM(bakiye_kurus), 0) FROM hesaplar WHERE tur = 'VADESIZ'").fetchone()[0]
    kredi_borcu = -db.execute("SELECT COALESCE(SUM(bakiye_kurus), 0) FROM hesaplar WHERE tur = 'KREDI_KARTI'").fetchone()[0]

    bugun_satiri = db.execute(
        "SELECT COUNT(*) AS adet,"
        " COALESCE(SUM(CASE WHEN karar <> 'RET' AND tur <> 'ACILIS' THEN tutar_kurus END), 0) AS hacim,"
        " SUM(karar = 'ONAY') AS onay, SUM(karar = 'UYARI') AS uyari, SUM(karar = 'RET') AS ret"
        " FROM islemler WHERE zaman >= ?", (bugun,)).fetchone()

    gunluk = []
    satirlar = {s["gun"]: s for s in db.execute(
        "SELECT (zaman - ?) / ? AS gun, COUNT(*) AS adet,"
        " COALESCE(SUM(CASE WHEN karar <> 'RET' THEN tutar_kurus END), 0) AS hacim,"
        " SUM(karar = 'UYARI') AS uyari, SUM(karar = 'RET') AS ret"
        " FROM islemler WHERE zaman >= ? AND tur <> 'ACILIS' GROUP BY gun", (otuz_gun_once, GUN, otuz_gun_once))}
    for i in range(30):
        s = satirlar.get(i)
        gunluk.append({"gun": otuz_gun_once + i * GUN, "adet": s["adet"] if s else 0, "hacim_kurus": s["hacim"] if s else 0,
                       "uyari": s["uyari"] if s else 0, "ret": s["ret"] if s else 0})

    kategoriler = [dict(s) for s in db.execute(
        "SELECT y.kategori, COUNT(*) AS adet, SUM(i.tutar_kurus) AS tutar_kurus FROM islemler i"
        " JOIN is_yerleri y ON y.id = i.is_yeri_id"
        " WHERE i.zaman >= ? AND i.karar <> 'RET' AND i.tur = 'KART_HARCAMA'"
        " GROUP BY y.kategori ORDER BY tutar_kurus DESC", (otuz_gun_once,))]
    turler = [dict(s) for s in db.execute(
        "SELECT tur, COUNT(*) AS adet, SUM(tutar_kurus) AS tutar_kurus FROM islemler"
        " WHERE zaman >= ? AND karar <> 'RET' AND tur <> 'ACILIS' GROUP BY tur ORDER BY adet DESC", (otuz_gun_once,))]
    sehirler = [dict(s) for s in db.execute(
        "SELECT m.sehir, COUNT(*) AS musteri, SUM(h.bakiye_kurus) AS mevduat_kurus FROM musteriler m"
        " JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ' GROUP BY m.sehir ORDER BY musteri DESC")]
    kurallar = [dict(s) for s in db.execute(
        "SELECT u.kural, u.seviye, COUNT(*) AS adet FROM uyarilar u JOIN islemler i ON i.id = u.islem_id"
        " WHERE i.zaman >= ? GROUP BY u.kural, u.seviye ORDER BY adet DESC", (otuz_gun_once,))]

    return {
        "simulasyon_zamani": simdi,
        "musteri_sayisi": musteri_sayisi,
        "toplam_mevduat_kurus": mevduat,
        "toplam_kredi_borcu_kurus": kredi_borcu,
        "bugun": {"adet": bugun_satiri["adet"], "hacim_kurus": bugun_satiri["hacim"], "onay": bugun_satiri["onay"] or 0,
                  "uyari": bugun_satiri["uyari"] or 0, "ret": bugun_satiri["ret"] or 0},
        "son_30_gun": gunluk,
        "kategoriler": kategoriler,
        "islem_turleri": turler,
        "sehirler": sehirler,
        "kurallar": kurallar,
    }


def musteri_ara(db: sqlite3.Connection, ara: str = "", adet: int = 50) -> list[dict]:
    desen = f"%{ara.strip()}%"
    return [dict(s) for s in db.execute(
        "SELECT m.id, m.ad, m.soyad, m.sehir, m.profil, m.ziyaretci_anahtar_ozeti IS NOT NULL AS ziyaretci,"
        " h.numara AS hesap_no, h.bakiye_kurus FROM musteriler m"
        " JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"
        " WHERE m.ad || ' ' || m.soyad LIKE ? OR m.sehir LIKE ? OR h.numara LIKE ?"
        " GROUP BY m.id ORDER BY m.id LIMIT ?", (desen, desen, desen, adet))]


def musteri_detayi(db: sqlite3.Connection, musteri_id: int) -> dict | None:
    musteri = db.execute(
        "SELECT id, ad, soyad, sehir, dogum_yili, profil, olusturma, ziyaretci_anahtar_ozeti IS NOT NULL AS ziyaretci"
        " FROM musteriler WHERE id = ?", (musteri_id,)).fetchone()
    if musteri is None:
        return None
    hesaplar = [dict(s) for s in db.execute(
        "SELECT id, numara, ad, tur, bakiye_kurus, alt_sinir_kurus, acilis FROM hesaplar WHERE musteri_id = ? ORDER BY id",
        (musteri_id,))]
    kartlar = [{**dict(s), "numara": kart_maskele(s["numara"])} for s in db.execute(
        # Ayar satırı olmayan kart internet alışverişine açıktır.
        "SELECT k.id, k.hesap_id, k.tur, k.numara, k.son_kullanma, k.gunluk_limit_kurus, k.durum,"
        " COALESCE(a.internet_izni, 1) AS internet_izni FROM kartlar k LEFT JOIN kart_ayarlari a ON a.kart_id = k.id"
        " WHERE k.musteri_id = ? ORDER BY k.id", (musteri_id,))]
    tanidiklar = [dict(s) for s in db.execute(
        "SELECT m.id, m.ad, m.soyad, t.iliski, h.numara AS hesap_no FROM tanidiklar t"
        " JOIN musteriler m ON m.id = t.tanidik_id JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"
        " WHERE t.musteri_id = ? ORDER BY m.ad, m.soyad", (musteri_id,))]
    # Müşterinin vadesiz hesabına tanımlı takma adı detay yanıtına eklenir.
    takma_ad_satir = db.execute(
        "SELECT t.ad FROM takma_adlar t JOIN hesaplar h ON h.id = t.hesap_id"
        " WHERE h.musteri_id = ? AND h.tur = 'VADESIZ'",
        (musteri_id,),
    ).fetchone()
    return {
        **dict(musteri),
        "hesaplar": hesaplar,
        "kartlar": kartlar,
        "tanidiklar": tanidiklar,
        "takma_ad": takma_ad_satir["ad"] if takma_ad_satir else None,
    }


def is_yerleri(db: sqlite3.Connection, kategori: str | None = None) -> list[dict]:
    if kategori:
        satirlar = db.execute("SELECT id, ad, kategori, sehir FROM is_yerleri WHERE kategori = ? ORDER BY ad, sehir", (kategori,))
    else:
        satirlar = db.execute("SELECT id, ad, kategori, sehir FROM is_yerleri WHERE kategori <> 'FATURA' ORDER BY kategori, ad, sehir")
    return [dict(s) for s in satirlar]


def yatirim_aktarimlari(db: sqlite3.Connection, musteri_id: int, adet: int = 20) -> list[dict]:
    """Bekleyen aktarımların hepsi ve son aktarımlar, yeniden eskiye."""
    return [dict(s) for s in db.execute(
        "SELECT kimlik, yon, tutar_kurus, durum, olusturma FROM yatirim_aktarimlari WHERE musteri_id = ?"
        " ORDER BY durum = 'BEKLIYOR' DESC, olusturma DESC, kimlik LIMIT MAX(?, (SELECT COUNT(*) FROM yatirim_aktarimlari"
        " WHERE musteri_id = ? AND durum = 'BEKLIYOR'))", (musteri_id, adet, musteri_id))]


def bildirimler(db: sqlite3.Connection, musteri_id: int, adet: int = 30) -> list[dict]:
    return [dict(s) for s in db.execute(
        "SELECT id, islem_id, zaman, mesaj, okundu FROM bildirimler WHERE musteri_id = ? ORDER BY id DESC LIMIT ?",
        (musteri_id, adet))]


# Müşterinin kendi parasının nereye gittiği. Yalnızca müşteriyle dışarısı arasındaki para sayılır:
# kart borcu ödemesi gibi kendi hesapları arasındaki hareketler, açılış bakiyesi ve yatırım hesabıyla aktarımlar
# gelir ya da gider değildir. Kredi kartıyla yapılan harcama, ödendiği gün değil harcandığı gün gider sayılır.
GIDER_TURLERI = ("KART_HARCAMA", "HAVALE", "FATURA", "KIRA")
GELIR_TURLERI = ("MAAS", "HAVALE")


def _ay_baslangici(yil: int, ay: int) -> int:
    return int(datetime(yil, ay, 1, tzinfo=ISTANBUL).timestamp())


def _onceki_ay(yil: int, ay: int) -> tuple[int, int]:
    return (yil - 1, 12) if ay == 1 else (yil, ay - 1)


def harcama_analizi(db: sqlite3.Connection, musteri_id: int, ay_sayisi: int = 6) -> dict:
    """Son aylardaki gelir ve gider toplamları, bu ayın ve geçen ayın kategorilere göre giderleri.
    Aylar İstanbul saatine göredir; müşterinin açıldığı aydan önceki aylar listelenmez."""
    simdi = simulasyon_zamani(db)
    yerel = istanbul_saati(simdi)
    aylar = [(yerel.year, yerel.month)]
    for _ in range(ay_sayisi - 1):
        aylar.insert(0, _onceki_ay(*aylar[0]))
    olusturma = db.execute("SELECT olusturma FROM musteriler WHERE id = ?", (musteri_id,)).fetchone()[0]
    acilis = istanbul_saati(olusturma)
    aylar = [a for a in aylar if a >= (acilis.year, acilis.month)] or [aylar[-1]]
    baslangiclar = [_ay_baslangici(*a) for a in aylar]

    hesaplar = {s[0] for s in db.execute("SELECT id FROM hesaplar WHERE musteri_id = ?", (musteri_id,))}
    yer = ",".join("?" * len(hesaplar))
    satirlar = db.execute(
        "SELECT i.zaman, i.tur, i.tutar_kurus, i.gonderen_hesap_id, i.alan_hesap_id, y.kategori FROM islemler i"
        " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id"
        f" WHERE (i.gonderen_hesap_id IN ({yer}) OR i.alan_hesap_id IN ({yer})) AND i.karar <> 'RET' AND i.zaman >= ?",
        [*hesaplar, *hesaplar, _ay_baslangici(*_onceki_ay(*aylar[0]))]).fetchall()

    ozet = {b: {"gelir_kurus": 0, "gider_kurus": 0} for b in baslangiclar}
    bu_ay, gecen_ay = baslangiclar[-1], _ay_baslangici(*_onceki_ay(*aylar[-1]))
    # Ay bitmeden geçen ayın tamamıyla karşılaştırmak yanıltır; geçen ayın aynı gününe kadarki gideri ayrıca toplanır.
    ayni_donem_sonu = min(gecen_ay + (simdi - bu_ay), bu_ay)
    gecen_ay_ayni_donem = 0
    kategoriler: dict[str, dict] = {}
    for s in satirlar:
        giden = s["gonderen_hesap_id"] in hesaplar and s["alan_hesap_id"] not in hesaplar
        gelen = s["alan_hesap_id"] in hesaplar and s["gonderen_hesap_id"] not in hesaplar
        y = istanbul_saati(s["zaman"])
        ay = _ay_baslangici(y.year, y.month)
        if giden and s["tur"] in GIDER_TURLERI:
            if ay in ozet:
                ozet[ay]["gider_kurus"] += s["tutar_kurus"]
            if ay == gecen_ay and s["zaman"] <= ayni_donem_sonu:
                gecen_ay_ayni_donem += s["tutar_kurus"]
            if ay in (bu_ay, gecen_ay):
                # İş yeri bilinmeyen kart harcaması "DIGER" grubuna girer.
                kategori = (s["kategori"] or "DIGER") if s["tur"] == "KART_HARCAMA" else s["tur"]
                k = kategoriler.setdefault(kategori, {"kategori": kategori, "bu_ay_kurus": 0, "gecen_ay_kurus": 0, "adet": 0})
                if ay == bu_ay:
                    k["bu_ay_kurus"] += s["tutar_kurus"]
                    k["adet"] += 1
                else:
                    k["gecen_ay_kurus"] += s["tutar_kurus"]
        elif gelen and s["tur"] in GELIR_TURLERI and ay in ozet:
            ozet[ay]["gelir_kurus"] += s["tutar_kurus"]
        # İtiraz iadesi gibi müşteriye gelen kart harcaması iadeleri o ayın giderinden ve kategorisinden düşülür.
        elif gelen and s["tur"] == "KART_HARCAMA":
            if ay in ozet:
                ozet[ay]["gider_kurus"] -= s["tutar_kurus"]
            if ay == gecen_ay and s["zaman"] <= ayni_donem_sonu:
                gecen_ay_ayni_donem -= s["tutar_kurus"]
            if ay in (bu_ay, gecen_ay):
                kategori = s["kategori"] or "DIGER"
                k = kategoriler.setdefault(kategori, {"kategori": kategori, "bu_ay_kurus": 0, "gecen_ay_kurus": 0, "adet": 0})
                if ay == bu_ay:
                    k["bu_ay_kurus"] -= s["tutar_kurus"]
                else:
                    k["gecen_ay_kurus"] -= s["tutar_kurus"]

    return {
        "simulasyon_zamani": simdi,
        "aylar": [{"baslangic": b, **ozet[b]} for b in baslangiclar],
        "gecen_ay_ayni_donem_gider_kurus": gecen_ay_ayni_donem,
        "kategoriler": sorted(kategoriler.values(), key=lambda k: (-k["bu_ay_kurus"], -k["gecen_ay_kurus"], k["kategori"])),
    }


# Müşterinin kumbarası; açılmamışsa None.
def kumbara(db: sqlite3.Connection, musteri_id: int) -> dict | None:
    satir = db.execute("SELECT k.hesap_id, h.numara, h.bakiye_kurus, k.para_ustu, k.hedef_kurus FROM kumbaralar k"
                       " JOIN hesaplar h ON h.id = k.hesap_id WHERE k.musteri_id = ?", (musteri_id,)).fetchone()
    if satir is None:
        return None
    # Kumbaranın yıllık faizi ve stopajı da gösterilir.
    return {**dict(satir), "para_ustu": bool(satir["para_ustu"]), "yillik_faiz_onbinde": KUMBARA_FAIZI_ONBINDE,
            "stopaj_onbinde": KUMBARA_STOPAJI_ONBINDE}


# Müşteriden istenen (gelen) ve müşterinin istediği (giden) son istekler, karşı tarafın adıyla.
def para_istekleri(db: sqlite3.Connection, musteri_id: int, adet: int = 50) -> dict:
    def liste(kendi: str, karsi: str) -> list[dict]:
        return [dict(s) for s in db.execute(
            f"SELECT p.id, p.tutar_kurus, p.aciklama, p.durum, p.grup, p.olusturma, p.sonuc_zamani,"
            f" m.ad || ' ' || m.soyad AS karsi_taraf, h.numara AS karsi_hesap_no FROM para_istekleri p"
            f" JOIN musteriler m ON m.id = p.{karsi} JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"
            f" WHERE p.{kendi} = ? ORDER BY p.durum <> 'BEKLIYOR', p.id DESC LIMIT ?", (musteri_id, adet))]
    return {"gelen": liste("odeyen_musteri_id", "isteyen_musteri_id"),
            "giden": liste("isteyen_musteri_id", "odeyen_musteri_id")}


# Müşterinin yürürlükteki düzenli ödeme talimatları. Alıcı, havalede hesap sahibi, faturada kurumdur.
def talimatlar(db: sqlite3.Connection, musteri_id: int) -> list[dict]:
    return [dict(s) for s in db.execute(
        "SELECT t.id, t.tur, t.gun, t.tutar_kurus, t.aciklama, t.olusturma, t.is_yeri_id,"
        " COALESCE(y.ad, m.ad || ' ' || m.soyad) AS alici, h.numara AS alici_hesap_no FROM talimatlar t"
        " LEFT JOIN hesaplar h ON h.id = t.alan_hesap_id LEFT JOIN musteriler m ON m.id = h.musteri_id"
        " LEFT JOIN is_yerleri y ON y.id = t.is_yeri_id WHERE t.musteri_id = ? AND t.aktif = 1 ORDER BY t.gun, t.id",
        (musteri_id,))]


# Müşterinin vadeli hesapları, açıklar önce. Açık hesapta vade sonunda alınacak brüt faiz ve stopaj da döner.
def vadeli_hesaplar(db: sqlite3.Connection, musteri_id: int) -> list[dict]:
    sonuc = []
    for s in db.execute("SELECT v.*, h.numara, h.bakiye_kurus FROM vadeli_hesaplar v JOIN hesaplar h ON h.id = v.hesap_id"
                        " WHERE v.musteri_id = ? ORDER BY v.durum <> 'ACIK', v.vade_sonu DESC LIMIT 30", (musteri_id,)):
        d = dict(s)
        if d["durum"] == "ACIK":
            d["brut_faiz_kurus"], d["stopaj_kurus"] = faiz_hesapla(d["anapara_kurus"], d["yillik_faiz_onbinde"],
                                                                   d["vade_gun"], d["stopaj_onbinde"])
        sonuc.append(d)
    return sonuc


# Müşterinin bütçeleri ve her kategoride bu ay yapılan kart harcaması.
def butceler(db: sqlite3.Connection, musteri_id: int) -> list[dict]:
    zaman = int(db.execute("SELECT deger FROM simulasyon_durumu WHERE anahtar = 'son_islenen_zaman'").fetchone()[0])
    return [{"kategori": s["kategori"], "limit_kurus": s["limit_kurus"],
             "harcanan_kurus": bu_ayki_kategori_harcamasi(db, musteri_id, s["kategori"], zaman)}
            for s in db.execute("SELECT kategori, limit_kurus FROM butceler WHERE musteri_id = ? ORDER BY kategori", (musteri_id,))]

# Müşterinin bu ay (İstanbul saatiyle) kategoride onaylanmış kart harcamalarının toplamı.
def bu_ayki_kategori_harcamasi(db: sqlite3.Connection, musteri_id: int, kategori: str, zaman: int) -> int:
    ay_basi = int(istanbul_saati(zaman).replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    return db.execute("SELECT COALESCE(SUM(i.tutar_kurus), 0) FROM islemler i JOIN is_yerleri y ON y.id = i.is_yeri_id"
                      " WHERE i.musteri_id = ? AND i.tur = 'KART_HARCAMA' AND i.karar <> 'RET' AND y.kategori = ?"
                      " AND i.zaman >= ? AND i.zaman <= ?", (musteri_id, kategori, ay_basi, zaman)).fetchone()[0]


# Müşterinin onay bekleyen ve sonuçlanmış son havaleleri. Süresi dolup hâlâ BEKLIYOR olan kayıt
# SURESI_DOLDU olarak gösterilir. Onaylandığı anda bakiye yetmediği için reddedilen havale REDDEDILDI olarak gösterilir.
# Bekleyenler her zaman listenin başındadır; sonuçlanmış kayıtlar onları listeden itemez.
def bekleyen_islemler(db: sqlite3.Connection, musteri_id: int, onay_suresi_sn: int, adet: int = 20) -> list[dict]:
    simdi = simulasyon_zamani(db)
    sonuc = []
    for s in db.execute("SELECT b.*, h.numara, m.ad, m.soyad, i.karar FROM bekleyen_islemler b"
                        " JOIN hesaplar h ON h.id = b.alan_hesap_id LEFT JOIN musteriler m ON m.id = h.musteri_id"
                        " LEFT JOIN islemler i ON i.id = b.islem_id WHERE b.musteri_id = ?"
                        " ORDER BY b.durum = 'BEKLIYOR' DESC, b.id DESC LIMIT ?", (musteri_id, adet)):
        son = s["olusturma"] + onay_suresi_sn
        durum = "SURESI_DOLDU" if s["durum"] == "BEKLIYOR" and simdi > son else s["durum"]
        if durum == "ONAYLANDI" and s["karar"] == "RET":
            durum = "REDDEDILDI"
        sonuc.append({"id": s["id"], "tur": s["tur"], "tutar_kurus": s["tutar_kurus"], "alici_hesap_no": s["numara"],
                      "alici_ad": ad_maskele(s["ad"], s["soyad"]) if s["ad"] else None, "aciklama": s["aciklama"],
                      "olusturma": s["olusturma"], "son_gecerlilik": son, "durum": durum, "islem_id": s["islem_id"],
                      "uyarilar": json.loads(s["uyarilar"])})
    return sonuc


# Müşterinin bu ay otomatik yatırım izniyle yaptığı aktarımların toplamı. İade edilen
# ve iptal edilen aktarımlar da sayılır; izin sınırı istenen para miktarını sınırlar.
def bu_ayki_otomatik_aktarim(db: sqlite3.Connection, musteri_id: int, zaman: int) -> int:
    ay_basi = int(istanbul_saati(zaman).replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    return db.execute("SELECT COALESCE(SUM(tutar_kurus), 0) FROM otomatik_aktarimlar WHERE musteri_id = ? AND zaman >= ?",
                      (musteri_id, ay_basi)).fetchone()[0]


def otomatik_izin(db: sqlite3.Connection, musteri_id: int) -> dict:
    izin = db.execute("SELECT aylik_limit_kurus FROM otomatik_yatirim_izinleri WHERE musteri_id = ?", (musteri_id,)).fetchone()
    return {"aylik_limit_kurus": izin[0] if izin else None,
            "bu_ay_kullanilan_kurus": bu_ayki_otomatik_aktarim(db, musteri_id, simulasyon_zamani(db))}


# Son girişler, en yenisi başta.
def oturumlar(db: sqlite3.Connection, musteri_id: int, adet: int = 10) -> list[dict]:
    return [dict(s) for s in db.execute("SELECT zaman, cihaz FROM oturumlar WHERE musteri_id = ? ORDER BY id DESC LIMIT ?",
                                        (musteri_id, adet))]


# Müşterinin döviz ve altın varlıkları ve son alış-satışları.
def doviz_ozeti(db: sqlite3.Connection, musteri_id: int) -> dict:
    varliklar = {s["birim"]: s["miktar"] for s in db.execute(
        "SELECT birim, miktar FROM doviz_hesaplari WHERE musteri_id = ?", (musteri_id,))}
    islemler = [dict(s) for s in db.execute(
        "SELECT birim, yon, miktar, kur_kurus, tl_kurus, zaman FROM doviz_islemleri WHERE musteri_id = ?"
        " ORDER BY id DESC LIMIT 20", (musteri_id,))]
    return {"varliklar": varliklar, "islemler": islemler}


# Müşteri profillerinin son 30 gündeki davranışı yan yana. Gelir, müşterinin vadesiz hesabına
# başka bir müşteriden veya dışarıdan gelen paradır; harcama kartla, faturayla ve kirayla çıkan paradır.
# Uyarı oranı, müşterinin başlattığı işlemlerin kaçta kaçının bir uyarı kuralına takıldığıdır.
def musteri_gruplari(db: sqlite3.Connection) -> list[dict]:
    simdi = simulasyon_zamani(db)
    baslangic = simdi - 30 * GUN
    gruplar = {s["profil"]: dict(s) for s in db.execute(
        "SELECT m.profil, COUNT(*) AS musteri_sayisi, AVG(h.bakiye_kurus) AS ortalama_bakiye FROM musteriler m"
        " JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"
        " WHERE m.ziyaretci_anahtar_ozeti IS NULL GROUP BY m.profil")}
    gelir = {s[0]: s[1] for s in db.execute(
        "SELECT m.profil, SUM(i.tutar_kurus) FROM islemler i JOIN hesaplar h ON h.id = i.alan_hesap_id AND h.tur = 'VADESIZ'"
        " JOIN musteriler m ON m.id = h.musteri_id JOIN hesaplar g ON g.id = i.gonderen_hesap_id"
        " WHERE i.zaman > ? AND i.karar <> 'RET' AND m.ziyaretci_anahtar_ozeti IS NULL"
        " AND COALESCE(g.musteri_id, -1) <> h.musteri_id AND i.tur IN ('MAAS', 'HAVALE')"
        " GROUP BY m.profil", (baslangic,))}
    harcama = {}
    uyari = {}
    for s in db.execute(
            "SELECT m.profil, SUM(CASE WHEN i.tur IN ('KART_HARCAMA', 'FATURA', 'KIRA') AND i.karar <> 'RET'"
            " THEN i.tutar_kurus END), COUNT(*), SUM(i.karar = 'UYARI') FROM islemler i JOIN musteriler m ON m.id = i.musteri_id"
            " WHERE i.zaman > ? AND m.ziyaretci_anahtar_ozeti IS NULL GROUP BY m.profil", (baslangic,)):
        harcama[s[0]] = s[1] or 0
        uyari[s[0]] = (s[3] or 0) / s[2] if s[2] else 0
    sonuc = []
    for profil, g in gruplar.items():
        n = g["musteri_sayisi"]
        sonuc.append({"profil": profil, "musteri_sayisi": n, "ortalama_bakiye_kurus": round(g["ortalama_bakiye"] or 0),
                      "ortalama_gelir_kurus": round(gelir.get(profil, 0) / n), "ortalama_harcama_kurus": round(harcama.get(profil, 0) / n),
                      "uyari_orani": round(uyari.get(profil, 0), 4)})
    return sorted(sonuc, key=lambda s: s["profil"])


# Son 30 günde her kuralın kaç işlemi yakaladığı, günün hangi saatlerinde çalıştığı ve kart
# harcamalarında hangi iş yeri kategorilerinde yoğunlaştığı.
def kural_raporu(db: sqlite3.Connection) -> list[dict]:
    simdi = simulasyon_zamani(db)
    kurallar: dict[str, dict] = {}
    for s in db.execute(
            "SELECT u.kural, u.seviye, i.zaman, y.kategori, i.tutar_kurus FROM uyarilar u JOIN islemler i ON i.id = u.islem_id"
            " LEFT JOIN is_yerleri y ON y.id = i.is_yeri_id WHERE i.zaman > ?", (simdi - 30 * GUN,)):
        k = kurallar.setdefault(s["kural"], {"kural": s["kural"], "adet": 0, "ret": 0, "uyari": 0, "tutar_kurus": 0,
                                             "saatler": [0] * 24, "kategoriler": {}})
        k["adet"] += 1
        k["ret" if s["seviye"] == "RET" else "uyari"] += 1
        k["tutar_kurus"] += s["tutar_kurus"]
        k["saatler"][istanbul_saati(s["zaman"]).hour] += 1
        if s["kategori"]:
            k["kategoriler"][s["kategori"]] = k["kategoriler"].get(s["kategori"], 0) + 1
    return sorted(kurallar.values(), key=lambda k: -k["adet"])


# Birleşik net varlık. Müşterinin bankadaki bütün hesapları, döviz ve altını (bankanın o günkü alış
# kuruyla), yatırım platformuna net aktardığı tutar ile kart borcu, kredi borcu ve açık fatura avansları tek tabloda
# toplanır. Platformdaki hisselerin piyasa değeri banka tarafından bilinmez; platforma aktarılan net tutar gösterilir.
def net_varlik(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    import doviz
    varliklar, borclar = [], []
    for h in db.execute("SELECT id, ad, tur, bakiye_kurus FROM hesaplar WHERE musteri_id = ? ORDER BY id", (musteri_id,)):
        if h["tur"] in ("VADESIZ", "BIRIKIM", "VADELI"):
            # Eksideki vadesiz hesap varlık değil KMH borcudur.
            if h["tur"] == "VADESIZ" and h["bakiye_kurus"] < 0:
                varliklar.append({"grup": "NAKIT", "ad": h["ad"], "kurus": 0, "hesap_id": h["id"]})
                borclar.append({"grup": "KMH", "ad": "Kredili mevduat (ek hesap)", "kurus": -h["bakiye_kurus"], "hesap_id": h["id"]})
            elif h["tur"] == "VADESIZ" or h["bakiye_kurus"] != 0:
                grup = {"VADESIZ": "NAKIT", "BIRIKIM": "BIRIKIM", "VADELI": "BIRIKIM"}[h["tur"]]
                varliklar.append({"grup": grup, "ad": h["ad"], "kurus": h["bakiye_kurus"], "hesap_id": h["id"]})
        elif h["tur"] in ("KREDI_KARTI", "KREDI") and h["bakiye_kurus"] < 0:
            borclar.append({"grup": "KART" if h["tur"] == "KREDI_KARTI" else "KREDI", "ad": h["ad"],
                            "kurus": -h["bakiye_kurus"], "hesap_id": h["id"]})
    for d in db.execute("SELECT birim, miktar FROM doviz_hesaplari WHERE musteri_id = ? AND miktar > 0 ORDER BY birim",
                        (musteri_id,)):
        alis = doviz.kurlar(d["birim"], simdi)[0]
        varliklar.append({"grup": "DOVIZ", "ad": doviz.BIRIMLER[d["birim"]][0], "kurus": d["miktar"] * alis // 100,
                          "birim": d["birim"], "miktar": d["miktar"], "kur_kurus": alis})
    gonderilen, cekilen = db.execute(
        "SELECT COALESCE(SUM(CASE WHEN yon = 'GONDER' AND durum IN ('BEKLIYOR', 'TAMAM') THEN tutar_kurus END), 0),"
        " COALESCE(SUM(CASE WHEN yon = 'CEK' AND durum = 'TAMAM' THEN tutar_kurus END), 0)"
        " FROM yatirim_aktarimlari WHERE musteri_id = ?", (musteri_id,)).fetchone()
    if gonderilen > 0:
        varliklar.append({"grup": "YATIRIM", "ad": "Yatırım platformuna net aktarılan", "kurus": max(gonderilen - cekilen, 0)})
    avans = db.execute("SELECT COALESCE(SUM(avans_kurus), 0) FROM serbest_faturalar WHERE musteri_id = ?"
                       " AND durum = 'BEKLIYOR' AND avans_kurus > 0", (musteri_id,)).fetchone()[0]
    if avans > 0:
        borclar.append({"grup": "AVANS", "ad": "Açık fatura avansları", "kurus": avans})
    vergi = db.execute("SELECT h.bakiye_kurus FROM serbest_calisanlar s JOIN hesaplar h ON h.id = s.vergi_hesap_id"
                       " WHERE s.musteri_id = ?", (musteri_id,)).fetchone()
    toplam_varlik = sum(v["kurus"] for v in varliklar)
    toplam_borc = sum(b["kurus"] for b in borclar)
    return {"varliklar": varliklar, "borclar": borclar, "toplam_varlik_kurus": toplam_varlik, "toplam_borc_kurus": toplam_borc,
            "net_kurus": toplam_varlik - toplam_borc, "vergiye_ayrilan_kurus": max(vergi[0], 0) if vergi else 0,
            "zaman": simdi}
