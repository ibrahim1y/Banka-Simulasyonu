import { lazy, Suspense } from 'react';
import { NavLink, Outlet, Route, Routes } from 'react-router';
import AltBilgi from './bilesenler/AltBilgi.jsx';
import SimulasyonBandi from './bilesenler/SimulasyonBandi.jsx';
import Hesabim from './sayfalar/Hesabim.jsx';
import SayfaBulunamadi from './sayfalar/SayfaBulunamadi.jsx';
import { Yukleniyor } from './bilesenler/ortak.jsx';

// Panel grafik kütüphanesini kullandığı için ayrı parça olarak, açıldığında yüklenir.
const BankaPaneli = lazy(() => import('./sayfalar/BankaPaneli.jsx'));

// Uygulamanın iki ana bölümü var: ziyaretçinin kendi sanal müşterisi (Hesabım) ve bütün bankanın akışı (Banka Paneli).
const BAGLANTILAR = [
  { yol: '/', ad: 'Hesabım' },
  { yol: '/panel', ad: 'Banka Paneli' },
];

const baglantiSinifi = ({ isActive }) =>
  `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive
      ? 'bg-teal-700 text-white dark:bg-teal-600'
      : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
  }`;

// Bütün sayfalarda ortak olan çerçeve. Sayfanın kendisi Outlet'in yerine çizilir.
function Yerlesim() {
  return (
    <div className="flex min-h-screen flex-col">
      <SimulasyonBandi />
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="text-lg font-bold tracking-tight text-teal-800 dark:text-teal-400">Banka Simülasyonu</span>
          <nav className="flex gap-1">
            {BAGLANTILAR.map((b) => (
              <NavLink key={b.yol} to={b.yol} end className={baglantiSinifi}>
                {b.ad}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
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
        <Route path="panel" element={<BankaPaneli />} />
        <Route path="*" element={<SayfaBulunamadi />} />
      </Route>
    </Routes>
  );
}
