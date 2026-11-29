# Canlı simülasyon: bankanın saatini gerçek zamanla birlikte ilerletir.
#
# Sunucu her açıldığında aynı noktadan başlar: derleme sırasında üretilen geçmişin bittiği an (baslangic).
# Oradan şimdiye kadar geçen sürenin olayları yeniden işlenir, sonra simülasyon gerçek zamanla akmaya devam eder.
#
# Ziyaretçi işlemleri de olay günlüğüne yazılır. Yeniden başlatmada günlükteki olaylar, simülasyonun kendi
# olaylarıyla zaman sırasına göre iç içe yeniden oynatılır. Planlama ve uygulama tekrarlanabilir olduğu için
# sonuç, sunucu hiç kapanmamış gibi aynı çıkar.
#
# Sıralama kuralı: t anındaki bir ziyaretçi olayından önce, zamanı t'ye eşit veya küçük bütün simülasyon olayları işlenir.
# Canlı akışta da yeniden oynatmada da aynı kural uygulandığı için sonuç değişmez.
import logging
import sqlite3
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable, Protocol

import veritabani
from islem_motoru import GUN, GecersizIstek, IslemMotoru
from para import gun_baslangici
from uretici import DunyaAyarlari, Planlayici, PlanliOlay, Uygulayici

gunluk = logging.getLogger("banka.simulasyon")


@dataclass(frozen=True)
class KayitliOlay:
    """Olay günlüğündeki bir ziyaretçi olayı. tur ve veri, olayı uygulayan fonksiyonun anlayacağı biçimdedir."""

    sira: int
    zaman: int
    tur: str
    veri: dict


class OlayGunlugu(Protocol):
    def ekle(self, zaman: int, tur: str, veri: dict) -> int: ...

    def olaylar(self, sonra: int) -> Iterable[KayitliOlay]: ...


class SimulasyonHazirDegil(RuntimeError):
    """Simülasyon henüz geçmişe yetişmediği için ziyaretçi işlemi kabul edilemiyorsa fırlatılır."""


def calisma_kopyasi_ac(temel: Path, calisma: Path) -> sqlite3.Connection:
    """Derlemede üretilen temel veritabanının taze bir kopyasını açar. Temel dosya hiç değişmez;
    sunucu her açılışta aynı noktadan başlar."""
    for ek in ("", "-wal", "-shm"):
        Path(str(calisma) + ek).unlink(missing_ok=True)
    kaynak = sqlite3.connect(f"file:{Path(temel).as_posix()}?mode=ro", uri=True)
    hedef = sqlite3.connect(calisma)
    kaynak.backup(hedef)
    kaynak.close()
    hedef.close()
    return veritabani.baglan(calisma)


def durum_oku(db: sqlite3.Connection) -> dict[str, str]:
    return dict(db.execute("SELECT anahtar, deger FROM simulasyon_durumu").fetchall())


def ayarlari_oku(db: sqlite3.Connection) -> DunyaAyarlari:
    """Veritabanını üreten ayarlar dosyanın içinde saklıdır; sunucu aynı ayarlarla devam eder."""
    durum = durum_oku(db)
    return DunyaAyarlari(tohum=int(durum["tohum"]), musteri_sayisi=int(durum["musteri_sayisi"]),
                         gecmis_gun=int(durum["gecmis_gun"]), baslangic=int(durum["baslangic"]))


class Simulasyon:
    def __init__(self, db: sqlite3.Connection, gunluk_deposu: OlayGunlugu | None = None,
                 saat: Callable[[], float] = time.time):
        self.db = db
        self.ayar = ayarlari_oku(db)
        self.motor = IslemMotoru(db)
        self.planlayici = Planlayici(db, self.ayar)
        self.uygulayici = Uygulayici(db, self.motor, self.ayar)
        self.gunluk_deposu = gunluk_deposu
        self.saat = saat
        # Simülasyon olayları ve ziyaretçi olayları aynı kilitle sıraya girer.
        self.kilit = threading.RLock()
        self.imlec = int(durum_oku(db)["son_islenen_zaman"])  # bu ana kadarki (dahil) bütün olaylar işlendi
        self.hazir = False
        self._plan_gunu: int | None = None
        self._plan: list[PlanliOlay] = []
        self._plan_sirasi = 0
        self._ziyaretci_uygulayicilari: dict[str, Callable[[int, dict], object]] = {}
        self._durdur = threading.Event()
        self._is_parcacigi: threading.Thread | None = None

    # ---------- ziyaretçi olayları ----------

    def ziyaretci_olayi_tanimla(self, tur: str, uygulayici: Callable[[int, dict], object]) -> None:
        """Bir ziyaretçi olay türünü ve onu uygulayan fonksiyonu kaydeder. Fonksiyon (zaman, veri) alır."""
        self._ziyaretci_uygulayicilari[tur] = uygulayici

    def ziyaretci_olayi(self, tur: str, veri: dict):
        """Canlı bir ziyaretçi olayını uygular ve günlüğe yazar. Uygulayıcının döndürdüğü sonucu döner."""
        with self.kilit:
            if not self.hazir:
                raise SimulasyonHazirDegil("Simülasyon güncelleniyor, birkaç saniye sonra tekrar deneyin")
            zaman = max(int(self.saat()), self.imlec)
            self.ilerle(zaman)
            sonuc = self._ziyaretci_uygulayicilari[tur](zaman, veri)
            if self.gunluk_deposu is not None:
                self.gunluk_deposu.ekle(zaman, tur, veri)
            return sonuc

    # ---------- saat ----------

    def ilerle(self, hedef: int) -> int:
        """Zamanı hedef ana kadar (dahil) olan bütün simülasyon olaylarını işler. İşlenen olay sayısını döner."""
        islenen = 0
        with self.kilit:
            while self.imlec < hedef:
                gun = gun_baslangici(self.imlec + 1)
                if self._plan_gunu != gun:
                    # Gün, başlangıcından önceki bütün olaylar işlendikten sonra planlanır.
                    self._plan = self.planlayici.gunu_planla(gun)
                    self._plan_gunu = gun
                    self._plan_sirasi = 0
                    while self._plan_sirasi < len(self._plan) and self._plan[self._plan_sirasi].zaman <= self.imlec:
                        self._plan_sirasi += 1
                sinir = min(hedef, gun + GUN - 1)
                while self._plan_sirasi < len(self._plan) and self._plan[self._plan_sirasi].zaman <= sinir:
                    self.uygulayici.uygula(self._plan[self._plan_sirasi])
                    self._plan_sirasi += 1
                    islenen += 1
                self.imlec = sinir
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO simulasyon_durumu VALUES ('son_islenen_zaman', ?)", (str(self.imlec),))
        return islenen

    def yetis(self, adim: int = 6 * 3600, hazir_yap: bool = True) -> None:
        """Kayıtlı ziyaretçi olaylarını yeniden oynatarak şimdiki zamana yetişir.
        Kilit küçük adımlarla bırakılır ki bu sırada okuma istekleri beklemesin."""
        baslangic_imleci, bas = self.imlec, time.monotonic()
        olaylar = list(self.gunluk_deposu.olaylar(sonra=self.imlec)) if self.gunluk_deposu else []
        for olay in olaylar:
            self._parca_parca_ilerle(olay.zaman, adim)
            with self.kilit:
                self.ilerle(olay.zaman)
                try:
                    self._ziyaretci_uygulayicilari[olay.tur](olay.zaman, olay.veri)
                except GecersizIstek as hata:
                    # Günlüğe yalnızca geçerli olaylar yazılır; yine de geçersiz çıkan olay yeniden oynatmayı durdurmaz.
                    gunluk.warning("Günlükteki %d numaralı olay atlandı: %s", olay.sira, hata)
        self._parca_parca_ilerle(int(self.saat()), adim)
        with self.kilit:
            self.ilerle(int(self.saat()))
            self.hazir = self.hazir or hazir_yap
        gunluk.info("Simülasyon %.1f günlük süreye %d ziyaretçi olayıyla %.1f sn'de yetişti",
                    (self.imlec - baslangic_imleci) / GUN, len(olaylar), time.monotonic() - bas)

    def _parca_parca_ilerle(self, hedef: int, adim: int) -> None:
        while self.imlec + adim < hedef and not self._durdur.is_set():
            with self.kilit:
                self.ilerle(self.imlec + adim)

    def _veritabanini_degistir(self, db: sqlite3.Connection) -> None:
        self.db = db
        self.motor.db = db
        self.planlayici.db = db
        self.uygulayici.db = db

    def bellekte_yetis(self) -> None:
        """Yetişmeyi veritabanının bellekteki bir kopyası üzerinde yapar, bitince sonucu tek seferde dosyaya yazar.
        Dosyada her işlemin ayrı kaydedilmesi yetişmeyi birkaç kat yavaşlatır. Bu sırada okuma istekleri dosyadaki
        eski durumu görür; ziyaretçi işlemleri yetişme bitene kadar kabul edilmez."""
        disk = self.db
        bellek = sqlite3.connect(":memory:", check_same_thread=False)
        disk.backup(bellek)
        bellek.row_factory = sqlite3.Row
        bellek.execute("PRAGMA foreign_keys = ON")
        with self.kilit:
            self._veritabanini_degistir(bellek)
        try:
            self.yetis(hazir_yap=False)
            with self.kilit:
                self.ilerle(int(self.saat()))
                bellek.backup(disk)
        finally:
            with self.kilit:
                self._veritabanini_degistir(disk)
            bellek.close()
        self.hazir = True

    # ---------- arka plan ----------

    def baslat(self, aralik: float = 2.0, bellekte: bool = False) -> None:
        """Önce geçmişe yetişir, sonra her birkaç saniyede bir saati şimdiye getirir. Ayrı iş parçacığında çalışır."""

        def calis():
            try:
                if bellekte:
                    self.bellekte_yetis()
                else:
                    self.yetis()
                while not self._durdur.wait(aralik):
                    self.ilerle(int(self.saat()))
            except Exception:  # noqa: BLE001 - arka plan iş parçacığının sessizce ölmemesi için kaydedilir
                gunluk.exception("Simülasyon durdu")

        self._is_parcacigi = threading.Thread(target=calis, name="simulasyon", daemon=True)
        self._is_parcacigi.start()

    def durdur(self) -> None:
        self._durdur.set()
        if self._is_parcacigi is not None:
            self._is_parcacigi.join(timeout=10)
