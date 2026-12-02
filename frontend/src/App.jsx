import { lazy, Suspense } from 'react';
import { NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import AltBilgi from './bilesenler/AltBilgi.jsx';
import SimulasyonBandi from './bilesenler/SimulasyonBandi.jsx';
import Hesabim from './sayfalar/Hesabim.jsx';
import SayfaBulunamadi from './sayfalar/SayfaBulunamadi.jsx';
import { Yukleniyor } from './bilesenler/ortak.jsx';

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

const baglantiSinifi = ({ isActive }) =>
  `rounded-full px-4 py-2.5 text-sm transition-colors sm:px-5 ${
    isActive
      ? 'bg-white font-semibold text-slate-900 dark:bg-slate-950 dark:text-slate-100'
      : 'font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
  }`;

// Bütün sayfalarda ortak olan çerçeve. Sayfanın kendisi Outlet'in yerine çizilir.
function Yerlesim() {
  // Yatırım ekranı geniş bir tablo ve grafik düzeni kullandığı için sayfanın genişliğini kaplar.
  const genis = useLocation().pathname === '/yatirim';
  return (
    <div className="flex min-h-screen flex-col">
      <SimulasyonBandi />
      <header>
        <div className={`mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-5 ${genis ? 'max-w-[1800px]' : 'max-w-6xl'}`}>
          <span className="font-baslik text-xl font-semibold tracking-tight">Banka Simülasyonu</span>
          <nav className="flex flex-wrap gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800">
            {BAGLANTILAR.map((b) => (
              <NavLink key={b.yol} to={b.yol} end className={baglantiSinifi}>
                {b.ad}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 pt-4 pb-12 ${genis ? 'max-w-[1800px]' : 'max-w-6xl'}`}>
        <Suspense fallback={<Yukleniyor />}>
          <Outlet />
        </Suspense>
      </main>
      <AltBilgi />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Yerlesim />}>
        <Route index element={<Hesabim />} />
        <Route path="yatirim" element={<Yatirim />} />
        <Route path="panel" element={<BankaPaneli />} />
        <Route path="*" element={<SayfaBulunamadi />} />
      </Route>
    </Routes>
  );
}
