// Güvenlik bölümünde müşterinin son giriş kayıtlarını (tarih-saat ve cihaz) gösteren kart.
import { useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';

export default function SonGirisler({ oturumSayaci = 0 }) {
  const [oturumlar, setOturumlar] = useState(null);
  const [hata, setHata] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/oturumlar').then(
      (liste) => {
        if (!iptal) {
          setOturumlar(liste ?? []);
          setHata(null);
        }
      },
      (e) => {
        if (!iptal) setHata(e.message);
      },
    );
    return () => {
      iptal = true;
    };
  }, [oturumSayaci]);

  return (
    <Kutu baslik="Son girişler">
      {hata && <HataKutusu mesaj={hata} />}
      {oturumlar === null && !hata && <Yukleniyor metin="Giriş geçmişi yükleniyor…" />}
      {oturumlar?.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">Henüz giriş kaydı bulunmuyor.</p>
      )}
      {oturumlar && oturumlar.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {oturumlar.map((o, idx) => (
            <li key={`${o.zaman}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{o.cihaz}</span>
                  {idx === 0 && (
                    <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
                      Bu oturum
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(o.zaman)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Kutu>
  );
}
