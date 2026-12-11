// Etiket başına bu ayın ve geçen ayın gideri, etiketsiz gider ve alıcı kuralları.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { etiketPayi } from '../../etiketler.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

export default function EtiketOzeti({ ozet, degisti }) {
  const gizli = useGizli();
  const [hata, setHata] = useState(null);
  if (!ozet) return null;

  const enBuyuk = Math.max(0, ...ozet.etiketler.map((e) => e.bu_ay_kurus));
  const kuralSil = async (alanHesapId) => {
    setHata(null);
    try {
      await apiGonder(`/api/ben/etiket-kurallari/${alanHesapId}/sil`);
      degisti();
    } catch (h) {
      setHata(h.message);
    }
  };

  return (
    <Kutu baslik="Gider etiketleri">
      {ozet.etiketler.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Hesap hareketlerinde bir giderin yanındaki “+ Etiket” düğmesiyle kendi etiketlerinizi verin. Kural olarak kaydederseniz
          aynı alıcıya giden eski ve yeni giderlerin hepsi otomatik etiketlenir.
        </p>
      ) : (
        <ul className="space-y-3">
          {ozet.etiketler.map((e) => (
            <li key={e.etiket} className="text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{e.etiket}</span>
                <span className="shrink-0 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(e.bu_ay_kurus))}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
                <div className="h-1.5 rounded-full bg-teal-600" style={{ width: `${etiketPayi(e.bu_ay_kurus, enBuyuk)}%` }} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Geçen ay {gizliBicimle(gizli, kurusuBicimle(e.gecen_ay_kurus))}
              </p>
            </li>
          ))}
          <li className="flex justify-between gap-2 border-t border-slate-200 pt-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <span>Etiketsiz (bu ay)</span>
            <span className="tabular-nums">{gizliBicimle(gizli, kurusuBicimle(ozet.etiketsiz.bu_ay_kurus))}</span>
          </li>
        </ul>
      )}
      {ozet.kurallar.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-slate-600 dark:text-slate-400">Otomatik etiket kuralları</h3>
          <ul className="mt-1 divide-y divide-slate-200 text-sm dark:divide-slate-800">
            {ozet.kurallar.map((k) => (
              <li key={k.alan_hesap_id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">
                  {k.alici} <span className="text-slate-400">→</span> <span className="font-medium">{k.etiket}</span>
                </span>
                <button
                  type="button"
                  onClick={() => kuralSil(k.alan_hesap_id)}
                  aria-label={`${k.alici} kuralını kaldır`}
                  className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-red-700 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Kaldır
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hata && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          {hata}
        </p>
      )}
    </Kutu>
  );
}
