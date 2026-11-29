import { useEffect, useState } from 'react';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';

const EN_FAZLA = 40;

// Bankadaki bütün işlemlerin canlı akışı. Sunucu yeni işlemleri Server-Sent Events ile gönderir;
// bağlantı koparsa tarayıcı kendiliğinden yeniden bağlanır ve kaldığı yerden devam eder.
export default function CanliAkis({ musteriSec }) {
  const [islemler, setIslemler] = useState([]);
  const [bagli, setBagli] = useState(false);
  const [durduruldu, setDurduruldu] = useState(false);

  useEffect(() => {
    if (durduruldu) return undefined;
    const kaynak = new EventSource('/api/akis');
    kaynak.onopen = () => setBagli(true);
    kaynak.onerror = () => setBagli(false);
    kaynak.addEventListener('islem', (olay) => {
      const islem = JSON.parse(olay.data);
      setIslemler((onceki) => [islem, ...onceki.filter((i) => i.id !== islem.id)].slice(0, EN_FAZLA));
    });
    return () => kaynak.close();
  }, [durduruldu]);

  const canli = bagli && !durduruldu;
  return (
    <Kutu
      baslik="Canlı işlem akışı"
      sag={
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span className={`inline-block h-2 w-2 rounded-full ${canli ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`} />
            {durduruldu ? 'Durduruldu' : bagli ? 'Canlı' : 'Bağlanıyor…'}
          </span>
          <button type="button" onClick={() => setDurduruldu((d) => !d)} className={ikincilDugme}>
            {durduruldu ? 'Devam et' : 'Durdur'}
          </button>
        </div>
      }
    >
      {islemler.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Yeni işlemler gerçekleştikçe burada görünecek. Simülasyondaki müşteriler gün içinde sık, gece seyrek işlem yapar.
        </p>
      ) : (
        <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {islemler.map((islem) => (
            <IslemSatiri
              key={islem.id}
              islem={islem}
              yeni
              onSec={() => musteriSec(islem.gonderen.musteri_id ?? islem.alan.musteri_id)}
            />
          ))}
        </ul>
      )}
    </Kutu>
  );
}
