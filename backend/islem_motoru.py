# Bankadaki her para hareketinin geçtiği tek nokta.
#
# Simülasyonun ürettiği işlemler de ziyaretçinin yaptığı işlemler de aynı yoldan geçer:
#   istek -> geçerlilik denetimi -> uygunluk kuralları -> karar (ONAY / UYARI / RET) -> kayıt
#
# - Geçersiz istek (olmayan hesap, başkasının kartı, sıfır tutar gibi) hiç kaydedilmez, GecersizIstek fırlatılır.
# - RET: işlem ve gerekçesi kaydedilir, para hareket etmez.
# - UYARI: işlem gerçekleşir ama işaretlenir ve müşteriye bildirim gider.
# - ONAY ve UYARI'da çift taraflı kayıtlar ve hesap bakiyeleri tek bir veritabanı işleminde güncellenir.
#   Yarıda kalan bir işlem bakiyeyi bozamaz.
import sqlite3
import threading
from dataclasses import dataclass, field

from para import gun_baslangici, istanbul_saati, kurus_bicimle
from veritabani import ISLEM_KAYNAKLARI, ISLEM_TURLERI

DAKIKA = 60
SAAT = 60 * DAKIKA
GUN = 24 * SAAT


@dataclass(frozen=True)
class KuralAyarlari:
    """Kuralların eşik değerleri. Testlerde ve simülasyonda farklı değerler verilebilir."""

    havale_gunluk_limit_kurus: int = 5_000_000  # 50.000 TL
    # Yatırım platformu ayrı bir kurum gibi davranır; aktarımların tutarı işlem başına sınırlıdır (FAST benzeri).
    yatirim_islem_limit_kurus: int = 30_000_000  # 300.000 TL
    # Gönderim ve çekim için ayrı ayrı işleyen günlük güvenlik limiti.
    yatirim_gunluk_limit_kurus: int = 30_000_000
    olagandisi_carpan: int = 5
    # Müşterinin o kategoride yeterli geçmişi yoksa bütün kart harcamalarıyla karşılaştırılır. Kategoriler arası
    # doğal fark (giyim, marketten pahalıdır) uyarı üretmesin diye çarpan daha yüksektir.
    olagandisi_genel_carpan: int = 10
    olagandisi_gecmis_gun: int = 90
    olagandisi_en_az_gecmis_islem: int = 5
    olagandisi_en_az_tutar_kurus: int = 100_000  # 1.000 TL; daha küçük tutarlar olağandışı sayılmaz
    sik_islem_pencere_sn: int = 10 * DAKIKA
    sik_islem_siniri: int = 5  # pencerede bundan fazla işlem uyarı alır
    gece_baslangic_saati: int = 0
    gece_bitis_saati: int = 6  # 00:00 - 05:59 arası gece sayılır
    gece_yuksek_tutar_kurus: int = 500_000  # 5.000 TL
    tekrarli_havale_pencere_sn: int = SAAT
    tekrarli_havale_siniri: int = 2  # aynı alıcıya pencerede bundan fazla havale uyarı alır


@dataclass(frozen=True)
class IslemIstegi:
    zaman: int
    tur: str
    kaynak: str
    gonderen_hesap_id: int
    alan_hesap_id: int
    tutar_kurus: int
    aciklama: str
    musteri_id: int | None = None
    kart_id: int | None = None
    is_yeri_id: int | None = None


@dataclass(frozen=True)
class KuralSonucu:
    kural: str
    seviye: str  # "RET" veya "UYARI"
    mesaj: str


@dataclass
class IslemSonucu:
    islem_id: int
    karar: str
    kural_sonuclari: list[KuralSonucu] = field(default_factory=list)


class GecersizIstek(ValueError):
    """İstek kurallara bakılacak kadar bile anlamlı değilse fırlatılır. Böyle bir istek kaydedilmez."""


# Müşterinin kendi başlattığı, parası hesabından çıkan işlem türleri. Uyarı kuralları yalnızca bunlara bakar.
MUSTERI_CIKISLARI = ("KART_HARCAMA", "HAVALE", "FATURA", "KIRA", "KREDI_KARTI_ODEME", "YATIRIM_GONDER")
# Alıcıya "hesabınıza para geldi" bildirimi gönderilen türler.
GELEN_PARA_BILDIRIMI = ("HAVALE", "MAAS", "YATIRIM_CEK", "YATIRIM_IADE")


class IslemMotoru:
    def __init__(self, db: sqlite3.Connection, ayarlar: KuralAyarlari | None = None):
        self.db = db
        self.ayarlar = ayarlar or KuralAyarlari()
        # Simülasyon ve ziyaretçi istekleri aynı anda gelebilir. Kurallar bakiyeyi okuyup
        # karar verdiği için iki işlemin araya girmesi aynı parayı iki kez harcatabilir; işlemler sırayla işlenir.
        self._kilit = threading.Lock()

    # ---------- dışarıya açık ----------

    def isle(self, istek: IslemIstegi, ek_sonuclar: list[KuralSonucu] | None = None) -> IslemSonucu:
        """ek_sonuclar, motorun dışında denetlenmiş kuralların sonuçlarıdır (ör. aktarım limitleri); karara katılır."""
        with self._kilit:
            gonderen, alan, kart = self._gecerlilik_denetimi(istek)
            sonuclar = self._ret_kurallari(istek, gonderen, kart) + list(ek_sonuclar or [])
            if istek.musteri_id is not None and istek.tur in MUSTERI_CIKISLARI:
                sonuclar += self._uyari_kurallari(istek)
            karar = self._karar(sonuclar)
            with self.db:
                islem_id = self._kaydet(istek, karar, sonuclar, alan)
            return IslemSonucu(islem_id, karar, sonuclar)

    # İşlemi kaydetmeden kurallardan geçirir ve sonuçları döner. Onay adımı, uyarıya takılacak
    # işlemi gerçekleştirmeden önce müşteriye sormak için kullanır.
    def on_degerlendir(self, istek: IslemIstegi) -> list[KuralSonucu]:
        with self._kilit:
            gonderen, _alan, kart = self._gecerlilik_denetimi(istek)
            sonuclar = self._ret_kurallari(istek, gonderen, kart)
            if istek.musteri_id is not None and istek.tur in MUSTERI_CIKISLARI:
                sonuclar += self._uyari_kurallari(istek)
            return sonuclar

    def yatirim_limitleri(self, musteri_id: int, yon: str, tutar_kurus: int, zaman: int) -> list[KuralSonucu]:
        """Yatırım platformuyla aktarımın limitleri. Bekleyen aktarımlar da günlük toplama girer;
        iade edilen ve iptal edilenler girmez."""
        a = self.ayarlar
        sonuclar = []
        if tutar_kurus > a.yatirim_islem_limit_kurus:
            sonuclar.append(KuralSonucu(
                "YATIRIM_ISLEM_LIMITI", "RET", f"Tek seferde en fazla {kurus_bicimle(a.yatirim_islem_limit_kurus)} aktarılabilir"))
        baslangic = gun_baslangici(zaman)
        bugun = self.db.execute(
            "SELECT COALESCE(SUM(tutar_kurus), 0) FROM yatirim_aktarimlari WHERE musteri_id = ? AND yon = ?"
            " AND durum IN ('BEKLIYOR', 'TAMAM') AND olusturma >= ? AND olusturma < ?",
            (musteri_id, yon, baslangic, baslangic + GUN)).fetchone()[0]
        if bugun + tutar_kurus > a.yatirim_gunluk_limit_kurus:
            kalan = max(a.yatirim_gunluk_limit_kurus - bugun, 0)
            sonuclar.append(KuralSonucu(
                "YATIRIM_GUNLUK_LIMIT", "RET", f"Günlük aktarım limiti aşılıyor (kalan: {kurus_bicimle(kalan)})"))
        return sonuclar

    # ---------- geçerlilik ----------

    def _gecerlilik_denetimi(self, istek: IslemIstegi):
        if istek.tur not in ISLEM_TURLERI:
            raise GecersizIstek(f"Bilinmeyen işlem türü: {istek.tur}")
        if istek.kaynak not in ISLEM_KAYNAKLARI:
            raise GecersizIstek(f"Bilinmeyen işlem kaynağı: {istek.kaynak}")
        if not isinstance(istek.tutar_kurus, int) or istek.tutar_kurus <= 0:
            raise GecersizIstek("Tutar sıfırdan büyük bir tam sayı (kuruş) olmalı")
        if not istek.aciklama.strip():
            raise GecersizIstek("Açıklama boş olamaz")
        if istek.gonderen_hesap_id == istek.alan_hesap_id:
            raise GecersizIstek("Gönderen ve alan hesap aynı olamaz")

        gonderen = self._hesap(istek.gonderen_hesap_id)
        alan = self._hesap(istek.alan_hesap_id)
        if gonderen is None or alan is None:
            raise GecersizIstek("Hesap bulunamadı")
        if istek.musteri_id is not None and gonderen["musteri_id"] != istek.musteri_id:
            raise GecersizIstek("Gönderen hesap bu müşteriye ait değil")

        kart = None
        if istek.tur == "KART_HARCAMA":
            if istek.kart_id is None:
                raise GecersizIstek("Kart harcamasında kart belirtilmeli")
            kart = self.db.execute("SELECT * FROM kartlar WHERE id = ?", (istek.kart_id,)).fetchone()
            # İtiraz iadesi kartın bağlı olduğu hesaba gelen KART_HARCAMA işlemidir; harcama kurallarına tabi değildir.
            iade = istek.musteri_id is None and kart is not None and kart["hesap_id"] == alan["id"]
            if kart is None or (kart["hesap_id"] != gonderen["id"] and not iade):
                raise GecersizIstek("Kart bu hesaba bağlı değil")
            if iade:
                kart = None
        elif istek.kart_id is not None:
            raise GecersizIstek("Kart yalnızca kart harcamasında kullanılabilir")
        return gonderen, alan, kart

    def _hesap(self, hesap_id: int):
        return self.db.execute("SELECT * FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()

    # ---------- RET kuralları ----------

    def _ret_kurallari(self, istek: IslemIstegi, gonderen, kart) -> list[KuralSonucu]:
        sonuclar = []
        alt_sinir = gonderen["alt_sinir_kurus"]
        if alt_sinir is not None and gonderen["bakiye_kurus"] - istek.tutar_kurus < alt_sinir:
            if gonderen["tur"] == "KREDI_KARTI":
                sonuclar.append(KuralSonucu("KREDI_LIMITI", "RET", "Kredi kartı limiti yetersiz"))
            else:
                kullanilabilir = gonderen["bakiye_kurus"] - alt_sinir
                sonuclar.append(KuralSonucu(
                    "YETERSIZ_BAKIYE", "RET", f"Yetersiz bakiye (kullanılabilir: {kurus_bicimle(kullanilabilir)})"))

        # Kredili mevduattan (eksi bakiyeden) yatırım hesabına para gönderilmez.
        if (istek.tur == "YATIRIM_GONDER" and gonderen["tur"] == "VADESIZ" and (gonderen["alt_sinir_kurus"] or 0) < 0
                and gonderen["bakiye_kurus"] - istek.tutar_kurus < 0):
            sonuclar.append(KuralSonucu("KMH_YATIRIM", "RET", "Ek hesaptaki (KMH) para yatırıma aktarılamaz"))

        # Gece kilidi aralığında eşiği aşan havale ve internet alışverişi reddedilir.
        if istek.tur == "HAVALE" or (istek.tur == "KART_HARCAMA" and self._kategori(istek.is_yeri_id) == "E_TICARET"):
            import gece_kilidi
            mesaj = gece_kilidi.engeller_mi(self.db, gonderen["musteri_id"], istek.zaman, istek.tutar_kurus)
            if mesaj:
                sonuclar.append(KuralSonucu(gece_kilidi.KURAL, "RET", mesaj))

        if kart is not None:
            if kart["durum"] == "BLOKE":
                sonuclar.append(KuralSonucu("KART_BLOKE", "RET", "Kart kullanıma kapalı"))
            if kart["son_kullanma"] < istanbul_saati(istek.zaman).strftime("%Y-%m"):
                sonuclar.append(KuralSonucu("KART_SURESI_DOLMUS", "RET", "Kartın kullanım süresi dolmuş"))
            # Müşteri kartını internet alışverişine kapattıysa e-ticaret harcaması reddedilir.
            if self._internet_kapali(kart["id"]) and self._kategori(istek.is_yeri_id) == "E_TICARET":
                sonuclar.append(KuralSonucu("KART_INTERNET_KAPALI", "RET", "Kart internet alışverişine kapalı"))
            # Sanal kart yalnız internet alışverişinde geçer.
            if kart["tur"] == "SANAL" and self._kategori(istek.is_yeri_id) != "E_TICARET":
                sonuclar.append(KuralSonucu("SANAL_KART_FIZIKSEL", "RET", "Sanal kart yalnız internet alışverişinde kullanılır"))
            # Karta gelen itiraz iadeleri günlük harcamaya sayılmaz; yalnız kart hesabından çıkanlar toplanır.
            harcanan = self._bugunku_toplam("kart_id", kart["id"], "KART_HARCAMA", istek.zaman, gonderen_hesap_id=kart["hesap_id"])
            if harcanan + istek.tutar_kurus > kart["gunluk_limit_kurus"]:
                kalan = max(kart["gunluk_limit_kurus"] - harcanan, 0)
                sonuclar.append(KuralSonucu(
                    "KART_GUNLUK_LIMIT", "RET", f"Kart günlük harcama limiti aşılıyor (kalan: {kurus_bicimle(kalan)})"))

        if istek.tur == "HAVALE":
            gonderilen = self._bugunku_toplam("gonderen_hesap_id", gonderen["id"], "HAVALE", istek.zaman)
            limit = self.ayarlar.havale_gunluk_limit_kurus
            if gonderilen + istek.tutar_kurus > limit:
                kalan = max(limit - gonderilen, 0)
                sonuclar.append(KuralSonucu(
                    "HAVALE_GUNLUK_LIMIT", "RET", f"Günlük havale limiti aşılıyor (kalan: {kurus_bicimle(kalan)})"))
        return sonuclar

    # Kart ayarı satırı yoksa kart internet alışverişine açıktır.
    def _internet_kapali(self, kart_id: int) -> bool:
        satir = self.db.execute("SELECT internet_izni FROM kart_ayarlari WHERE kart_id = ?", (kart_id,)).fetchone()
        return satir is not None and not satir[0]

    def _kategori(self, is_yeri_id: int | None) -> str | None:
        if is_yeri_id is None:
            return None
        satir = self.db.execute("SELECT kategori FROM is_yerleri WHERE id = ?", (is_yeri_id,)).fetchone()
        return satir[0] if satir else None

    def _bugunku_toplam(self, sutun: str, deger: int, tur: str, zaman: int, gonderen_hesap_id: int | None = None) -> int:
        """İstanbul saatine göre aynı gün içinde gerçekleşen (reddedilmemiş) işlemlerin toplamı."""
        baslangic = gun_baslangici(zaman)
        # gonderen_hesap_id verilirse yalnız o hesaptan çıkan işlemler toplanır.
        gonderen_kosulu = " AND gonderen_hesap_id = ?" if gonderen_hesap_id is not None else ""
        satir = self.db.execute(
            f"SELECT COALESCE(SUM(tutar_kurus), 0) FROM islemler"
            f" WHERE {sutun} = ? AND tur = ? AND karar <> 'RET' AND zaman >= ? AND zaman < ?{gonderen_kosulu}",
            (deger, tur, baslangic, baslangic + GUN, *([gonderen_hesap_id] if gonderen_hesap_id is not None else [])),
        ).fetchone()
        return satir[0]

    # ---------- UYARI kuralları ----------

    def _uyari_kurallari(self, istek: IslemIstegi) -> list[KuralSonucu]:
        a = self.ayarlar
        sonuclar = []

        if istek.tur in ("KART_HARCAMA", "HAVALE", "YATIRIM_GONDER") and istek.tutar_kurus >= a.olagandisi_en_az_tutar_kurus:
            adet, ortalama, carpan, neyin = self._olagandisi_olcusu(istek)
            # Geçmişi az olan müşteride ortalama anlamlı olmadığı için bu kural uygulanmaz.
            if adet >= a.olagandisi_en_az_gecmis_islem and istek.tutar_kurus > ortalama * carpan:
                sonuclar.append(KuralSonucu(
                    "OLAGANDISI_TUTAR", "UYARI",
                    f"Tutar, son {a.olagandisi_gecmis_gun} gündeki {neyin} ortalamasının ({kurus_bicimle(round(ortalama))}) "
                    f"{carpan} katından fazla"))

        # Reddedilen denemeler de sayılır; art arda denenen işlemler de şüphelidir.
        son_islemler = self.db.execute(
            "SELECT COUNT(*) FROM islemler WHERE musteri_id = ? AND zaman > ? AND zaman <= ?",
            (istek.musteri_id, istek.zaman - a.sik_islem_pencere_sn, istek.zaman),
        ).fetchone()[0]
        if son_islemler >= a.sik_islem_siniri:
            sonuclar.append(KuralSonucu(
                "SIK_ISLEM", "UYARI", f"Son {a.sik_islem_pencere_sn // DAKIKA} dakikada {son_islemler + 1}. işlem"))

        saat = istanbul_saati(istek.zaman).hour
        if a.gece_baslangic_saati <= saat < a.gece_bitis_saati and istek.tutar_kurus >= a.gece_yuksek_tutar_kurus:
            sonuclar.append(KuralSonucu("GECE_YUKSEK_TUTAR", "UYARI", "Gece saatlerinde yüksek tutarlı işlem"))

        if istek.tur == "HAVALE":
            ayni_aliciya = self.db.execute(
                "SELECT COUNT(*) FROM islemler WHERE gonderen_hesap_id = ? AND alan_hesap_id = ?"
                " AND tur = 'HAVALE' AND karar <> 'RET' AND zaman > ? AND zaman <= ?",
                (istek.gonderen_hesap_id, istek.alan_hesap_id, istek.zaman - a.tekrarli_havale_pencere_sn, istek.zaman),
            ).fetchone()[0]
            if ayni_aliciya >= a.tekrarli_havale_siniri:
                sonuclar.append(KuralSonucu(
                    "TEKRARLI_HAVALE", "UYARI", f"Aynı alıcıya son 1 saatte {ayni_aliciya + 1}. havale"))
        return sonuclar

    def _olagandisi_olcusu(self, istek: IslemIstegi) -> tuple[int, float | None, int, str]:
        """Tutarın karşılaştırılacağı geçmiş: (adet, ortalama, çarpan, açıklama).
        Kart harcaması önce aynı kategorideki harcamalarla karşılaştırılır; orada geçmiş azsa bütün kart harcamalarına bakılır."""
        a = self.ayarlar
        bas = istek.zaman - a.olagandisi_gecmis_gun * GUN
        if istek.tur == "KART_HARCAMA" and istek.is_yeri_id is not None:
            adet, ortalama = self.db.execute(
                "SELECT COUNT(*), AVG(i.tutar_kurus) FROM islemler i JOIN is_yerleri y ON y.id = i.is_yeri_id"
                " WHERE i.musteri_id = ? AND i.tur = 'KART_HARCAMA' AND i.karar <> 'RET' AND i.zaman >= ? AND i.zaman < ?"
                " AND y.kategori = (SELECT kategori FROM is_yerleri WHERE id = ?)",
                (istek.musteri_id, bas, istek.zaman, istek.is_yeri_id)).fetchone()
            if adet >= a.olagandisi_en_az_gecmis_islem:
                return adet, ortalama, a.olagandisi_carpan, "aynı kategorideki harcamalarının"
        adet, ortalama = self.db.execute(
            "SELECT COUNT(*), AVG(tutar_kurus) FROM islemler"
            " WHERE musteri_id = ? AND tur = ? AND karar <> 'RET' AND zaman >= ? AND zaman < ?",
            (istek.musteri_id, istek.tur, bas, istek.zaman)).fetchone()
        if istek.tur == "KART_HARCAMA":
            return adet, ortalama, a.olagandisi_genel_carpan, "kart harcamalarının"
        return adet, ortalama, a.olagandisi_carpan, "havalelerinin" if istek.tur == "HAVALE" else "aktarımlarının"

    @staticmethod
    def _karar(sonuclar: list[KuralSonucu]) -> str:
        seviyeler = {s.seviye for s in sonuclar}
        if "RET" in seviyeler:
            return "RET"
        return "UYARI" if "UYARI" in seviyeler else "ONAY"

    # ---------- kayıt ----------

    def _kaydet(self, istek: IslemIstegi, karar: str, sonuclar: list[KuralSonucu], alan) -> int:
        islem_id = self.db.execute(
            "INSERT INTO islemler (zaman, tur, kaynak, musteri_id, gonderen_hesap_id, alan_hesap_id,"
            " kart_id, is_yeri_id, tutar_kurus, aciklama, karar) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (istek.zaman, istek.tur, istek.kaynak, istek.musteri_id, istek.gonderen_hesap_id, istek.alan_hesap_id,
             istek.kart_id, istek.is_yeri_id, istek.tutar_kurus, istek.aciklama, karar),
        ).lastrowid
        self.db.executemany(
            "INSERT INTO uyarilar (islem_id, kural, seviye, mesaj) VALUES (?, ?, ?, ?)",
            [(islem_id, s.kural, s.seviye, s.mesaj) for s in sonuclar],
        )

        if karar != "RET":
            for hesap_id, tutar in ((istek.gonderen_hesap_id, -istek.tutar_kurus), (istek.alan_hesap_id, istek.tutar_kurus)):
                self.db.execute(
                    "INSERT INTO kayitlar (islem_id, hesap_id, tutar_kurus, zaman) VALUES (?, ?, ?, ?)",
                    (islem_id, hesap_id, tutar, istek.zaman))
                # Şemadaki CHECK kısıtı son savunma hattıdır; kurallardan kaçan bir hata olursa
                # buradaki güncelleme başarısız olur ve bütün işlem geri alınır.
                self.db.execute("UPDATE hesaplar SET bakiye_kurus = bakiye_kurus + ? WHERE id = ?", (tutar, hesap_id))

        self._bildirimleri_yaz(istek, karar, sonuclar, alan, islem_id)
        return islem_id

    def _bildirimleri_yaz(self, istek: IslemIstegi, karar: str, sonuclar: list[KuralSonucu], alan, islem_id: int) -> None:
        bildirimler = []
        tutar = kurus_bicimle(istek.tutar_kurus)
        if istek.musteri_id is not None and karar == "RET":
            nedenler = "; ".join(s.mesaj for s in sonuclar if s.seviye == "RET")
            bildirimler.append((istek.musteri_id, f"{tutar} tutarındaki işleminiz reddedildi: {nedenler}"))
        elif istek.musteri_id is not None and karar == "UYARI":
            nedenler = "; ".join(s.mesaj for s in sonuclar)
            bildirimler.append((istek.musteri_id, f"{tutar} tutarında olağandışı bir işlem tespit edildi: {nedenler}"))
        # Çekimi müşteri başlatır ama para platformdan gelir; ret bildirimi hesabın sahibine gider.
        if karar == "RET" and istek.tur == "YATIRIM_CEK" and alan["musteri_id"] is not None:
            nedenler = "; ".join(s.mesaj for s in sonuclar if s.seviye == "RET")
            bildirimler.append((alan["musteri_id"], f"{tutar} tutarındaki çekim reddedildi: {nedenler}"))
        if (karar != "RET" and istek.tur in GELEN_PARA_BILDIRIMI
                and alan["musteri_id"] is not None and alan["musteri_id"] != istek.musteri_id):
            bildirimler.append((alan["musteri_id"], f"Hesabınıza {tutar} geldi: {istek.aciklama}"))
        self.db.executemany(
            "INSERT INTO bildirimler (musteri_id, islem_id, zaman, mesaj) VALUES (?, ?, ?, ?)",
            [(musteri_id, islem_id, istek.zaman, mesaj) for musteri_id, mesaj in bildirimler],
        )


def tutarlilik_denetimi(db: sqlite3.Connection) -> list[str]:
    """Defterin bozulmadığını denetler, bulunan sorunları metin olarak döner. Boş liste her şeyin yolunda olduğunu gösterir.

    - Her hesabın bakiyesi kayıtlarının toplamına eşit olmalı.
    - Her işlemin kayıtlarının toplamı sıfır olmalı.
    - Reddedilen işlemin kaydı olmamalı.
    - Bütün hesapların bakiyelerinin toplamı sıfır olmalı (para yoktan var olmaz, yok olmaz).
    """
    sorunlar = []
    for satir in db.execute(
        "SELECT h.id, h.bakiye_kurus, COALESCE(SUM(k.tutar_kurus), 0) AS toplam"
        " FROM hesaplar h LEFT JOIN kayitlar k ON k.hesap_id = h.id"
        " GROUP BY h.id HAVING h.bakiye_kurus <> toplam"
    ):
        sorunlar.append(f"Hesap {satir['id']}: bakiye {satir['bakiye_kurus']}, kayıt toplamı {satir['toplam']}")
    for satir in db.execute("SELECT islem_id, SUM(tutar_kurus) AS toplam FROM kayitlar GROUP BY islem_id HAVING toplam <> 0"):
        sorunlar.append(f"İşlem {satir['islem_id']}: kayıt toplamı {satir['toplam']}")
    for satir in db.execute("SELECT DISTINCT i.id FROM islemler i JOIN kayitlar k ON k.islem_id = i.id WHERE i.karar = 'RET'"):
        sorunlar.append(f"İşlem {satir['id']}: reddedildiği halde kaydı var")
    genel_toplam = db.execute("SELECT COALESCE(SUM(bakiye_kurus), 0) FROM hesaplar").fetchone()[0]
    if genel_toplam != 0:
        sorunlar.append(f"Bütün bakiyelerin toplamı sıfır değil: {genel_toplam}")
    return sorunlar
