# Kara para aklama (AML) senaryoları ve para akış ağı.
#
# Panel, havale hareketlerinde üç örüntüyü arar:
#   PARCALAMA   Aynı gönderen 24 saat içinde bildirim eşiğinin hemen altında (eşiğin %80'i ile eşik arası) en az 3 havale
#               yapar ve bunların toplamı eşiği geçer. Tek büyük havale yerine parçalara bölmek eşik denetiminden kaçmaktır.
#   KATIR       Bir hesap 48 saat içinde en az 4 farklı göndericiden para alır ve aldığının en az %80'ini 24 saat içinde
#               başka hesaplara çıkarır (çıkan, toplananın %80'i ile %120'si arası; çok fazlası hesabın kendi parasıdır).
#               Toplanan en az 20.000 TL olmalı. Paravan (katır) hesap, parayı toplayıp hızla dağıtan aracıdır.
#   HIZLI_GECIS En az 10.000 TL, en az 3 hesaptan art arda, her adımda 2 saat içinde ve tutarın en az %90'ı korunarak geçer.
#
# Analiz yalnızca okur. Gerçek veri bankanın son günlerindeki havaleleridir. Örnek senaryo ise sabit tohumla üretilen,
# bellekte kalan kurgusal bir hareket kümesidir; veritabanına yazılmaz, her çağrıda aynı sonucu verir. Eşikler kurgusaldır.
import random
import sqlite3
from collections import defaultdict

from islem_motoru import GUN
from para import kurus_bicimle

SAAT = 3_600
TL = 100
GUN_SECENEKLERI = (7, 30)
BILDIRIM_ESIGI_KURUS = 75_000 * TL
PARCALAMA_ALT_ONBINDE = 8_000
PARCALAMA_EN_AZ_ADET = 3
PARCALAMA_PENCERE = 24 * SAAT
KATIR_EN_AZ_GONDEREN = 4
KATIR_TOPLAMA_PENCERE = 48 * SAAT
KATIR_DAGITMA_PENCERE = 24 * SAAT
KATIR_CIKIS_ONBINDE = 8_000
KATIR_CIKIS_EN_COK_ONBINDE = 12_000
KATIR_EN_AZ_TOPLAM_KURUS = 20_000 * TL
GECIS_PENCERE = 2 * SAAT
GECIS_KORUMA_ONBINDE = 9_000
GECIS_EN_AZ_HESAP = 3
GECIS_EN_AZ_KURUS = 10_000 * TL
EN_FAZLA_BULGU = 30
AG_EN_FAZLA_KENAR = 80


def esikler() -> dict:
    return {"bildirim_esigi_kurus": BILDIRIM_ESIGI_KURUS, "parcalama_alt_onbinde": PARCALAMA_ALT_ONBINDE,
            "parcalama_en_az_adet": PARCALAMA_EN_AZ_ADET, "parcalama_pencere_saat": PARCALAMA_PENCERE // SAAT,
            "katir_en_az_gonderen": KATIR_EN_AZ_GONDEREN, "katir_toplama_saat": KATIR_TOPLAMA_PENCERE // SAAT,
            "katir_dagitma_saat": KATIR_DAGITMA_PENCERE // SAAT, "katir_cikis_onbinde": KATIR_CIKIS_ONBINDE,
            "gecis_pencere_saat": GECIS_PENCERE // SAAT, "gecis_koruma_onbinde": GECIS_KORUMA_ONBINDE,
            "gecis_en_az_hesap": GECIS_EN_AZ_HESAP, "gecis_en_az_kurus": GECIS_EN_AZ_KURUS,
            "katir_en_az_toplam_kurus": KATIR_EN_AZ_TOPLAM_KURUS, "katir_cikis_en_cok_onbinde": KATIR_CIKIS_EN_COK_ONBINDE, "gun_secenekleri": list(GUN_SECENEKLERI)}


# ---------- veri ----------

def _gercek_hareketler(db: sqlite3.Connection, bas: int, bit: int) -> tuple[list[dict], dict[int, dict]]:
    """Penceredeki onaylanmış havaleler ve geçen hesapların etiketleri."""
    hareketler = [dict(h) for h in db.execute(
        "SELECT id, zaman, gonderen_hesap_id AS kaynak, alan_hesap_id AS hedef, tutar_kurus AS tutar FROM islemler"
        " WHERE tur = 'HAVALE' AND karar <> 'RET' AND zaman > ? AND zaman <= ? ORDER BY zaman, id", (bas, bit))]
    kimlikler = sorted({h["kaynak"] for h in hareketler} | {h["hedef"] for h in hareketler})
    hesaplar = {}
    for i in range(0, len(kimlikler), 500):
        parca = kimlikler[i:i + 500]
        for h in db.execute(
                f"SELECT h.id, h.numara, h.musteri_id, m.ad, m.soyad FROM hesaplar h LEFT JOIN musteriler m ON m.id = h.musteri_id"
                f" WHERE h.id IN ({','.join('?' * len(parca))})", parca):
            ad = " ".join(f"{p[0]}***" for p in f"{h['ad']} {h['soyad']}".split()) if h["musteri_id"] else "Kurum hesabı"
            hesaplar[h["id"]] = {"id": h["id"], "etiket": ad, "numara": "…" + h["numara"][-4:], "musteri_id": h["musteri_id"]}
    return hareketler, hesaplar


def ornek_senaryo(bit: int) -> tuple[list[dict], dict[int, dict]]:
    """Sabit tohumla üretilen kurgusal hareketler: olağan havaleler arasında birer parçalama, katır ve hızlı geçiş örneği."""
    rng = random.Random("aml-ornek-senaryo")
    bas = bit - 7 * GUN
    hesaplar: dict[int, dict] = {}

    def hesap(no: int, etiket: str) -> int:
        hesaplar[no] = {"id": no, "etiket": etiket, "numara": f"…{9000 + no}", "musteri_id": None}
        return no

    normal = [hesap(i, f"Müşteri {i}") for i in range(1, 31)]
    hareketler = []

    def ekle(zaman: int, kaynak: int, hedef: int, tutar: int) -> None:
        hareketler.append({"id": len(hareketler) + 1, "zaman": zaman, "kaynak": kaynak, "hedef": hedef, "tutar": tutar})

    for _ in range(90):
        a, b = rng.sample(normal, 2)
        ekle(bas + rng.randrange(7 * GUN), a, b, rng.randrange(200, 15_000) * TL)
    # Parçalama: 4 havale, her biri eşiğin hemen altında, 20 saat içinde.
    p = hesap(101, "Parçalayan gönderen")
    alici = hesap(102, "Parçalama alıcısı")
    for i in range(4):
        ekle(bas + 2 * GUN + i * 5 * SAAT, p, alici, BILDIRIM_ESIGI_KURUS - rng.randrange(1_000, 9_000) * TL)
    # Katır: 6 göndericiden toplama, ardından 3 hesaba dağıtma.
    k = hesap(201, "Paravan (katır) hesap")
    toplayanlar = [hesap(210 + i, f"Katıra gönderen {i + 1}") for i in range(6)]
    dagitilan = [hesap(220 + i, f"Katırdan alan {i + 1}") for i in range(3)]
    t0 = bas + 4 * GUN
    gelen = 0
    for i, g in enumerate(toplayanlar):
        tutar = rng.randrange(8_000, 20_000) * TL
        gelen += tutar
        ekle(t0 + i * 3 * SAAT, g, k, tutar)
    for i, d in enumerate(dagitilan):
        ekle(t0 + 20 * SAAT + i * SAAT, k, d, gelen * 3 // 10)
    # Hızlı geçiş: 5 hesaplık zincir, her adımda %2-%4 kesinti.
    zincir = [hesap(301 + i, f"Zincir hesabı {i + 1}") for i in range(5)]
    tutar, an = 240_000 * TL, bas + 5 * GUN
    for a, b in zip(zincir, zincir[1:]):
        ekle(an, a, b, tutar)
        tutar = tutar * (100 - rng.randrange(2, 5)) // 100
        an += rng.randrange(20, 90) * 60
    hareketler.sort(key=lambda h: (h["zaman"], h["id"]))
    return hareketler, hesaplar


# ---------- örüntüler ----------

def _parcalama(hareketler: list[dict]) -> list[dict]:
    alt = BILDIRIM_ESIGI_KURUS * PARCALAMA_ALT_ONBINDE // 10_000
    gonderene = defaultdict(list)
    for h in hareketler:
        if alt <= h["tutar"] < BILDIRIM_ESIGI_KURUS:
            gonderene[h["kaynak"]].append(h)
    bulgular = []
    for kaynak, liste in gonderene.items():
        i = 0
        while i < len(liste):
            pencere = [h for h in liste[i:] if h["zaman"] - liste[i]["zaman"] <= PARCALAMA_PENCERE]
            toplam = sum(h["tutar"] for h in pencere)
            if len(pencere) >= PARCALAMA_EN_AZ_ADET and toplam > BILDIRIM_ESIGI_KURUS:
                bulgular.append({
                    "tur": "PARCALAMA", "merkez": kaynak, "hareketler": pencere, "toplam_kurus": toplam,
                    "risk": min(100, 50 + 10 * len(pencere)),
                    "aciklama": f"{len(pencere)} havale, her biri {kurus_bicimle(BILDIRIM_ESIGI_KURUS)} eşiğinin hemen altında; "
                                f"toplam {kurus_bicimle(toplam)}."})
                i += len(pencere)
            else:
                i += 1
    return bulgular


def _katir(hareketler: list[dict]) -> list[dict]:
    gelen, giden = defaultdict(list), defaultdict(list)
    for h in hareketler:
        gelen[h["hedef"]].append(h)
        giden[h["kaynak"]].append(h)
    bulgular = []
    for hesap_id, girisler in gelen.items():
        i = 0
        while i < len(girisler):
            pencere = [h for h in girisler[i:] if h["zaman"] - girisler[i]["zaman"] <= KATIR_TOPLAMA_PENCERE]
            gonderenler = {h["kaynak"] for h in pencere}
            if len(gonderenler) < KATIR_EN_AZ_GONDEREN:
                i += 1
                continue
            bas, son = pencere[0]["zaman"], pencere[-1]["zaman"]
            toplanan = sum(h["tutar"] for h in pencere)
            cikislar = [h for h in giden.get(hesap_id, []) if bas <= h["zaman"] <= son + KATIR_DAGITMA_PENCERE]
            cikan = sum(h["tutar"] for h in cikislar)
            if (cikislar and toplanan >= KATIR_EN_AZ_TOPLAM_KURUS
                    and toplanan * KATIR_CIKIS_ONBINDE <= cikan * 10_000 <= toplanan * KATIR_CIKIS_EN_COK_ONBINDE):
                oran = cikan * 100 // toplanan
                bulgular.append({
                    "tur": "KATIR", "merkez": hesap_id, "hareketler": pencere + cikislar, "toplam_kurus": toplanan,
                    "risk": min(100, 45 + 5 * len(gonderenler) + oran // 5),
                    "aciklama": f"{len(gonderenler)} farklı göndericiden {kurus_bicimle(toplanan)} toplandı; %{oran}'i "
                                f"{len({h['hedef'] for h in cikislar})} hesaba kısa sürede çıkarıldı."})
                break
            i += 1
    return bulgular


def _hizli_gecis(hareketler: list[dict]) -> list[dict]:
    giden = defaultdict(list)
    for h in hareketler:
        giden[h["kaynak"]].append(h)

    def devam(h: dict) -> dict | None:
        for s in giden.get(h["hedef"], []):
            if (h["zaman"] < s["zaman"] <= h["zaman"] + GECIS_PENCERE and s["hedef"] != h["kaynak"]
                    and h["tutar"] * GECIS_KORUMA_ONBINDE <= s["tutar"] * 10_000 <= h["tutar"] * 10_000):
                return s
        return None

    sonraki = {h["id"]: devam(h) for h in hareketler}
    devam_edilen = {s["id"] for s in sonraki.values() if s is not None}
    bulgular = []
    for h in hareketler:
        if h["id"] in devam_edilen or sonraki[h["id"]] is None or h["tutar"] < GECIS_EN_AZ_KURUS:
            continue  # zincirin başı değil ya da devamı yok
        zincir, gorulen = [h], {h["kaynak"], h["hedef"]}
        while (s := sonraki[zincir[-1]["id"]]) is not None and s["hedef"] not in gorulen:
            zincir.append(s)
            gorulen.add(s["hedef"])
        if len(zincir) + 1 >= GECIS_EN_AZ_HESAP:
            sure = (zincir[-1]["zaman"] - zincir[0]["zaman"]) // 60
            bulgular.append({
                "tur": "HIZLI_GECIS", "merkez": zincir[0]["kaynak"], "hareketler": zincir, "toplam_kurus": zincir[0]["tutar"],
                "risk": min(100, 40 + 12 * len(zincir)),
                "aciklama": f"{kurus_bicimle(zincir[0]['tutar'])} {len(zincir) + 1} hesaptan {sure} dakikada geçti; "
                            f"son hesaba {kurus_bicimle(zincir[-1]['tutar'])} ulaştı."})
    return bulgular


BASLIKLAR = {"PARCALAMA": "Parçalama (eşik altı havaleler)", "KATIR": "Paravan (katır) hesap",
             "HIZLI_GECIS": "Hızlı geçiş zinciri"}


def _ag(hareketler: list[dict], hesaplar: dict[int, dict], vurgulu: set[int] = frozenset()) -> dict:
    """Hareketleri (gönderen, alan) çiftine göre toplar; düğümler hesaplar, kenarlar para akışıdır."""
    ciftler: dict[tuple[int, int], dict] = {}
    for h in hareketler:
        k = ciftler.setdefault((h["kaynak"], h["hedef"]), {"kaynak": h["kaynak"], "hedef": h["hedef"], "adet": 0,
                                                            "toplam_kurus": 0, "ilk": h["zaman"], "son": h["zaman"]})
        k["adet"] += 1
        k["toplam_kurus"] += h["tutar"]
        k["son"] = h["zaman"]
    kenarlar = sorted(ciftler.values(), key=lambda k: (-k["toplam_kurus"], k["kaynak"], k["hedef"]))[:AG_EN_FAZLA_KENAR]
    dugum_kimlikleri = sorted({k["kaynak"] for k in kenarlar} | {k["hedef"] for k in kenarlar})
    dugumler = []
    for d in dugum_kimlikleri:
        h = hesaplar.get(d, {"id": d, "etiket": "Bilinmeyen hesap", "numara": "", "musteri_id": None})
        dugumler.append({**h, "gelen_kurus": sum(k["toplam_kurus"] for k in kenarlar if k["hedef"] == d),
                         "giden_kurus": sum(k["toplam_kurus"] for k in kenarlar if k["kaynak"] == d),
                         "vurgulu": d in vurgulu})
    return {"dugumler": dugumler, "kenarlar": kenarlar}


def analiz(db: sqlite3.Connection, simdi: int, gun: int, ornek: bool) -> dict:
    if gun not in GUN_SECENEKLERI:
        raise ValueError("Geçersiz gün sayısı")
    hareketler, hesaplar = ornek_senaryo(simdi) if ornek else _gercek_hareketler(db, simdi - gun * GUN, simdi)
    ham = _parcalama(hareketler) + _katir(hareketler) + _hizli_gecis(hareketler)
    ham.sort(key=lambda b: (-b["risk"], -b["toplam_kurus"], b["merkez"]))
    bulgular = []
    for b in ham[:EN_FAZLA_BULGU]:
        ilgili = {b["merkez"]} | {h["kaynak"] for h in b["hareketler"]} | {h["hedef"] for h in b["hareketler"]}
        bulgular.append({"tur": b["tur"], "baslik": BASLIKLAR[b["tur"]], "aciklama": b["aciklama"], "risk": b["risk"],
                         "merkez": hesaplar.get(b["merkez"]), "hesap_sayisi": len(ilgili),
                         "islem_sayisi": len(b["hareketler"]), "toplam_kurus": b["toplam_kurus"],
                         "ilk": min(h["zaman"] for h in b["hareketler"]), "son": max(h["zaman"] for h in b["hareketler"]),
                         "ag": _ag(b["hareketler"], hesaplar, {b["merkez"]})})
    sayilar = {t: sum(1 for b in ham if b["tur"] == t) for t in BASLIKLAR}
    return {"ornek": ornek, "gun": gun, "zaman": simdi, "incelenen_havale": len(hareketler), "sayilar": sayilar,
            "bulgular": bulgular, "esikler": esikler(), "basliklar": BASLIKLAR}


def hesap_agi(db: sqlite3.Connection, simdi: int, hesap_id: int, gun: int) -> dict:
    """Bir hesabın penceredeki havalelerinden iki adım uzaklığa kadar para akış ağı."""
    if gun not in GUN_SECENEKLERI:
        raise ValueError("Geçersiz gün sayısı")
    hareketler, hesaplar = _gercek_hareketler(db, simdi - gun * GUN, simdi)
    komsu = {hesap_id}
    for _ in range(2):
        komsu |= {h["hedef"] for h in hareketler if h["kaynak"] in komsu} | {h["kaynak"] for h in hareketler if h["hedef"] in komsu}
        if len(komsu) > AG_EN_FAZLA_KENAR:
            break
    secilen = [h for h in hareketler if h["kaynak"] in komsu and h["hedef"] in komsu]
    if hesap_id not in hesaplar:
        satir = db.execute("SELECT id FROM hesaplar WHERE id = ?", (hesap_id,)).fetchone()
        if satir is None:
            raise LookupError("Hesap bulunamadı")
    return {"hesap_id": hesap_id, "gun": gun, "islem_sayisi": len(secilen), **_ag(secilen, hesaplar, {hesap_id})}
