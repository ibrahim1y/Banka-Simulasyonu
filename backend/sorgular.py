# Arayüze veri hazırlayan okuma sorguları. Hepsi yalnızca okur; yazma işlem motorunun ve simülasyonun işidir.
import sqlite3
from pathlib import Path

from islem_motoru import GUN
from para import gun_baslangici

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
             adet: int = 50) -> list[dict]:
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
        "SELECT id, hesap_id, tur, numara, son_kullanma, gunluk_limit_kurus, durum FROM kartlar"
        " WHERE musteri_id = ? ORDER BY id", (musteri_id,))]
    tanidiklar = [dict(s) for s in db.execute(
        "SELECT m.id, m.ad, m.soyad, t.iliski, h.numara AS hesap_no FROM tanidiklar t"
        " JOIN musteriler m ON m.id = t.tanidik_id JOIN hesaplar h ON h.musteri_id = m.id AND h.tur = 'VADESIZ'"
        " WHERE t.musteri_id = ? ORDER BY m.ad, m.soyad", (musteri_id,))]
    return {**dict(musteri), "hesaplar": hesaplar, "kartlar": kartlar, "tanidiklar": tanidiklar}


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
