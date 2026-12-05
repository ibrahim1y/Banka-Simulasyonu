# Banka Simülasyonu

[![Testler](https://github.com/ibrahim1y/Banka-Simulasyonu/actions/workflows/testler.yml/badge.svg)](https://github.com/ibrahim1y/Banka-Simulasyonu/actions/workflows/testler.yml)

Kurgusal müşterilerle sürekli işleyen, eğitim amaçlı bir bankacılık simülasyonu.

Bin sanal müşterinin bir yıllık geçmişi tek bir tohum değerinden üretilir. Simülasyon gerçek zamanla akmaya devam eder: müşteriler maaş alır, fatura ve kira öder, kartla alışveriş yapar, birbirine para gönderir. Her işlem bankanın uygunluk kurallarından geçer; uygun olmayan işlem reddedilir ya da işaretlenir.

Siteye giren her ziyaretçiye kendi sanal müşterisi açılır. Ziyaretçi bu müşteriyle işlem yapabilir ve Banka Paneli'nden bütün bankanın akışını izleyebilir.

> **Bu bir simülasyondur.** Bankacılık hizmeti sunmaz; gerçek para, gerçek hesap, gerçek kart veya gerçek kişi kullanmaz. Hiçbir banka veya finans kuruluşuyla bağlantısı yoktur. Ticari değildir.

## Özellikler

**Hesabım (ziyaretçinin müşterisi)**
- Ad, e-posta veya şifre istenmeden açılan kurgusal müşteri. İçinde 25.000 TL bakiyeli vadesiz hesap, banka kartı ve kredi kartı bulunur.
- Hazır geçmişli müşteriyle başlama: simülasyonda aylardır yaşayan bir müşteri ziyaretçiye devredilir; maaşları, harcamaları, faturaları ve kredi kartı ekstreleri hazır gelir, günlük hayatı simülasyonda sürer.
- Tanıdıklara veya hesap numarasıyla başka müşterilere havale.
- Takma ad (kolay adres): vadesiz hesaba `@takmaad` tanımlama, değiştirme, kaldırma ve `@takmaad` ile maskeli alıcı önizlemeli havale.
- Kumbara: para üstünü otomatik biriktirme (banka kartı harcamaları bir sonraki 10 TL'ye yuvarlanır), birikim hedefi ve ilerleme takibi, kumbaraya para yatırma ve çekme, yıllık faiz bilgisi ve aylık tahmini net faiz gösterimi.
- Vadeli mevduat: 32, 92, 181 veya 365 gün vadeli hesap açma, brüt faiz, stopaj, net faiz ve vade sonu tutarı canlı hesaplama, açık hesapları takip etme ve vadeden önce bozma.
- Kredi hesaplayıcı: tutar, vade (3–36 ay) ve aylık akdi faize göre %15 KKDF ve %15 BSMV dahil aylık taksit, toplam geri ödeme ve açılır ödeme planı tablosu (yalnızca hesaplayıcıdır, kredi kullandırılmaz).
- Kredi notu ve ihtiyaç kredisi: beş bileşenli kredi notu (1–1900, beş risk sınıfı), yükseltme ipuçları, anlık ön değerlendirme ve ödeme planı, karşı teklif kabulü, açık kredi ve taksit takibi, erken kapama ve başvuru geçmişi.
- Para iste ve bölüştür: tanıdıklardan veya başka hesaplardan tek seferde para isteme, hesabı kişi başı eşit bölüştürme, gelen istekleri ödeme veya reddetme, giden istekleri geri alma.
- Düzenli ödemeler: ayın seçilen gününde (1–28) otomatik çalışan düzenli havale ve fatura ödeme talimatları.
- Kurgusal iş yerlerinde kartla ödeme ve kredi kartı borcu ödemesi.
- Kredi kartı ekstresi, asgari ödeme ve taksit: hesap kesimi ve son ödeme takibi, asgari/dönem/tüm borç ödeme, akdi ve gecikme faizi bilgisi, 500 TL ve üzeri kart harcamalarında 2, 3, 6 veya 9 taksit seçeneği.
- Kartlar bölümü: kredi ve banka kartları ayrı ekranlarda listelenir; kart seçildiğinde özet ve işlem menüsü üzerinden kart hareketleri, ekstre ve taksitler, kredi kartı limiti artırma/azaltma talebi (ön değerlendirme ve karşı teklif kabulüyle) ve kart ayarları (kullanıma kapatıp açma, internet izni, günlük limit) ayrı alt ekranlarda yönetilir.
- Sanal kart: kredi kartı limitine bağlı, yalnızca internet alışverişinde geçerli ayrı numaralı kart oluşturma, günlük limitini ayarlama ve istediğin an silip yenisini alma.
- Kategori bütçeleri: fatura hariç harcama kategorileri için aylık kart harcaması limiti belirleme, ilerleme çubuğuyla takip etme, düzenleme ve kaldırma (%80 ve %100 eşiklerinde bildirim gelir, harcama engellenmez).
- Harcama analizi: son aylarda gelen ve giden para, bu ayın harcamalarının kategorilere dağılımı ve geçen ayın aynı dönemiyle karşılaştırma. Kart borcu ödemesi ve yatırım aktarımı gibi kendi hesapların arasındaki hareketler sayılmaz.
- Bakiye gizleme: tek dokunuşla bakiye, borç ve harcama tutarlarının yerine nokta gösterilir.
- Hesap hareketleri ve bildirimler. Sonuç kutusu, işlemin hangi kurala takıldığını anlatır.
- Şüpheli işlemde onay adımı: uyarı kuralına takılan havaleler hemen gerçekleşmez; 15 dakika içinde onaylanabilir veya iptal edilebilir.
- Bölümlere ayrılmış Hesabım deneyimi: Özet, Hesaplar, Kartlar, Ödemeler, Birikim, Krediler, Döviz ve Altın, Güvenlik bölümleri arasında kesintisiz gezinme.
- Döviz ve altın: Amerikan Doları, Euro ve Gram Altın güncel alış-satış kurları, son 30 günün kur grafikleri, anlık TL önizlemeli alım-satım ve varlık takibi.
- Giriş geçmişi: son oturumların tarih-saat ve cihaz bilgisiyle Güvenlik bölümünde listelenmesi.
- Otomatik yatırım izni ve fiyat alarmı bildirimleri: yatırım platformundaki düzenli yatırım talimatları için aylık sınır belirleme, otomatik para taleplerini işleme ve fiyat alarmlarını bildirimlere kaydetme.
- Tanıdık sanal müşteriler zaman zaman ziyaretçiye para gönderir.

**Banka Paneli**
- Müşteri sayısı, toplam mevduat, kredi kartı borcu ve günün işlemleri.
- Son 30 günün işlem hacmi; uyarı alan ve reddedilen işlemlerin günlük grafiği. Grafikler tablo olarak da görüntülenebilir.
- Canlı işlem akışı (Server-Sent Events).
- Kurallara takılan işlemler, kategori dağılımı, müşteri arama ve müşteri ayrıntısı.
- Müşteri grupları ve kural raporu: son 30 gün için profil bazlı bakiye, gelir, harcama ve uyarı oranı tablosu ile kural bazlı ret/uyarı, 24 saatlik dağılım ve en sık kategori raporu.
- Kural laboratuvarı: uyarı kurallarının eşiklerini geçmiş işlemler üzerinde deneyerek etkisini ve değişen örnek işlemleri gerçek kuralları değiştirmeden inceleme.

## İşlem motoru ve kurallar

Simülasyonun ürettiği işlemler de ziyaretçinin yaptığı işlemler de aynı motordan geçer:

```
istek → geçerlilik denetimi → uygunluk kuralları → karar (ONAY / UYARI / RET) → kayıt
```

| Kural | Karar | Ne zaman |
|---|---|---|
| Yetersiz bakiye | RET | Vadesiz hesap sıfırın altına inecekse |
| Kredi kartı limiti | RET | Kredi kartı limiti aşılacaksa |
| Kapalı kart | RET | Kart kullanıma kapatılmışsa |
| Süresi dolmuş kart | RET | Son kullanma ayı geçmişse |
| Kart günlük limiti | RET | Kartın o günkü harcamaları limiti aşacaksa |
| Kart internete kapalı | RET | Müşteri kartı internet alışverişine kapattıysa ve harcama e-ticaret iş yerindeyse |
| Sanal kart fiziksel iş yerinde | RET | Sanal kartla e-ticaret dışındaki fiziksel bir iş yerinde ödeme denenirse |
| Havale günlük limiti | RET | Hesabın o günkü havaleleri 50.000 TL'yi aşacaksa |
| Aktarım işlem limiti | RET | Yatırım platformuyla tek aktarım 300.000 TL'yi aşıyorsa |
| Aktarım günlük limiti | RET | O günkü gönderimler ya da çekimler 300.000 TL'yi aşacaksa |
| Olağandışı tutar | UYARI | Tutar, son 90 gündeki aynı kategori harcamalarının (havalede havalelerin) ortalamasının 5 katından fazlaysa; kategoride geçmiş azsa bütün kart harcamalarının 10 katından fazlaysa |
| Sık işlem | UYARI | Son 10 dakikada 5'ten fazla işlem varsa |
| Gece yüksek tutar | UYARI | 00:00–05:59 arasında 5.000 TL ve üstü |
| Tekrarlı havale | UYARI | Aynı alıcıya 1 saat içinde 3. havale |

- **RET:** işlem ve gerekçesi kaydedilir, para hareket etmez.
- **UYARI:** işlem gerçekleşir ama işaretlenir ve müşteriye bildirim gider.

Para hareketleri **çift taraflı** kaydedilir: her işlemin kayıtlarının toplamı sıfırdır ve bütün hesapların bakiyelerinin toplamı her an sıfırdır. Tutarlar tam sayı kuruş olarak tutulur. Vadesiz hesabın eksiye düşmemesi ve kredi limitinin aşılmaması ayrıca veritabanı kısıtlarıyla da güvence altındadır.

## Veri üretimi

`backend/uretici.py` bütün bankayı tek bir tohumdan üretir; aynı tohum her seferinde aynı sonucu verir.

- **Müşteriler:** 1.000 kişi. Ad, soyad ve şehir listelerden rastgele birleştirilir. Beş profil vardır: öğrenci, beyaz yaka, mavi yaka, esnaf ve emekli. Gelir, harcama sıklığı, kategori alışkanlıkları ve kredi kartı sahipliği profile göre değişir.
- **Harcama dengesi:** kart harcaması kişinin gelirinden fatura, kira ve harçlık düşüldükten sonra kalana göre belirlenir. Her müşterinin elinde tutmaya çalıştığı bir para vardır; fazlası varsa daha çok, azı varsa daha az harcar. Böylece bakiyeler ne sıfıra yapışır ne de sınırsız büyür.
- **Düzenli olaylar:** maaş ve emekli maaşı belirli günlerde yatar, esnaf haftalık gelir alır, öğrenciye ailesinden harçlık gelir. Fatura ve kira ayın belirli günlerinde ödenir; doğalgaz faturası kışın artar.
- **Kart harcamaları:** kategoriye göre tutar (lognormal dağılım) ve saat dağılımı kullanılır; hafta sonu farkı vardır.
- **Tanıdık ağı:** müşteriler aile, arkadaş, iş arkadaşı ve ev sahibi ilişkileriyle birbirine bağlıdır. Havaleler çoğunlukla bu ağ içinde olur.
- **Kartlar:** süresi dolan kartlar yenilenir, kaybolan kartlar kapatılıp yenisi verilir.
- **Kasıtlı uygunsuz işlemler:** uyarı akışı boş kalmasın diye küçük bir oranda üretilir. Örnekler: gece yüksek tutarlı alışveriş, kısa sürede art arda harcama, olağandışı büyük ödeme, eski kartla deneme.

Bir yıllık geçmiş yaklaşık 700 bin işlem üretir. Bunların yaklaşık %0,7'si reddedilir, %0,6'sı uyarı alır. Veritabanı yaklaşık 195 MB tutar ve üretimi birkaç dakika sürer.

**Kurgusal veri biçimleri:**
- Hesap numaraları `SIM-1000-000123` biçimindedir; gerçek bir IBAN'a benzemez.
- Kart numaraları 9 ile başlar ve Luhn kontrolünden bilerek geçmez.
- İş yerleri genel kelimelerden türetilir; fatura kurumları "Örnek …" adını taşır, işverenler sektör adıyla temsil edilir.

## Canlı simülasyon ve kalıcılık

- Geçmiş, Docker imajı derlenirken bir kez üretilir. Geçmişin bittiği an sabittir (`uretici.py` içindeki `VARSAYILAN_BASLANGIC`).
- Yayında derleme, geçmişi olay günlüğündeki ziyaretçi olaylarıyla birlikte derleme gününün başına kadar ilerletir (`ilerlet.py`). Böylece açılışta işlenecek süre, son derlemeden bu yana geçen süreyle sınırlı kalır.
- Sunucu her açılışta bu dosyanın bir kopyasıyla başlar, aradaki süreyi bellekte işleyerek şimdiye yetişir, sonra gerçek zamanla devam eder. Bellek sınırı dar bir sunucuda `BELLEKTE_YETIS=0` ile yetişme doğrudan dosya üzerinde yapılır.
- Ziyaretçi olayları (müşteri açma, havale, kart harcaması, kart durumu…) bir **olay günlüğüne** yazılır. Yeniden açılışta bu olaylar simülasyonun kendi olaylarıyla zaman sırasına göre yeniden oynatılır.
- Planlama ve uygulama tekrarlanabilir olduğu için sonuç, sunucu hiç kapanmamış gibi aynı çıkar. Bu, testlerle denetlenir.
- **Olay günlüğünün yeri:** `DATABASE_URL` tanımlıysa günlük Postgres'te tutulur (ör. Neon). Tanımlı değilse yerel bir SQLite dosyası kullanılır.
- **Günlüğe ulaşılamazsa** site kapanmaz: panel ve simülasyon çalışır, ziyaretçi işlemleri durur. Açılışta ulaşılamadıysa sunucu yeniden başlatılınca, çalışırken koptuysa bağlantı gelince işlemler yeniden kabul edilir.
- **Kişisel veri tutulmaz:** ziyaretçinin anahtarı tarayıcısında saklanır; sunucu yalnızca anahtarın SHA-256 özetini tutar.

## Teknoloji

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 8, Recharts, Vitest
- **Backend:** Python 3.12, FastAPI, SQLite (WAL), psycopg (olay günlüğü için Postgres), unittest
- **Yayın:** tek Docker imajı (arayüz derlenir, FastAPI hem API'yi hem arayüzü sunar) ve Render Blueprint (`render.yaml`)

## Geliştirme

```bash
# Backend
cd backend
pip install -r requirements.txt
python uretici.py                          # 1.000 müşteri, 365 gün (birkaç dakika)
python uretici.py --musteri 100 --gun 60   # hızlı deneme için küçük dünya
python -m uvicorn main:app --reload

# Frontend (ayrı terminalde)
cd frontend
npm install
npm run dev    # /api istekleri 8000 portundaki backend'e yönlendirilir
```

## Masaüstü uygulaması (Windows)

Uygulama, terminal komutu gerektirmeden kendi penceresinde açılan bir Windows uygulaması olarak da derlenebilir. Sunucu aynı süreç içinde arka planda çalışır; arayüz Windows'un WebView2 bileşeniyle gösterilir. Pencere kapanınca sunucu da durur.

```bash
pip install -r backend/requirements.txt -r masaustu/requirements.txt
python masaustu/derle.py
```

- **Çıktı:** `masaustu/dist/BankaSimulasyonu/BankaSimulasyonu.exe` (klasör yaklaşık 215 MB, tek parça halinde taşınabilir).
- **Kaynak koddan çalıştırma:** derlemeden denemek için `python masaustu/baslat.py`.
- **Veriler:** `%LOCALAPPDATA%\BankaSimulasyonu` klasöründe tutulur: çalışma veritabanı, ziyaretçi olay günlüğü, pencerenin tarayıcı verileri (sanal müşterinin anahtarı) ve günlük dosyası. Sanal müşteri bir sonraki açılışta da durur.
- **Port:** uygulama `127.0.0.1:47615` adresini kullanır; adres sabittir, çünkü müşteri anahtarı adrese bağlı saklanır. Yatırım platformu da bu adrese izin verir.
- **Yatırım sayfası** platformu internetten gösterir; bankanın geri kalanı internetsiz çalışır.

## Testler

```bash
cd backend && python -m unittest discover
cd frontend && npm run lint && npm test && npm run build

# Uçtan uca (arayüz derlenmiş olmalı)
cd uctan-uca && npm install && npx playwright install chromium && npm test
```

Uçtan uca testler (`uctan-uca/`), gerçek sunucuyu küçük bir dünyayla başlatıp sayfaları gerçek bir tarayıcıda kullanır: müşteri açma, havale, reddedilen işlemler, kart kapatma, kart borcu, bildirimler, yatırım hesabına aktarım, panel ve telefon genişliği. Aktarım testleri için arayüz `VITE_YATIRIM_PLATFORMU_ADRESI=http://yatirim.test` ile derlenmiş olmalıdır; yerelde değilse atlanırlar. `TARAYICI=msedge` veya `TARAYICI=chrome` ile bilgisayarda kurulu tarayıcı kullanılabilir. Yereldeki veritabanına ve ziyaretçi günlüğüne dokunmazlar.

Backend testleri şunları denetler:
- işlem motorunun her kuralını
- defterin tutarlılığını
- üreticinin tekrarlanabilirliğini
- simülasyonun saat nasıl ilerletilirse ilerletilsin aynı sonucu verdiğini
- sunucu yeniden açıldığında ziyaretçi işlemlerinin birebir geri geldiğini
- derlemede ilerletilmiş veritabanıyla açılan sunucunun, hiç kapanmamış bir sunucuyla aynı durumda olduğunu
- API uçlarını

Postgres günlüğünün testi yalnızca `TEST_DATABASE_URL` verilirse çalışır. CI ayrıca Docker imajını derleyip 512 MB bellek sınırıyla çalıştırır ve temel uçları dener.

## Yayın (Render ve Neon)

1. Neon'da ücretsiz bir Postgres projesi aç (bölge: Frankfurt) ve bağlantı adresini (`postgresql://…?sslmode=require`) kopyala.
2. Render'da **New → Blueprint** ile bu depoyu seç. `render.yaml` servisi Frankfurt bölgesinde tanımlar.
3. `DATABASE_URL` alanına Neon bağlantı adresini gir. Boş bırakılırsa ziyaretçi işlemleri sunucu her yeniden açıldığında sıfırlanır.
4. Servisin **Environment → Secret Files** bölümüne `database_url` adlı bir gizli dosya ekle ve içine aynı adresi yaz. Derleme, geçmişi bu adresle o güne kadar ilerletir; adres imaja yazılmaz. Eklenmezse site yine çalışır, yalnızca açılışta işlenecek süre zamanla uzar. Dosya sonradan eklenir veya değiştirilirse **Clear build cache & deploy** ile derlenmelidir; yoksa ilerletme adımı önbellekten gelir.
5. İlk derleme, bir yıllık geçmişi ürettiği için 10–15 dakika sürer.

**Haftalık yeniden derleme:** `.github/workflows/haftalik-derleme.yml` her pazartesi Render'da önbelleği temizleyerek yeniden derleme başlatır; böylece açılışta işlenecek süre en fazla bir hafta olur. Çalışması için GitHub deposunun **Settings → Secrets and variables → Actions** bölümüne iki sır eklenir:
- `RENDER_API_KEY`: Render hesap ayarlarından oluşturulan API anahtarı
- `RENDER_SERVIS_ID`: servisin kimliği (`srv-…`; servis sayfasının adresinde görünür)

İş, **Actions** sekmesinden elle de çalıştırılabilir. GitHub, 60 gün hiç etkinlik olmayan depolarda zamanlanmış işleri durdurur.

Render'ın ücretsiz planında site 15 dakika ziyaret olmazsa uyur. İlk açılışta sunucu aradaki süreyi işleyerek yetişir; bu sırada sayfalar açılır ama ziyaretçi işlemleri kabul edilmez. Ücretsiz planın işlemcisinde yetişme, işlenecek her gün için yaklaşık 5 saniye sürer.

## Yatırım hesabı bağlantısı

Banka, ayrı çalışan bir yatırım platformuyla para aktarabilir. Platform, Yatırım sayfasında bir çerçeve içinde gösterilir; iki taraf `postMessage` ile konuşur ve yalnızca birbirlerinin adresinden gelen mesajı kabul eder (`frontend/src/disHesap.js`). Platformun adresi derlemede `VITE_YATIRIM_PLATFORMU_ADRESI` ile verilir; verilmezse yatırım hesabı "bağlı değil" olarak görünür.

- **Her müşterinin kendi yatırım hesabı vardır.** Banka, müşterinin anahtarından tek yönlü türetilmiş bir yatırım anahtarı verir; platform bundan banka anahtarını bulamaz.
- **Her aktarımın tek kullanımlık bir kimliği vardır;** aynı kimlik iki tarafta da yalnızca bir kez işlenir.
- **Gönderim:** para bankadan düşer ve aktarım bekler; platform işlediğini bildirince tamamlanır.
- **Çekim:** bankada kayıt açılır, kullanıcı platformda onaylar; platform nakdi düştüğünü bildirince para hesaba yazılır.
- **Yarım kalırsa** (sayfadan çıkıldı, yanıt gelmedi) aktarım bekler. "Sürdür" ve "Geri al" önce platforma sorar; sonuç kesinleşmeden para oynamaz.
- **Limit:** tek seferde ve her yönde günde en fazla 300.000 TL.
- **Sınır:** platformun nakdi kullanıcının tarayıcısında hesaplanır, banka onu doğrulayamaz. Bankada zorlanan kural limitlerdir.

## Yasal bildirim

- Bu proje eğitim amaçlı, ticari olmayan bir simülasyondur. Bankacılık hizmeti sunmaz, mevduat kabul etmez, ödeme işlemi yapmaz.
- Uygulamadaki bütün kişiler, hesaplar, kartlar, iş yerleri ve kurumlar kurgusaldır. Gerçek kişi veya kurumlarla benzerlik tesadüfidir.
- Ziyaretçilerden kişisel veri istenmez ve toplanmaz.
- Site arama motorlarına kapalıdır (`robots.txt` ve `noindex`).
