# Bankanın SQLite veritabanı şeması ve bağlantı ayarları.
#
# Temel kurallar:
# - Tutarlar tam sayı kuruş olarak tutulur (150000 = 1.500,00 TL).
# - Zamanlar UTC Unix saniyesi olarak tutulur; ekranda İstanbul saatine çevrilir.
# - Her para hareketi çift taraflı kaydedilir: bir işlemin kayıtlarının toplamı her zaman sıfırdır.
#   Paranın nereden geldiği ve nereye gittiği bu sayede her an izlenebilir.
# - Hesap bakiyesi kayıtlardan hesaplanabilir. Hız için hesaplar tablosunda da tutulur;
#   ikisinin her zaman eşit olması işlem motorunun sorumluluğundadır ve testlerle denetlenir.
import sqlite3
from pathlib import Path

# Şema her değiştiğinde bu sayı artırılır. Eski sürümde kurulmuş bir veritabanı fark edilir.
# Sürüm 20 yalnızca harcama_itirazlari tablosunu ekler; sürüm 19 yükseltilebilir.
SEMA_SURUMU = 20
# Yalnızca yeni tablo ekleyen sürümler. Bu sürümlerde kurulmuş dosya, eksik tablolar eklenerek güncel sürüme yükseltilir.
# Sürüm 4 hesap ve işlem türlerine yeni değer ekledi; CHECK kısıtı değiştiği için eski dosyalar yükseltilemez,
# temel veritabanı yeniden üretilmelidir.
# Sürüm 6 yalnızca bekleyen_islemler tablosunu ekler; sürüm 5 dosyaları yükseltilebilir.
# Sürüm 7 işlem türlerine döviz alış ve satışını ekler; CHECK kısıtı değiştiği için eski dosyalar
# yükseltilemez, temel veritabanı yeniden üretilmelidir.
# Sürüm 8 işlem türlerine kredi kartı faizi ve vergisini ekler; eski dosyalar yükseltilemez.
# Sürüm 9 yalnızca devralinan_musteriler tablosunu ekler; sürüm 8 dosyaları yükseltilebilir.
# Sürüm 10 kredi hesap türünü ve kredi işlem türlerini ekler; eski dosyalar yükseltilemez.
# Sürüm 11 yalnızca kart_limit_talepleri tablosunu ekler; sürüm 10 dosyaları yükseltilebilir.
# Sürüm 12 yalnızca serbest çalışan programının tablolarını ekler; sürüm 10 ve 11 dosyaları yükseltilebilir.
# Sürüm 13 yalnızca serbest_faturalar tablosunu ekler; sürüm 10, 11 ve 12 dosyaları yükseltilebilir.
# Sürüm 14 yalnızca serbest_yatirim_ayarlari ve havuz_aktarimlari tablolarını ekler; sürüm 10-13
# dosyaları yükseltilebilir.
# Sürüm 15 yalnızca kmh_hesaplari ve kmh_faizleri tablolarını ekler; sürüm 10-14 dosyaları yükseltilebilir.
# Sürüm 16 yalnızca gece_kilitleri, serbest_izin_fonlari ve serbest_izinler tablolarını ekler;
# sürüm 10-15 dosyaları yükseltilebilir.
# Sürüm 17 yalnızca serbest_doviz_faturalari tablosunu ekler; sürüm 10-16 dosyaları yükseltilebilir.
# Sürüm 18 yalnızca islem_etiketleri ve etiket_kurallari tablolarını ekler; sürüm 10-17 dosyaları yükseltilebilir.
# Sürüm 19 yalnızca ortak_hesaplar, ortak_hesap_uyeleri ve ortak_hesap_hareketleri tablolarını ekler;
# sürüm 10-18 dosyaları yükseltilebilir.
# Sürüm 20 yalnızca harcama_itirazlari tablosunu ekler; sürüm 10-19 dosyaları yükseltilebilir.
YUKSELTILEBILIR_SURUMLER = (10, 11, 12, 13, 14, 15, 16, 17, 18, 19)

# Sabit değer listeleri. Şemadaki CHECK kısıtları da bu listelerden üretilir, böylece kod ve veritabanı aynı değerleri kabul eder.
SAHIP_TURLERI = ("MUSTERI", "IS_YERI", "SISTEM")
# BIRIKIM, müşterinin kumbara hesabıdır.
HESAP_TURLERI = ("VADESIZ", "KREDI_KARTI", "IS_YERI", "SISTEM", "BIRIKIM",
                 # Vadeli mevduat hesabı.
                 "VADELI",
                 # İhtiyaç kredisi hesabı; bakiyesi kalan anaparanın eksi halidir.
                 "KREDI")
# SANAL, kredi kartı hesabına bağlı ve yalnız internette geçen karttır.
KART_TURLERI = ("BANKA", "KREDI", "SANAL")
KART_DURUMLARI = ("AKTIF", "BLOKE")
MUSTERI_PROFILLERI = ("OGRENCI", "BEYAZ_YAKA", "MAVI_YAKA", "ESNAF", "EMEKLI")
ISLEM_TURLERI = ("ACILIS", "MAAS", "KART_HARCAMA", "HAVALE", "FATURA", "KIRA", "KREDI_KARTI_ODEME",
                 "YATIRIM_GONDER", "YATIRIM_CEK", "YATIRIM_IADE", "KUMBARA",
                 # Vadeli hesaba para koyma ve çekme, faiz ödemesi ve faizden kesilen stopaj.
                 "VADELI", "FAIZ", "STOPAJ",
                 # Döviz ve altın alış-satışının TL ayağı.
                 "DOVIZ_ALIS", "DOVIZ_SATIS",
                 # Kredi kartının ödenmeyen borcuna işlenen faiz ve faizin vergisi.
                 "KART_FAIZI", "KART_VERGISI",
                 # Kredinin vadesize yatırılması, taksitin anapara kısmı, faizi ve faizin vergisi.
                 "KREDI_KULLANDIRIM", "KREDI_TAKSIT", "KREDI_FAIZI", "KREDI_VERGISI")
# Müşterinin tutabileceği döviz ve kıymetli maden birimleri. XAU gram altındır.
DOVIZ_BIRIMLERI = ("USD", "EUR", "XAU")
# Vadeli hesabın durumları. BOZULDU, vadesinden önce kapatılan ve faiz almayan hesaptır.
VADELI_DURUMLARI = ("ACIK", "KAPANDI", "BOZULDU")
# Onay bekleyen işlemin durumları. Süresi dolan işlem BEKLIYOR kalır; sorgularda süresi dolmuş gösterilir.
BEKLEYEN_ISLEM_DURUMLARI = ("BEKLIYOR", "ONAYLANDI", "IPTAL")
# Para isteğinin durumları.
ISTEK_DURUMLARI = ("BEKLIYOR", "ODENDI", "REDDEDILDI", "IPTAL")
# Düzenli ödeme talimatı türleri.
TALIMAT_TURLERI = ("HAVALE", "FATURA")
AKTARIM_YONLERI = ("GONDER", "CEK")
AKTARIM_DURUMLARI = ("BEKLIYOR", "TAMAM", "IADE", "IPTAL")
KARARLAR = ("ONAY", "UYARI", "RET")
ISLEM_KAYNAKLARI = ("SIMULASYON", "ZIYARETCI")
UYARI_SEVIYELERI = ("UYARI", "RET")
ILISKI_TURLERI = ("AILE", "ARKADAS", "EV_SAHIBI", "IS_ARKADASI")
IS_YERI_KATEGORILERI = ("MARKET", "AKARYAKIT", "RESTORAN", "GIYIM", "E_TICARET", "ULASIM", "EGLENCE", "SAGLIK", "FATURA")
# Harcama itirazı neden kodları.
ITIRAZ_NEDENLERI = ("TANIMIYORUM", "MUKERRER", "URUN_GELMEDI", "IADE_YAPILMADI", "TUTAR_FARKLI")


def _secenekler(degerler: tuple[str, ...]) -> str:
    return ", ".join(f"'{d}'" for d in degerler)


SEMA = f"""
-- Sanal müşteriler. Bütün kişiler kurgusaldır; kimlik numarası, telefon veya adres tutulmaz.
-- Ziyaretçiye açılan müşterilerde tarayıcıdaki rastgele anahtarın yalnızca özeti (hash) saklanır.
CREATE TABLE IF NOT EXISTS musteriler (
    id INTEGER PRIMARY KEY,
    ad TEXT NOT NULL,
    soyad TEXT NOT NULL,
    sehir TEXT NOT NULL,
    dogum_yili INTEGER NOT NULL CHECK (dogum_yili BETWEEN 1900 AND 2100),
    profil TEXT NOT NULL CHECK (profil IN ({_secenekler(MUSTERI_PROFILLERI)})),
    ziyaretci_anahtar_ozeti TEXT UNIQUE,
    olusturma INTEGER NOT NULL
);

-- Paranın durduğu her yer bir hesaptır: müşteri hesapları, iş yerlerinin hesapları ve
-- maaşı ödeyen işverenler gibi bankanın dışını temsil eden sistem hesapları.
-- alt_sinir_kurus, bakiyenin inebileceği en düşük değerdir: vadesiz hesapta 0, kredi kartında eksi limit.
-- Boş olması, bakiyenin sınırsız olduğu anlamına gelir (sistem hesapları).
CREATE TABLE IF NOT EXISTS hesaplar (
    id INTEGER PRIMARY KEY,
    numara TEXT NOT NULL UNIQUE CHECK (numara LIKE 'SIM-%'),
    ad TEXT NOT NULL,
    tur TEXT NOT NULL CHECK (tur IN ({_secenekler(HESAP_TURLERI)})),
    sahip_turu TEXT NOT NULL CHECK (sahip_turu IN ({_secenekler(SAHIP_TURLERI)})),
    musteri_id INTEGER REFERENCES musteriler(id),
    bakiye_kurus INTEGER NOT NULL DEFAULT 0,
    alt_sinir_kurus INTEGER,
    acilis INTEGER NOT NULL,
    CHECK ((sahip_turu = 'MUSTERI') = (musteri_id IS NOT NULL)),
    CHECK (alt_sinir_kurus IS NULL OR bakiye_kurus >= alt_sinir_kurus)
);
CREATE INDEX IF NOT EXISTS hesaplar_musteri ON hesaplar(musteri_id);

-- Banka kartı vadesiz hesaba, kredi kartı kendi kredi kartı hesabına bağlıdır.
-- Kart numaraları gerçek kartlarla karışmasın diye Luhn kontrolünden bilerek geçmeyecek biçimde üretilir.
CREATE TABLE IF NOT EXISTS kartlar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    tur TEXT NOT NULL CHECK (tur IN ({_secenekler(KART_TURLERI)})),
    numara TEXT NOT NULL UNIQUE CHECK (length(numara) = 16 AND numara NOT GLOB '*[^0-9]*'),
    son_kullanma TEXT NOT NULL CHECK (son_kullanma GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
    gunluk_limit_kurus INTEGER NOT NULL CHECK (gunluk_limit_kurus > 0),
    durum TEXT NOT NULL DEFAULT 'AKTIF' CHECK (durum IN ({_secenekler(KART_DURUMLARI)}))
);
CREATE INDEX IF NOT EXISTS kartlar_musteri ON kartlar(musteri_id);

-- Müşterinin kartı için seçtiği ayarlar. Satırı olmayan kart varsayılan ayarlarla çalışır
-- (internet alışverişine açık). Günlük limit kartlar tablosunda durur.
CREATE TABLE IF NOT EXISTS kart_ayarlari (
    kart_id INTEGER PRIMARY KEY REFERENCES kartlar(id),
    internet_izni INTEGER NOT NULL DEFAULT 1 CHECK (internet_izni IN (0, 1))
);

-- Müşterilerin vadesiz hesaplarına tanımladığı kolay adres (takma ad) kayıtları.
CREATE TABLE IF NOT EXISTS takma_adlar (
    ad TEXT PRIMARY KEY,
    hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id)
);

-- Kurgusal iş yerleri. Kartla yapılan harcamalar bu iş yerlerinin hesaplarına gider.
CREATE TABLE IF NOT EXISTS is_yerleri (
    id INTEGER PRIMARY KEY,
    ad TEXT NOT NULL,
    kategori TEXT NOT NULL CHECK (kategori IN ({_secenekler(IS_YERI_KATEGORILERI)})),
    sehir TEXT NOT NULL,
    hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id)
);

-- Müşteriler arasındaki tanıdıklık. Havaleler çoğunlukla bu ağ içinde olur.
CREATE TABLE IF NOT EXISTS tanidiklar (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tanidik_id INTEGER NOT NULL REFERENCES musteriler(id),
    iliski TEXT NOT NULL CHECK (iliski IN ({_secenekler(ILISKI_TURLERI)})),
    PRIMARY KEY (musteri_id, tanidik_id),
    CHECK (musteri_id <> tanidik_id)
);

-- Her işlem denemesi, sonucu ne olursa olsun buraya yazılır. Reddedilen işlemler de kayıtta kalır.
-- musteri_id işlemi başlatan müşteridir; maaş gibi bankanın dışından gelen işlemlerde boştur.
CREATE TABLE IF NOT EXISTS islemler (
    id INTEGER PRIMARY KEY,
    zaman INTEGER NOT NULL,
    tur TEXT NOT NULL CHECK (tur IN ({_secenekler(ISLEM_TURLERI)})),
    kaynak TEXT NOT NULL CHECK (kaynak IN ({_secenekler(ISLEM_KAYNAKLARI)})),
    musteri_id INTEGER REFERENCES musteriler(id),
    gonderen_hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    alan_hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    kart_id INTEGER REFERENCES kartlar(id),
    is_yeri_id INTEGER REFERENCES is_yerleri(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    aciklama TEXT NOT NULL,
    karar TEXT NOT NULL CHECK (karar IN ({_secenekler(KARARLAR)})),
    CHECK (gonderen_hesap_id <> alan_hesap_id),
    CHECK ((tur = 'KART_HARCAMA') = (kart_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS islemler_zaman ON islemler(zaman);
CREATE INDEX IF NOT EXISTS islemler_musteri_zaman ON islemler(musteri_id, zaman);
CREATE INDEX IF NOT EXISTS islemler_gonderen_zaman ON islemler(gonderen_hesap_id, zaman);
CREATE INDEX IF NOT EXISTS islemler_alan_zaman ON islemler(alan_hesap_id, zaman);
CREATE INDEX IF NOT EXISTS islemler_kart_zaman ON islemler(kart_id, zaman) WHERE kart_id IS NOT NULL;

-- Çift taraflı kayıt defteri. Onaylanan her işlem en az iki kayıt üretir:
-- gönderen hesaba eksi, alan hesaba artı tutar. Reddedilen işlemin kaydı olmaz.
CREATE TABLE IF NOT EXISTS kayitlar (
    id INTEGER PRIMARY KEY,
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus <> 0),
    zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kayitlar_hesap_zaman ON kayitlar(hesap_id, zaman);
CREATE INDEX IF NOT EXISTS kayitlar_islem ON kayitlar(islem_id);

-- Uygunluk kurallarına takılan işlemler. Bir işlem birden fazla kurala takılabilir.
-- RET seviyesindeki bir sonuç işlemi durdurur, UYARI seviyesindeki işlemin geçmesine izin verir ama işaretler.
CREATE TABLE IF NOT EXISTS uyarilar (
    id INTEGER PRIMARY KEY,
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    kural TEXT NOT NULL,
    seviye TEXT NOT NULL CHECK (seviye IN ({_secenekler(UYARI_SEVIYELERI)})),
    mesaj TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS uyarilar_islem ON uyarilar(islem_id);

-- Müşterinin ekranında görünen bildirimler (gelen para, reddedilen işlem, olağandışı işlem uyarısı).
CREATE TABLE IF NOT EXISTS bildirimler (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    islem_id INTEGER REFERENCES islemler(id),
    zaman INTEGER NOT NULL,
    mesaj TEXT NOT NULL,
    okundu INTEGER NOT NULL DEFAULT 0 CHECK (okundu IN (0, 1))
);
CREATE INDEX IF NOT EXISTS bildirimler_musteri_zaman ON bildirimler(musteri_id, zaman);

-- Ayrı çalışan yatırım platformuyla para aktarımları. Her aktarımın tek kullanımlık bir kimliği vardır; aynı kimlik
-- ikinci kez gelirse para ikinci kez hareket etmez.
-- GONDER: para bankadan çıkar (islem_id), platform onaylayınca TAMAM, platforma hiç ulaşmadıysa IADE (iade_islem_id) olur.
-- CEK: önce yalnızca kayıt açılır, platform nakdi düştüğünü bildirince para hesaba yazılır (TAMAM); vazgeçilirse IPTAL olur.
CREATE TABLE IF NOT EXISTS yatirim_aktarimlari (
    kimlik TEXT PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    yon TEXT NOT NULL CHECK (yon IN ({_secenekler(AKTARIM_YONLERI)})),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    durum TEXT NOT NULL CHECK (durum IN ({_secenekler(AKTARIM_DURUMLARI)})),
    islem_id INTEGER REFERENCES islemler(id),
    iade_islem_id INTEGER REFERENCES islemler(id),
    olusturma INTEGER NOT NULL,
    CHECK (yon = 'GONDER' OR durum <> 'IADE'),
    CHECK (yon = 'CEK' OR durum <> 'IPTAL'),
    CHECK (yon <> 'GONDER' OR islem_id IS NOT NULL),
    CHECK ((durum = 'IADE') = (iade_islem_id IS NOT NULL)),
    CHECK (durum <> 'TAMAM' OR islem_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS yatirim_aktarimlari_musteri ON yatirim_aktarimlari(musteri_id, olusturma);

-- Müşterinin kumbarası. Para BIRIKIM türündeki kendi hesabında durur.
-- para_ustu açıkken banka kartıyla yapılan her harcama bir sonraki 10 TL'ye yuvarlanır, fark kumbaraya aktarılır.
CREATE TABLE IF NOT EXISTS kumbaralar (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id),
    para_ustu INTEGER NOT NULL DEFAULT 0 CHECK (para_ustu IN (0, 1)),
    hedef_kurus INTEGER CHECK (hedef_kurus IS NULL OR hedef_kurus > 0)
);

-- Bir müşterinin başka bir müşteriden istediği para. Bölüşülen bir hesapta her kişiye ayrı istek açılır,
-- aynı bölüşmenin istekleri grup alanında ilk isteğin kimliğini taşır. Ödenen isteğin havalesi islem_id'dedir.
CREATE TABLE IF NOT EXISTS para_istekleri (
    id INTEGER PRIMARY KEY,
    isteyen_musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    odeyen_musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    aciklama TEXT NOT NULL,
    durum TEXT NOT NULL DEFAULT 'BEKLIYOR' CHECK (durum IN ({_secenekler(ISTEK_DURUMLARI)})),
    grup INTEGER REFERENCES para_istekleri(id),
    olusturma INTEGER NOT NULL,
    sonuc_zamani INTEGER,
    islem_id INTEGER REFERENCES islemler(id),
    CHECK (isteyen_musteri_id <> odeyen_musteri_id),
    CHECK ((durum = 'ODENDI') = (islem_id IS NOT NULL)),
    CHECK ((durum = 'BEKLIYOR') = (sonuc_zamani IS NULL))
);
CREATE INDEX IF NOT EXISTS para_istekleri_odeyen ON para_istekleri(odeyen_musteri_id, durum);
CREATE INDEX IF NOT EXISTS para_istekleri_isteyen ON para_istekleri(isteyen_musteri_id, olusturma);

-- Müşterinin düzenli ödeme talimatları. Her ayın belirtilen gününde simülasyon tarafından çalıştırılır.
-- HAVALE talimatı sabit tutarı bir hesaba gönderir; FATURA talimatı o ay gelen faturayı kurumuna öder.
CREATE TABLE IF NOT EXISTS talimatlar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tur TEXT NOT NULL CHECK (tur IN ({_secenekler(TALIMAT_TURLERI)})),
    alan_hesap_id INTEGER REFERENCES hesaplar(id),
    is_yeri_id INTEGER REFERENCES is_yerleri(id),
    tutar_kurus INTEGER CHECK (tutar_kurus IS NULL OR tutar_kurus > 0),
    gun INTEGER NOT NULL CHECK (gun BETWEEN 1 AND 28),
    aciklama TEXT NOT NULL,
    aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
    olusturma INTEGER NOT NULL,
    CHECK ((tur = 'HAVALE') = (alan_hesap_id IS NOT NULL AND tutar_kurus IS NOT NULL)),
    CHECK ((tur = 'FATURA') = (is_yeri_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS talimatlar_musteri ON talimatlar(musteri_id);

-- Vadeli mevduat. Anapara VADELI türündeki hesapta durur; vade sonunda brüt faiz ödenir, stopaj kesilir
-- ve hesaptaki para vadesize döner. Faiz oranı açılışta sabitlenir (yıllık, on binde bir cinsinden).
CREATE TABLE IF NOT EXISTS vadeli_hesaplar (
    hesap_id INTEGER PRIMARY KEY REFERENCES hesaplar(id),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    anapara_kurus INTEGER NOT NULL CHECK (anapara_kurus > 0),
    vade_gun INTEGER NOT NULL CHECK (vade_gun > 0),
    yillik_faiz_onbinde INTEGER NOT NULL CHECK (yillik_faiz_onbinde >= 0),
    stopaj_onbinde INTEGER NOT NULL CHECK (stopaj_onbinde >= 0),
    acilis INTEGER NOT NULL,
    vade_sonu INTEGER NOT NULL,
    durum TEXT NOT NULL DEFAULT 'ACIK' CHECK (durum IN ({_secenekler(VADELI_DURUMLARI)})),
    brut_faiz_kurus INTEGER,
    stopaj_kurus INTEGER,
    kapanis INTEGER,
    CHECK ((durum = 'ACIK') = (kapanis IS NULL))
);
CREATE INDEX IF NOT EXISTS vadeli_hesaplar_musteri ON vadeli_hesaplar(musteri_id);
CREATE INDEX IF NOT EXISTS vadeli_hesaplar_vade ON vadeli_hesaplar(durum, vade_sonu);

-- Müşterinin kategori başına aylık harcama bütçesi. Kartla harcama bütçenin %80'ini ve tamamını
-- geçtiğinde müşteriye haber verilir; harcama engellenmez.
CREATE TABLE IF NOT EXISTS butceler (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    kategori TEXT NOT NULL CHECK (kategori IN ({_secenekler(IS_YERI_KATEGORILERI)})),
    limit_kurus INTEGER NOT NULL CHECK (limit_kurus > 0),
    PRIMARY KEY (musteri_id, kategori)
);

-- Uyarı kuralına takılan ve müşterinin onayını bekleyen havaleler. Para onaylanana kadar hareket etmez;
-- onaylanınca havale o anda yeniden kurallardan geçirilerek işlenir ve islem_id yazılır.
-- uyarilar, takıldığı kuralların JSON listesidir.
CREATE TABLE IF NOT EXISTS bekleyen_islemler (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tur TEXT NOT NULL CHECK (tur IN ('HAVALE')),
    gonderen_hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    alan_hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    aciklama TEXT NOT NULL,
    uyarilar TEXT NOT NULL,
    olusturma INTEGER NOT NULL,
    durum TEXT NOT NULL DEFAULT 'BEKLIYOR' CHECK (durum IN ({_secenekler(BEKLEYEN_ISLEM_DURUMLARI)})),
    islem_id INTEGER REFERENCES islemler(id),
    CHECK ((durum = 'ONAYLANDI') = (islem_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS bekleyen_islemler_musteri ON bekleyen_islemler(musteri_id, olusturma);

-- Müşterinin yatırım platformuna verdiği otomatik para çekme izni. Platform düzenli yatırım için
-- para isterse banka bu aylık sınıra kadar müşteriye sormadan gönderir.
CREATE TABLE IF NOT EXISTS otomatik_yatirim_izinleri (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    aylik_limit_kurus INTEGER NOT NULL CHECK (aylik_limit_kurus > 0)
);
-- Otomatik gönderilen aktarımlar; aylık sınır bunların toplamıyla denetlenir.
CREATE TABLE IF NOT EXISTS otomatik_aktarimlar (
    kimlik TEXT PRIMARY KEY REFERENCES yatirim_aktarimlari(kimlik),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS otomatik_aktarimlar_musteri ON otomatik_aktarimlar(musteri_id, zaman);

-- Müşterinin girişleri. Yalnızca tarayıcı ve işletim sistemi adı tutulur; adres veya ham tarayıcı
-- bilgisi saklanmaz.
CREATE TABLE IF NOT EXISTS oturumlar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL,
    cihaz TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS oturumlar_musteri ON oturumlar(musteri_id, zaman);

-- Döviz ve altın varlıkları. Miktar birimin yüzde biri cinsindendir (sent veya santigram).
-- TL karşılığı defterden (DOVIZ_ALIS / DOVIZ_SATIS) geçer; döviz miktarı bu tabloda tutulur.
CREATE TABLE IF NOT EXISTS doviz_hesaplari (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    birim TEXT NOT NULL CHECK (birim IN ({_secenekler(DOVIZ_BIRIMLERI)})),
    miktar INTEGER NOT NULL CHECK (miktar >= 0),
    PRIMARY KEY (musteri_id, birim)
);
CREATE TABLE IF NOT EXISTS doviz_islemleri (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    birim TEXT NOT NULL CHECK (birim IN ({_secenekler(DOVIZ_BIRIMLERI)})),
    yon TEXT NOT NULL CHECK (yon IN ('ALIS', 'SATIS')),
    miktar INTEGER NOT NULL CHECK (miktar > 0),
    kur_kurus INTEGER NOT NULL CHECK (kur_kurus > 0),
    tl_kurus INTEGER NOT NULL CHECK (tl_kurus > 0),
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS doviz_islemleri_musteri ON doviz_islemleri(musteri_id, zaman);

-- Kredi kartı hesap kesimleri. Dönem borcu, kesim anındaki borçtan henüz faturalanmamış taksitler düşülerek
-- bulunur. faiz ve vergi, bu kesimde önceki ekstrenin ödenmeyen kısmı için karta yazılan tutarlardır.
CREATE TABLE IF NOT EXISTS ekstreler (
    id INTEGER PRIMARY KEY,
    hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    kesim INTEGER NOT NULL,
    son_odeme INTEGER NOT NULL,
    donem_borcu_kurus INTEGER NOT NULL CHECK (donem_borcu_kurus >= 0),
    asgari_kurus INTEGER NOT NULL CHECK (asgari_kurus >= 0),
    gelecek_taksit_kurus INTEGER NOT NULL CHECK (gelecek_taksit_kurus >= 0),
    faiz_kurus INTEGER NOT NULL CHECK (faiz_kurus >= 0),
    vergi_kurus INTEGER NOT NULL CHECK (vergi_kurus >= 0),
    UNIQUE (hesap_id, kesim)
);
CREATE INDEX IF NOT EXISTS ekstreler_son_odeme ON ekstreler(son_odeme);

-- Taksitli kart harcamaları. Tutarın tamamı harcama anında limitten düşer; her hesap kesiminde bir taksit
-- faturalanır.
CREATE TABLE IF NOT EXISTS taksitler (
    islem_id INTEGER PRIMARY KEY REFERENCES islemler(id),
    hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    taksit_sayisi INTEGER NOT NULL CHECK (taksit_sayisi BETWEEN 2 AND 12),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    faturalanan INTEGER NOT NULL DEFAULT 0 CHECK (faturalanan BETWEEN 0 AND taksit_sayisi),
    -- Kart borcu faturalanmış borçtan fazla ödendiğinde fazlası henüz faturalanmamış taksitlere sayılır.
    -- Bu tutar taksitin son taksitlerini önceden kapatır; hepsi kapanınca taksit tamamlanmış sayılır.
    erken_odenen_kurus INTEGER NOT NULL DEFAULT 0 CHECK (erken_odenen_kurus >= 0),
    zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS taksitler_hesap ON taksitler(hesap_id);

-- Ziyaretçiye devredilmiş, geçmişi simülasyonda oluşmuş müşteriler. Bunlar ziyaretçi anahtarıyla
-- kullanılır ama simülasyon onların günlük hayatını (maaş, harcama, fatura, kart borcu) planlamaya devam eder.
CREATE TABLE IF NOT EXISTS devralinan_musteriler (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    zaman INTEGER NOT NULL
);

-- İhtiyaç kredileri. taksit_kurus ilk taksittir; ödeme planı kredi_taksitleri tablosundadır.
CREATE TABLE IF NOT EXISTS krediler (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id),
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    vade_ay INTEGER NOT NULL CHECK (vade_ay > 0),
    aylik_faiz_onbinde INTEGER NOT NULL CHECK (aylik_faiz_onbinde > 0),
    taksit_kurus INTEGER NOT NULL CHECK (taksit_kurus > 0),
    skor INTEGER NOT NULL,
    baslangic INTEGER NOT NULL,
    durum TEXT NOT NULL DEFAULT 'AKTIF' CHECK (durum IN ('AKTIF', 'KAPANDI')),
    kapanis INTEGER,
    kapama_faizi_kurus INTEGER NOT NULL DEFAULT 0,
    kapama_vergisi_kurus INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS krediler_musteri ON krediler(musteri_id);

-- Kredinin ödeme planı. vade, taksitin alınacağı günün başlangıcıdır. Erken kapamada ödenmemiş taksitler
-- kapama anında ödenmiş ve erken_kapandi = 1 olarak işaretlenir.
CREATE TABLE IF NOT EXISTS kredi_taksitleri (
    kredi_id INTEGER NOT NULL REFERENCES krediler(id),
    sira INTEGER NOT NULL,
    vade INTEGER NOT NULL,
    anapara_kurus INTEGER NOT NULL CHECK (anapara_kurus >= 0),
    faiz_kurus INTEGER NOT NULL CHECK (faiz_kurus >= 0),
    vergi_kurus INTEGER NOT NULL CHECK (vergi_kurus >= 0),
    odeme_zamani INTEGER,
    gecikme_faizi_kurus INTEGER NOT NULL DEFAULT 0,
    gecikme_vergisi_kurus INTEGER NOT NULL DEFAULT 0,
    erken_kapandi INTEGER NOT NULL DEFAULT 0 CHECK (erken_kapandi IN (0, 1)),
    PRIMARY KEY (kredi_id, sira)
);
CREATE INDEX IF NOT EXISTS kredi_taksitleri_vade ON kredi_taksitleri(vade);

-- Kredi başvuruları ve kararları. nedenler JSON metin listesidir.
CREATE TABLE IF NOT EXISTS kredi_basvurulari (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL,
    tutar_kurus INTEGER NOT NULL,
    vade_ay INTEGER NOT NULL,
    skor INTEGER NOT NULL,
    karar TEXT NOT NULL CHECK (karar IN ('ONAY', 'KARSI_TEKLIF', 'RET')),
    nedenler TEXT NOT NULL,
    teklif_tutar_kurus INTEGER,
    kredi_id INTEGER REFERENCES krediler(id)
);
CREATE INDEX IF NOT EXISTS kredi_basvurulari_musteri ON kredi_basvurulari(musteri_id);

-- Kredi kartı limit artırma ve azaltma talepleri. Onaylanan talepte yeni limit hesabın alt sınırına yazılır.
CREATE TABLE IF NOT EXISTS kart_limit_talepleri (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL,
    eski_limit_kurus INTEGER NOT NULL,
    istenen_limit_kurus INTEGER NOT NULL,
    karar TEXT NOT NULL CHECK (karar IN ('ONAY', 'KARSI_TEKLIF', 'RET')),
    nedenler TEXT NOT NULL,
    teklif_limit_kurus INTEGER,
    yeni_limit_kurus INTEGER
);
CREATE INDEX IF NOT EXISTS kart_limit_talepleri_musteri ON kart_limit_talepleri(musteri_id);

-- Serbest çalışan programına katılan müşteriler. Gelirler havuz hesabına girer, vergi payı vergi hesabına
-- ayrılır, maaş her ay maas_gunu'nde havuzdan vadesiz hesaba aktarılır. guncelleme, ayarın son değiştiği andır;
-- planlama yeni ayarı ertesi günden itibaren kullanır.
CREATE TABLE IF NOT EXISTS serbest_calisanlar (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    havuz_hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id),
    vergi_hesap_id INTEGER NOT NULL UNIQUE REFERENCES hesaplar(id),
    tur TEXT NOT NULL CHECK (tur IN ('ICERIK_URETICISI', 'SERBEST_MESLEK', 'HIZMET_IHRACATI')),
    vergi_orani_onbinde INTEGER NOT NULL CHECK (vergi_orani_onbinde BETWEEN 0 AND 10000),
    maas_kurus INTEGER NOT NULL CHECK (maas_kurus > 0),
    maas_gunu INTEGER NOT NULL CHECK (maas_gunu BETWEEN 1 AND 28),
    beklenen_gelir_kurus INTEGER NOT NULL CHECK (beklenen_gelir_kurus >= 0),
    aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
    katilma INTEGER NOT NULL,
    guncelleme INTEGER NOT NULL
);

-- Havuza gelen iş gelirleri ve her birinden ayrılan vergi payı. elle = 1 ise gelir müşterinin kendisi
-- tarafından kaydedilmiştir.
CREATE TABLE IF NOT EXISTS serbest_tahsilatlar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL,
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    kaynak_adi TEXT NOT NULL,
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    vergi_payi_kurus INTEGER NOT NULL CHECK (vergi_payi_kurus >= 0),
    elle INTEGER NOT NULL CHECK (elle IN (0, 1))
);
CREATE INDEX IF NOT EXISTS serbest_tahsilatlar_musteri ON serbest_tahsilatlar(musteri_id, zaman);

-- Aylık maaş ödemeleri. DUSURULDU, tampon azaldığı için düşük ödenen; ODENMEDI, havuz boş olduğu için
-- ödenemeyen maaştır.
CREATE TABLE IF NOT EXISTS serbest_maaslar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL,
    istenen_kurus INTEGER NOT NULL CHECK (istenen_kurus > 0),
    odenen_kurus INTEGER NOT NULL CHECK (odenen_kurus >= 0),
    durum TEXT NOT NULL CHECK (durum IN ('TAM', 'DUSURULDU', 'ODENMEDI'))
);
CREATE INDEX IF NOT EXISTS serbest_maaslar_musteri ON serbest_maaslar(musteri_id, zaman);

-- Serbest çalışanın kestiği ve henüz tahsil edilmemiş faturalar. Fatura vadesinde karşı taraf öder; avans
-- alınmışsa avans, ödemeden geri alınır. odeme_zamani ödendiği ya da iptal edildiği andır.
CREATE TABLE IF NOT EXISTS serbest_faturalar (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    karsi_taraf TEXT NOT NULL,
    tutar_kurus INTEGER NOT NULL CHECK (tutar_kurus > 0),
    olusturma INTEGER NOT NULL,
    vade INTEGER NOT NULL,
    durum TEXT NOT NULL CHECK (durum IN ('BEKLIYOR', 'ODENDI', 'IPTAL')),
    avans_kurus INTEGER NOT NULL DEFAULT 0 CHECK (avans_kurus >= 0),
    komisyon_kurus INTEGER NOT NULL DEFAULT 0 CHECK (komisyon_kurus >= 0),
    avans_zamani INTEGER,
    odeme_zamani INTEGER
);
CREATE INDEX IF NOT EXISTS serbest_faturalar_musteri ON serbest_faturalar(musteri_id, durum);
-- Döviz cinsinden kesilen faturanın döviz bilgisi. serbest_faturalar.tutar_kurus kesim günündeki
-- orta kurla TL karşılığıdır (avans bunun üstünden hesaplanır); ödeme günü alış kuruyla TL'ye çevrilir.
CREATE TABLE IF NOT EXISTS serbest_doviz_faturalari (
    fatura_id INTEGER PRIMARY KEY REFERENCES serbest_faturalar(id),
    birim TEXT NOT NULL CHECK (birim IN ('USD', 'EUR')),
    tutar_sent INTEGER NOT NULL CHECK (tutar_sent > 0),
    kesim_kuru_kurus INTEGER NOT NULL CHECK (kesim_kuru_kurus > 0),
    tahsil_kuru_kurus INTEGER,
    tahsil_tutar_kurus INTEGER
);
-- Müşterinin giderlerine verdiği etiketler. İşleme elle verilen etiket, aynı alıcının kuralından önce gelir.
CREATE TABLE IF NOT EXISTS islem_etiketleri (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    etiket TEXT NOT NULL,
    PRIMARY KEY (musteri_id, islem_id)
);
-- Ortak hesaplar. Hesap sahibin adına açılmış bir birikim hesabıdır; üyeler ve her hareketi kimin
-- yaptığı ayrıca tutulur. Kapanan hesabın üyeleri silinir, hareket geçmişi kalır.
CREATE TABLE IF NOT EXISTS ortak_hesaplar (
    hesap_id INTEGER PRIMARY KEY REFERENCES hesaplar(id),
    sahip_id INTEGER NOT NULL REFERENCES musteriler(id),
    davet_kodu TEXT NOT NULL UNIQUE,
    olusturma INTEGER NOT NULL,
    kapanis INTEGER
);
CREATE TABLE IF NOT EXISTS ortak_hesap_uyeleri (
    hesap_id INTEGER NOT NULL REFERENCES ortak_hesaplar(hesap_id),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    rol TEXT NOT NULL CHECK (rol IN ('SAHIP', 'UYE')),
    aylik_limit_kurus INTEGER CHECK (aylik_limit_kurus IS NULL OR aylik_limit_kurus >= 0),
    katilma INTEGER NOT NULL,
    PRIMARY KEY (hesap_id, musteri_id)
);
CREATE TABLE IF NOT EXISTS ortak_hesap_hareketleri (
    islem_id INTEGER PRIMARY KEY REFERENCES islemler(id),
    hesap_id INTEGER NOT NULL REFERENCES ortak_hesaplar(hesap_id),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    tur TEXT NOT NULL CHECK (tur IN ('KOYMA', 'CEKME', 'HAVALE'))
);
CREATE INDEX IF NOT EXISTS ortak_hesap_hareketleri_hesap ON ortak_hesap_hareketleri(hesap_id, musteri_id);
-- Müşterinin kart harcamasına açtığı itirazlar ve inceleme sonuçları.
CREATE TABLE IF NOT EXISTS harcama_itirazlari (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    islem_id INTEGER NOT NULL REFERENCES islemler(id),
    neden TEXT NOT NULL CHECK (neden IN ({_secenekler(ITIRAZ_NEDENLERI)})),
    aciklama TEXT,
    dogru_tutar_kurus INTEGER,
    iade_kurus INTEGER NOT NULL CHECK (iade_kurus > 0),
    durum TEXT NOT NULL CHECK (durum IN ('INCELEMEDE', 'KABUL', 'RED', 'IPTAL')),
    olusturma INTEGER NOT NULL,
    karar_zamani INTEGER NOT NULL,
    sonuc_zamani INTEGER,
    sonuc_aciklama TEXT,
    iade_islem_id INTEGER
);
CREATE INDEX IF NOT EXISTS itiraz_musteri ON harcama_itirazlari(musteri_id, durum);
CREATE TABLE IF NOT EXISTS etiket_kurallari (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    alan_hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    etiket TEXT NOT NULL,
    PRIMARY KEY (musteri_id, alan_hesap_id)
);

-- Tampon fazlasının yatırıma aktarılması. Ayar müşteri başına tek satırdır; havuzdan platforma yapılan
-- her aktarım ayrıca kaydedilir, iade havuza döner.
CREATE TABLE IF NOT EXISTS serbest_yatirim_ayarlari (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    aktif INTEGER NOT NULL CHECK (aktif IN (0, 1)),
    oran_onbinde INTEGER NOT NULL CHECK (oran_onbinde > 0 AND oran_onbinde <= 10000),
    guncelleme INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS havuz_aktarimlari (
    kimlik TEXT PRIMARY KEY REFERENCES yatirim_aktarimlari(kimlik),
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS havuz_aktarimlari_musteri ON havuz_aktarimlari(musteri_id, zaman);

-- Kredili mevduat hesabı. Limit, vadesiz hesabın alt sınırına da yazılır; limiti 0 olan satır kapanmış
-- KMH'dir ama son ayın faizi işlenebilsin diye silinmez. Limit dolu olduğu için alınamayan faiz bekleyen olarak tutulur.
CREATE TABLE IF NOT EXISTS kmh_hesaplari (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    limit_kurus INTEGER NOT NULL CHECK (limit_kurus >= 0),
    bekleyen_faiz_kurus INTEGER NOT NULL DEFAULT 0 CHECK (bekleyen_faiz_kurus >= 0),
    bekleyen_vergi_kurus INTEGER NOT NULL DEFAULT 0 CHECK (bekleyen_vergi_kurus >= 0),
    acilis INTEGER NOT NULL,
    guncelleme INTEGER NOT NULL
);
-- Gece kilidi ayarı. Saatler İstanbul saatiyle; aralık gece yarısını aşabilir.
CREATE TABLE IF NOT EXISTS gece_kilitleri (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    aktif INTEGER NOT NULL CHECK (aktif IN (0, 1)),
    baslangic_saat INTEGER NOT NULL CHECK (baslangic_saat BETWEEN 0 AND 23),
    bitis_saat INTEGER NOT NULL CHECK (bitis_saat BETWEEN 0 AND 23),
    esik_kurus INTEGER NOT NULL CHECK (esik_kurus >= 0),
    guncelleme INTEGER NOT NULL
);
-- Serbest çalışanın izin fonu ve planladığı izinler. Fon ayrı bir birikim hesabıdır.
CREATE TABLE IF NOT EXISTS serbest_izin_fonlari (
    musteri_id INTEGER PRIMARY KEY REFERENCES musteriler(id),
    hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
    aktif INTEGER NOT NULL CHECK (aktif IN (0, 1)),
    hedef_hafta INTEGER NOT NULL CHECK (hedef_hafta BETWEEN 1 AND 6),
    guncelleme INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS serbest_izinler (
    id INTEGER PRIMARY KEY,
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    baslangic INTEGER NOT NULL,
    hafta INTEGER NOT NULL CHECK (hafta BETWEEN 1 AND 6),
    durum TEXT NOT NULL CHECK (durum IN ('PLANLI', 'KULLANILDI', 'IPTAL')),
    odenen_kurus INTEGER NOT NULL DEFAULT 0,
    olusturma INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS serbest_izinler_musteri ON serbest_izinler(musteri_id, baslangic);
CREATE TABLE IF NOT EXISTS kmh_faizleri (
    musteri_id INTEGER NOT NULL REFERENCES musteriler(id),
    donem TEXT NOT NULL,
    zaman INTEGER NOT NULL,
    ortalama_borc_kurus INTEGER NOT NULL,
    faiz_kurus INTEGER NOT NULL,
    vergi_kurus INTEGER NOT NULL,
    alinan_kurus INTEGER NOT NULL,
    PRIMARY KEY (musteri_id, donem)
);

-- Simülasyonun kendi durumu: tohum değeri, geçmişin bittiği an, en son işlenen an gibi anahtar-değer çiftleri.
CREATE TABLE IF NOT EXISTS simulasyon_durumu (
    anahtar TEXT PRIMARY KEY,
    deger TEXT NOT NULL
);
"""


class SemaSurumuHatasi(RuntimeError):
    """Veritabanı dosyası farklı bir şema sürümüyle kurulmuşsa fırlatılır."""


def baglan(yol: str | Path = ":memory:") -> sqlite3.Connection:
    """Veritabanına bağlanır ve şemayı kurar. Yol verilmezse bellekte geçici bir veritabanı açılır (testler için)."""
    baglanti = sqlite3.connect(yol, check_same_thread=False)
    baglanti.row_factory = sqlite3.Row
    # SQLite yabancı anahtar denetimini varsayılan olarak kapalı başlatır, her bağlantıda açılmalı.
    baglanti.execute("PRAGMA foreign_keys = ON")
    if str(yol) != ":memory:":
        # Dosya veritabanında okuma ve yazma birbirini beklemesin diye WAL günlüğü kullanılır.
        baglanti.execute("PRAGMA journal_mode = WAL")
        # WAL ile NORMAL eşitleme, her işlemde diske zorla yazmayı (fsync) önler; ani kapanmada yalnızca son birkaç işlem kaybolabilir.
        baglanti.execute("PRAGMA synchronous = NORMAL")
    semayi_kur(baglanti)
    return baglanti


def semayi_kur(baglanti: sqlite3.Connection) -> None:
    """Tablolar yoksa oluşturur. Birden fazla kez çağrılması zararsızdır."""
    surum = baglanti.execute("PRAGMA user_version").fetchone()[0]
    if surum not in (0, SEMA_SURUMU, *YUKSELTILEBILIR_SURUMLER):
        raise SemaSurumuHatasi(f"Veritabanı şema sürümü {surum}, beklenen {SEMA_SURUMU}")
    with baglanti:
        baglanti.executescript(SEMA)
        baglanti.execute(f"PRAGMA user_version = {SEMA_SURUMU}")
