# Kuruş cinsinden tutarların ve zamanların metne çevrilmesi. Bildirim ve uyarı mesajlarında kullanılır.
from datetime import datetime, timedelta, timezone

# Türkiye 2016'dan beri yaz saati uygulamıyor, saat dilimi sabit UTC+3.
# Sabit fark kullanmak, Windows'ta ek saat dilimi paketi kurma gereğini de ortadan kaldırır.
ISTANBUL = timezone(timedelta(hours=3), "Europe/Istanbul")


def kurus_bicimle(kurus: int) -> str:
    """150000 -> '1.500,00 TL', -2550 -> '-25,50 TL'"""
    isaret = "-" if kurus < 0 else ""
    lira, kalan = divmod(abs(kurus), 100)
    return f"{isaret}{lira:,}".replace(",", ".") + f",{kalan:02d} TL"


def istanbul_saati(zaman: int) -> datetime:
    """UTC Unix saniyesini İstanbul saatine çevirir."""
    return datetime.fromtimestamp(zaman, ISTANBUL)


def gun_baslangici(zaman: int) -> int:
    """Verilen anın içinde bulunduğu İstanbul gününün başlangıcını UTC Unix saniyesi olarak döner."""
    yerel = istanbul_saati(zaman)
    return int(yerel.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
