# Kredi kartı limit artırma ve azaltma talepleri.
#
# Limit azaltma her zaman kabul edilir; yeni limit güncel borcun altına inemez. Limit artışı kredi notuna, son üç
# aydaki düzenli gelire ve ödeme alışkanlığına göre hemen değerlendirilir: notu "Az riskli" sınıfının altında kalan,
# geliri olmayan, son ödeme tarihi geçmiş borcu bulunan ya da son 30 günde limiti artırılmış müşteriye artış yapılmaz.
# Verilebilecek en yüksek limit gelirin nota bağlı katıdır. İstenen limit bunu aşıyorsa en yüksek limit karşı teklif
# olarak sunulur; müşteri teklifi aynı tutarla yeniden talep ederek kabul eder. Kurallar kurgusaldır.
import json
import sqlite3

import ekstre
import kredi
from islem_motoru import GUN, GecersizIstek
from para import kurus_bicimle

LIMIT_EN_AZ_KURUS = 1_000_00
LIMIT_EN_COK_KURUS = 250_000_00
# Limit 100 TL'nin katı olmalı.
LIMIT_ADIMI_KURUS = 100_00
ARTIS_BEKLEME_GUN = 30
# Kredi notu sınıfına göre gelirin en fazla kaç katı kart limiti verilir. Listede olmayan sınıfa artış yapılmaz.
GELIR_CARPANLARI = {"Çok iyi": 4, "İyi": 3, "Az riskli": 2}


def _kart_hesabi(db: sqlite3.Connection, musteri_id: int):
    return db.execute("SELECT * FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (musteri_id,)).fetchone()


def artis_uygunlugu(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    """Müşterinin şu anki limiti, borcu, kredi notu ve artış yapılabilecek en yüksek limit. Artış yapılamıyorsa
    nedenler listesi dolu ve en yüksek limit mevcut limittir."""
    hesap = _kart_hesabi(db, musteri_id)
    if hesap is None:
        raise GecersizIstek("Kredi kartınız yok")
    limit, borc = -hesap["alt_sinir_kurus"], max(-hesap["bakiye_kurus"], 0)
    notu = kredi.kredi_notu(db, musteri_id, simdi)
    nedenler = []
    if notu["aylik_gelir_kurus"] == 0:
        nedenler.append("Son 3 ayda hesabınıza düzenli gelir gelmedi.")
    carpan = GELIR_CARPANLARI.get(notu["etiket"])
    if carpan is None:
        nedenler.append(f"Kredi notunuz ({notu['skor']}, {notu['etiket']}) limit artışı için yeterli değil; en az "
                        f"{kredi.NOT_ARALIKLARI[2][0]} gerekir.")
    ozet = ekstre.ekstre_ozeti(db, musteri_id, simdi)
    if ozet and any(e["durum"] == "GECIKMEDE" for e in ozet["ekstreler"]):
        nedenler.append("Son ödeme tarihi geçmiş kart borcunuz var.")
    son_artis = db.execute("SELECT MAX(zaman) FROM kart_limit_talepleri WHERE musteri_id = ? AND karar = 'ONAY'"
                           " AND yeni_limit_kurus > eski_limit_kurus", (musteri_id,)).fetchone()[0]
    if son_artis is not None and simdi - son_artis < ARTIS_BEKLEME_GUN * GUN:
        nedenler.append(f"Limitiniz son {ARTIS_BEKLEME_GUN} gün içinde artırıldı.")
    en_yuksek = limit
    if not nedenler:
        en_yuksek = min(LIMIT_EN_COK_KURUS, notu["aylik_gelir_kurus"] * carpan)
        en_yuksek -= en_yuksek % LIMIT_ADIMI_KURUS
        if en_yuksek <= limit:
            nedenler.append("Geliriniz ve kredi notunuza göre limitiniz şu an artırılamaz.")
            en_yuksek = limit
    return {"limit_kurus": limit, "borc_kurus": borc, "en_yuksek_limit_kurus": en_yuksek, "artis_uygun": not nedenler,
            "nedenler": nedenler, "kredi_notu": {"skor": notu["skor"], "etiket": notu["etiket"], "en_cok": notu["en_cok"]},
            "aylik_gelir_kurus": notu["aylik_gelir_kurus"]}


def degerlendir(db: sqlite3.Connection, musteri_id: int, simdi: int, yeni_limit: int) -> dict:
    """Talebin sonucunu kaydetmeden hesaplar. Karar ONAY, KARSI_TEKLIF veya RET olur."""
    if not LIMIT_EN_AZ_KURUS <= yeni_limit <= LIMIT_EN_COK_KURUS or yeni_limit % LIMIT_ADIMI_KURUS:
        raise GecersizIstek(f"Yeni limit {kurus_bicimle(LIMIT_EN_AZ_KURUS)} ile {kurus_bicimle(LIMIT_EN_COK_KURUS)} arasında, "
                            f"{kurus_bicimle(LIMIT_ADIMI_KURUS)} ve katları olmalı")
    u = artis_uygunlugu(db, musteri_id, simdi)
    sonuc = {"yeni_limit_kurus": yeni_limit, "eski_limit_kurus": u["limit_kurus"], "teklif_limit_kurus": None}
    if yeni_limit == u["limit_kurus"]:
        raise GecersizIstek("Yeni limit mevcut limitinizle aynı")
    if yeni_limit < u["limit_kurus"]:
        if yeni_limit < u["borc_kurus"]:
            return {**sonuc, "tur": "AZALTMA", "karar": "RET",
                    "nedenler": [f"Yeni limit güncel borcunuzun ({kurus_bicimle(u['borc_kurus'])}) altında olamaz."]}
        return {**sonuc, "tur": "AZALTMA", "karar": "ONAY", "nedenler": []}
    if not u["artis_uygun"]:
        return {**sonuc, "tur": "ARTIS", "karar": "RET", "nedenler": u["nedenler"]}
    if yeni_limit <= u["en_yuksek_limit_kurus"]:
        return {**sonuc, "tur": "ARTIS", "karar": "ONAY", "nedenler": []}
    return {**sonuc, "tur": "ARTIS", "karar": "KARSI_TEKLIF", "teklif_limit_kurus": u["en_yuksek_limit_kurus"],
            "nedenler": [f"Geliriniz ve kredi notunuza göre limitiniz en fazla {kurus_bicimle(u['en_yuksek_limit_kurus'])} "
                         "olabilir."]}


def talep_et(db: sqlite3.Connection, zaman: int, musteri_id: int, yeni_limit: int) -> dict:
    """Talebi kaydeder; onaylanırsa limiti hemen değiştirir ve müşteriye bildirir."""
    d = degerlendir(db, musteri_id, zaman, yeni_limit)
    hesap = _kart_hesabi(db, musteri_id)
    with db:
        talep_id = db.execute(
            "INSERT INTO kart_limit_talepleri (musteri_id, zaman, eski_limit_kurus, istenen_limit_kurus, karar, nedenler,"
            " teklif_limit_kurus, yeni_limit_kurus) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (musteri_id, zaman, d["eski_limit_kurus"], yeni_limit, d["karar"], json.dumps(d["nedenler"], ensure_ascii=False),
             d["teklif_limit_kurus"], yeni_limit if d["karar"] == "ONAY" else None)).lastrowid
        if d["karar"] == "ONAY":
            db.execute("UPDATE hesaplar SET alt_sinir_kurus = ? WHERE id = ?", (-yeni_limit, hesap["id"]))
            # Kredi ve sanal kartların günlük limiti kart limitini aşmasın.
            db.execute("UPDATE kartlar SET gunluk_limit_kurus = ? WHERE hesap_id = ? AND gunluk_limit_kurus > ?",
                       (yeni_limit, hesap["id"], yeni_limit))
            db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                       (musteri_id, zaman, f"Kredi kartı limitiniz {kurus_bicimle(d['eski_limit_kurus'])} yerine "
                                           f"{kurus_bicimle(yeni_limit)} olarak güncellendi."))
    return {**d, "talep_id": talep_id}


def limit_ozeti(db: sqlite3.Connection, musteri_id: int, simdi: int) -> dict:
    talepler = [{"id": t["id"], "zaman": t["zaman"], "eski_limit_kurus": t["eski_limit_kurus"],
                 "istenen_limit_kurus": t["istenen_limit_kurus"], "karar": t["karar"], "nedenler": json.loads(t["nedenler"]),
                 "teklif_limit_kurus": t["teklif_limit_kurus"], "yeni_limit_kurus": t["yeni_limit_kurus"]}
                for t in db.execute("SELECT * FROM kart_limit_talepleri WHERE musteri_id = ? ORDER BY zaman DESC, id DESC"
                                    " LIMIT 10", (musteri_id,))]
    return {**artis_uygunlugu(db, musteri_id, simdi), "talepler": talepler,
            "secenekler": {"en_az_kurus": LIMIT_EN_AZ_KURUS, "en_cok_kurus": LIMIT_EN_COK_KURUS,
                           "adim_kurus": LIMIT_ADIMI_KURUS, "artis_bekleme_gun": ARTIS_BEKLEME_GUN,
                           "gelir_carpanlari": GELIR_CARPANLARI}}
