# Kasa karekodu üretimi, doğrulaması ve ödeme tutarı denetimi.
#
# Her iş yerinin (FATURA kategorisi hariç) deterministik bir kasa karekodu vardır:
# KRK1-{is_yeri_id}-{tutar_kurus}-{kontrol}
# tutar_kurus = 0 ise statik karekoddur (müşteri tutarı kendisi girer); > 0 ise dinamik karekoddur (tutar sabittir).
import hashlib
import re
import sqlite3

from islem_motoru import GecersizIstek

# Karekod üst tutar sınırı ve biçim deseni (büyük/küçük harf ile baş/son boşluk toleranslı).
EN_YUKSEK_TUTAR_KURUS = 10_000_000_00
KOD_DESENI = re.compile(r"^\s*KRK1-(\d+)-(\d+)-([0-9A-F]{6})\s*$", re.IGNORECASE)


# İş yeri ve tutardan deterministik 6 haneli kontrol kodu üretir.
def _kontrol(is_yeri_id: int, tutar_kurus: int) -> str:
    return hashlib.sha256(f"KRK1|{is_yeri_id}|{tutar_kurus}".encode()).hexdigest()[:6].upper()


# İş yeri ve isteğe bağlı kuruş tutarından kasa karekodu metni üretir.
def kod_uret(is_yeri_id: int, tutar_kurus: int = 0) -> str:
    if isinstance(is_yeri_id, bool) or not isinstance(is_yeri_id, int) or is_yeri_id <= 0:
        raise GecersizIstek("Geçersiz iş yeri")
    if isinstance(tutar_kurus, bool) or not isinstance(tutar_kurus, int) or not 0 <= tutar_kurus <= EN_YUKSEK_TUTAR_KURUS:
        raise GecersizIstek("Geçersiz tutar")
    return f"KRK1-{is_yeri_id}-{tutar_kurus}-{_kontrol(is_yeri_id, tutar_kurus)}"


# İş yerini doğrular ve FATURA kategorisi değilse kasa karekodu üretir.
def kasa_kodu_olustur(db: sqlite3.Connection, is_yeri_id: int, tutar_kurus: int = 0) -> str:
    satir = db.execute("SELECT id, kategori FROM is_yerleri WHERE id = ?", (is_yeri_id,)).fetchone()
    if satir is None or satir["kategori"] == "FATURA":
        raise GecersizIstek("Bu iş yeri için karekod oluşturulamaz")
    return kod_uret(satir["id"], tutar_kurus)


# Karekod metninin biçimini, kontrol hanesini ve iş yeri uygunluğunu denetleyip çözer.
def kod_coz(db: sqlite3.Connection, metin: str) -> dict:
    if not isinstance(metin, str):
        raise GecersizIstek("Karekod okunamadı")
    eslesme = KOD_DESENI.fullmatch(metin)
    if eslesme is None:
        raise GecersizIstek("Karekod okunamadı")
    is_yeri_id = int(eslesme.group(1))
    tutar_kurus = int(eslesme.group(2))
    kontrol = eslesme.group(3).upper()
    if is_yeri_id <= 0:
        raise GecersizIstek("Karekod okunamadı")
    if tutar_kurus > EN_YUKSEK_TUTAR_KURUS:
        raise GecersizIstek("Karekod tutarı geçersiz")
    if kontrol != _kontrol(is_yeri_id, tutar_kurus):
        raise GecersizIstek("Karekod doğrulanamadı")
    satir = db.execute("SELECT id, ad, kategori FROM is_yerleri WHERE id = ?", (is_yeri_id,)).fetchone()
    if satir is None or satir["kategori"] == "FATURA":
        raise GecersizIstek("Bu karekodla ödeme yapılamaz")
    return {
        "is_yeri_id": satir["id"],
        "ad": satir["ad"],
        "kategori": satir["kategori"],
        "tutar_kurus": tutar_kurus if tutar_kurus > 0 else None,
        "kod": kod_uret(satir["id"], tutar_kurus),
    }


# Deneme kasa ekranı için her kategoriden en fazla 2 iş yeri içeren deterministik liste döner.
def kasa_listesi(db: sqlite3.Connection, adet: int = 12) -> list[dict]:
    sonuc = []
    kategori_sayisi: dict[str, int] = {}
    for satir in db.execute("SELECT id, ad, kategori FROM is_yerleri WHERE kategori <> 'FATURA' ORDER BY id"):
        kat = satir["kategori"]
        if kategori_sayisi.get(kat, 0) >= 2:
            continue
        kategori_sayisi[kat] = kategori_sayisi.get(kat, 0) + 1
        sonuc.append({
            "is_yeri_id": satir["id"],
            "ad": satir["ad"],
            "kategori": kat,
            "statik_kod": kod_uret(satir["id"], 0),
        })
        if len(sonuc) >= adet:
            break
    return sonuc


# Çözülmüş karekod ile kullanıcının istediği tutardan kesin ödeme tutarını belirler.
def odeme_tutari(cozum: dict, istenen_tutar_kurus: int | None) -> int:
    kod_tutari = cozum["tutar_kurus"]
    if kod_tutari is not None:
        if istenen_tutar_kurus is not None and istenen_tutar_kurus != kod_tutari:
            raise GecersizIstek("Karekod tutarı değiştirilemez")
        return kod_tutari
    if istenen_tutar_kurus is None:
        raise GecersizIstek("Bu karekod için tutar girilmelidir")
    if isinstance(istenen_tutar_kurus, bool) or not isinstance(istenen_tutar_kurus, int) or not 1 <= istenen_tutar_kurus <= EN_YUKSEK_TUTAR_KURUS:
        raise GecersizIstek("Geçersiz tutar")
    return istenen_tutar_kurus
