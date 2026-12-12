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
import json
import re
import secrets
from dataclasses import replace

from isimler import ERKEK_ADLARI, HAVALE_ACIKLAMALARI, KADIN_ADLARI, SEHIRLER, SOYADLARI
from islem_motoru import GUN, GecersizIstek, IslemIstegi, IslemSonucu
from para import gun_baslangici, istanbul_saati, kurus_bicimle
from sorgular import bu_ayki_kategori_harcamasi, bu_ayki_otomatik_aktarim
from veritabani import DOVIZ_BIRIMLERI, IS_YERI_KATEGORILERI
import doviz
import ekstre
import kart_limiti  # Kredi kartı limit talepleri.
import kredi  # İhtiyaç kredisi başvurusu ve erken kapama.
import serbest  # Serbest çalışan programı.
from simulasyon import Simulasyon
from uretici import (_agirlikli, _ay_ekle, _rng, acik_sistem_hesabi, hesap_ac, istegi_ode, istegi_reddet, kart_ekle,
                     sistem_hesabi, vadeli_kapat)

ACILIS_BAKIYESI_KURUS = 25_000_00
KREDI_LIMITI_KURUS = 20_000_00
BANKA_KARTI_LIMITI_KURUS = 20_000_00
TANIDIK_SAYISI = 6
# Herkese açık sitede sınırsız müşteri açılıp simülasyonun şişirilmesini önler.
EN_FAZLA_ZIYARETCI = 5_000
# Ziyaretçiye en fazla bu kadar hazır geçmişli müşteri devredilir; geri kalanlar bankanın kendi müşterisi
# olarak kalır. Devredilecek müşteri düzenli geliri ve kredi kartı olan profillerden seçilir.
EN_FAZLA_DEVRALINAN = 300
DEVRALINABILIR_PROFILLER = ("BEYAZ_YAKA", "MAVI_YAKA", "ESNAF", "EMEKLI")
# Simülasyonda açılan banka kartlarının günlük limiti bu tutara kadar çıkabilir; devralınan müşteri
# banka kartının limitini bu sınıra kadar ayarlayabilir.
DEVRALINAN_BANKA_KARTI_UST_SINIRI_KURUS = 50_000_00


def kart_limit_ust_sinirlari(db, musteri_id: int) -> dict:
    """Müşterinin kart türlerine göre ayarlayabileceği en yüksek günlük limit. Kredi ve sanal kartta sınır
    kredi kartı limitidir; devralınan müşterinin banka kartında simülasyondaki en yüksek banka kartı limitidir."""
    sinirlar = dict(KART_LIMIT_UST_SINIRLARI)
    kredi = db.execute("SELECT alt_sinir_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (musteri_id,)).fetchone()
    if kredi is not None and kredi[0] is not None:
        sinirlar["KREDI"] = sinirlar["SANAL"] = -kredi[0]
    if db.execute("SELECT 1 FROM devralinan_musteriler WHERE musteri_id = ?", (musteri_id,)).fetchone() is not None:
        sinirlar["BANKA"] = DEVRALINAN_BANKA_KARTI_UST_SINIRI_KURUS
    return sinirlar
# Yatırım platformundaki parayı temsil eden sistem hesabı. İlk aktarımda açılır; baştan açılsaydı daha önce açılmış
# ziyaretçi hesaplarının kimlikleri kayar ve olay günlüğündeki işlemler yanlış hesapları gösterirdi.
YATIRIM_HESABI = "Yatırım Platformu"
# Müşterinin kendi kartına koyabileceği günlük limitin aralığı. Üst sınırı banka belirler.
KART_LIMIT_ALT_SINIRI_KURUS = 100_00
KART_LIMIT_UST_SINIRLARI = {"BANKA": BANKA_KARTI_LIMITI_KURUS, "KREDI": KREDI_LIMITI_KURUS,
                            # Sanal kartın günlük limiti kredi kartı limitini geçemez.
                            "SANAL": KREDI_LIMITI_KURUS}
# Sanal kart ilk açılışta bu günlük limitle gelir ve bir yıl geçerlidir.
SANAL_KART_LIMITI_KURUS = 2_000_00
SANAL_KART_AY = 12
# Bütçe uyarı eşikleri (yüzde).
BUTCE_ESIKLERI = (80, 100)
KATEGORI_ADLARI = {"MARKET": "Market", "AKARYAKIT": "Akaryakıt", "RESTORAN": "Restoran", "GIYIM": "Giyim",
                   "E_TICARET": "E-ticaret", "ULASIM": "Ulaşım", "EGLENCE": "Eğlence", "SAGLIK": "Sağlık"}
# Takma ad kuralı: harfle başlar, 3-20 karakter, yalnız küçük ASCII harf, rakam, nokta ve alt çizgi.
TAKMA_AD_DESENI = re.compile(r"^[a-z][a-z0-9._]{2,19}$")
# Para üstü bir sonraki 10 TL'ye yuvarlanır.
PARA_USTU_BIRIMI_KURUS = 10_00
# Para isteğinin sınırları. Bölüşmede kişi başı pay en az 1 TL olur.
ISTEK_EN_AZ_KURUS = 1_00
ISTEK_EN_FAZLA_KURUS = 100_000_00
EN_FAZLA_ISTEK_KISISI = 10
EN_FAZLA_BEKLEYEN_ISTEK = 30
# Düzenli ödeme talimatının sınırları.
EN_FAZLA_TALIMAT = 10
TALIMAT_EN_FAZLA_KURUS = 50_000_00
# Kurgusal vadeli mevduat seçenekleri: vade (gün) -> yıllık brüt faiz (on binde bir).
VADELI_SECENEKLERI = {32: 3_800, 92: 4_000, 181: 3_700, 365: 3_400}
VADELI_EN_AZ_KURUS = 1_000_00
EN_FAZLA_VADELI = 5
# Uyarıya takılan havale bu süre içinde onaylanmazsa geçersiz olur.
ONAY_SURESI_SN = 15 * 60
# Yatırım platformundan gelen fiyat alarmı bildirimleri müşteri başına günde bu sayıyla sınırlıdır.
GUNLUK_ALARM_BILDIRIMI = 50
SEMBOL_DESENI = re.compile(r"^[A-Z0-9.]{1,12}$")
# Otomatik yatırım izninin aylık üst sınırı.
OTOMATIK_IZIN_EN_FAZLA_KURUS = 100_000_00
# Aynı cihazdan bu süre içinde yapılan girişler tek giriş sayılır.
OTURUM_ARALIGI_SN = 30 * 60
# Döviz ve altın alış-satışında tek işlemin TL karşılığının sınırları.
DOVIZ_EN_AZ_KURUS = 1_00
DOVIZ_EN_FAZLA_KURUS = 100_000_00
# Alış-satışın TL ayağının karşı tarafı olan sistem hesabı. İlk işlemde açılır.
DOVIZ_HESABI = "Döviz ve Altın Pozisyonu"


# TL mevduatta vadeye göre stopaj: 6 aya kadar %17,5, 1 yıla kadar %15, daha uzunsa %10.
def vadeli_stopaji(vade_gun: int) -> int:
    return 1_750 if vade_gun <= 183 else 1_500 if vade_gun <= 366 else 1_000


AKTARIM_KIMLIGI = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


# Havale uyarıya takıldı ve müşterinin onayını bekliyor; para hareket etmedi, islem_id yoktur.
class BekleyenSonuc(IslemSonucu):
    def __init__(self, bekleyen_id, kural_sonuclari):
        super().__init__(None, "ONAY_BEKLIYOR", kural_sonuclari)
        self.bekleyen_id = bekleyen_id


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
        # Geçmişi hazır bir sanal müşteriyi ziyaretçiye devretme.
        sim.ziyaretci_olayi_tanimla("MUSTERI_DEVRAL", self._musteri_devral)
        sim.ziyaretci_olayi_tanimla("HAVALE", self._havale)
        sim.ziyaretci_olayi_tanimla("KART_HARCAMA", self._kart_harcamasi)
        sim.ziyaretci_olayi_tanimla("KREDI_KARTI_ODEME", self._kredi_karti_odemesi)
        sim.ziyaretci_olayi_tanimla("KART_DURUMU", self._kart_durumu)
        sim.ziyaretci_olayi_tanimla("KART_AYARI", self._kart_ayari)
        # Vadesiz hesaba takma ad tanımlama, değiştirme ve kaldırma olayı.
        sim.ziyaretci_olayi_tanimla("TAKMA_AD", self._takma_ad)
        # Yatırım platformuyla aktarımlar.
        sim.ziyaretci_olayi_tanimla("YATIRIM_GONDER", self._yatirim_gonder)
        sim.ziyaretci_olayi_tanimla("YATIRIM_CEK", self._yatirim_cek)
        sim.ziyaretci_olayi_tanimla("YATIRIM_TAMAMLA", self._yatirim_tamamla)
        sim.ziyaretci_olayi_tanimla("YATIRIM_VAZGEC", self._yatirim_vazgec)
        sim.ziyaretci_olayi_tanimla("BILDIRIMLER_OKUNDU", self._bildirimler_okundu)
        # Kumbara ayarı ve kumbaraya para aktarımı.
        sim.ziyaretci_olayi_tanimla("KUMBARA_AYARI", self._kumbara_ayari)
        sim.ziyaretci_olayi_tanimla("KUMBARA_AKTAR", self._kumbara_aktar)
        # Para isteme, bölüşme, isteği yanıtlama ve geri alma.
        sim.ziyaretci_olayi_tanimla("PARA_ISTE", self._para_iste)
        sim.ziyaretci_olayi_tanimla("ISTEK_YANITLA", self._istek_yanitla)
        sim.ziyaretci_olayi_tanimla("ISTEK_IPTAL", self._istek_iptal)
        # Düzenli ödeme talimatı verme ve kaldırma.
        sim.ziyaretci_olayi_tanimla("TALIMAT_EKLE", self._talimat_ekle)
        sim.ziyaretci_olayi_tanimla("TALIMAT_SIL", self._talimat_sil)
        # Vadeli hesap açma ve vadesinden önce bozma.
        sim.ziyaretci_olayi_tanimla("VADELI_AC", self._vadeli_ac)
        # Kredi başvurusu ve krediyi erken kapatma.
        sim.ziyaretci_olayi_tanimla("KREDI_BASVUR", self._kredi_basvur)
        sim.ziyaretci_olayi_tanimla("KREDI_KAPAT", self._kredi_kapat)
        # Kredi kartı limit artırma ve azaltma talebi.
        sim.ziyaretci_olayi_tanimla("KART_LIMIT_TALEBI", self._kart_limit_talebi)
        # Serbest çalışan programı: katılma/ayar, elle gelir kaydı, havuz aktarımları, ayrılma.
        sim.ziyaretci_olayi_tanimla("SERBEST_AYAR", self._serbest_ayar)
        sim.ziyaretci_olayi_tanimla("SERBEST_TAHSILAT", self._serbest_tahsilat)
        sim.ziyaretci_olayi_tanimla("SERBEST_AKTAR", self._serbest_aktar)
        sim.ziyaretci_olayi_tanimla("SERBEST_AYRIL", self._serbest_ayril)
        # Fatura kaydı, faturayı iptal etme ve faturaya karşılık avans.
        sim.ziyaretci_olayi_tanimla("SERBEST_FATURA_EKLE", self._serbest_fatura_ekle)
        sim.ziyaretci_olayi_tanimla("SERBEST_FATURA_IPTAL", self._serbest_fatura_iptal)
        sim.ziyaretci_olayi_tanimla("SERBEST_AVANS", self._serbest_avans)
        sim.ziyaretci_olayi_tanimla("SERBEST_YATIRIM_AYAR", self._serbest_yatirim_ayar)
        sim.ziyaretci_olayi_tanimla("KMH_LIMIT", self._kmh_limit)
        sim.ziyaretci_olayi_tanimla("GECE_KILIDI", self._gece_kilidi)
        # Gider etiketi ve etiket kuralı.
        sim.ziyaretci_olayi_tanimla("ETIKET", self._etiket)
        sim.ziyaretci_olayi_tanimla("ETIKET_KURALI_SIL", self._etiket_kurali_sil)
        # Ortak hesap olayları.
        sim.ziyaretci_olayi_tanimla("ORTAK_HESAP", self._ortak_hesap)
        # Harcama itirazı açma ve geri çekme olayları.
        sim.ziyaretci_olayi_tanimla("ITIRAZ", self._itiraz)
        sim.ziyaretci_olayi_tanimla("ITIRAZ_IPTAL", self._itiraz_iptal)
        # Serbest çalışan izin fonu ve izin planlama olayları.
        sim.ziyaretci_olayi_tanimla("SERBEST_IZIN_AYAR", self._serbest_izin_ayar)
        sim.ziyaretci_olayi_tanimla("SERBEST_IZIN_PLANLA", self._serbest_izin_planla)
        sim.ziyaretci_olayi_tanimla("SERBEST_IZIN_IPTAL", self._serbest_izin_iptal)
        sim.ziyaretci_olayi_tanimla("VADELI_BOZ", self._vadeli_boz)
        # Sanal kart açma ve silme.
        sim.ziyaretci_olayi_tanimla("SANAL_KART_AC", self._sanal_kart_ac)
        sim.ziyaretci_olayi_tanimla("SANAL_KART_SIL", self._sanal_kart_sil)
        # Kategori bütçesi belirleme ve kaldırma.
        sim.ziyaretci_olayi_tanimla("BUTCE_AYARI", self._butce_ayari)
        # Onay bekleyen havaleyi onaylama ve iptal etme.
        sim.ziyaretci_olayi_tanimla("BEKLEYEN_ONAYLA", self._bekleyen_onayla)
        sim.ziyaretci_olayi_tanimla("BEKLEYEN_IPTAL", self._bekleyen_iptal)
        # Yatırım platformundaki fiyat alarmının bildirimi.
        sim.ziyaretci_olayi_tanimla("FIYAT_ALARMI", self._fiyat_alarmi)
        # Otomatik yatırım izni verme ve kaldırma.
        sim.ziyaretci_olayi_tanimla("OTOMATIK_IZIN", self._otomatik_izin)
        # Giriş kaydı.
        sim.ziyaretci_olayi_tanimla("OTURUM", self._oturum)
        # Döviz ve altın alış-satışı.
        sim.ziyaretci_olayi_tanimla("DOVIZ_AL", self._doviz_al)
        sim.ziyaretci_olayi_tanimla("DOVIZ_SAT", self._doviz_sat)

    @property
    def db(self):
        return self.sim.db

    # ---------- dışarıya açık işlemler ----------

    # hazir_gecmis verilirse boş müşteri açılmaz, geçmişi simülasyonda oluşmuş bir müşteri devredilir.
    def musteri_ac(self, hazir_gecmis: bool = False) -> tuple[str, int]:
        """Yeni bir sanal müşteri açar. Anahtar yalnızca burada, bir kez döner."""
        anahtar = secrets.token_urlsafe(32)
        tur = "MUSTERI_DEVRAL" if hazir_gecmis else "MUSTERI_AC"
        musteri_id = self.sim.ziyaretci_olayi(tur, {"ozet": anahtar_ozeti(anahtar), "tohum": secrets.token_hex(8)})
        return anahtar, musteri_id

    # Alıcı "@takmaad" biçimindeyse olay kaydedilmeden önce kilit altında hesap numarasına çözülür.
    def havale(self, musteri_id: int, gonderen_hesap_id: int, alici_hesap_no: str, tutar_kurus: int, aciklama: str) -> IslemSonucu:
        alici = alici_hesap_no.strip()
        if alici.startswith("@"):
            with self.sim.kilit:
                self.sim.ziyaretci_denetimi()
                alici_no = self._takma_ad_coz(alici[1:])
                # onay_adimi, olayın onay adımı varken verildiğini gösterir. Günlükteki eski havaleler
                # bu alan olmadan yeniden oynatılır ve eskisi gibi doğrudan işlenir.
                return self.sim.ziyaretci_olayi("HAVALE", {
                    "musteri_id": musteri_id, "gonderen_hesap_id": gonderen_hesap_id, "alici_hesap_no": alici_no,
                    "tutar_kurus": tutar_kurus, "aciklama": aciklama, "onay_adimi": True})
        return self.sim.ziyaretci_olayi("HAVALE", {
            "musteri_id": musteri_id, "gonderen_hesap_id": gonderen_hesap_id, "alici_hesap_no": alici.upper(),
            "tutar_kurus": tutar_kurus, "aciklama": aciklama, "onay_adimi": True})

    # Onay bekleyen havaleyi gerçekleştirir veya iptal eder.
    def bekleyen_onayla(self, musteri_id: int, bekleyen_id: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("BEKLEYEN_ONAYLA", {"musteri_id": musteri_id, "bekleyen_id": bekleyen_id})

    def bekleyen_iptal(self, musteri_id: int, bekleyen_id: int) -> None:
        self.sim.ziyaretci_olayi("BEKLEYEN_IPTAL", {"musteri_id": musteri_id, "bekleyen_id": bekleyen_id})

    # Fiyatlar kuruş cinsinden gelir.
    def fiyat_alarmi(self, musteri_id: int, sembol: str, hedef_kurus: int, fiyat_kurus: int, yon: str) -> None:
        self.sim.ziyaretci_olayi("FIYAT_ALARMI", {"musteri_id": musteri_id, "sembol": sembol, "hedef_kurus": hedef_kurus,
                                                  "fiyat_kurus": fiyat_kurus, "yon": yon})

    # aylik_limit_kurus boşsa izin kaldırılır.
    def otomatik_izin(self, musteri_id: int, aylik_limit_kurus: int | None) -> None:
        self.sim.ziyaretci_olayi("OTOMATIK_IZIN", {"musteri_id": musteri_id, "aylik_limit_kurus": aylik_limit_kurus})

    # Aynı cihazdan kısa süre önce giriş yapıldıysa olay hiç yazılmaz; günlük şişmez.
    def oturum(self, musteri_id: int, cihaz: str) -> None:
        with self.sim.kilit:
            son = self.db.execute("SELECT zaman FROM oturumlar WHERE musteri_id = ? AND cihaz = ? ORDER BY id DESC LIMIT 1",
                                  (musteri_id, cihaz)).fetchone()
            if son is not None and max(int(self.sim.saat()), self.sim.imlec) - son[0] < OTURUM_ARALIGI_SN:
                return
            self.sim.ziyaretci_olayi("OTURUM", {"musteri_id": musteri_id, "cihaz": cihaz})

    # miktar, birimin yüzde biri cinsindendir (ör. 150 = 1,50 dolar).
    def doviz_al(self, musteri_id: int, birim: str, miktar: int) -> dict:
        return self.sim.ziyaretci_olayi("DOVIZ_AL", {"musteri_id": musteri_id, "birim": birim, "miktar": miktar})

    def doviz_sat(self, musteri_id: int, birim: str, miktar: int) -> dict:
        return self.sim.ziyaretci_olayi("DOVIZ_SAT", {"musteri_id": musteri_id, "birim": birim, "miktar": miktar})

    def kart_harcamasi(self, musteri_id: int, kart_id: int, is_yeri_id: int, tutar_kurus: int, taksit: int = 1) -> IslemSonucu:
        veri = {"musteri_id": musteri_id, "kart_id": kart_id, "is_yeri_id": is_yeri_id, "tutar_kurus": tutar_kurus}
        # Taksit sayısı yalnızca taksitli harcamada yazılır; eski olaylar değişmeden yeniden oynatılır.
        if taksit > 1:
            veri["taksit"] = taksit
        return self.sim.ziyaretci_olayi("KART_HARCAMA", veri)

    def kredi_karti_odemesi(self, musteri_id: int, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("KREDI_KARTI_ODEME", {"musteri_id": musteri_id, "tutar_kurus": tutar_kurus})

    def kart_durumu(self, musteri_id: int, kart_id: int, durum: str) -> None:
        self.sim.ziyaretci_olayi("KART_DURUMU", {"musteri_id": musteri_id, "kart_id": kart_id, "durum": durum})

    # Verilmeyen ayar (None) değişmez.
    def kart_ayari(self, musteri_id: int, kart_id: int, internet_izni: bool | None, gunluk_limit_kurus: int | None) -> None:
        self.sim.ziyaretci_olayi("KART_AYARI", {"musteri_id": musteri_id, "kart_id": kart_id, "internet_izni": internet_izni,
                                                "gunluk_limit_kurus": gunluk_limit_kurus})

    # Müşterinin vadesiz hesabına takma ad tanımlar, değiştirir veya None ile kaldırır.
    def takma_ad(self, musteri_id: int, ad: str | None) -> None:
        temiz = ad.strip().lower() if isinstance(ad, str) else ad
        self.sim.ziyaretci_olayi("TAKMA_AD", {"musteri_id": musteri_id, "ad": temiz})

    def bildirimler_okundu(self, musteri_id: int) -> None:
        self.sim.ziyaretci_olayi("BILDIRIMLER_OKUNDU", {"musteri_id": musteri_id})

    def yatirim_gonder(self, musteri_id: int, kimlik: str, tutar_kurus: int, otomatik: bool = False,
                       havuz: bool = False) -> AktarimSonucu:
        """Parayı vadesiz hesaptan düşer; platform onaylayana kadar aktarım bekler."""
        veri = {"musteri_id": musteri_id, "kimlik": kimlik, "tutar_kurus": tutar_kurus}
        # Platformun düzenli yatırım için istediği aktarım otomatik izne ve aylık sınırına bağlıdır.
        # Alan yalnızca otomatik aktarımda yazılır; eski olaylar değişmeden yeniden oynatılır.
        if otomatik:
            veri["otomatik"] = True
        # Tampon fazlası vadesiz hesaptan değil Gelir Havuzu'ndan gider. Alan yalnızca bu aktarımda yazılır.
        if havuz:
            veri["havuz"] = True
        return self.sim.ziyaretci_olayi("YATIRIM_GONDER", veri)

    def yatirim_cek(self, musteri_id: int, kimlik: str, tutar_kurus: int) -> AktarimSonucu:
        """Çekim kaydı açar. Para, platform nakdi düştüğünü bildirince (yatirim_tamamla) hesaba yazılır."""
        return self.sim.ziyaretci_olayi("YATIRIM_CEK", {"musteri_id": musteri_id, "kimlik": kimlik, "tutar_kurus": tutar_kurus})

    def yatirim_tamamla(self, musteri_id: int, kimlik: str) -> AktarimSonucu:
        return self.sim.ziyaretci_olayi("YATIRIM_TAMAMLA", {"musteri_id": musteri_id, "kimlik": kimlik})

    def yatirim_vazgec(self, musteri_id: int, kimlik: str) -> AktarimSonucu:
        """Platformun işlemediği aktarımı kapatır: gönderim iade edilir, çekim iptal edilir."""
        return self.sim.ziyaretci_olayi("YATIRIM_VAZGEC", {"musteri_id": musteri_id, "kimlik": kimlik})

    # Kumbaranın para üstü ayarı ve hedefi. Kumbara yoksa açılır. hedef_kurus None ise hedef kaldırılır.
    def kumbara_ayari(self, musteri_id: int, para_ustu: bool, hedef_kurus: int | None) -> None:
        self.sim.ziyaretci_olayi("KUMBARA_AYARI", {"musteri_id": musteri_id, "para_ustu": bool(para_ustu),
                                                   "hedef_kurus": hedef_kurus})

    # yon YATIR ise vadesizden kumbaraya, CEK ise kumbaradan vadesize aktarır.
    def kumbara_aktar(self, musteri_id: int, yon: str, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("KUMBARA_AKTAR", {"musteri_id": musteri_id, "yon": yon, "tutar_kurus": tutar_kurus})

    # Bir veya birden çok kişiden para ister. kendisi_dahil ise toplam, isteyen de sayılarak eşit bölünür.
    def para_iste(self, musteri_id: int, hesap_nolar: list[str], toplam_kurus: int, aciklama: str,
                  kendisi_dahil: bool) -> list[int]:
        return self.sim.ziyaretci_olayi("PARA_ISTE", {
            "musteri_id": musteri_id, "hesap_nolar": [h.strip().upper() for h in hesap_nolar], "toplam_kurus": toplam_kurus,
            "aciklama": aciklama, "kendisi_dahil": bool(kendisi_dahil)})

    # Ziyaretçiden istenen parayı öder (ode=True) ya da isteği reddeder.
    def istek_yanitla(self, musteri_id: int, istek_id: int, ode: bool) -> IslemSonucu | None:
        return self.sim.ziyaretci_olayi("ISTEK_YANITLA", {"musteri_id": musteri_id, "istek_id": istek_id, "ode": bool(ode)})

    def istek_iptal(self, musteri_id: int, istek_id: int) -> None:
        self.sim.ziyaretci_olayi("ISTEK_IPTAL", {"musteri_id": musteri_id, "istek_id": istek_id})

    # HAVALE talimatı alici_hesap_no ve tutar ister; FATURA talimatı yalnız fatura kurumunu ister.
    def talimat_ekle(self, musteri_id: int, tur: str, gun: int, alici_hesap_no: str | None = None,
                     tutar_kurus: int | None = None, aciklama: str | None = None, is_yeri_id: int | None = None) -> int:
        return self.sim.ziyaretci_olayi("TALIMAT_EKLE", {
            "musteri_id": musteri_id, "tur": tur, "gun": gun,
            "alici_hesap_no": alici_hesap_no.strip().upper() if alici_hesap_no else None,
            "tutar_kurus": tutar_kurus, "aciklama": aciklama, "is_yeri_id": is_yeri_id})

    def talimat_sil(self, musteri_id: int, talimat_id: int) -> None:
        self.sim.ziyaretci_olayi("TALIMAT_SIL", {"musteri_id": musteri_id, "talimat_id": talimat_id})

    # Kredi başvurusu; karar ve onaylandıysa açılan kredinin bilgisi döner.
    def kredi_basvur(self, musteri_id: int, tutar_kurus: int, vade_ay: int) -> dict:
        return self.sim.ziyaretci_olayi("KREDI_BASVUR", {"musteri_id": musteri_id, "tutar_kurus": tutar_kurus, "vade_ay": vade_ay})

    def kredi_kapat(self, musteri_id: int, kredi_id: int) -> dict:
        return self.sim.ziyaretci_olayi("KREDI_KAPAT", {"musteri_id": musteri_id, "kredi_id": kredi_id})

    # Kredi kartı limit talebi; sonuç hemen döner.
    def kart_limit_talebi(self, musteri_id: int, yeni_limit_kurus: int) -> dict:
        return self.sim.ziyaretci_olayi("KART_LIMIT_TALEBI", {"musteri_id": musteri_id, "yeni_limit_kurus": yeni_limit_kurus})

    def _kart_limit_talebi(self, zaman: int, veri: dict) -> dict:
        return kart_limiti.talep_et(self.db, zaman, veri["musteri_id"], veri["yeni_limit_kurus"])

    # ---------- serbest çalışan programı ----------
    # Programa katılır ya da ayarı değiştirir. İlk katılımda Gelir Havuzu ve Vergi ve Prim Kumbarası açılır;
    # yeniden katılımda eski hesaplar kullanılır.
    def serbest_ayar(self, musteri_id: int, tur: str, vergi_orani_onbinde: int, maas_kurus: int, maas_gunu: int,
                     beklenen_gelir_kurus: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_AYAR", {
            "musteri_id": musteri_id, "tur": tur, "vergi_orani_onbinde": vergi_orani_onbinde, "maas_kurus": maas_kurus,
            "maas_gunu": maas_gunu, "beklenen_gelir_kurus": beklenen_gelir_kurus})

    # Müşterinin bir iş gelirini kendisinin kaydetmesi (ör. bir müşterisinden ödeme alması).
    def serbest_tahsilat(self, musteri_id: int, kaynak_adi: str, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("SERBEST_TAHSILAT", {"musteri_id": musteri_id, "kaynak_adi": kaynak_adi.strip(),
                                                             "tutar_kurus": tutar_kurus})

    # yon HAVUZA ise vadesizden havuza, HAVUZDAN ise havuzdan vadesize, VERGIDEN ise vergi kumbarasından
    # vadesize aktarır.
    def serbest_aktar(self, musteri_id: int, yon: str, tutar_kurus: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("SERBEST_AKTAR", {"musteri_id": musteri_id, "yon": yon, "tutar_kurus": tutar_kurus})

    # Programdan ayrılır; havuz ve kumbaradaki para vadesiz hesaba aktarılır.
    def serbest_ayril(self, musteri_id: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_AYRIL", {"musteri_id": musteri_id})

    # Kesilen faturayı kaydeder; vade_gun gün sonra saat 10.00'da ödenmesi beklenir.
    # Tutar TL ya da döviz (USD/EUR) olabilir.
    def serbest_fatura_ekle(self, musteri_id: int, karsi_taraf: str, tutar_kurus: int | None, vade_gun: int,
                            birim: str = "TRY", doviz_tutar_sent: int | None = None) -> int:
        return self.sim.ziyaretci_olayi("SERBEST_FATURA_EKLE", {
            "musteri_id": musteri_id, "karsi_taraf": karsi_taraf.strip(), "tutar_kurus": tutar_kurus,
            "vade_gun": vade_gun, "birim": birim, "doviz_tutar_sent": doviz_tutar_sent})

    # Avans alınmamış açık faturayı iptal eder.
    def serbest_fatura_iptal(self, musteri_id: int, fatura_id: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_FATURA_IPTAL", {"musteri_id": musteri_id, "fatura_id": fatura_id})

    # Faturaya karşılık avans alır; avansın tutarı ve komisyonu döner.
    def serbest_avans(self, musteri_id: int, fatura_id: int) -> dict:
        return self.sim.ziyaretci_olayi("SERBEST_AVANS", {"musteri_id": musteri_id, "fatura_id": fatura_id})

    # TL veya döviz (USD/EUR) fatura kaydı; eski olaylarda birim varsayılanı TRY'dir.
    def _serbest_fatura_ekle(self, zaman: int, veri: dict) -> int:
        import doviz_fatura
        m, ad, vade_gun = veri["musteri_id"], veri["karsi_taraf"], veri["vade_gun"]
        birim = veri.get("birim", "TRY")
        self._serbest_katilim(m)
        if not 1 <= len(ad) <= 60:
            raise GecersizIstek("Fatura kesilen kişi veya kurumun adı 1 ile 60 karakter arasında olmalı")
        if birim == "TRY":
            tutar = veri.get("tutar_kurus")
            if isinstance(tutar, bool) or not isinstance(tutar, int):
                raise GecersizIstek("TL fatura için tutar gerekli")
            doviz_sent = None
        elif birim in doviz_fatura.BIRIMLER:
            doviz_sent = veri.get("doviz_tutar_sent")
            if isinstance(doviz_sent, bool) or not isinstance(doviz_sent, int):
                raise GecersizIstek("Döviz fatura için döviz tutarı gerekli")
            tutar = doviz_fatura.tl_karsiligi(birim, doviz_sent, zaman)
        else:
            raise GecersizIstek("Geçersiz para birimi")
        if not serbest.FATURA_ARALIGI_KURUS[0] <= tutar <= serbest.FATURA_ARALIGI_KURUS[1]:
            raise GecersizIstek(f"Fatura tutarı {kurus_bicimle(serbest.FATURA_ARALIGI_KURUS[0])} ile "
                                f"{kurus_bicimle(serbest.FATURA_ARALIGI_KURUS[1])} arasında olmalı")
        if not isinstance(vade_gun, int) or not serbest.FATURA_VADE_ARALIGI_GUN[0] <= vade_gun <= serbest.FATURA_VADE_ARALIGI_GUN[1]:
            raise GecersizIstek(f"Vade {serbest.FATURA_VADE_ARALIGI_GUN[0]} ile {serbest.FATURA_VADE_ARALIGI_GUN[1]} gün arasında olmalı")
        acik = self.db.execute("SELECT COUNT(*) FROM serbest_faturalar WHERE musteri_id = ? AND durum = 'BEKLIYOR'",
                               (m,)).fetchone()[0]
        if acik >= serbest.EN_FAZLA_ACIK_FATURA:
            raise GecersizIstek(f"En fazla {serbest.EN_FAZLA_ACIK_FATURA} açık faturanız olabilir")
        vade = gun_baslangici(zaman + vade_gun * GUN) + serbest.FATURA_SAATI * 3600
        with self.db:
            fatura_id = self.db.execute(
                "INSERT INTO serbest_faturalar (musteri_id, karsi_taraf, tutar_kurus, olusturma, vade, durum)"
                " VALUES (?, ?, ?, ?, ?, 'BEKLIYOR')", (m, ad, tutar, zaman, vade)).lastrowid
            if doviz_sent is not None:
                doviz_fatura.kes(self.db, zaman, fatura_id, birim, doviz_sent)
            return fatura_id

    def _serbest_fatura(self, musteri_id: int, fatura_id: int):
        f = self.db.execute("SELECT * FROM serbest_faturalar WHERE id = ? AND musteri_id = ?", (fatura_id, musteri_id)).fetchone()
        if f is None:
            raise GecersizIstek("Fatura bulunamadı")
        return f

    def _serbest_fatura_iptal(self, zaman: int, veri: dict) -> None:
        f = self._serbest_fatura(veri["musteri_id"], veri["fatura_id"])
        if f["durum"] != "BEKLIYOR":
            raise GecersizIstek("Fatura artık açık değil")
        if f["avans_kurus"] > 0:
            raise GecersizIstek("Avans alınmış fatura iptal edilemez")
        with self.db:
            self.db.execute("UPDATE serbest_faturalar SET durum = 'IPTAL', odeme_zamani = ? WHERE id = ?", (zaman, f["id"]))

    # Gece kilidi ayarı.
    def gece_kilidi(self, musteri_id: int, aktif: bool, baslangic_saat: int, bitis_saat: int, esik_kurus: int) -> None:
        self.sim.ziyaretci_olayi("GECE_KILIDI", {"musteri_id": musteri_id, "aktif": aktif, "baslangic_saat": baslangic_saat,
                                                 "bitis_saat": bitis_saat, "esik_kurus": esik_kurus})

    def _gece_kilidi(self, zaman: int, veri: dict) -> None:
        import gece_kilidi
        gece_kilidi.denetle(veri)
        with self.db:
            self.db.execute("INSERT INTO gece_kilitleri (musteri_id, aktif, baslangic_saat, bitis_saat, esik_kurus, guncelleme)"
                            " VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(musteri_id) DO UPDATE SET aktif = excluded.aktif,"
                            " baslangic_saat = excluded.baslangic_saat, bitis_saat = excluded.bitis_saat,"
                            " esik_kurus = excluded.esik_kurus, guncelleme = excluded.guncelleme",
                            (veri["musteri_id"], int(veri["aktif"]), veri["baslangic_saat"], veri["bitis_saat"],
                             veri["esik_kurus"], zaman))

    # Gidere etiket verme ya da kaldırma; kural True ise aynı alıcının bütün giderleri etiketlenir.
    def etiket(self, musteri_id: int, islem_id: int, etiket: str | None, kural: bool) -> None:
        self.sim.ziyaretci_olayi("ETIKET", {"musteri_id": musteri_id, "islem_id": islem_id, "etiket": etiket, "kural": kural})

    def _etiket(self, zaman: int, veri: dict) -> None:
        import etiket
        with self.db:
            etiket.uygula(self.db, veri["musteri_id"], veri["islem_id"], veri.get("etiket"), bool(veri.get("kural")))

    # Ortak hesap işlemleri tek olay türüyle günlüğe yazılır; "is" alanı işlemi seçer. Davet kodu olay
    # yazılmadan önce üretilir ki yeniden oynatmada aynı kod çıksın.
    def ortak_hesap(self, musteri_id: int, is_: str, **alanlar):
        veri = {"musteri_id": musteri_id, "is": is_, **alanlar}
        if is_ == "AC":
            veri["davet_kodu"] = f"ORT-{secrets.token_hex(3).upper()}"
        return self.sim.ziyaretci_olayi("ORTAK_HESAP", veri)

    def _ortak_hesap(self, zaman: int, veri: dict):
        import ortak_hesap as o
        m, h, motor = veri["musteri_id"], veri.get("hesap_id"), self.sim.motor
        islemler = {
            "AC": lambda: o.ac(self.db, zaman, m, veri.get("ad"), veri.get("davet_kodu")),
            "KATIL": lambda: o.katil(self.db, zaman, m, veri.get("davet_kodu")),
            "KOY": lambda: o.para_koy(motor, self.db, zaman, m, h, veri["tutar_kurus"]),
            "CEK": lambda: o.cek(motor, self.db, zaman, m, h, veri["tutar_kurus"]),
            "HAVALE": lambda: o.havale(motor, self.db, zaman, m, h, veri.get("alici_hesap_no"), veri["tutar_kurus"], veri.get("aciklama")),
            "LIMIT": lambda: o.limit_ver(self.db, m, h, veri["uye_id"], veri.get("aylik_limit_kurus")),
            "CIKAR": lambda: o.uye_cikar(self.db, m, h, veri["uye_id"]),
            "AYRIL": lambda: o.ayril(self.db, m, h),
            "KAPAT": lambda: o.kapat(motor, self.db, zaman, m, h),
        }
        if veri.get("is") not in islemler:
            raise GecersizIstek("Geçersiz ortak hesap işlemi")
        return islemler[veri["is"]]()
    # Harcama itirazı açma ve incelemedeki itirazı geri çekme.
    def itiraz_ac(self, musteri_id: int, islem_id: int, neden: str, aciklama: str | None = None,
                  dogru_tutar_kurus: int | None = None, karti_kapat: bool = False) -> int:
        return self.sim.ziyaretci_olayi("ITIRAZ", {
            "musteri_id": musteri_id, "islem_id": islem_id, "neden": neden, "aciklama": aciklama,
            "dogru_tutar_kurus": dogru_tutar_kurus, "karti_kapat": bool(karti_kapat),
        })

    def _itiraz(self, zaman: int, veri: dict) -> int:
        import itiraz
        return itiraz.ac(self.db, zaman, veri["musteri_id"], veri["islem_id"], veri["neden"],
                         veri.get("aciklama"), veri.get("dogru_tutar_kurus"), bool(veri.get("karti_kapat", False)))

    def itiraz_iptal(self, musteri_id: int, itiraz_id: int) -> None:
        self.sim.ziyaretci_olayi("ITIRAZ_IPTAL", {"musteri_id": musteri_id, "itiraz_id": itiraz_id})

    def _itiraz_iptal(self, zaman: int, veri: dict) -> None:
        import itiraz
        itiraz.iptal(self.db, zaman, veri["musteri_id"], veri["itiraz_id"])

    # Bir alıcının etiket kuralını kaldırır; daha önce elle verilen etiketler kalır.
    def etiket_kurali_sil(self, musteri_id: int, alan_hesap_id: int) -> None:
        self.sim.ziyaretci_olayi("ETIKET_KURALI_SIL", {"musteri_id": musteri_id, "alan_hesap_id": alan_hesap_id})

    def _etiket_kurali_sil(self, zaman: int, veri: dict) -> None:
        import etiket
        with self.db:
            etiket.kural_sil(self.db, veri["musteri_id"], veri["alan_hesap_id"])

    # KMH'yi açma, limitini değiştirme ya da 0 ile kapatma.
    def kmh_limit(self, musteri_id: int, limit_kurus: int) -> None:
        self.sim.ziyaretci_olayi("KMH_LIMIT", {"musteri_id": musteri_id, "limit_kurus": limit_kurus})

    def _kmh_limit(self, zaman: int, veri: dict) -> None:
        import kmh
        kmh.limit_ayarla(self.sim.motor, self.db, zaman, veri["musteri_id"], veri["limit_kurus"])

    # Tampon fazlasını yatırıma aktarma ayarı.
    def serbest_yatirim_ayar(self, musteri_id: int, aktif: bool, oran_onbinde: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_YATIRIM_AYAR", {"musteri_id": musteri_id, "aktif": aktif, "oran_onbinde": oran_onbinde})

    def _serbest_yatirim_ayar(self, zaman: int, veri: dict) -> None:
        self._serbest_katilim(veri["musteri_id"])
        serbest.yatirim_ayari_denetimi(veri)
        with self.db:
            self.db.execute("INSERT INTO serbest_yatirim_ayarlari (musteri_id, aktif, oran_onbinde, guncelleme) VALUES (?, ?, ?, ?)"
                            " ON CONFLICT(musteri_id) DO UPDATE SET aktif = excluded.aktif, oran_onbinde = excluded.oran_onbinde,"
                            " guncelleme = excluded.guncelleme",
                            (veri["musteri_id"], int(veri["aktif"]), veri["oran_onbinde"], zaman))

    # İzin fonu ayarı, izin planlama ve iptal işlemleri.
    def serbest_izin_ayar(self, musteri_id: int, aktif: bool, hedef_hafta: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_IZIN_AYAR", {
            "musteri_id": musteri_id, "aktif": aktif, "hedef_hafta": hedef_hafta})

    def _serbest_izin_ayar(self, zaman: int, veri: dict) -> None:
        import izin_fonu
        izin_fonu.ayar_ver(self.db, zaman, veri["musteri_id"], veri)

    def serbest_izin_planla(self, musteri_id: int, baslangic_gun: str, hafta: int) -> dict:
        return self.sim.ziyaretci_olayi("SERBEST_IZIN_PLANLA", {
            "musteri_id": musteri_id, "baslangic_gun": baslangic_gun, "hafta": hafta})

    def _serbest_izin_planla(self, zaman: int, veri: dict) -> dict:
        import izin_fonu
        return izin_fonu.izin_planla(self.db, zaman, veri["musteri_id"], veri)

    def serbest_izin_iptal(self, musteri_id: int, izin_id: int) -> None:
        self.sim.ziyaretci_olayi("SERBEST_IZIN_IPTAL", {"musteri_id": musteri_id, "izin_id": izin_id})

    def _serbest_izin_iptal(self, zaman: int, veri: dict) -> None:
        import izin_fonu
        izin_fonu.izin_iptal(self.db, zaman, veri["musteri_id"], veri["izin_id"])

    def _serbest_avans(self, zaman: int, veri: dict) -> dict:
        self._serbest_katilim(veri["musteri_id"])
        return serbest.avans_ver(self.sim.motor, self.db, zaman, veri["musteri_id"], veri["fatura_id"])

    def _serbest_ayar(self, zaman: int, veri: dict) -> None:
        serbest.ayar_denetimi(veri)
        m = veri["musteri_id"]
        degerler = (veri["tur"], veri["vergi_orani_onbinde"], veri["maas_kurus"], veri["maas_gunu"],
                    veri["beklenen_gelir_kurus"])
        eski = self.db.execute("SELECT aktif FROM serbest_calisanlar WHERE musteri_id = ?", (m,)).fetchone()
        with self.db:
            if eski is None:
                havuz = hesap_ac(self.db, "BIRIKIM", "Gelir Havuzu", "MUSTERI", zaman, m, 0)
                vergi = hesap_ac(self.db, "BIRIKIM", "Vergi ve Prim Kumbarası", "MUSTERI", zaman, m, 0)
                self.db.execute("INSERT INTO serbest_calisanlar (musteri_id, havuz_hesap_id, vergi_hesap_id, tur,"
                                " vergi_orani_onbinde, maas_kurus, maas_gunu, beklenen_gelir_kurus, aktif, katilma, guncelleme)"
                                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)", (m, havuz, vergi, *degerler, zaman, zaman))
            else:
                # Ayrılıp yeniden katılan müşterinin katılma anı yenilenir; önerilen maaş yeni dönemden hesaplanır.
                self.db.execute("UPDATE serbest_calisanlar SET tur = ?, vergi_orani_onbinde = ?, maas_kurus = ?,"
                                " maas_gunu = ?, beklenen_gelir_kurus = ?, aktif = 1, guncelleme = ?,"
                                " katilma = CASE WHEN aktif = 1 THEN katilma ELSE ? END WHERE musteri_id = ?",
                                (*degerler, zaman, zaman, m))
            if eski is None or not eski["aktif"]:
                mesaj = (f"Serbest çalışan programına katıldınız. Gelirleriniz Gelir Havuzu'nda toplanacak, her ayın "
                         f"{veri['maas_gunu']}. günü {kurus_bicimle(veri['maas_kurus'])} maaş olarak hesabınıza aktarılacak.")
            else:
                mesaj = "Serbest çalışan ayarlarınız güncellendi; yeni ayarlar yarından itibaren geçerli."
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (m, zaman, mesaj))

    def _serbest_katilim(self, musteri_id: int):
        s = serbest.katilim(self.db, musteri_id)
        if s is None or not s["aktif"]:
            raise GecersizIstek("Serbest çalışan programına katılmadınız")
        return s

    def _serbest_tahsilat(self, zaman: int, veri: dict) -> IslemSonucu:
        m, ad, tutar = veri["musteri_id"], veri["kaynak_adi"], veri["tutar_kurus"]
        self._serbest_katilim(m)
        if not 1 <= len(ad) <= 60:
            raise GecersizIstek("Ödemenin kaynağı 1 ile 60 karakter arasında olmalı")
        if not serbest.TAHSILAT_ARALIGI_KURUS[0] <= tutar <= serbest.TAHSILAT_ARALIGI_KURUS[1]:
            raise GecersizIstek(f"Tutar {kurus_bicimle(serbest.TAHSILAT_ARALIGI_KURUS[0])} ile "
                                f"{kurus_bicimle(serbest.TAHSILAT_ARALIGI_KURUS[1])} arasında olmalı")
        gun_basi = int(istanbul_saati(zaman).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
        bugun = self.db.execute("SELECT COUNT(*) FROM serbest_tahsilatlar WHERE musteri_id = ? AND elle = 1 AND zaman >= ?",
                                (m, gun_basi)).fetchone()[0]
        if bugun >= serbest.GUNLUK_EN_FAZLA_TAHSILAT:
            raise GecersizIstek(f"Bir günde en fazla {serbest.GUNLUK_EN_FAZLA_TAHSILAT} ödeme kaydedebilirsiniz")
        return serbest.tahsil_et(self.sim.motor, self.db, zaman, m, ad, tutar, "ZIYARETCI")

    def _serbest_aktar(self, zaman: int, veri: dict) -> IslemSonucu:
        m, yon, tutar = veri["musteri_id"], veri["yon"], veri["tutar_kurus"]
        s = self._serbest_katilim(m)
        vadesiz = self._vadesiz(m)
        yonler = {"HAVUZA": (vadesiz, s["havuz_hesap_id"], "Gelir Havuzu'na aktarım"),
                  "HAVUZDAN": (s["havuz_hesap_id"], vadesiz, "Gelir Havuzu'ndan çekim"),
                  "VERGIDEN": (s["vergi_hesap_id"], vadesiz, "Vergi ve Prim Kumbarası'ndan çekim")}
        if yon not in yonler:
            raise GecersizIstek("Geçersiz aktarım yönü")
        gonderen, alan, aciklama = yonler[yon]
        return self.sim.motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", gonderen, alan, tutar, aciklama, musteri_id=m))

    def _serbest_ayril(self, zaman: int, veri: dict) -> None:
        m = veri["musteri_id"]
        s = self._serbest_katilim(m)
        # Açık avans varken ayrılınamaz; avanssız açık faturalar iptal edilir.
        if serbest._acik_avanslar(self.db, m)[0]:
            raise GecersizIstek("Açık fatura avansınız var; fatura ödenip avans kapanınca programdan ayrılabilirsiniz")
        with self.db:
            self.db.execute("UPDATE serbest_faturalar SET durum = 'IPTAL', odeme_zamani = ? WHERE musteri_id = ?"
                            " AND durum = 'BEKLIYOR'", (zaman, m))
        vadesiz = self._vadesiz(m)
        for hesap_id, bakiye, aciklama in ((s["havuz_hesap_id"], s["havuz_kurus"], "Gelir Havuzu kapanış aktarımı"),
                                           (s["vergi_hesap_id"], s["vergi_kurus"], "Vergi ve Prim Kumbarası kapanış aktarımı")):
            if bakiye > 0:
                self.sim.motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", hesap_id, vadesiz, bakiye, aciklama,
                                                musteri_id=m))
        # Programdan ayrılırken izin fonu bakiyesi vadesize döner ve planlı izinler iptal edilir.
        import izin_fonu
        izin_fonu.kapanis(self.sim.motor, self.db, zaman, m, vadesiz)
        with self.db:
            self.db.execute("UPDATE serbest_calisanlar SET aktif = 0, guncelleme = ? WHERE musteri_id = ?", (zaman, m))
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                            (m, zaman, "Serbest çalışan programından ayrıldınız; havuzdaki para vadesiz hesabınıza aktarıldı."))

    def _kredi_basvur(self, zaman: int, veri: dict) -> dict:
        return kredi.basvur(self.sim.motor, self.db, zaman, veri["musteri_id"], veri["tutar_kurus"], veri["vade_ay"])

    def _kredi_kapat(self, zaman: int, veri: dict) -> dict:
        return kredi.erken_kapat(self.sim.motor, self.db, zaman, veri["musteri_id"], veri["kredi_id"])

    # Vadesizden vadeli hesap açar; açılan hesabın kimliği ve işlem sonucu döner.
    def vadeli_ac(self, musteri_id: int, tutar_kurus: int, vade_gun: int) -> tuple[int, IslemSonucu]:
        return self.sim.ziyaretci_olayi("VADELI_AC", {"musteri_id": musteri_id, "tutar_kurus": tutar_kurus,
                                                      "vade_gun": vade_gun})

    def vadeli_boz(self, musteri_id: int, hesap_id: int) -> IslemSonucu:
        return self.sim.ziyaretci_olayi("VADELI_BOZ", {"musteri_id": musteri_id, "hesap_id": hesap_id})

    # Kredi kartı hesabına bağlı yeni sanal kart açar; kartın kimliği döner.
    def sanal_kart_ac(self, musteri_id: int) -> int:
        return self.sim.ziyaretci_olayi("SANAL_KART_AC", {"musteri_id": musteri_id})

    def sanal_kart_sil(self, musteri_id: int, kart_id: int) -> None:
        self.sim.ziyaretci_olayi("SANAL_KART_SIL", {"musteri_id": musteri_id, "kart_id": kart_id})

    # limit_kurus None ise kategorinin bütçesi kaldırılır.
    def butce_ayari(self, musteri_id: int, kategori: str, limit_kurus: int | None) -> None:
        self.sim.ziyaretci_olayi("BUTCE_AYARI", {"musteri_id": musteri_id, "kategori": kategori, "limit_kurus": limit_kurus})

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

    # Düzenli geliri ve kredi kartı olan, henüz kimseye devredilmemiş bir sanal müşteri tohumla seçilip
    # ziyaretçiye verilir. Geçmişi olduğu gibi kalır; simülasyon onu yaşatmayı sürdürür.
    def _musteri_devral(self, zaman: int, veri: dict) -> int:
        db = self.db
        sayi = db.execute("SELECT COUNT(*) FROM musteriler WHERE ziyaretci_anahtar_ozeti IS NOT NULL").fetchone()[0]
        if sayi >= EN_FAZLA_ZIYARETCI:
            raise GecersizIstek("Yeni müşteri kabul edilemiyor, ziyaretçi sınırına ulaşıldı")
        if db.execute("SELECT COUNT(*) FROM devralinan_musteriler").fetchone()[0] >= EN_FAZLA_DEVRALINAN:
            raise GecersizIstek("Hazır geçmişli müşteri kalmadı; boş bir müşteri açabilirsiniz")
        # Seçilen müşteri olay verisine yazılır; günlük yeniden oynatılırken aday kuralları değişmiş olsa da aynı müşteri alınır.
        musteri_id = veri.get("musteri_id")
        if musteri_id is None:
            yerel = istanbul_saati(zaman)
            ay = f"{yerel.year:04d}-{yerel.month:02d}"
            yer = ", ".join("?" * len(DEVRALINABILIR_PROFILLER))
            gecerli_kart = ("SELECT 1 FROM kartlar k WHERE k.musteri_id = m.id AND k.tur = ? AND k.durum = 'AKTIF'"
                            " AND k.son_kullanma >= ?")
            adaylar = [s[0] for s in db.execute(
                "SELECT m.id FROM musteriler m WHERE m.ziyaretci_anahtar_ozeti IS NULL AND m.olusturma < ?"
                f" AND m.profil IN ({yer})"
                " AND EXISTS (SELECT 1 FROM hesaplar h WHERE h.musteri_id = m.id AND h.tur = 'VADESIZ')"
                " AND EXISTS (SELECT 1 FROM hesaplar h WHERE h.musteri_id = m.id AND h.tur = 'KREDI_KARTI')"
                f" AND EXISTS ({gecerli_kart}) AND EXISTS ({gecerli_kart})"
                " ORDER BY m.id", (zaman, *DEVRALINABILIR_PROFILLER, "BANKA", ay, "KREDI", ay))]
            if not adaylar:
                raise GecersizIstek("Hazır geçmişli müşteri kalmadı; boş bir müşteri açabilirsiniz")
            musteri_id = _rng("devral", veri["tohum"]).choice(adaylar)
            veri["musteri_id"] = musteri_id
        with db:
            # Müşteri bu arada başkasına verilmişse devir yapılmaz.
            if db.execute("UPDATE musteriler SET ziyaretci_anahtar_ozeti = ? WHERE id = ? AND ziyaretci_anahtar_ozeti IS NULL",
                          (veri["ozet"], musteri_id)).rowcount != 1:
                raise GecersizIstek("Seçilen müşteri devredilemedi, tekrar deneyin")
            db.execute("INSERT INTO devralinan_musteriler (musteri_id, zaman) VALUES (?, ?)", (musteri_id, zaman))
            # Geçmişte birikmiş bildirimler okunmuş sayılır; ziyaretçi yalnız hoş geldin mesajını ve yenileri görür.
            db.execute("UPDATE bildirimler SET okundu = 1 WHERE musteri_id = ?", (musteri_id,))
            db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                       (musteri_id, zaman, "Banka Simülasyonu'na hoş geldiniz! Bu müşterinin geçmişindeki maaşlar, harcamalar "
                                           "ve ekstreler simülasyonda oluştu; günlük hayatı simülasyonda sürmeye devam eder. "
                                           "Hesaplar, kartlar ve kişiler kurgusaldır."))
        return musteri_id

    def _havale(self, zaman: int, veri: dict) -> IslemSonucu:
        if veri["aciklama"] not in HAVALE_ACIKLAMALARI:
            raise GecersizIstek("Açıklama listeden seçilmeli")
        alici = self.db.execute("SELECT id, tur FROM hesaplar WHERE numara = ?", (veri["alici_hesap_no"],)).fetchone()
        if alici is None or alici["tur"] != "VADESIZ":
            raise GecersizIstek("Alıcı hesap bulunamadı")
        istek = IslemIstegi(
            zaman, "HAVALE", "ZIYARETCI", veri["gonderen_hesap_id"], alici["id"], veri["tutar_kurus"], veri["aciklama"],
            musteri_id=veri["musteri_id"])
        # Reddedilmeyecek ama uyarıya takılacak havale hemen yapılmaz; müşterinin onayına bırakılır.
        if veri.get("onay_adimi"):
            sonuclar = self.sim.motor.on_degerlendir(istek)
            if sonuclar and all(s.seviye == "UYARI" for s in sonuclar):
                return self._onaya_birak(zaman, istek, sonuclar)
        return self.sim.motor.isle(istek)

    # Havaleyi bekleyen işlemlere yazar ve müşteriye bildirim gönderir.
    def _onaya_birak(self, zaman: int, istek: IslemIstegi, sonuclar) -> BekleyenSonuc:
        uyarilar = json.dumps([{"kural": s.kural, "mesaj": s.mesaj} for s in sonuclar], ensure_ascii=False)
        with self.db:
            bekleyen_id = self.db.execute(
                "INSERT INTO bekleyen_islemler (musteri_id, tur, gonderen_hesap_id, alan_hesap_id, tutar_kurus, aciklama,"
                " uyarilar, olusturma) VALUES (?, 'HAVALE', ?, ?, ?, ?, ?, ?)",
                (istek.musteri_id, istek.gonderen_hesap_id, istek.alan_hesap_id, istek.tutar_kurus, istek.aciklama,
                 uyarilar, zaman)).lastrowid
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (
                istek.musteri_id, zaman,
                f"{kurus_bicimle(istek.tutar_kurus)} tutarındaki havaleniz güvenlik kontrolüne takıldı ve onayınızı bekliyor. "
                f"{ONAY_SURESI_SN // 60} dakika içinde onaylamazsanız gönderilmez."))
        return BekleyenSonuc(bekleyen_id, sonuclar)

    def _bekleyen(self, veri: dict):
        b = self.db.execute("SELECT * FROM bekleyen_islemler WHERE id = ? AND musteri_id = ?",
                            (veri["bekleyen_id"], veri["musteri_id"])).fetchone()
        if b is None or b["durum"] != "BEKLIYOR":
            raise GecersizIstek("Onay bekleyen işlem bulunamadı")
        return b

    # Onaylanan havale o anki duruma göre yeniden kurallardan geçer; uyarı yine kayda geçer
    # ama bu kez işlem gerçekleşir. Bakiye o arada azaldıysa reddedilebilir.
    def _bekleyen_onayla(self, zaman: int, veri: dict) -> IslemSonucu:
        b = self._bekleyen(veri)
        if zaman > b["olusturma"] + ONAY_SURESI_SN:
            raise GecersizIstek("İşlemin onay süresi doldu")
        sonuc = self.sim.motor.isle(IslemIstegi(
            zaman, "HAVALE", "ZIYARETCI", b["gonderen_hesap_id"], b["alan_hesap_id"], b["tutar_kurus"], b["aciklama"],
            musteri_id=b["musteri_id"]))
        with self.db:
            self.db.execute("UPDATE bekleyen_islemler SET durum = 'ONAYLANDI', islem_id = ? WHERE id = ?",
                            (sonuc.islem_id, b["id"]))
        return sonuc

    # Süresi dolmuş işlem de iptal edilebilir; böylece listede açıkça iptal görünür.
    def _bekleyen_iptal(self, zaman: int, veri: dict) -> None:
        b = self._bekleyen(veri)
        with self.db:
            self.db.execute("UPDATE bekleyen_islemler SET durum = 'IPTAL' WHERE id = ?", (b["id"],))

    def _kart_harcamasi(self, zaman: int, veri: dict) -> IslemSonucu:
        kart = self.db.execute("SELECT hesap_id, tur FROM kartlar WHERE id = ? AND musteri_id = ?",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None:
            raise GecersizIstek("Kart bulunamadı")
        # Taksit yalnız kredi kartı ve sanal kartla, belirli bir tutarın üstündeki harcamada yapılır.
        taksit = veri.get("taksit", 1)
        if taksit != 1:
            if taksit not in ekstre.TAKSIT_SECENEKLERI:
                raise GecersizIstek("Geçersiz taksit sayısı")
            if kart["tur"] not in ("KREDI", "SANAL"):
                raise GecersizIstek("Taksit yalnız kredi kartıyla yapılabilir")
            if veri["tutar_kurus"] < ekstre.TAKSIT_EN_AZ_KURUS:
                raise GecersizIstek(f"Taksit için tutar en az {kurus_bicimle(ekstre.TAKSIT_EN_AZ_KURUS)} olmalı")
        yer = self.db.execute("SELECT hesap_id, ad FROM is_yerleri WHERE id = ? AND kategori <> 'FATURA'",
                              (veri["is_yeri_id"],)).fetchone()
        if yer is None:
            raise GecersizIstek("İş yeri bulunamadı")
        sonuc = self.sim.motor.isle(IslemIstegi(
            zaman, "KART_HARCAMA", "ZIYARETCI", kart["hesap_id"], yer["hesap_id"], veri["tutar_kurus"], yer["ad"],
            musteri_id=veri["musteri_id"], kart_id=veri["kart_id"], is_yeri_id=veri["is_yeri_id"]))
        # Taksitli harcama kaydedilir; her hesap kesiminde bir taksiti ekstreye girer.
        if sonuc.karar != "RET" and taksit > 1:
            with self.db:
                self.db.execute("INSERT INTO taksitler (islem_id, hesap_id, musteri_id, taksit_sayisi, tutar_kurus, zaman)"
                                " VALUES (?, ?, ?, ?, ?, ?)", (sonuc.islem_id, kart["hesap_id"], veri["musteri_id"], taksit,
                                                               veri["tutar_kurus"], zaman))
        # Harcama kategorinin aylık bütçesinde bir eşiği geçtiyse müşteriye haber verilir.
        if sonuc.karar != "RET":
            self._butce_denetimi(zaman, veri["musteri_id"], veri["is_yeri_id"], veri["tutar_kurus"])
        # Banka kartıyla yapılan harcamanın para üstü kumbaraya aktarılır. Bakiye yetmezse aktarım yapılmaz.
        if sonuc.karar != "RET":
            self._para_ustu(zaman, veri["musteri_id"], kart["hesap_id"], veri["tutar_kurus"])
        return sonuc

    def _kredi_karti_odemesi(self, zaman: int, veri: dict) -> IslemSonucu:
        m = veri["musteri_id"]
        vadesiz = self.db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (m,)).fetchone()
        kredi = self.db.execute("SELECT id, bakiye_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (m,)).fetchone()
        if vadesiz is None or kredi is None:
            raise GecersizIstek("Kredi kartı hesabı yok")
        if veri["tutar_kurus"] > -kredi["bakiye_kurus"]:
            raise GecersizIstek("Ödeme tutarı kart borcundan fazla olamaz")
        sonuc = self.sim.motor.isle(IslemIstegi(
            zaman, "KREDI_KARTI_ODEME", "ZIYARETCI", vadesiz["id"], kredi["id"], veri["tutar_kurus"],
            "Kredi kartı borç ödemesi", musteri_id=m))
        # Borç gelecek taksitlerin altına indiyse fazlası taksitlere önceden ödenmiş sayılır.
        if sonuc.karar != "RET":
            with self.db:
                ekstre.erken_odemeyi_isle(self.db, kredi["id"])
        return sonuc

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
        if veri.get("otomatik"):
            self._otomatik_sinir_denetimi(zaman, m, tutar)
        # Tampon fazlası bu ayki aktarılabilir tutar kadar, Gelir Havuzu'ndan gönderilir.
        kaynak_hesap, aciklama = self._vadesiz(m), "Yatırım hesabına aktarım"
        if veri.get("havuz"):
            if veri.get("otomatik"):
                raise GecersizIstek("Geçersiz aktarım")
            serbest.havuz_aktarim_denetimi(self.db, m, zaman, tutar)
            kaynak_hesap, aciklama = self._serbest_katilim(m)["havuz_hesap_id"], "Tampon fazlasının yatırım hesabına aktarımı"
        sonuc = self.sim.motor.isle(
            IslemIstegi(zaman, "YATIRIM_GONDER", "ZIYARETCI", kaynak_hesap, self._yatirim_hesabi(zaman), tutar,
                        aciklama, musteri_id=m),
            self.sim.motor.yatirim_limitleri(m, "GONDER", tutar, zaman))
        if sonuc.karar == "RET":
            return AktarimSonucu(sonuc.islem_id, sonuc.karar, sonuc.kural_sonuclari, None)
        with self.db:
            self.db.execute("INSERT INTO yatirim_aktarimlari (kimlik, musteri_id, yon, tutar_kurus, durum, islem_id, olusturma)"
                            " VALUES (?, ?, 'GONDER', ?, 'BEKLIYOR', ?, ?)", (veri["kimlik"], m, tutar, sonuc.islem_id, zaman))
            # Otomatik aktarım aylık sınıra sayılır.
            if veri.get("otomatik"):
                self.db.execute("INSERT INTO otomatik_aktarimlar (kimlik, musteri_id, tutar_kurus, zaman) VALUES (?, ?, ?, ?)",
                                (veri["kimlik"], m, tutar, zaman))
            if veri.get("havuz"):
                self.db.execute("INSERT INTO havuz_aktarimlari (kimlik, musteri_id, zaman) VALUES (?, ?, ?)",
                                (veri["kimlik"], m, zaman))
        return AktarimSonucu(sonuc.islem_id, sonuc.karar, sonuc.kural_sonuclari, "BEKLIYOR")

    # İzin yoksa veya bu ayki otomatik aktarımlarla sınır aşılıyorsa aktarım yapılmaz.
    def _otomatik_sinir_denetimi(self, zaman: int, m: int, tutar: int) -> None:
        izin = self.db.execute("SELECT aylik_limit_kurus FROM otomatik_yatirim_izinleri WHERE musteri_id = ?", (m,)).fetchone()
        if izin is None:
            raise GecersizIstek("Otomatik yatırım izni verilmemiş")
        kullanilan = bu_ayki_otomatik_aktarim(self.db, m, zaman)
        if kullanilan + tutar > izin[0]:
            raise GecersizIstek(f"Otomatik yatırım izninin aylık sınırı aşılıyor (kalan: {kurus_bicimle(max(izin[0] - kullanilan, 0))})")

    # Platformdan gelen alarmın bildirimi müşterinin bildirimlerine yazılır.
    def _fiyat_alarmi(self, zaman: int, veri: dict) -> None:
        m, sembol, yon = veri["musteri_id"], veri["sembol"], veri["yon"]
        if not SEMBOL_DESENI.match(sembol) or yon not in ("UST", "ALT"):
            raise GecersizIstek("Alarm bilgisi geçersiz")
        if not all(isinstance(veri[k], int) and 0 < veri[k] <= 10_000_000_00 for k in ("hedef_kurus", "fiyat_kurus")):
            raise GecersizIstek("Alarm fiyatı geçersiz")
        bugun = self.db.execute("SELECT COUNT(*) FROM bildirimler WHERE musteri_id = ? AND zaman >= ? AND mesaj LIKE 'Fiyat alarmı:%'",
                                (m, zaman - GUN)).fetchone()[0]
        if bugun >= GUNLUK_ALARM_BILDIRIMI:
            raise GecersizIstek("Günlük fiyat alarmı bildirimi sınırına ulaşıldı")
        mesaj = (f"Fiyat alarmı: {sembol} {'yükseldi' if yon == 'UST' else 'düştü'}, {kurus_bicimle(veri['fiyat_kurus'])} "
                 f"(hedef {kurus_bicimle(veri['hedef_kurus'])}).")
        with self.db:
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (m, zaman, mesaj))

    def _otomatik_izin(self, zaman: int, veri: dict) -> None:
        m, limit = veri["musteri_id"], veri["aylik_limit_kurus"]
        with self.db:
            if limit is None:
                self.db.execute("DELETE FROM otomatik_yatirim_izinleri WHERE musteri_id = ?", (m,))
                return
            if not isinstance(limit, int) or not 0 < limit <= OTOMATIK_IZIN_EN_FAZLA_KURUS:
                raise GecersizIstek(f"Aylık sınır en fazla {kurus_bicimle(OTOMATIK_IZIN_EN_FAZLA_KURUS)} olabilir")
            self.db.execute("INSERT INTO otomatik_yatirim_izinleri (musteri_id, aylik_limit_kurus) VALUES (?, ?)"
                            " ON CONFLICT (musteri_id) DO UPDATE SET aylik_limit_kurus = excluded.aylik_limit_kurus", (m, limit))

    def _oturum(self, zaman: int, veri: dict) -> None:
        cihaz = veri["cihaz"]
        if not isinstance(cihaz, str) or not 0 < len(cihaz) <= 40:
            raise GecersizIstek("Cihaz bilgisi geçersiz")
        with self.db:
            self.db.execute("INSERT INTO oturumlar (musteri_id, zaman, cihaz) VALUES (?, ?, ?)", (veri["musteri_id"], zaman, cihaz))

    # Döviz alışı. Müşteri bankanın satış kurundan alır; TL tutarı kuruşa yukarı yuvarlanır.
    def _doviz_al(self, zaman: int, veri: dict) -> dict:
        m, birim, miktar = self._doviz_denetimi(veri)
        kur = doviz.kurlar(birim, zaman)[1]
        tl = -(-miktar * kur // 100)
        self._doviz_tutar_denetimi(tl)
        sonuc = self.sim.motor.isle(IslemIstegi(zaman, "DOVIZ_ALIS", "ZIYARETCI", self._vadesiz(m),
                                                acik_sistem_hesabi(self.db, DOVIZ_HESABI, zaman), tl,
                                                f"{doviz.BIRIMLER[birim][0]} alışı", musteri_id=m))
        if sonuc.karar != "RET":
            with self.db:
                self.db.execute("INSERT INTO doviz_hesaplari (musteri_id, birim, miktar) VALUES (?, ?, ?)"
                                " ON CONFLICT (musteri_id, birim) DO UPDATE SET miktar = miktar + excluded.miktar", (m, birim, miktar))
                self._doviz_kaydi(zaman, m, birim, "ALIS", miktar, kur, tl, sonuc.islem_id)
        return {"sonuc": sonuc, "kur_kurus": kur, "tl_kurus": tl}

    # Döviz satışı. Müşteri bankanın alış kurundan satar; TL tutarı kuruşa aşağı yuvarlanır.
    def _doviz_sat(self, zaman: int, veri: dict) -> dict:
        m, birim, miktar = self._doviz_denetimi(veri)
        mevcut = self.db.execute("SELECT miktar FROM doviz_hesaplari WHERE musteri_id = ? AND birim = ?", (m, birim)).fetchone()
        if mevcut is None or mevcut[0] < miktar:
            raise GecersizIstek(f"Yeterli {doviz.BIRIMLER[birim][1]} yok")
        kur = doviz.kurlar(birim, zaman)[0]
        tl = miktar * kur // 100
        self._doviz_tutar_denetimi(tl)
        sonuc = self.sim.motor.isle(IslemIstegi(zaman, "DOVIZ_SATIS", "ZIYARETCI", acik_sistem_hesabi(self.db, DOVIZ_HESABI, zaman),
                                                self._vadesiz(m), tl, f"{doviz.BIRIMLER[birim][0]} satışı"))
        if sonuc.karar != "RET":
            with self.db:
                self.db.execute("UPDATE doviz_hesaplari SET miktar = miktar - ? WHERE musteri_id = ? AND birim = ?", (miktar, m, birim))
                self._doviz_kaydi(zaman, m, birim, "SATIS", miktar, kur, tl, sonuc.islem_id)
        return {"sonuc": sonuc, "kur_kurus": kur, "tl_kurus": tl}

    def _doviz_denetimi(self, veri: dict) -> tuple[int, str, int]:
        birim, miktar = veri["birim"], veri["miktar"]
        if birim not in DOVIZ_BIRIMLERI:
            raise GecersizIstek("Bilinmeyen döviz birimi")
        if not isinstance(miktar, int) or miktar <= 0:
            raise GecersizIstek("Miktar sıfırdan büyük olmalı")
        return veri["musteri_id"], birim, miktar

    @staticmethod
    def _doviz_tutar_denetimi(tl: int) -> None:
        if not DOVIZ_EN_AZ_KURUS <= tl <= DOVIZ_EN_FAZLA_KURUS:
            raise GecersizIstek(f"İşlemin TL karşılığı {kurus_bicimle(DOVIZ_EN_AZ_KURUS)} ile "
                                f"{kurus_bicimle(DOVIZ_EN_FAZLA_KURUS)} arasında olmalı")

    def _doviz_kaydi(self, zaman, m, birim, yon, miktar, kur, tl, islem_id) -> None:
        self.db.execute("INSERT INTO doviz_islemleri (musteri_id, birim, yon, miktar, kur_kurus, tl_kurus, islem_id, zaman)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (m, birim, yon, miktar, kur, tl, islem_id, zaman))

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
        iade_istegi = self._cekim_istegi(
            zaman, a["musteri_id"], a["tutar_kurus"], "YATIRIM_IADE", "Yatırım hesabına aktarımın iadesi")
        # Havuzdan gönderilen tampon fazlası havuza iade edilir.
        if self.db.execute("SELECT 1 FROM havuz_aktarimlari WHERE kimlik = ?", (a["kimlik"],)).fetchone() is not None:
            s = serbest.katilim(self.db, a["musteri_id"])
            if s is not None:
                iade_istegi = replace(iade_istegi, alan_hesap_id=s["havuz_hesap_id"])
        iade = self.sim.motor.isle(iade_istegi)
        with self.db:
            self.db.execute("UPDATE yatirim_aktarimlari SET durum = 'IADE', iade_islem_id = ? WHERE kimlik = ?",
                            (iade.islem_id, a["kimlik"]))
        return AktarimSonucu(iade.islem_id, "ONAY", [], "IADE")

    def _kart_durumu(self, zaman: int, veri: dict) -> None:
        if veri["durum"] not in ("AKTIF", "BLOKE"):
            raise GecersizIstek("Geçersiz kart durumu")
        kart = self.db.execute("SELECT durum, tur FROM kartlar WHERE id = ? AND musteri_id = ?",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None:
            raise GecersizIstek("Kart bulunamadı")
        # Sanal kart dondurulmaz, silinir; silinen sanal kart yeniden açılmaz.
        if kart["tur"] == "SANAL":
            raise GecersizIstek("Sanal kart kapatılıp açılamaz; silip yenisini alabilirsiniz")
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
        # Üst sınır müşterinin kart limitine göre belirlenir.
        ust = kart_limit_ust_sinirlari(self.db, veri["musteri_id"])[kart["tur"]]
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

    # ---------- kumbara ----------

    # Müşterinin kumbarası; yoksa ve ac verilmişse açılır.
    def _kumbara(self, musteri_id: int, zaman: int, ac: bool = False):
        satir = self.db.execute("SELECT k.*, h.bakiye_kurus FROM kumbaralar k JOIN hesaplar h ON h.id = k.hesap_id"
                                " WHERE k.musteri_id = ?", (musteri_id,)).fetchone()
        if satir is not None or not ac:
            return satir
        with self.db:
            hesap_id = hesap_ac(self.db, "BIRIKIM", "Kumbara", "MUSTERI", zaman, musteri_id, 0)
            self.db.execute("INSERT INTO kumbaralar (musteri_id, hesap_id) VALUES (?, ?)", (musteri_id, hesap_id))
        return self._kumbara(musteri_id, zaman)

    def _kumbara_ayari(self, zaman: int, veri: dict) -> None:
        hedef = veri.get("hedef_kurus")
        if hedef is not None and not ISTEK_EN_AZ_KURUS <= hedef <= ISTEK_EN_FAZLA_KURUS:
            raise GecersizIstek(f"Hedef {kurus_bicimle(ISTEK_EN_AZ_KURUS)} ile {kurus_bicimle(ISTEK_EN_FAZLA_KURUS)} arasında olmalı")
        k = self._kumbara(veri["musteri_id"], zaman, ac=True)
        with self.db:
            self.db.execute("UPDATE kumbaralar SET para_ustu = ?, hedef_kurus = ? WHERE musteri_id = ?",
                            (int(bool(veri["para_ustu"])), hedef, veri["musteri_id"]))
            if bool(veri["para_ustu"]) != bool(k["para_ustu"]):
                mesaj = ("Para üstü kumbaraya aktarılacak." if veri["para_ustu"]
                         else "Para üstünün kumbaraya aktarılması durduruldu.")
                self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                (veri["musteri_id"], zaman, mesaj))

    # Kumbaraya para girdikten sonra hedef ilk kez aşıldıysa müşteriye haber verilir.
    def _kumbaraya_yatir(self, zaman: int, musteri_id: int, k, tutar: int, aciklama: str) -> IslemSonucu:
        sonuc = self.sim.motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", self._vadesiz(musteri_id), k["hesap_id"],
                                                tutar, aciklama, musteri_id=musteri_id))
        hedef = k["hedef_kurus"]
        if sonuc.karar != "RET" and hedef is not None and k["bakiye_kurus"] < hedef <= k["bakiye_kurus"] + tutar:
            with self.db:
                self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                (musteri_id, zaman, f"Tebrikler, kumbaranız {kurus_bicimle(hedef)} hedefine ulaştı."))
        return sonuc

    def _kumbara_aktar(self, zaman: int, veri: dict) -> IslemSonucu:
        m, yon, tutar = veri["musteri_id"], veri["yon"], veri["tutar_kurus"]
        if yon not in ("YATIR", "CEK"):
            raise GecersizIstek("Geçersiz aktarım yönü")
        k = self._kumbara(m, zaman, ac=yon == "YATIR")
        if k is None:
            raise GecersizIstek("Kumbara bulunamadı")
        if yon == "YATIR":
            return self._kumbaraya_yatir(zaman, m, k, tutar, "Kumbaraya aktarım")
        return self.sim.motor.isle(IslemIstegi(zaman, "KUMBARA", "ZIYARETCI", k["hesap_id"], self._vadesiz(m), tutar,
                                               "Kumbaradan çekim", musteri_id=m))

    def _para_ustu(self, zaman: int, musteri_id: int, harcama_hesabi: int, tutar: int) -> None:
        fark = -tutar % PARA_USTU_BIRIMI_KURUS
        if fark == 0 or harcama_hesabi != self._vadesiz(musteri_id):
            return
        k = self._kumbara(musteri_id, zaman)
        if k is None or not k["para_ustu"]:
            return
        bakiye = self.db.execute("SELECT bakiye_kurus FROM hesaplar WHERE id = ?", (harcama_hesabi,)).fetchone()[0]
        if bakiye >= fark:
            self._kumbaraya_yatir(zaman, musteri_id, k, fark, "Para üstü")

    # ---------- para isteği ----------

    # Hesap numarasının sahibi olan müşteri; yalnızca vadesiz hesaplar istek alabilir.
    def _vadesiz_sahibi(self, hesap_no: str) -> int:
        satir = self.db.execute("SELECT musteri_id FROM hesaplar WHERE numara = ? AND tur = 'VADESIZ'", (hesap_no,)).fetchone()
        if satir is None:
            raise GecersizIstek(f"{hesap_no} numaralı hesap bulunamadı")
        return satir[0]

    def _para_iste(self, zaman: int, veri: dict) -> list[int]:
        m, toplam, nolar = veri["musteri_id"], veri["toplam_kurus"], veri["hesap_nolar"]
        if veri["aciklama"] not in HAVALE_ACIKLAMALARI:
            raise GecersizIstek("Açıklama listeden seçilmeli")
        if not 1 <= len(nolar) <= EN_FAZLA_ISTEK_KISISI or len(set(nolar)) != len(nolar):
            raise GecersizIstek(f"En az 1, en fazla {EN_FAZLA_ISTEK_KISISI} farklı kişi seçilmeli")
        if not ISTEK_EN_AZ_KURUS <= toplam <= ISTEK_EN_FAZLA_KURUS:
            raise GecersizIstek(f"Tutar {kurus_bicimle(ISTEK_EN_AZ_KURUS)} ile {kurus_bicimle(ISTEK_EN_FAZLA_KURUS)} arasında olmalı")
        odeyenler = [self._vadesiz_sahibi(no) for no in nolar]
        if m in odeyenler:
            raise GecersizIstek("Kendinizden para isteyemezsiniz")
        bekleyen = self.db.execute("SELECT COUNT(*) FROM para_istekleri WHERE isteyen_musteri_id = ? AND durum = 'BEKLIYOR'",
                                   (m,)).fetchone()[0]
        if bekleyen + len(odeyenler) > EN_FAZLA_BEKLEYEN_ISTEK:
            raise GecersizIstek(f"En fazla {EN_FAZLA_BEKLEYEN_ISTEK} bekleyen isteğiniz olabilir")
        # Eşit pay; bölünmeyen kuruşlar isteyen de pay alıyorsa onda kalır, almıyorsa ilk kişiye eklenir.
        kisi = len(odeyenler) + (1 if veri["kendisi_dahil"] else 0)
        pay = toplam // kisi
        if pay < ISTEK_EN_AZ_KURUS:
            raise GecersizIstek(f"Kişi başına düşen pay en az {kurus_bicimle(ISTEK_EN_AZ_KURUS)} olmalı")
        paylar = [pay] * len(odeyenler)
        if not veri["kendisi_dahil"]:
            paylar[0] += toplam - pay * kisi
        isteyen = self.db.execute("SELECT ad, soyad FROM musteriler WHERE id = ?", (m,)).fetchone()
        kimlikler: list[int] = []
        with self.db:
            for odeyen, tutar in zip(odeyenler, paylar):
                kimlik = self.db.execute(
                    "INSERT INTO para_istekleri (isteyen_musteri_id, odeyen_musteri_id, tutar_kurus, aciklama, grup, olusturma)"
                    " VALUES (?, ?, ?, ?, ?, ?)",
                    (m, odeyen, tutar, veri["aciklama"], kimlikler[0] if kimlikler else None, zaman)).lastrowid
                if len(odeyenler) > 1 and not kimlikler:
                    self.db.execute("UPDATE para_istekleri SET grup = id WHERE id = ?", (kimlik,))
                kimlikler.append(kimlik)
                self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                                (odeyen, zaman, f"{isteyen['ad']} {isteyen['soyad']} sizden {kurus_bicimle(tutar)} istedi: "
                                                f"{veri['aciklama']}"))
        return kimlikler

    def _bekleyen_istek(self, istek_id: int, alan: str, musteri_id: int):
        istek = self.db.execute(f"SELECT * FROM para_istekleri WHERE id = ? AND {alan} = ?", (istek_id, musteri_id)).fetchone()
        if istek is None:
            raise GecersizIstek("İstek bulunamadı")
        if istek["durum"] != "BEKLIYOR":
            raise GecersizIstek("Bu istek artık beklemiyor")
        return istek

    def _istek_yanitla(self, zaman: int, veri: dict) -> IslemSonucu | None:
        istek = self._bekleyen_istek(veri["istek_id"], "odeyen_musteri_id", veri["musteri_id"])
        if veri["ode"]:
            return istegi_ode(self.sim.motor, self.db, istek, zaman, "ZIYARETCI")
        istegi_reddet(self.db, istek, zaman)
        return None

    def _istek_iptal(self, zaman: int, veri: dict) -> None:
        istek = self._bekleyen_istek(veri["istek_id"], "isteyen_musteri_id", veri["musteri_id"])
        with self.db:
            self.db.execute("UPDATE para_istekleri SET durum = 'IPTAL', sonuc_zamani = ? WHERE id = ?", (zaman, istek["id"]))

    # ---------- düzenli ödeme ----------

    def _talimat_ekle(self, zaman: int, veri: dict) -> int:
        m, tur, gun = veri["musteri_id"], veri["tur"], veri["gun"]
        if tur not in ("HAVALE", "FATURA"):
            raise GecersizIstek("Geçersiz talimat türü")
        if not isinstance(gun, int) or not 1 <= gun <= 28:
            raise GecersizIstek("Ödeme günü 1 ile 28 arasında olmalı")
        aktif = self.db.execute("SELECT COUNT(*) FROM talimatlar WHERE musteri_id = ? AND aktif = 1", (m,)).fetchone()[0]
        if aktif >= EN_FAZLA_TALIMAT:
            raise GecersizIstek(f"En fazla {EN_FAZLA_TALIMAT} talimatınız olabilir")
        alan_hesap = tutar = is_yeri = None
        if tur == "HAVALE":
            tutar, aciklama = veri.get("tutar_kurus"), veri.get("aciklama")
            if aciklama not in HAVALE_ACIKLAMALARI:
                raise GecersizIstek("Açıklama listeden seçilmeli")
            if not isinstance(tutar, int) or not ISTEK_EN_AZ_KURUS <= tutar <= TALIMAT_EN_FAZLA_KURUS:
                raise GecersizIstek(f"Tutar {kurus_bicimle(ISTEK_EN_AZ_KURUS)} ile {kurus_bicimle(TALIMAT_EN_FAZLA_KURUS)} arasında olmalı")
            alici = self.db.execute("SELECT id, musteri_id FROM hesaplar WHERE numara = ? AND tur = 'VADESIZ'",
                                    (veri.get("alici_hesap_no") or "",)).fetchone()
            if alici is None:
                raise GecersizIstek("Alıcı hesap bulunamadı")
            if alici["musteri_id"] == m:
                raise GecersizIstek("Kendi hesabınıza talimat verilemez")
            alan_hesap = alici["id"]
        else:
            yer = self.db.execute("SELECT id, ad FROM is_yerleri WHERE id = ? AND kategori = 'FATURA'",
                                  (veri.get("is_yeri_id"),)).fetchone()
            if yer is None:
                raise GecersizIstek("Fatura kurumu bulunamadı")
            if self.db.execute("SELECT 1 FROM talimatlar WHERE musteri_id = ? AND is_yeri_id = ? AND aktif = 1",
                               (m, yer["id"])).fetchone():
                raise GecersizIstek("Bu kurum için zaten talimatınız var")
            is_yeri, aciklama = yer["id"], f"{yer['ad']} faturası"
        with self.db:
            kimlik = self.db.execute(
                "INSERT INTO talimatlar (musteri_id, tur, alan_hesap_id, is_yeri_id, tutar_kurus, gun, aciklama, olusturma)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (m, tur, alan_hesap, is_yeri, tutar, gun, aciklama, zaman)).lastrowid
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                            (m, zaman, f"Düzenli ödeme talimatınız kaydedildi: her ayın {gun}. günü, {aciklama}."))
        return kimlik

    def _talimat_sil(self, zaman: int, veri: dict) -> None:
        satir = self.db.execute("SELECT aktif FROM talimatlar WHERE id = ? AND musteri_id = ?",
                                (veri["talimat_id"], veri["musteri_id"])).fetchone()
        if satir is None or not satir["aktif"]:
            raise GecersizIstek("Talimat bulunamadı")
        with self.db:
            self.db.execute("UPDATE talimatlar SET aktif = 0 WHERE id = ?", (veri["talimat_id"],))

    # ---------- vadeli mevduat ----------

    # Bakiye yetmezse olay kaydedilmez; boş vadeli hesap açılmasın diye bakiye önceden denetlenir.
    def _vadeli_ac(self, zaman: int, veri: dict) -> tuple[int, IslemSonucu]:
        m, tutar, gun = veri["musteri_id"], veri["tutar_kurus"], veri["vade_gun"]
        if gun not in VADELI_SECENEKLERI:
            raise GecersizIstek("Vade seçeneklerden biri olmalı")
        if not isinstance(tutar, int) or tutar < VADELI_EN_AZ_KURUS:
            raise GecersizIstek(f"Vadeli hesaba en az {kurus_bicimle(VADELI_EN_AZ_KURUS)} yatırılmalı")
        acik = self.db.execute("SELECT COUNT(*) FROM vadeli_hesaplar WHERE musteri_id = ? AND durum = 'ACIK'", (m,)).fetchone()[0]
        if acik >= EN_FAZLA_VADELI:
            raise GecersizIstek(f"En fazla {EN_FAZLA_VADELI} açık vadeli hesabınız olabilir")
        vadesiz = self.db.execute("SELECT id, bakiye_kurus FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'", (m,)).fetchone()
        if vadesiz["bakiye_kurus"] < tutar:
            raise GecersizIstek("Vadesiz hesabınızda yeterli bakiye yok")
        with self.db:
            hesap_id = hesap_ac(self.db, "VADELI", f"{gun} Gün Vadeli TL", "MUSTERI", zaman, m, 0)
            self.db.execute("INSERT INTO vadeli_hesaplar (hesap_id, musteri_id, anapara_kurus, vade_gun, yillik_faiz_onbinde,"
                            " stopaj_onbinde, acilis, vade_sonu) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                            (hesap_id, m, tutar, gun, VADELI_SECENEKLERI[gun], vadeli_stopaji(gun), zaman, zaman + gun * GUN))
        sonuc = self.sim.motor.isle(IslemIstegi(zaman, "VADELI", "ZIYARETCI", vadesiz["id"], hesap_id, tutar,
                                                "Vadeli hesap açılışı", musteri_id=m))
        # Para aktarımı reddedilirse vadeli hesap hiç açılmamış sayılır; faiz işlemesin diye satır kapatılır.
        if sonuc.karar == "RET":
            with self.db:
                self.db.execute("UPDATE vadeli_hesaplar SET durum = 'BOZULDU', brut_faiz_kurus = 0, stopaj_kurus = 0,"
                                " kapanis = ? WHERE hesap_id = ?", (zaman, hesap_id))
        return hesap_id, sonuc

    def _vadeli_boz(self, zaman: int, veri: dict) -> IslemSonucu:
        v = self.db.execute("SELECT durum FROM vadeli_hesaplar WHERE hesap_id = ? AND musteri_id = ?",
                            (veri["hesap_id"], veri["musteri_id"])).fetchone()
        if v is None or v["durum"] != "ACIK":
            raise GecersizIstek("Açık vadeli hesap bulunamadı")
        return vadeli_kapat(self.sim.motor, self.db, zaman, veri["hesap_id"], bozuldu=True)

    # ---------- sanal kart ----------

    def _sanal_kart_ac(self, zaman: int, veri: dict) -> int:
        m = veri["musteri_id"]
        if self.db.execute("SELECT 1 FROM kartlar WHERE musteri_id = ? AND tur = 'SANAL' AND durum = 'AKTIF'", (m,)).fetchone():
            raise GecersizIstek("Zaten bir sanal kartınız var")
        kredi = self.db.execute("SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'KREDI_KARTI'", (m,)).fetchone()
        if kredi is None:
            raise GecersizIstek("Sanal kart için kredi kartı hesabı gerekir")
        yerel = istanbul_saati(zaman)
        with self.db:
            kart_id = kart_ekle(self.db, _rng("sanal", m, zaman), m, kredi["id"], "SANAL",
                                _ay_ekle(yerel.year, yerel.month, SANAL_KART_AY), SANAL_KART_LIMITI_KURUS)
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                            (m, zaman, "Sanal kartınız oluşturuldu; yalnız internet alışverişinde kullanılabilir."))
        return kart_id

    def _sanal_kart_sil(self, zaman: int, veri: dict) -> None:
        kart = self.db.execute("SELECT durum FROM kartlar WHERE id = ? AND musteri_id = ? AND tur = 'SANAL'",
                               (veri["kart_id"], veri["musteri_id"])).fetchone()
        if kart is None or kart["durum"] != "AKTIF":
            raise GecersizIstek("Silinecek sanal kart bulunamadı")
        with self.db:
            self.db.execute("UPDATE kartlar SET durum = 'BLOKE' WHERE id = ?", (veri["kart_id"],))
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                            (veri["musteri_id"], zaman, "Sanal kartınız silindi."))

    # ---------- bütçe ----------

    def _butce_ayari(self, zaman: int, veri: dict) -> None:
        kategori, limit = veri["kategori"], veri.get("limit_kurus")
        if kategori not in IS_YERI_KATEGORILERI or kategori == "FATURA":
            raise GecersizIstek("Geçersiz kategori")
        with self.db:
            if limit is None:
                self.db.execute("DELETE FROM butceler WHERE musteri_id = ? AND kategori = ?", (veri["musteri_id"], kategori))
                return
            if not isinstance(limit, int) or not ISTEK_EN_AZ_KURUS <= limit <= ISTEK_EN_FAZLA_KURUS:
                raise GecersizIstek(f"Bütçe {kurus_bicimle(ISTEK_EN_AZ_KURUS)} ile {kurus_bicimle(ISTEK_EN_FAZLA_KURUS)} arasında olmalı")
            self.db.execute("INSERT INTO butceler VALUES (?, ?, ?) ON CONFLICT (musteri_id, kategori)"
                            " DO UPDATE SET limit_kurus = excluded.limit_kurus", (veri["musteri_id"], kategori, limit))

    # Bu ay kategoride yapılan kart harcamalarının toplamı, harcamadan önce ve sonra eşiklerle karşılaştırılır.
    def _butce_denetimi(self, zaman: int, musteri_id: int, is_yeri_id: int, tutar: int) -> None:
        satir = self.db.execute("SELECT b.kategori, b.limit_kurus FROM butceler b JOIN is_yerleri y ON y.kategori = b.kategori"
                                " WHERE b.musteri_id = ? AND y.id = ?", (musteri_id, is_yeri_id)).fetchone()
        if satir is None:
            return
        sonra = bu_ayki_kategori_harcamasi(self.db, musteri_id, satir["kategori"], zaman)
        once = sonra - tutar
        esik = max((e for e in BUTCE_ESIKLERI if once * 100 < satir["limit_kurus"] * e <= sonra * 100), default=None)
        if esik is None:
            return
        ad = KATEGORI_ADLARI.get(satir["kategori"], satir["kategori"])
        mesaj = (f"{ad} bütçenizi aştınız: bu ay {kurus_bicimle(sonra)} / {kurus_bicimle(satir['limit_kurus'])}." if esik >= 100
                 else f"{ad} bütçenizin %{esik}'ine ulaştınız: bu ay {kurus_bicimle(sonra)} / {kurus_bicimle(satir['limit_kurus'])}.")
        with self.db:
            self.db.execute("INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)", (musteri_id, zaman, mesaj))

    def _bildirimler_okundu(self, zaman: int, veri: dict) -> None:
        with self.db:
            self.db.execute("UPDATE bildirimler SET okundu = 1 WHERE musteri_id = ? AND zaman <= ?", (veri["musteri_id"], zaman))

    # Takma adı alıcının vadesiz hesap numarasına çözer; bulunamazsa geçersiz istek hatası verir.
    def _takma_ad_coz(self, ad: str) -> str:
        temiz = ad.strip().lower()
        satir = self.db.execute(
            "SELECT h.numara FROM takma_adlar t JOIN hesaplar h ON h.id = t.hesap_id"
            " WHERE t.ad = ? AND h.tur = 'VADESIZ'",
            (temiz,),
        ).fetchone()
        if satir is None:
            raise GecersizIstek("Bu takma ada sahip alıcı bulunamadı")
        return satir["numara"]

    # Takma ad tanımlama, değiştirme ve kaldırma olayını doğrular, uygular ve bildirim yazar.
    def _takma_ad(self, zaman: int, veri: dict) -> None:
        vadesiz = self.db.execute(
            "SELECT id FROM hesaplar WHERE musteri_id = ? AND tur = 'VADESIZ'",
            (veri["musteri_id"],),
        ).fetchone()
        if vadesiz is None:
            raise GecersizIstek("Vadesiz hesap bulunamadı")
        hesap_id = vadesiz["id"]
        ad = veri.get("ad")
        mevcut = self.db.execute("SELECT ad FROM takma_adlar WHERE hesap_id = ?", (hesap_id,)).fetchone()
        if ad is None:
            if mevcut is None:
                return
            with self.db:
                self.db.execute("DELETE FROM takma_adlar WHERE hesap_id = ?", (hesap_id,))
                self.db.execute(
                    "INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                    (veri["musteri_id"], zaman, f"Vadesiz hesabınızdaki @{mevcut['ad']} takma adı kaldırıldı."),
                )
            return
        if not isinstance(ad, str):
            raise GecersizIstek("Takma ad metin olmalı")
        yeni = ad.strip().lower()
        if not TAKMA_AD_DESENI.fullmatch(yeni):
            raise GecersizIstek("Takma ad harfle başlamalı, 3-20 karakter olmalı ve yalnızca a-z, 0-9, nokta veya alt çizgi içermelidir")
        sahip = self.db.execute("SELECT hesap_id FROM takma_adlar WHERE ad = ?", (yeni,)).fetchone()
        if sahip is not None and sahip["hesap_id"] != hesap_id:
            raise GecersizIstek("Bu takma ad başka bir hesap tarafından kullanılıyor")
        if mevcut is not None and mevcut["ad"] == yeni:
            return
        with self.db:
            if mevcut is not None:
                self.db.execute("DELETE FROM takma_adlar WHERE hesap_id = ?", (hesap_id,))
            self.db.execute("INSERT INTO takma_adlar (ad, hesap_id) VALUES (?, ?)", (yeni, hesap_id))
            mesaj = (
                f"Vadesiz hesabınıza @{yeni} takma adı tanımlandı."
                if mevcut is None
                else f"Takma adınız @{yeni} olarak değiştirildi."
            )
            self.db.execute(
                "INSERT INTO bildirimler (musteri_id, zaman, mesaj) VALUES (?, ?, ?)",
                (veri["musteri_id"], zaman, mesaj),
            )

