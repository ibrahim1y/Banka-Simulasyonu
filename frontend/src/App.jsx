import { lazy, Suspense } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import AltBilgi from './bilesenler/AltBilgi.jsx';
import SimulasyonBandi from './bilesenler/SimulasyonBandi.jsx';
import Hesabim from './sayfalar/Hesabim.jsx';
// Hesabım alt bölümleri iç içe rotalar için içe aktarılır.
import OzetBolumu from './sayfalar/hesabim/OzetBolumu.jsx';
// Özet dışındaki bölümler açıldıklarında yüklenir; ilk açılış paketi küçülür, grafik kütüphanesi
// yalnızca grafik gösteren bölüm açılınca iner.
const HesaplarBolumu = lazy(() => import('./sayfalar/hesabim/HesaplarBolumu.jsx'));
const KartlarBolumu = lazy(() => import('./sayfalar/hesabim/KartlarBolumu.jsx'));
// Kart borcu ödeme sayfası iç içe rota için içe aktarılır.
const KartBorcuOdeme = lazy(() => import('./sayfalar/hesabim/KartBorcuOdeme.jsx'));
// Kartlar bölümü liste, ayrıntı, hareket, ekstre, limit ve ayar alt ekranları içe aktarılır.
const KartListesi = lazy(() => import('./sayfalar/hesabim/KartListesi.jsx'));
const KartAyrintisi = lazy(() => import('./sayfalar/hesabim/KartAyrintisi.jsx'));
const KartHareketleri = lazy(() => import('./sayfalar/hesabim/KartHareketleri.jsx'));
const KartEkstreSayfasi = lazy(() => import('./sayfalar/hesabim/KartEkstreSayfasi.jsx'));
const KartLimitIslemleri = lazy(() => import('./sayfalar/hesabim/KartLimitIslemleri.jsx'));
const KartAyarlari = lazy(() => import('./sayfalar/hesabim/KartAyarlari.jsx'));
const OdemelerBolumu = lazy(() => import('./sayfalar/hesabim/OdemelerBolumu.jsx'));
const BirikimBolumu = lazy(() => import('./sayfalar/hesabim/BirikimBolumu.jsx'));
// Kredi notu ve ihtiyaç kredisi bölümü içe aktarılır.
const KredilerBolumu = lazy(() => import('./sayfalar/hesabim/KredilerBolumu.jsx'));
// Serbest çalışan programı bölümü.
const SerbestBolumu = lazy(() => import('./sayfalar/hesabim/SerbestBolumu.jsx'));
const DovizBolumu = lazy(() => import('./sayfalar/hesabim/DovizBolumu.jsx'));
const GuvenlikBolumu = lazy(() => import('./sayfalar/hesabim/GuvenlikBolumu.jsx'));
import SayfaBulunamadi from './sayfalar/SayfaBulunamadi.jsx';
import { Yukleniyor } from './bilesenler/ortak.jsx';
import { temaDegistir, useTema } from './tema.js';
import TanitimTuru from './bilesenler/TanitimTuru.jsx';

// Panel grafik kütüphanesini kullandığı için ayrı parça olarak, açıldığında yüklenir.
const BankaPaneli = lazy(() => import('./sayfalar/BankaPaneli.jsx'));
const Yatirim = lazy(() => import('./sayfalar/Yatirim.jsx'));

// Uygulamanın bölümleri: ziyaretçinin kendi sanal müşterisi (Hesabım), yatırım hesabı (Yatırım) ve bütün
// bankanın akışı (Banka Paneli).
const BAGLANTILAR = [
  { yol: '/', ad: 'Hesabım' },
  { yol: '/yatirim', ad: 'Yatırım' },
  { yol: '/panel', ad: 'Banka Paneli' },
];

// Üst menüdeki Hesabım bağlantısının etkin görüneceği alt adresler.
// Krediler alt adresi Hesabım kapsamına eklendi.
// Kart borcu ödeme adresi üst menüdeki Hesabım kapsamına eklendi.
// Kartlar alt yolları üst menüde Hesabım kapsamına eklendi.
const HESABIM_ALT_ADRESLERI = ['/', '/hesaplar', '/kartlar', '/kartlar/kredi', '/kartlar/banka', '/kartlar/borc-ode', '/odemeler', '/birikim', '/krediler', '/doviz', '/guvenlik'];

const baglantiSinifi = ({ isActive }) =>
  `rounded-full px-3 py-2.5 text-sm transition-colors sm:px-5 ${
    isActive
      ? 'bg-white font-semibold text-slate-900 dark:bg-slate-950 dark:text-slate-100'
      : 'font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
  }`;

// Açık ve koyu tema arasında geçiş.
function TemaDugmesi() {
  const koyu = useTema() === 'koyu';
  const ad = koyu ? 'Açık temaya geç' : 'Koyu temaya geç';
  return (
    <button
      type="button"
      onClick={temaDegistir}
      aria-label={ad}
      title={ad}
      className="flex size-11 items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={koyu ? 'M12 4V2M12 22v-2M4 12H2M22 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0' : 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5'} />
      </svg>
    </button>
  );
}

// Bütün sayfalarda ortak olan çerçeve. Sayfanın kendisi Outlet'in yerine çizilir.
function Yerlesim() {
  // Yatırım ekranı geniş bir tablo ve grafik düzeni kullandığı için sayfanın genişliğini kaplar.
  // Hesabım alt adreslerinin tümünde üst menüdeki Hesabım bağlantısı etkin gösterilir.
  const { pathname } = useLocation();
  const genis = pathname === '/yatirim';
  // Tüm /kartlar/* alt adreslerinde üst menüdeki Hesabım bağlantısı etkin kalır.
  const hesabimEtkin = HESABIM_ALT_ADRESLERI.includes(pathname) || pathname.startsWith('/kartlar/');
  return (
    <div className="flex min-h-screen flex-col">
      <SimulasyonBandi />
      <header>
        <div className={`mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-5 ${genis ? 'max-w-[1800px]' : 'max-w-6xl'}`}>
          <span className="font-baslik text-xl font-semibold tracking-tight">Banka Simülasyonu</span>
          <div className="flex items-center gap-2 sm:gap-3">
            <nav className="flex gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800">
              {BAGLANTILAR.map((b) => (
                // NavLink, end yüzünden alt adreslerde aria-current'ı düşürür; Hesabım bağlantısı Link ile
                // çizilir ve etkinliği alt adreslere göre verilir.
                b.yol === '/' ? (
                  <Link
                    key={b.yol}
                    to={b.yol}
                    aria-current={hesabimEtkin ? 'page' : undefined}
                    className={baglantiSinifi({ isActive: hesabimEtkin })}
                  >
                    {b.ad}
                  </Link>
                ) : (
                  <NavLink key={b.yol} to={b.yol} end className={baglantiSinifi}>
                    {b.ad}
                  </NavLink>
                )
              ))}
            </nav>
            <TemaDugmesi />
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 pt-4 pb-12 ${genis ? 'max-w-[1800px]' : 'max-w-6xl'}`}>
        <Suspense fallback={<Yukleniyor />}>
          <Outlet />
        </Suspense>
      </main>
      {/* tanıtım turu kaplaması; tur yoksa hiçbir şey çizmez. */}
      <TanitimTuru />
      <AltBilgi />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Yerlesim />}>
        {/* Hesabım alt bölümleri tek bir müşteri veri bağlamını paylaşan iç içe rotalar olarak tanımlanır. */}
        <Route element={<Hesabim />}>
          <Route index element={<OzetBolumu />} />
          <Route path="hesaplar" element={<HesaplarBolumu />} />
          <Route path="kartlar" element={<KartlarBolumu />} />
          {/* Kredi kartları ve banka kartları ayrı liste ekranları. */}
          <Route path="kartlar/kredi" element={<KartListesi tur="kredi" />} />
          <Route path="kartlar/banka" element={<KartListesi tur="banka" />} />
          {/* Kredi kartı borcu ödeme sayfası rotası. */}
          <Route path="kartlar/borc-ode" element={<KartBorcuOdeme />} />
          {/* Kart ayrıntısı ve alt ekran rotaları. */}
          <Route path="kartlar/:kartId" element={<KartAyrintisi />} />
          <Route path="kartlar/:kartId/hareketler" element={<KartHareketleri />} />
          <Route path="kartlar/:kartId/ekstre" element={<KartEkstreSayfasi />} />
          <Route path="kartlar/:kartId/limit" element={<KartLimitIslemleri />} />
          <Route path="kartlar/:kartId/ayarlar" element={<KartAyarlari />} />
          <Route path="odemeler" element={<OdemelerBolumu />} />
          <Route path="birikim" element={<BirikimBolumu />} />
          {/* Kredi notu ve ihtiyaç kredisi rotası. */}
          <Route path="krediler" element={<KredilerBolumu />} />
          {/* Gelir Havuzu, aylık maaş ve vergi kumbarası. */}
          <Route path="serbest" element={<SerbestBolumu />} />
          <Route path="doviz" element={<DovizBolumu />} />
          <Route path="guvenlik" element={<GuvenlikBolumu />} />
        </Route>
        <Route path="yatirim" element={<Yatirim />} />
        <Route path="panel" element={<BankaPaneli />} />
        <Route path="*" element={<SayfaBulunamadi />} />
      </Route>
    </Routes>
  );
}
