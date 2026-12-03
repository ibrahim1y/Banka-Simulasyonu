# Kurgusal döviz ve altın kurları.
#
# Kurlar gerçek piyasadan alınmaz. Her birimin kuru başlangıç değerinden günlük küçük değişimlerle ilerler; her günün
# değişimi birim adı ve gün numarasından türetilir. Böylece aynı an için kur her zaman aynıdır ve olay günlüğü
# yeniden oynatıldığında aynı alış-satış aynı kurla yapılır. Kur gün içinde değişmez (İstanbul saatiyle gün).
import hashlib
import threading
from datetime import datetime

from para import ISTANBUL, istanbul_saati

# Temel seriler: TL/USD kuru (kuruş), EUR/USD paritesi ve ons altının dolar fiyatı. Avro ve gram altın bunlardan
# türetilir; böylece aralarındaki ilişki (avro dolardan pahalı, altın dolarla birlikte yükselir) korunur.
# Seri: (başlangıç değeri, günlük oynaklık, günlük ortalama değişim)
SERILER = {"USD": (50_00, 0.004, 0.0002), "PARITE": (1.10, 0.003, 0.0), "ONS": (3_700.0, 0.008, 0.0003)}
ONS_GRAM = 31.1035
# Birim: (ad, birim adı, alış-satış makası (on binde))
BIRIMLER = {"USD": ("Amerikan Doları", "dolar", 150), "EUR": ("Euro", "avro", 150), "XAU": ("Gram Altın", "gram", 200)}
# Kurların başladığı gün. Bundan önceki tarihler için başlangıç değerleri kullanılır.
BASLANGIC = datetime(2025, 1, 1, tzinfo=ISTANBUL)
_onbellek: dict[str, list[float]] = {}
# Seri aynı anda iki istekten uzatılırsa aynı gün iki kez eklenip sonraki bütün kurlar kayardı.
_onbellek_kilidi = threading.Lock()


def _gun_no(zaman: int) -> int:
    return (istanbul_saati(zaman).date() - BASLANGIC.date()).days


def _seri(ad: str, gun: int) -> float:
    baslangic, oynaklik, egilim = SERILER[ad]
    with _onbellek_kilidi:
        seri = _onbellek.setdefault(ad, [float(baslangic)])
        while len(seri) <= gun:
            ozet = hashlib.sha256(f"kur:{ad}:{len(seri)}".encode()).digest()
            u = int.from_bytes(ozet[:8], "big") / 2**64
            seri.append(seri[-1] * (1 + egilim + (u - 0.5) * 2 * oynaklik))
        return seri[gun]


def orta_kur(birim: str, zaman: int) -> int:
    """Birimin o günkü orta kuru, 1 birim için kuruş cinsinden."""
    gun = max(_gun_no(zaman), 0)
    usd = _seri("USD", gun)
    if birim == "USD":
        return round(usd)
    if birim == "EUR":
        return round(usd * _seri("PARITE", gun))
    return round(usd * _seri("ONS", gun) / ONS_GRAM)


def kurlar(birim: str, zaman: int) -> tuple[int, int]:
    """Bankanın (alış, satış) kuru. Banka müşteriden alırken düşük, müşteriye satarken yüksek kurla işlem yapar."""
    orta = orta_kur(birim, zaman)
    yari_makas = BIRIMLER[birim][2] / 2 / 10_000
    return round(orta * (1 - yari_makas)), round(orta * (1 + yari_makas))


def kur_tablosu(zaman: int, gecmis_gun: int = 30) -> list[dict]:
    """Arayüz için her birimin adı, alış-satış kuru ve son günlerin orta kuru."""
    sonuc = []
    for birim, (ad, birim_adi, _) in BIRIMLER.items():
        alis, satis = kurlar(birim, zaman)
        gecmis = [{"gun": istanbul_saati(zaman - i * 86_400).strftime("%Y-%m-%d"), "orta_kurus": orta_kur(birim, zaman - i * 86_400)}
                  for i in range(gecmis_gun - 1, -1, -1)]
        sonuc.append({"birim": birim, "ad": ad, "birim_adi": birim_adi, "alis_kurus": alis, "satis_kurus": satis,
                      "gecmis": gecmis})
    return sonuc
