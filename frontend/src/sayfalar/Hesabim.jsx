import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { ApiHatasi, anahtariOku, anahtariYaz, apiAl, apiGonder } from '../api.js';
import { yenileriBasaEkle } from '../bicim.js';
// Etiket alanlarını yüklü hareketlerle birleştirmek için.
import { etiketleriBirlestir } from '../etiketler.js';
// Sanal müşteriyi unutma işlemi için uygulama içi onay penceresi içe aktarılır.
import OnayPenceresi from '../bilesenler/OnayPenceresi.jsx';
import { HataKutusu, Yukleniyor } from '../bilesenler/ortak.jsx';
import HosGeldin from './hesabim/HosGeldin.jsx';
// Vadesiz hesap takma adı yönetim kartı Hesabım sayfasına eklenir.
// Kumbara birikim kartı Hesabım sayfasına eklenir.
// Para isteme ve bölüştürme kartı Hesabım sayfasına eklenir.
// Düzenli ödeme ve otomatik fatura talimatları kartı Hesabım sayfasına eklenir.
// Vadeli mevduat kartı Hesabım sayfasına eklenir.
// Kredi hesaplayıcı kartı Hesabım sayfasına eklenir.
// Aylık kategori bütçesi kartı Hesabım sayfasına eklenir.
// Şüpheli işlemlerde onay bekleyen havaleler kartı Hesabım sayfasına eklenir.

const SAYFA = 30;
// Simülasyondaki diğer müşteriler zaman zaman para gönderdiği için sayfa arada bir yenilenir.
const YENILEME_ARALIGI_MS = 15_000;

// Harcama analizi de sayfayla birlikte yenilenir.
// Para istekleri ve düzenli ödeme talimatları da sayfayla birlikte getirilir.
// Vadeli mevduat seçenekleri ve hesapları da sayfayla birlikte getirilir.
// Onay bekleyen şüpheli işlemler de sayfayla birlikte getirilir.
// Kredi kartı ekstresi de sayfayla birlikte getirilir; kredi kartı yoksa 404 null olarak karşılanır.
const ekstreGetir = () =>
  apiAl('/api/ben/ekstre').catch((e) => (e instanceof ApiHatasi && e.durum === 404 ? null : Promise.reject(e)));

// Kredi notu ve ihtiyaç kredisi verisi sayfayla birlikte getirilir.
const krediGetir = () =>
  apiAl('/api/ben/kredi').catch((e) => (e instanceof ApiHatasi && e.durum === 404 ? null : Promise.reject(e)));

const getir = () =>
  Promise.all([
    apiAl('/api/ben'),
    apiAl(`/api/ben/hareketler?adet=${SAYFA}`),
    apiAl('/api/ben/harcama-analizi'),
    apiAl('/api/ben/istekler'),
    apiAl('/api/ben/talimatlar'),
    apiAl('/api/ben/vadeli'),
    apiAl('/api/ben/bekleyen-islemler'),
    ekstreGetir(),
    krediGetir(),
  ]);

// Bakiyenin altındaki hızlı işlemler. İlk üçü aşağıdaki formun ilgili sekmesini açar.
// Hesabım alt bölümleri için dikey menü ve mobil sekme şeridi tanımları.
const BOLUMLER = [
  { yol: '/', ad: 'Özet', cizim: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { yol: '/hesaplar', ad: 'Hesaplar', cizim: 'M3 7h18M3 12h18M3 17h12' },
  { yol: '/kartlar', ad: 'Kartlar', cizim: 'M3 6h18v12H3zM3 10.5h18' },
  { yol: '/odemeler', ad: 'Ödemeler', cizim: 'M6 18 18 6M9 6h9v9' },
  { yol: '/birikim', ad: 'Birikim', cizim: 'M12 3v18M5 10l7-7 7 7' },
  // Kredi notu ve ihtiyaç kredisi bölümü menü öğesi.
  { yol: '/krediler', ad: 'Krediler', cizim: 'M3 7h18v10H3zM12 12a2 2 0 1 0 0 .01M6 12h.01M18 12h.01' },
  // Serbest çalışan programı menü öğesi.
  { yol: '/serbest', ad: 'Serbest Çalışan', cizim: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16' },
  { yol: '/doviz', ad: 'Döviz ve Altın', cizim: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
  { yol: '/guvenlik', ad: 'Güvenlik', cizim: 'M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z' },
];

// Giriş kaydının oturum başına bir kez gönderildiğini izleyen anahtar.
const OTURUM_KAYIT_ANAHTARI = 'banka_oturum_kaydedildi';

// Bölüm menüsü öğelerinin ortak simgesi.
function BolumSimgesi({ cizim }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={cizim} />
    </svg>
  );
}

const masaustuMenuSinifi = ({ isActive }) =>
  `flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition-colors ${
    isActive
      ? 'bg-teal-700 font-semibold text-white dark:bg-teal-600'
      : 'font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
  }`;

const mobilSekmeSinifi = ({ isActive }) =>
  `flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors ${
    isActive
      ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
      : 'font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
  }`;

// Ziyaretçinin kendi sanal müşterisinin sayfası.
export default function Hesabim() {
  const [anahtar, setAnahtar] = useState(anahtariOku);
  const [ben, setBen] = useState(null);
  const [hareketler, setHareketler] = useState([]);
  const [analiz, setAnaliz] = useState(null);
  // Gelen ve giden para istekleri durumu.
  const [istekler, setIstekler] = useState(null);
  // Yürürlükteki düzenli ödeme talimatları listesi.
  const [talimatlar, setTalimatlar] = useState([]);
  // Vadeli mevduat seçenekleri ve hesap listesi durumu.
  const [vadeli, setVadeli] = useState(null);
  // Onay bekleyen ve son sonuçlanan şüpheli havale kayıtları.
  const [bekleyenIslemler, setBekleyenIslemler] = useState([]);
  // Kredi kartı ekstresi ve taksit verisi durumu.
  const [ekstre, setEkstre] = useState(null);
  // Kredi notu ve ihtiyaç kredisi verisi durumu.
  const [kredi, setKredi] = useState(null);
  const [sonaGelindi, setSonaGelindi] = useState(false);
  const [eskilerYukleniyor, setEskilerYukleniyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [not, setNot] = useState(null);
  const [olusturuluyor, setOlusturuluyor] = useState(false);
  // Sanal müşteriyi unutma onay penceresinin açıklık durumu tutulur.
  const [unutOnayAcik, setUnutOnayAcik] = useState(false);
  // Giriş kaydının oturum başına bir kez yazılması ve Son girişler kartının yenilenmesi için durumlar.
  const [oturumSayaci, setOturumSayaci] = useState(0);
  const oturumKaydedilenRef = useRef(null);

  // Para istekleri ve talimatları yenileme yanıtıyla güncellenir.
  // Vadeli mevduat verisi de yenileme yanıtıyla güncellenir.
  // Onay bekleyen işlemler listesi de yenileme yanıtıyla güncellenir.
  // Kredi kartı ekstresi verisi de yenileme yanıtıyla güncellenir.
  // Kredi notu ve ihtiyaç kredisi verisi de yenileme yanıtıyla güncellenir.
  const uygula = useCallback(
    ([yeniBen, ilkSayfa, yeniAnaliz, yeniIstekler, yeniTalimatlar, yeniVadeli, yeniBekleyenler, yeniEkstre, yeniKredi]) => {
      setBen(yeniBen);
      setAnaliz(yeniAnaliz);
      setIstekler(yeniIstekler);
      setTalimatlar(yeniTalimatlar);
      setVadeli(yeniVadeli);
      setBekleyenIslemler(yeniBekleyenler ?? []);
      setEkstre(yeniEkstre ?? null);
      setKredi(yeniKredi ?? null);
      setHareketler((onceki) => yenileriBasaEkle(onceki, ilkSayfa));
      if (ilkSayfa.length < SAYFA) setSonaGelindi(true);
      setHata(null);
    },
    [],
  );

  const hatayiIsle = useCallback((e) => {
    if (e instanceof ApiHatasi && e.durum === 401) {
      // Anahtar sunucuda tanınmıyorsa (ör. simülasyon sıfırlandıysa) yeni müşteri açılması önerilir.
      anahtariYaz(null);
      setAnahtar(null);
      setBen(null);
      // Oturum geçersizleştiğinde ekstre durumu temizlenir.
      setEkstre(null);
      // Oturum geçersizleştiğinde kredi durumu temizlenir.
      setKredi(null);
      setNot('Önceki sanal müşterine ulaşılamadı. Yeni bir müşteri oluşturabilirsin.');
    } else {
      setHata(e.message);
    }
  }, []);

  const yenile = useCallback(() => getir().then(uygula, hatayiIsle), [uygula, hatayiIsle]);

  useEffect(() => {
    if (!anahtar) return undefined;
    let iptal = false;
    const calis = () =>
      getir().then(
        (veri) => !iptal && uygula(veri),
        (e) => !iptal && hatayiIsle(e),
      );
    calis();
    const zamanlayici = setInterval(calis, YENILEME_ARALIGI_MS);
    return () => {
      iptal = true;
      clearInterval(zamanlayici);
    };
  }, [anahtar, uygula, hatayiIsle]);

  // Müşteri yüklendikten sonra oturum başına bir kez giriş kaydı oluşturur.
  useEffect(() => {
    if (!anahtar || !ben) return;
    try {
      if (sessionStorage.getItem(OTURUM_KAYIT_ANAHTARI) === anahtar) return;
    } catch {
      // depolama kapalıysa bellek içi işaretle devam edilir
    }
    if (oturumKaydedilenRef.current === anahtar) return;
    oturumKaydedilenRef.current = anahtar;
    apiGonder('/api/ben/oturum')
      .then(() => {
        try {
          sessionStorage.setItem(OTURUM_KAYIT_ANAHTARI, anahtar);
        } catch {
          // depolama kapalıysa sessizce devam edilir
        }
        setOturumSayaci((s) => s + 1);
      })
      .catch(() => {
        oturumKaydedilenRef.current = null;
      });
  }, [anahtar, ben]);

  // hazirGecmis verilirse boş müşteri yerine geçmişi simülasyonda oluşmuş bir müşteri devralınır.
  const olustur = async (hazirGecmis = false) => {
    setOlusturuluyor(true);
    setHata(null);
    try {
      const { anahtar: yeniAnahtar } = await apiGonder('/api/ziyaretci', hazirGecmis === true ? { hazir_gecmis: true } : undefined);
      anahtariYaz(yeniAnahtar);
      setHareketler([]);
      setSonaGelindi(false);
      setNot(null);
      setAnahtar(yeniAnahtar);
    } catch (e) {
      setHata(e.message);
    } finally {
      setOlusturuluyor(false);
    }
  };

  // Etiket ya da kural değişince en yeni 100 hareketin etiketleri yenilenir; daha eskiler bir sonraki açılışta güncellenir.
  const etiketleriTazele = async () => {
    try {
      const yeni = await apiAl('/api/ben/hareketler?adet=100');
      setHareketler((onceki) => etiketleriBirlestir(onceki, yeni));
    } catch {
      // Yenileme başarısızsa etiketler sonraki otomatik yenilemede düzelir.
    }
  };

  const dahaFazla = async () => {
    const enEski = hareketler[hareketler.length - 1];
    setEskilerYukleniyor(true);
    try {
      const eskiler = await apiAl(`/api/ben/hareketler?adet=${SAYFA}&once=${enEski.id}`);
      setHareketler((onceki) => [...onceki, ...eskiler.filter((k) => k.id < onceki[onceki.length - 1].id)]);
      if (eskiler.length < SAYFA) setSonaGelindi(true);
    } catch (e) {
      setHata(e.message);
    } finally {
      setEskilerYukleniyor(false);
    }
  };

  // Sanal müşteriyi unutma işlemi tarayıcı confirm yerine uygulama içi onay penceresini açar.
  const cik = () => {
    setUnutOnayAcik(true);
  };

  // Onaylanan sanal müşteri unutma işlemini gerçekleştirir ve yerel oturum durumunu temizler.
  const musteriyiUnut = () => {
    setUnutOnayAcik(false);
    anahtariYaz(null);
    setAnahtar(null);
    setBen(null);
    setHareketler([]);
    // Müşteri unutulduğunda istek ve talimat listeleri temizlenir.
    setIstekler(null);
    setTalimatlar([]);
    // Müşteri unutulduğunda vadeli mevduat verisi temizlenir.
    setVadeli(null);
    // Müşteri unutulduğunda bekleyen işlemler listesi temizlenir.
    setBekleyenIslemler([]);
    // Müşteri unutulduğunda kredi kartı ekstresi verisi temizlenir.
    setEkstre(null);
    // Müşteri unutulduğunda kredi verisi temizlenir.
    setKredi(null);
    // Müşteri unutulduğunda oturum kaydı işareti de sıfırlanır.
    oturumKaydedilenRef.current = null;
    try {
      sessionStorage.removeItem(OTURUM_KAYIT_ANAHTARI);
    } catch {
      // depolama kapalıysa yoksayılır
    }
  };

  if (!anahtar) return <HosGeldin olustur={olustur} bekliyor={olusturuluyor} hata={hata} not={not} />;
  if (!ben) return hata ? <HataKutusu mesaj={hata} tekrarDene={yenile} /> : <Yukleniyor metin="Hesabın yükleniyor…" />;

  // Hesabım alt bölümleri arasında paylaşılan veri bağlamı.
  const baglam = {
    // Etiket değişince yüklü hareketlerin etiketleri sunucudan yenilenir.
    etiketleriTazele,
    ben,
    hareketler,
    analiz,
    istekler,
    talimatlar,
    vadeli,
    bekleyenIslemler,
    // Kredi kartı ekstresi verisi alt bölümlerle paylaşılır.
    ekstre,
    // Kredi notu ve ihtiyaç kredisi verisi alt bölümlerle paylaşılır.
    kredi,
    sonaGelindi,
    eskilerYukleniyor,
    dahaFazla,
    yenile,
    cik,
    oturumSayaci,
  };

  return (
    <div className="min-w-0">
      {/* Mobilde üstte yatay kaydırılabilir bölüm sekme şeridi. */}
      <nav aria-label="Hesabım bölümleri" className="mb-5 w-full max-w-full overflow-x-auto pb-1 lg:hidden">
        <div className="flex w-max gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800">
          {BOLUMLER.map((b) => (
            <NavLink key={b.yol} to={b.yol} end={b.yol === '/'} className={mobilSekmeSinifi}>
              <BolumSimgesi cizim={b.cizim} />
              <span>{b.ad}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Masaüstünde solda dikey bölüm menüsü, sağda seçili bölüm içeriği. */}
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            <nav aria-label="Hesabım bölümleri" className="space-y-1 rounded-3xl bg-white p-2 dark:bg-slate-900">
              {BOLUMLER.map((b) => (
                <NavLink key={b.yol} to={b.yol} end={b.yol === '/'} className={masaustuMenuSinifi}>
                  <BolumSimgesi cizim={b.cizim} />
                  <span>{b.ad}</span>
                </NavLink>
              ))}
            </nav>
            <button type="button" onClick={cik} className="px-3 text-xs text-slate-500 underline dark:text-slate-400">
              Bu tarayıcıda sanal müşterimi unut
            </button>
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          {hata && <HataKutusu mesaj={hata} tekrarDene={yenile} />}
          {/* Onay bekleyen şüpheli işlemler varsa sayfanın üstünde dikkat çeken kart olarak gösterilir. */}
          {/* Bekleyen işlemler forma da verilir; karttan onaylanan havalenin kutusu formda kapanır. */}
          {/* Vadeli mevduat açma, canlı getiri önizleme ve hesap bozma kartı. */}
          {/* Para isteme, hesap bölüştürme ve istek yanıtlama kartı. */}
          {/* Düzenli havale ve otomatik fatura talimatları kartı. */}
          {/* KKDF ve BSMV dahil tüketici kredisi hesaplayıcı kartı. */}
          {/* Aylık kart harcaması kategori bütçeleri ve ilerleme çubukları kartı. */}
          {/* Kumbara birikim, para üstü ve hedef kartı. */}
          {/* Müşterinin takma adını tanımlama, değiştirme ve kaldırma kartı. */}
          {/* Yatırım hesabının kendi sayfası var. */}
          {/* Bölüm parçası inerken yalnızca içerik alanında yükleniyor gösterilir; menü yerinde kalır. */}
          <Suspense fallback={<Yukleniyor />}>
            <Outlet context={baglam} />
          </Suspense>
        </div>
      </div>
      {/* Sanal müşteriyi unutma onay penceresi. */}
      <OnayPenceresi
        acik={unutOnayAcik}
        baslik="Sanal müşteriyi unut"
        aciklama="Bu tarayıcı sanal müşterini unutacak. Anahtarı kaydetmediysen bu müşteriye bir daha ulaşamazsın."
        onaylaMetni="Müşteriyi unut"
        tehlikeli
        onayla={musteriyiUnut}
        kapat={() => setUnutOnayAcik(false)}
      />
    </div>
  );
}
