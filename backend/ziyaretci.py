# Ziyaretçinin bankadaki işlemleri.
#
# Her ziyaretçiye ilk girişte kendi sanal müşterisi açılır. Ziyaretçi bu müşteriyle havale yapar, kartla alışveriş yapar,
# kredi kartı borcunu öder ve kartını kapatıp açabilir. Bütün bu işlemler simülasyonun olayı olarak işlenir ve olay günlüğüne
# yazılır; sunucu yeniden açıldığında aynı sırayla yeniden oynatılır.
#
# Doğrulamalar olay uygulanırken, simülasyonun kilidi altında yapılır. Böylece veritabanını yalnızca simülasyonun
# iş parçacığı değil, kilidi tutan kim olursa olsun tek başına kullanır. Doğrulamadan geçemeyen olay günlüğe yazılmaz.
#
# Kimlik: ziyaretçiye rastgele bir anahtar verilir ve tarayıcısında saklanır. Sunucu anahtarın yalnızca SHA-256 özetini tutar.
# Ad, e-posta, şifre gibi hiçbir kişisel bilgi istenmez; müşterinin adı da kurgusal olarak üretilir.
import hashlib
import secrets

from isimler import ERKEK_ADLARI, HAVALE_ACIKLAMALARI, KADIN_ADLARI, SEHIRLER, SOYADLARI
from islem_motoru import GecersizIstek, IslemIstegi, IslemSonucu
from para import istanbul_saati
from simulasyon import Simulasyon
from uretici import _agirlikli, _ay_ekle, _rng, hesap_ac, kart_ekle, sistem_hesabi

ACILIS_BAKIYESI_KURUS = 25_000_00
KREDI_LIMITI_KURUS = 20_000_00
BANKA_KARTI_LIMITI_KURUS = 20_000_00
TANIDIK_SAYISI = 6
# Herkese açık sitede sınırsız müşteri açılıp simülasyonun şişirilmesini önler.
EN_FAZLA_ZIYARETCI = 5_000


def anahtar_ozeti(anahtar: str) -> str:
    return hashlib.sha256(anahtar.encode()).hexdigest()


class ZiyaretciServisi:
    def __init__(self, sim: Simulasyon):
        self.sim = sim
        sim.ziyaretci_olayi_tanimla("MUSTERI_AC", self._musteri_ac)
        sim.ziyaretci_olayi_tanimla("HAVALE", self._havale)
        sim.ziyaretci_olayi_tanimla("KART_HARCAMA", self._kart_harcamasi)
        sim.ziyaretci_olayi_tanimla("KREDI_KARTI_ODEME", self._kredi_karti_odemesi)
        sim.ziyaretci_olayi_tanimla("KART_DURUMU", self._kart_durumu)
        sim.ziyaretci_olayi_tanimla("BILDIRIMLER_OKUNDU", self._bildirimler_okundu)

    @property
    def db(self):
        return self.sim.db

    # ---------- dışarıya açık işlemler ----------

    def musteri_ac(self) -> tuple[str, int]:
        """Yeni bir sanal müşteri açar. Anahtar yalnızca burada, bir kez döner."""
        anahtar = secrets.token_urlsafe(32)
        musteri_id = self.sim.ziyaretci_olayi("MUSTERI_AC", {"ozet": anahtar_ozeti(anahtar), "tohum": secrets.token_hex(8)})
        return anahtar, musteri_id

    def havale(self, musteri_id: int, gonderen_hesap_id: int, alici_hesap_no: str, tutar_kurus: int, aciklama: str) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("HAVALE", {
            "musteri_id": musteri_id, "gonderen_hesap_id": gonderen_hesap_id, "alici_hesap_no": alici_hesap_no.strip().upper(),
            "tutar_kurus": tutar_kurus, "aciklama": aciklama})

    def kart_harcamasi(self, musteri_id: int, kart_id: int, is_yeri_id: int, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("KART_HARCAMA", {
            "musteri_id": musteri_id, "kart_id": kart_id, "is_yeri_id": is_yeri_id, "tutar_kurus": tutar_kurus})

    def kredi_karti_odemesi(self, musteri_id: int, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("KREDI_KARTI_ODEME", {"musteri_id": musteri_id, "tutar_kurus": tutar_kurus})

    def kart_durumu(self, musteri_id: int, kart_id: int, durum: str) -> None:
        self.sim.ziyaretci_olayi("KART_DURUMU", {"musteri_id": musteri_id, "kart_id": kart_id, "durum": durum})

    def bildirimler_okundu(self, musteri_id: int) -> None:
        self.sim.ziyaretci_olayi("BILDIRIMLER_OKUNDU", {"musteri_id": musteri_id})

    # ---------- olay uygulayıcıları (canlıda ve yeniden oynatmada aynı, kilit altında çalışır) ----------

    def _musteri_ac(self, zaman: int, veri: dict) -> int:
        db = self.db
        sayi = db.execute("SELECT COUNT(*) FROM musteriler WHERE ziyaretci_anahtar_ozeti IS NOT NULL").fetchone()[0]
        if sayi >= EN_FAZLA_ZIYARETCI:
            raise GecersizIstek("Yeni müşteri kabul edilemiyor, ziyaretçi sınırına ulaşıldı")
        rng = _rng("ziyaretci", veri["tohum"])
        yerel = istanbul_saati(zaman)
        with db:
            musteri_id = db.execute(
                "INSERT INTO musteriler (ad, soyad, sehir, dogum_yili, profil, ziyaretci_anahtar_ozeti, olusturma)"
                " VALUES (?, ?, ?, ?, 'BEYAZ_YAKA', ?, ?)",
                (rng.choice(ERKEK_ADLARI if rng.random() < 0.5 else KADIN_ADLARI), rng.choice(SOYADLARI),
                 _agirlikli(rng, SEHIRLER), rng.randint(1975, 2004), veri["ozet"], zaman)).lastrowid
            vadesiz = hesap_ac(db, "VADESIZ", "Vadesiz TL Hesabı", "MUSTERI", zaman, musteri_id, 0)
            kredi = hesap_ac(db, "KREDI_KARTI", "Kredi Kartı Hesabı", "MUSTERI", zaman, musteri_id, -KREDI_LIMITI_KURUS)
            son_kullanma = _ay_ekle(yerel.year, yerel.month, 48)
            kart_ekle(db, rng, musteri_id, vadesiz, "BANKA", son_kullanma, BANKA_KARTI_LIMITI_KURUS)
            kart_ekle(db, rng, musteri_id, kredi, "KREDI", son_kullanma, KREDI_LIMITI_KURUS)
            # Birkaç sanal müşteriyle tanıdık yapılır; onlar da zaman zaman ziyaretçiye para gönderir.
            adaylar = [s[0] for s in db.execute("SELECT id FROM musteriler WHERE ziyaretci_anahtar_ozeti IS NULL ORDER BY id")]
            for tanidik in rng.sample(adaylar, min(TANIDIK_SAYISI, len(adaylar))):
                db.execute("INSERT OR IGNORE INTO tanidiklar VALUES (?, ?, 'ARKADAS')", (musteri_id, tanidik))
                db.execute("INSERT OR IGNORE INTO tanidiklar VALUES (?, ?, 'ARKADAS')", (tanidik, musteri_id))
        self.sim.motor.isle(IslemIstegi(zaman, "ACILIS", "ZIYARETCI", sistem_hesabi(db, "Açılış Bakiyeleri"), vadesiz,
                                        ACILIS_BAKIYESI_KURUS, "Hesap açılış bakiyesi"))
        with db:
            db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                       (musteri_id, zaman, "Banka Simülasyonu'na hoş geldiniz! Vadesiz hesabınıza 25.000,00 TL açılış "
                                           "bakiyesi tanımlandı. Bu hesap ve kartlar kurgusaldır."))
        return musteri_id

    def _havale(self, zaman: int, veri: dict) -> IslemSonucu:
        if veri["aciklama"] not in HAVALE_ACIKLAMALARI:
            raise GecersizIstek("Açıklama listeden seçilmeli")
        alici = self.db.execute("SELECT id, tur FROM hesaplar WHERE numara = ?", (veri["alici_hesap_no"],)).fetchone()
        if alici is None or alici["tur"] != "VADESIZ":
            raise GecersizIstek("Alıcı hesap bulunamadı")
        return self.sim.motor.isle(IslemIstegi(
            zaman, "HAVALE", "ZIYARETCI", veri["gonderen_hesap_id"], alici["id"], veri["tutar_kurus"], veri["aciklama"],
            musteri_id=veri["musteri_id"]))

    def _kart_harcamasi(self, zaman: int, veri: dict) -> IslemSonucu:
        kart = self.db.execute("SELECT hesap_id FROM kartlar WHERE id = ? AND musteri_id = ?",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None:
            raise GecersizIstek("Kart bulunamadı")
        yer = self.db.execute("SELECT hesap_id, ad FROM is_yerleri WHERE id = ? AND kategori <> 'FATURA'",
                              (veri["is_yeri_id"],)).fetchone()
        if yer is None:
            raise GecersizIstek("İş yeri bulunamadı")
        return self.sim.motor.isle(IslemIstegi(
            zaman, "KART_HARCAMA", "ZIYARETCI", kart["hesap_id"], yer["hesap_id"], veri["tutar_kurus"], yer["ad"],
            musteri_id=veri["musteri_id"], kart_id=veri["kart_id"], is_yeri_id=veri["is_yeri_id"]))

    def _kredi_karti_odemesi(self, zaman: int, veri: dict) -> IslemSonucu:
        m = veri["musteri_id"]
        vadesiz = self.db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (m,)).fetchone()
        kredi = self.db.execute("SELECT id, bakiye_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (m,)).fetchone()
        if vadesiz is None or kredi is None:
            raise GecersizIstek("Kredi kartı hesabı yok")
        if veri["tutar_kurus"] > -kredi["bakiye_kurus"]:
            raise GecersizIstek("Ödeme tutarı kart borcundan fazla olamaz")
        return self.sim.motor.isle(IslemIstegi(
            zaman, "KREDI_KARTI_ODEME", "ZIYARETCI", vadesiz["id"], kredi["id"], veri["tutar_kurus"],
            "Kredi kartı borç ödemesi", musteri_id=m))

    def _kart_durumu(self, zaman: int, veri: dict) -> None:
        if veri["durum"] not in ("AKTIF", "BLOKE"):
            raise GecersizIstek("Geçersiz kart durumu")
        kart = self.db.execute("SELECT durum FROM kartlar WHERE id = ? AND musteri_id = ?",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None:
            raise GecersizIstek("Kart bulunamadı")
        if kart["durum"] == veri["durum"]:
            return
        with self.db:
            self.db.execute("UPDATE kartlar SET durum = ? WHERE id = ?", (veri["durum"], veri["kart_id"]))
            mesaj = "Kartınız kullanıma kapatıldı." if veri["durum"] == "BLOKE" else "Kartınız yeniden kullanıma açıldı."
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                            (veri["musteri_id"], zaman, mesaj))

    def _bildirimler_okundu(self, zaman: int, veri: dict) -> None:
        with self.db:
            self.db.execute("UPDATE bildirimler SET okundu = 1 WHERE musteri_id = ? AND zaman <= ?", (veri["musteri_id"], zaman))
