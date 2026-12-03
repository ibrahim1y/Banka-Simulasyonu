import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiHatasi, anahtariOku, anahtariYaz, apiAl, apiGonder } from '../api.js';
import { PROFILLER, etiket, yenileriBasaEkle } from '../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../bilesenler/ortak.jsx';
import Bildirimler from './hesabim/Bildirimler.jsx';
import HarcamaAnalizi from './hesabim/HarcamaAnalizi.jsx';
import Hareketler from './hesabim/Hareketler.jsx';
import { KrediOzeti, VadesizBakiye } from './hesabim/Hesaplarim.jsx';
import HosGeldin from './hesabim/HosGeldin.jsx';
import IslemFormlari from './hesabim/IslemFormlari.jsx';
import Kartlarim from './hesabim/Kartlarim.jsx';
// Vadesiz hesap takma adı yönetim kartı Hesabım sayfasına eklenir.
import TakmaAdKarti from './hesabim/TakmaAdKarti.jsx';
// Kumbara birikim kartı Hesabım sayfasına eklenir.
import Kumbara from './hesabim/Kumbara.jsx';
// Para isteme ve bölüştürme kartı Hesabım sayfasına eklenir.
import ParaIste from './hesabim/ParaIste.jsx';
// Düzenli ödeme ve otomatik fatura talimatları kartı Hesabım sayfasına eklenir.
import DuzenliOdemeler from './hesabim/DuzenliOdemeler.jsx';
// Vadeli mevduat kartı Hesabım sayfasına eklenir.
import VadeliMevduat from './hesabim/VadeliMevduat.jsx';
// Kredi hesaplayıcı kartı Hesabım sayfasına eklenir.
import KrediHesaplayici from './hesabim/KrediHesaplayici.jsx';
// Aylık kategori bütçesi kartı Hesabım sayfasına eklenir.
import Butceler from './hesabim/Butceler.jsx';
// Şüpheli işlemlerde onay bekleyen havaleler kartı Hesabım sayfasına eklenir.
import BekleyenIslemler from './hesabim/BekleyenIslemler.jsx';
// Dolandırıcılık senaryoları güvenlik eğitimi kartı Hesabım sayfasına eklenir.
import GuvenlikEgitimi from './hesabim/GuvenlikEgitimi.jsx';

const SAYFA = 30;
// Simülasyondaki diğer müşteriler zaman zaman para gönderdiği için sayfa arada bir yenilenir.
const YENILEME_ARALIGI_MS = 15_000;

// Harcama analizi de sayfayla birlikte yenilenir.
// Para istekleri ve düzenli ödeme talimatları da sayfayla birlikte getirilir.
// Vadeli mevduat seçenekleri ve hesapları da sayfayla birlikte getirilir.
// Onay bekleyen şüpheli işlemler de sayfayla birlikte getirilir.
const getir = () =>
  Promise.all([
    apiAl('/api/ben'),
    apiAl(`/api/ben/hareketler?adet=${SAYFA}`),
    apiAl('/api/ben/harcama-analizi'),
    apiAl('/api/ben/istekler'),
    apiAl('/api/ben/talimatlar'),
    apiAl('/api/ben/vadeli'),
    apiAl('/api/ben/bekleyen-islemler'),
  ]);

// Bakiyenin altındaki hızlı işlemler. İlk üçü aşağıdaki formun ilgili sekmesini açar.
const HIZLI_ISLEMLER = [
  { kod: 'havale', ad: 'Para gönder', cizim: 'M6 18 18 6M9 6h9v9' },
  { kod: 'kart', ad: 'Kartla öde', cizim: 'M3 6h18v12H3zM3 10.5h18' },
  { kod: 'borc', ad: 'Borç öde', cizim: 'M5 12.5l4.5 4.5L19 7' },
];

function YuvarlakSimge({ cizim, vurgulu }) {
  return (
    <span className={`flex size-15 items-center justify-center rounded-full transition-colors ${vurgulu ? 'bg-teal-700 text-white group-hover:bg-teal-800 dark:bg-teal-600' : 'bg-slate-200 group-hover:bg-slate-300 dark:bg-slate-800 dark:group-hover:bg-slate-700'}`}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={cizim} />
      </svg>
    </span>
  );
}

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
  const [sonaGelindi, setSonaGelindi] = useState(false);
  const [eskilerYukleniyor, setEskilerYukleniyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [not, setNot] = useState(null);
  const [olusturuluyor, setOlusturuluyor] = useState(false);
  const [sekme, setSekme] = useState('havale');
  const formlar = useRef(null);

  // Para istekleri ve talimatları yenileme yanıtıyla güncellenir.
  // Vadeli mevduat verisi de yenileme yanıtıyla güncellenir.
  // Onay bekleyen işlemler listesi de yenileme yanıtıyla güncellenir.
  const uygula = useCallback(
    ([yeniBen, ilkSayfa, yeniAnaliz, yeniIstekler, yeniTalimatlar, yeniVadeli, yeniBekleyenler]) => {
      setBen(yeniBen);
      setAnaliz(yeniAnaliz);
      setIstekler(yeniIstekler);
      setTalimatlar(yeniTalimatlar);
      setVadeli(yeniVadeli);
      setBekleyenIslemler(yeniBekleyenler ?? []);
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

  const olustur = async () => {
    setOlusturuluyor(true);
    setHata(null);
    try {
      const { anahtar: yeniAnahtar } = await apiGonder('/api/ziyaretci');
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

  const cik = () => {
    if (!window.confirm('Bu tarayıcı sanal müşterini unutacak. Anahtarı kaydetmediysen bu müşteriye bir daha ulaşamazsın. Devam edilsin mi?')) return;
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
  };

  if (!anahtar) return <HosGeldin olustur={olustur} bekliyor={olusturuluyor} hata={hata} not={not} />;
  if (!ben) return hata ? <HataKutusu mesaj={hata} tekrarDene={yenile} /> : <Yukleniyor metin="Hesabın yükleniyor…" />;

  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const islemAc = (kod) => {
    setSekme(kod);
    formlar.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const hizliSinif = 'group flex flex-col items-center gap-2 text-center text-[13px] font-medium sm:text-sm';

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">
            Merhaba, {ben.ad} {ben.soyad}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {ben.sehir} · {etiket(PROFILLER, ben.profil)} · kurgusal müşteri
          </p>
        </div>
        <Bildirimler okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
      </div>
      {hata && <HataKutusu mesaj={hata} tekrarDene={yenile} />}
      {/* Onay bekleyen şüpheli işlemler varsa sayfanın üstünde dikkat çeken kart olarak gösterilir. */}
      <BekleyenIslemler bekleyenler={bekleyenIslemler} simdi={ben.simdi} yenile={yenile} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-12">
        <div className="min-w-0 space-y-8">
          <VadesizBakiye hesap={vadesiz} />
          <div className="grid max-w-md grid-cols-4 gap-2">
            {HIZLI_ISLEMLER.map((i) => (
              <button key={i.kod} type="button" onClick={() => islemAc(i.kod)} className={hizliSinif}>
                <YuvarlakSimge cizim={i.cizim} vurgulu={i.kod === 'havale'} />
                {i.ad}
              </button>
            ))}
            <Link to="/yatirim" className={hizliSinif}>
              <YuvarlakSimge cizim="M3 17l6-6 4 4 8-9" />
              Yatırım yap
            </Link>
          </div>
          <div ref={formlar}>
            {/* Bekleyen işlemler forma da verilir; karttan onaylanan havalenin kutusu formda kapanır. */}
            <IslemFormlari ben={ben} yenile={yenile} sekme={sekme} setSekme={setSekme} bekleyenler={bekleyenIslemler} />
          </div>
          {/* Vadeli mevduat açma, canlı getiri önizleme ve hesap bozma kartı. */}
          <VadeliMevduat vadeli={vadeli} vadesiz={vadesiz} yenile={yenile} />
          {/* Para isteme, hesap bölüştürme ve istek yanıtlama kartı. */}
          <ParaIste ben={ben} istekler={istekler} yenile={yenile} />
          {/* Düzenli havale ve otomatik fatura talimatları kartı. */}
          <DuzenliOdemeler ben={ben} talimatlar={talimatlar} yenile={yenile} />
          {/* KKDF ve BSMV dahil tüketici kredisi hesaplayıcı kartı. */}
          <KrediHesaplayici />
          {/* Aylık kart harcaması kategori bütçeleri ve ilerleme çubukları kartı. */}
          <Butceler butceler={ben.butceler} yenile={yenile} />
          <HarcamaAnalizi analiz={analiz} />
          <Hareketler
            hareketler={hareketler}
            musteriId={ben.id}
            dahaFazla={dahaFazla}
            sonaGelindi={sonaGelindi}
            yukleniyor={eskilerYukleniyor}
          />
          {/* Kurgusal dolandırıcılık senaryoları ve temel güvenlik kuralları kartı. */}
          <GuvenlikEgitimi />
        </div>
        <div className="min-w-0 space-y-5">
          <Kartlarim kartlar={ben.kartlar} limitAraligi={ben.kart_limit_araligi} yenile={yenile} />
          {kredi && <KrediOzeti hesap={kredi} />}
          {/* Kumbara birikim, para üstü ve hedef kartı. */}
          <Kumbara kumbara={ben.kumbara} vadesiz={vadesiz} yenile={yenile} />
          {/* Müşterinin takma adını tanımlama, değiştirme ve kaldırma kartı. */}
          <TakmaAdKarti takmaAd={ben.takma_ad} yenile={yenile} />
          {/* Yatırım hesabının kendi sayfası var. */}
          <Kutu baslik="Yatırım hesabı">
            <p className="text-sm text-slate-600 dark:text-slate-300">Para aktarımı ve alım-satım Yatırım sayfasında.</p>
            <Link to="/yatirim" className="mt-2 inline-block text-sm font-medium text-teal-700 underline dark:text-teal-400">
              Yatırım sayfasını aç
            </Link>
          </Kutu>
          <Kutu baslik="Tanıdıklarım">
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              Bu sanal müşteriler zaman zaman sana para gönderir. Onlara para göndermek için hesap numaralarını kullanabilirsin.
            </p>
            <ul className="space-y-1.5">
              {ben.tanidiklar.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    {t.ad} {t.soyad}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">{t.hesap_no}</span>
                </li>
              ))}
            </ul>
          </Kutu>
          <button type="button" onClick={cik} className="text-xs text-slate-500 underline dark:text-slate-400">
            Bu tarayıcıda sanal müşterimi unut
          </button>
        </div>
      </div>
    </div>
  );
}
