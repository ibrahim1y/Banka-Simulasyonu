import { useState } from 'react';
import { disHesap } from '../../disHesap.js';
import { ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';

// Ayrı bir yatırım platformundaki hesapla para aktarımı. Platform bağlanana kadar yalnızca durumu gösterir.
export default function YatirimHesabi() {
  const bagli = disHesap.bagliMi();
  const [mesaj, setMesaj] = useState(null);

  const dene = async (islem) => setMesaj((await islem(100)).mesaj);

  return (
    <Kutu
      baslik="Yatırım hesabı"
      sag={
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {bagli ? 'Bağlı' : 'Bağlı değil'}
        </span>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Bir yatırım platformu bağlandığında vadesiz hesabından yatırım hesabına para gönderebilecek ve oradaki nakdi bankaya geri
        çekebileceksin.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!bagli} onClick={() => dene(disHesap.paraGonder)} className={ikincilDugme}>
          Yatırım hesabına gönder
        </button>
        <button type="button" disabled={!bagli} onClick={() => dene(disHesap.paraCek)} className={ikincilDugme}>
          Bankaya çek
        </button>
      </div>
      {mesaj && <p className="mt-2 text-xs text-slate-500">{mesaj}</p>}
    </Kutu>
  );
}
