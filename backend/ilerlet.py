# Temel veritabanını, derlemenin yapıldığı günün başına kadar ilerletir.
#
# Sunucu her açılışta, temel veritabanının bittiği andan bugüne kadar geçen süreyi yeniden işler. Temel veritabanı yalnızca
# sabit başlangıç anına kadar üretilirse bu süre her gün uzar. Bu betik Docker derlemesinde çalışır: simülasyonun kendi
# olaylarını ve olay günlüğündeki ziyaretçi olaylarını, sunucunun yaptığı gibi zaman sırasıyla işleyerek veritabanını
# derleme gününün başına kadar getirir. Böylece açılışta yalnızca son derlemeden bu yana geçen süre işlenir.
#
# Hedef bilerek bir gün sınırıdır (derleme gününün başlangıcından bir saniye öncesi). Simülasyon her günü, o gün başlamadan
# önceki durumla planlar; gün ortasında bırakılan bir veritabanı, o gün kart yenileme veya yeni ziyaretçi gibi olaylar varsa
# sunucuda farklı bir plan üretebilirdi.
#
# Olay günlüğünün adresi derlemeye Render'ın gizli dosyası olarak verilir (/etc/secrets/database_url) ve imaja yazılmaz.
# Adres yoksa (ör. CI'da veya yerel derlemede) veritabanı olduğu gibi bırakılır; ziyaretçi olaylarını bilmeden ilerletmek
# sunucudaki sonuçla tutarsız olurdu.
import argparse
import sqlite3
import sys
import time
from pathlib import Path

from olay_gunlugu import PostgresOlayGunlugu, hata_ozeti
from para import gun_baslangici
from simulasyon import OlayGunlugu, Simulasyon, durum_oku
from ziyaretci import ZiyaretciServisi

GIZLI_DOSYA = Path("/etc/secrets/database_url")


def ilerlet(yol: Path, gunluk_deposu: OlayGunlugu, hedef: int) -> tuple[int, int]:
    """Veritabanı dosyasını hedef ana kadar ilerletir. (önceki an, yeni an) döner.
    İşlem bellekte yapılır ve sonuç tek seferde dosyaya yazılır."""
    disk = sqlite3.connect(yol)
    try:
        onceki = int(durum_oku(disk)["son_islenen_zaman"])
        if onceki >= hedef:
            return onceki, onceki
        bellek = sqlite3.connect(":memory:", check_same_thread=False)
        disk.backup(bellek)
        bellek.row_factory = sqlite3.Row
        bellek.execute("PRAGMA foreign_keys = ON")
        sim = Simulasyon(bellek, gunluk_deposu, saat=lambda: hedef)
        ZiyaretciServisi(sim)
        sim.yetis()
        bellek.backup(disk)
        bellek.close()
        return onceki, sim.imlec
    finally:
        disk.close()


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    secenekler = argparse.ArgumentParser(description="Temel veritabanını derleme gününün başına kadar ilerletir.")
    secenekler.add_argument("veritabani", type=Path)
    secenekler.add_argument("--adres-dosyasi", type=Path, default=GIZLI_DOSYA,
                            help="olay günlüğünün Postgres adresini içeren dosya")
    argumanlar = secenekler.parse_args()

    if not argumanlar.adres_dosyasi.exists() or not argumanlar.adres_dosyasi.read_text(encoding="utf-8").strip():
        print("Olay günlüğü adresi verilmedi; veritabanı ilerletilmeden bırakıldı.")
        return
    try:
        gunluk_deposu = PostgresOlayGunlugu(argumanlar.adres_dosyasi.read_text(encoding="utf-8").strip())
    except Exception as hata:  # noqa: BLE001
        # Derleme durur ve yayındaki sürüm çalışmaya devam eder. Adres (şifre) derleme günlüğüne yazılmaz.
        sys.exit(f"Olay günlüğüne bağlanılamadı: {hata_ozeti(hata)}")
    hedef = gun_baslangici(int(time.time())) - 1
    bas = time.monotonic()
    onceki, yeni = ilerlet(argumanlar.veritabani, gunluk_deposu, hedef)
    print(f"Veritabanı {(yeni - onceki) / 86400:.1f} gün ilerletildi ({time.monotonic() - bas:.0f} sn).")


if __name__ == "__main__":
    main()
