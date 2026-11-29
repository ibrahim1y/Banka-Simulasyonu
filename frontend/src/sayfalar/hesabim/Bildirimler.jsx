import { useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import { HataKutusu } from '../../bilesenler/ortak.jsx';

// Bildirim zili. Açılınca son bildirimler gösterilir ve hepsi okundu sayılır.
export default function Bildirimler({ okunmamis, yenile }) {
  const [acik, setAcik] = useState(false);
  const [liste, setListe] = useState(null);
  const [hata, setHata] = useState(null);

  const ac = async () => {
    if (acik) return setAcik(false);
    setAcik(true);
    setHata(null);
    try {
      setListe(await apiAl('/api/ben/bildirimler'));
      if (okunmamis > 0) {
        await apiGonder('/api/ben/bildirimler/okundu');
        await yenile();
      }
    } catch (e) {
      setHata(e.message);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={ac}
        aria-expanded={acik}
        className="relative rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
      >
        Bildirimler
        {okunmamis > 0 && (
          <span className="ml-1.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-xs font-bold text-white">{okunmamis}</span>
        )}
      </button>
      {acik && (
        <div className="acilir-gecis absolute right-0 z-20 mt-2 max-h-96 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {hata && <HataKutusu mesaj={hata} />}
          {liste === null && !hata && <p className="p-2 text-sm text-slate-500">Yükleniyor…</p>}
          {liste?.length === 0 && <p className="p-2 text-sm text-slate-500">Bildirim yok.</p>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {liste?.map((b) => (
              <li key={b.id} className="p-2">
                <p className={`text-sm ${b.okundu ? '' : 'font-semibold'}`}>{b.mesaj}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(b.zaman)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
