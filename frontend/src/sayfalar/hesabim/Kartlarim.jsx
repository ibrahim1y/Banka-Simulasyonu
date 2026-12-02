import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { HataKutusu, Kutu } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

const buAy = () => {
  const simdi = new Date();
  return `${simdi.getFullYear()}-${String(simdi.getMonth() + 1).padStart(2, '0')}`;
};

// Müşterinin kartları. Kart kullanıma kapatılıp yeniden açılabilir; kapalı kartla yapılan ödeme reddedilir.
export default function Kartlarim({ kartlar, yenile }) {
  const [bekleyen, setBekleyen] = useState(null);
  const [hata, setHata] = useState(null);

  const durumDegistir = async (kart) => {
    setBekleyen(kart.id);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/durum`, { durum: kart.durum === 'AKTIF' ? 'BLOKE' : 'AKTIF' });
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setBekleyen(null);
    }
  };

  return (
    <Kutu baslik="Kartlarım">
      {hata && (
        <div className="mb-3">
          <HataKutusu mesaj={hata} />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        {kartlar.map((kart) => {
          const suresiDolmus = kart.son_kullanma < buAy();
          const [yil, ay] = kart.son_kullanma.split('-');
          return (
            <div
              key={kart.id}
              className={`rounded-3xl p-6 text-white ${kart.tur === 'KREDI' ? 'bg-slate-900 dark:bg-slate-700' : 'bg-teal-700'} ${kart.durum === 'BLOKE' || suresiDolmus ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-between text-sm">
                <span>{kart.tur === 'KREDI' ? 'Kredi kartı' : 'Banka kartı'}</span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs">Kurgusal</span>
              </div>
              <p className="mt-8 font-baslik text-xl tracking-wider sm:text-2xl">{kart.numara}</p>
              <div className="mt-3 flex items-end justify-between text-xs">
                <div>
                  <p className="opacity-75">Son kullanma</p>
                  <p className="font-mono">
                    {ay}/{yil.slice(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="opacity-75">{kart.tur === 'KREDI' ? 'Limit' : 'Günlük limit'}</p>
                  <p className="tabular-nums">{kurusuBicimle(kart.gunluk_limit_kurus)}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs font-semibold">
                  {suresiDolmus ? 'Süresi dolmuş' : kart.durum === 'BLOKE' ? 'Kullanıma kapalı' : 'Kullanıma açık'}
                </span>
                {!suresiDolmus && (
                  <button
                    type="button"
                    onClick={() => durumDegistir(kart)}
                    disabled={bekleyen === kart.id}
                    className="min-h-11 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {kart.durum === 'AKTIF' ? 'Kartı kapat' : 'Kartı aç'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Kutu>
  );
}
