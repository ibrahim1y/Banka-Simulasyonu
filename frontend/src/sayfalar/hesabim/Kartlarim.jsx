import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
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
              className={`rounded-xl p-4 text-white shadow ${
                kart.tur === 'KREDI' ? 'bg-gradient-to-br from-slate-700 to-slate-900' : 'bg-gradient-to-br from-teal-600 to-teal-800'
              } ${kart.durum === 'BLOKE' || suresiDolmus ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-between text-xs uppercase tracking-wide">
                <span>{kart.tur === 'KREDI' ? 'Kredi kartı' : 'Banka kartı'}</span>
                <span className="rounded bg-white/20 px-1.5 py-0.5">Kurgusal</span>
              </div>
              <p className="mt-4 font-mono text-lg tracking-wider">{kart.numara}</p>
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
                    className={`${ikincilDugme} border-white/40 text-white hover:bg-white/10 dark:border-white/40 dark:hover:bg-white/10`}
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
