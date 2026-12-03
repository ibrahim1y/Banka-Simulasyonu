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
import re
import secrets

from isimler import ERKEK_ADLARI, HAVALE_ACIKLAMALARI, KADIN_ADLARI, SEHIRLER, SOYADLARI
from islem_motoru import GecersizIstek, IslemIstegi, IslemSonucu
from para import istanbul_saati, kurus_bicimle
from simulasyon import Simulasyon
from uretici import _agirlikli, _ay_ekle, _rng, hesap_ac, kart_ekle, sistem_hesabi

ACILIS_BAKIYESI_KURUS = 25_000_00
KREDI_LIMITI_KURUS = 20_000_00
BANKA_KARTI_LIMITI_KURUS = 20_000_00
TANIDIK_SAYISI = 6
# Herkese açık sitede sınırsız müşteri açılıp simülasyonun şişirilmesini önler.
EN_FAZLA_ZIYARETCI = 5_000
# Yatırım platformundaki parayı temsil eden sistem hesabı. İlk aktarımda açılır; baştan açılsaydı daha önce açılmış
# ziyaretçi hesaplarının kimlikleri kayar ve olay günlüğündeki işlemler yanlış hesapları gösterirdi.
YATIRIM_HESABI = "Yatırım Platformu"
# Müşterinin kendi kartına koyabileceği günlük limitin aralığı. Üst sınırı banka belirler.
KART_LIMIT_ALT_SINIRI_KURUS = 100_00
KART_LIMIT_UST_SINIRLARI = {"BANKA": BANKA_KARTI_LIMITI_KURUS, "KREDI": KREDI_LIMITI_KURUS}
AKTARIM_KIMLIGI = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class AktarimSonucu(IslemSonucu):
    """Aktarımın sonucu. islem_id, para henüz hareket etmediyse None olur; durum aktarım kaydının durumudur."""

    def __init__(self, islem_id, karar, kural_sonuclari, durum):
        super().__init__(islem_id, karar, kural_sonuclari)
        self.durum = durum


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
        sim.ziyaretci_olayi_tanimla("KART_AYARI", self._kart_ayari)
        # Yatırım platformuyla aktarımlar.
        sim.ziyaretci_olayi_tanimla("YATIRIM_GONDER", self._yatirim_gonder)
        sim.ziyaretci_olayi_tanimla("YATIRIM_CEK", self._yatirim_cek)
        sim.ziyaretci_olayi_tanimla("YATIRIM_TAMAMLA", self._yatirim_tamamla)
        sim.ziyaretci_olayi_tanimla("YATIRIM_VAZGEC", self._yatirim_vazgec)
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

    # Verilmeyen ayar (None) değişmez.
    def kart_ayari(self, musteri_id: int, kart_id: int, internet_izni: bool | None, gunluk_limit_kurus: int | None) -> None:
        self.sim.ziyaretci_olayi("KART_AYARI", {"musteri_id": musteri_id, "kart_id": kart_id, "internet_izni": internet_izni,
                                                "gunluk_limit_kurus": gunluk_limit_kurus})

    def bildirimler_okundu(self, musteri_id: int) -> None:
        self.sim.ziyaretci_olayi("BILDIRIMLER_OKUNDU", {"musteri_id": musteri_id})

    def yatirim_gonder(self, musteri_id: int, kimlik: str, tutar_kurus: int) -> AktarimSonucu:
        """Parayı vadesiz hesaptan düşer; platform onaylayana kadar aktarım bekler."""
        return self.sim.ziyaretci_olayi("YATIRIM_GONDER", {"musteri_id": musteri_id, "kimlik": kimlik, "tutar_kurus": tutar_kurus})

    def yatirim_cek(self, musteri_id: int, kimlik: str, tutar_kurus: int) -> AktarimSonucu:
        """Çekim kaydı açar. Para, platform nakdi düştüğünü bildirince (yatirim_tamamla) hesaba yazılır."""
        return self.sim.ziyaretci_olayi("YATIRIM_CEK", {"musteri_id": musteri_id, "kimlik": kimlik, "tutar_kurus": tutar_kurus})

    def yatirim_tamamla(self, musteri_id: int, kimlik: str) -> AktarimSonucu:
        return self.sim.ziyaretci_olayi("YATIRIM_TAMAMLA", {"musteri_id": musteri_id, "kimlik": kimlik})

    def yatirim_vazgec(self, musteri_id: int, kimlik: str) -> AktarimSonucu:
        """Platformun işlemediği aktarımı kapatır: gönderim iade edilir, çekim iptal edilir."""
        return self.sim.ziyaretci_olayi("YATIRIM_VAZGEC", {"musteri_id": musteri_id, "kimlik": kimlik})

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

    def _yatirim_hesabi(self, zaman: int) -> int:
        satir = self.db.execute("SELECT id FROM hesaplar WHERE tur = 'SISTEM' AND ad = ?", (YATIRIM_HESABI,)).fetchone()
        if satir is not None:
            return satir[0]
        with self.db:
            return hesap_ac(self.db, "SISTEM", YATIRIM_HESABI, "SISTEM", zaman)

    def _vadesiz(self, musteri_id: int) -> int:
        return self.db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (musteri_id,)).fetchone()[0]

    def _aktarim(self, kimlik: str):
        return self.db.execute("SELECT * FROM yatirim_aktarimlari WHERE kimlik = ?", (kimlik,)).fetchone()

    def _mevcut_aktarim(self, veri: dict, yon: str) -> AktarimSonucu | None:
        """Aynı kimlik daha önce kullanıldıysa yeni işlem yapılmaz, o aktarımın durumu döner.
        Kimlik başka bir müşteri, yön veya tutarla kullanılmışsa istek geçersizdir."""
        if not AKTARIM_KIMLIGI.fullmatch(veri["kimlik"]):
            raise GecersizIstek("Aktarım kimliği geçersiz")
        a = self._aktarim(veri["kimlik"])
        if a is None:
            return None
        if (a["musteri_id"], a["yon"], a["tutar_kurus"]) != (veri["musteri_id"], yon, veri["tutar_kurus"]):
            raise GecersizIstek("Bu aktarım kimliği başka bir aktarımda kullanılmış")
        return AktarimSonucu(a["islem_id"], "ONAY", [], a["durum"])

    def _yatirim_gonder(self, zaman: int, veri: dict) -> AktarimSonucu:
        mevcut = self._mevcut_aktarim(veri, "GONDER")
        if mevcut is not None:
            return mevcut
        m, tutar = veri["musteri_id"], veri["tutar_kurus"]
        sonuc = self.sim.motor.isle(
            IslemIstegi(zaman, "YATIRIM_GONDER", "ZIYARETCI", self._vadesiz(m), self._yatirim_hesabi(zaman), tutar,
                        "Yatırım hesabına aktarım", musteri_id=m),
            self.sim.motor.yatirim_limitleri(m, "GONDER", tutar, zaman))
        if sonuc.karar == "RET":
            return AktarimSonucu(sonuc.islem_id, sonuc.karar, sonuc.kural_sonuclari, None)
        with self.db:
            self.db.execute("INSERT INTO yatirim_aktarimlari (kimlik, musteri_id, yon, tutar_kurus, durum, islem_id, olusturma)"
                            " VALUES (?, ?, 'GONDER', ?, 'BEKLIYOR', ?, ?)", (veri["kimlik"], m, tutar, sonuc.islem_id, zaman))
        return AktarimSonucu(sonuc.islem_id, sonuc.karar, sonuc.kural_sonuclari, "BEKLIYOR")

    def _cekim_istegi(self, zaman: int, musteri_id: int, tutar: int, tur: str, aciklama: str) -> IslemIstegi:
        return IslemIstegi(zaman, tur, "ZIYARETCI", self._yatirim_hesabi(zaman), self._vadesiz(musteri_id), tutar, aciklama)

    def _yatirim_cek(self, zaman: int, veri: dict) -> AktarimSonucu:
        mevcut = self._mevcut_aktarim(veri, "CEK")
        if mevcut is not None:
            return mevcut
        m, tutar = veri["musteri_id"], veri["tutar_kurus"]
        # Limit çekim başlarken denetlenir. Platform nakdi düştükten sonra reddedilseydi para iki tarafta da kalmazdı.
        limitler = self.sim.motor.yatirim_limitleri(m, "CEK", tutar, zaman)
        if limitler:
            sonuc = self.sim.motor.isle(self._cekim_istegi(zaman, m, tutar, "YATIRIM_CEK", "Yatırım hesabından çekim"), limitler)
            return AktarimSonucu(sonuc.islem_id, sonuc.karar, sonuc.kural_sonuclari, None)
        with self.db:
            self.db.execute("INSERT INTO yatirim_aktarimlari (kimlik, musteri_id, yon, tutar_kurus, durum, olusturma)"
                            " VALUES (?, ?, 'CEK', ?, 'BEKLIYOR', ?)", (veri["kimlik"], m, tutar, zaman))
        return AktarimSonucu(None, "ONAY", [], "BEKLIYOR")

    def _kendi_aktarimi(self, veri: dict):
        a = self._aktarim(veri["kimlik"])
        if a is None or a["musteri_id"] != veri["musteri_id"]:
            raise GecersizIstek("Aktarım bulunamadı")
        return a

    def _yatirim_tamamla(self, zaman: int, veri: dict) -> AktarimSonucu:
        a = self._kendi_aktarimi(veri)
        if a["durum"] in ("IADE", "IPTAL"):
            raise GecersizIstek("Bu aktarım kapatılmış")
        if a["durum"] == "TAMAM":
            return AktarimSonucu(a["islem_id"], "ONAY", [], "TAMAM")
        islem_id = a["islem_id"]
        if a["yon"] == "CEK":
            islem_id = self.sim.motor.isle(self._cekim_istegi(
                zaman, a["musteri_id"], a["tutar_kurus"], "YATIRIM_CEK", "Yatırım hesabından çekim")).islem_id
        with self.db:
            self.db.execute("UPDATE yatirim_aktarimlari SET durum = 'TAMAM', islem_id = ? WHERE kimlik = ?", (islem_id, a["kimlik"]))
        return AktarimSonucu(islem_id, "ONAY", [], "TAMAM")

    def _yatirim_vazgec(self, zaman: int, veri: dict) -> AktarimSonucu:
        a = self._kendi_aktarimi(veri)
        if a["durum"] == "TAMAM":
            raise GecersizIstek("Tamamlanan aktarımdan vazgeçilemez")
        if a["durum"] in ("IADE", "IPTAL"):
            return AktarimSonucu(a["iade_islem_id"], "ONAY", [], a["durum"])
        if a["yon"] == "CEK":
            with self.db:
                self.db.execute("UPDATE yatirim_aktarimlari SET durum = 'IPTAL' WHERE kimlik = ?", (a["kimlik"],))
            return AktarimSonucu(None, "ONAY", [], "IPTAL")
        iade = self.sim.motor.isle(self._cekim_istegi(
            zaman, a["musteri_id"], a["tutar_kurus"], "YATIRIM_IADE", "Yatırım hesabına aktarımın iadesi"))
        with self.db:
            self.db.execute("UPDATE yatirim_aktarimlari SET durum = 'IADE', iade_islem_id = ? WHERE kimlik = ?",
                            (iade.islem_id, a["kimlik"]))
        return AktarimSonucu(iade.islem_id, "ONAY", [], "IADE")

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

    # Kartın internet alışverişi izni ve günlük limiti. Her değişiklik müşteriye bildirilir.
    def _kart_ayari(self, zaman: int, veri: dict) -> None:
        kart = self.db.execute("SELECT tur, gunluk_limit_kurus FROM kartlar WHERE id = ? AND musteri_id = ?",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None:
            raise GecersizIstek("Kart bulunamadı")
        limit, izin = veri.get("gunluk_limit_kurus"), veri.get("internet_izni")
        ust = KART_LIMIT_UST_SINIRLARI[kart["tur"]]
        if limit is not None and not KART_LIMIT_ALT_SINIRI_KURUS <= limit <= ust:
            raise GecersizIstek(f"Günlük limit {kurus_bicimle(KART_LIMIT_ALT_SINIRI_KURUS)} ile {kurus_bicimle(ust)} arasında olmalı")
        onceki = self.db.execute("SELECT internet_izni FROM kart_ayarlari WHERE kart_id = ?", (veri["kart_id"],)).fetchone()
        onceki_izin = True if onceki is None else bool(onceki[0])
        mesajlar = []
        with self.db:
            if izin is not None and bool(izin) != onceki_izin:
                self.db.execute("INSERT INTO kart_ayarlari (kart_id, internet_izni) VALUES (?, ?)"
                                " ON CONFLICT (kart_id) DO UPDATE SET internet_izni = excluded.internet_izni",
                                (veri["kart_id"], int(bool(izin))))
                mesajlar.append("Kartınız internet alışverişine açıldı." if izin else "Kartınız internet alışverişine kapatıldı.")
            if limit is not None and limit != kart["gunluk_limit_kurus"]:
                self.db.execute("UPDATE kartlar SET gunluk_limit_kurus = ? WHERE id = ?", (limit, veri["kart_id"]))
                mesajlar.append(f"Kartınızın günlük harcama limiti {kurus_bicimle(limit)} olarak değiştirildi.")
            self.db.executemany("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                [(veri["musteri_id"], zaman, m) for m in mesajlar])

    def _bildirimler_okundu(self, zaman: int, veri: dict) -> None:
        with self.db:
            self.db.execute("UPDATE bildirimler SET okundu = 1 WHERE musteri_id = ? AND zaman <= ?", (veri["musteri_id"], zaman))
