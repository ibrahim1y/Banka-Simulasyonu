import { ISLEM_TURLERI, KATEGORILER, KURALLAR, etiket, islemYonu, zamanBicimle } from '../bicim.js';
import { kurusuBicimle } from '../para.js';
import { KararRozeti } from './ortak.jsx';

// Bir işlemin liste satırı.
// musteriId verilirse işlem o müşterinin gözünden gösterilir (gelen/giden, karşı taraf).
// Verilmezse banka panelindeki gibi gönderen ve alan birlikte gösterilir.
export default function IslemSatiri({ islem, musteriId, yeni = false }) {
  const yon = musteriId === undefined ? 'DIS' : islemYonu(islem, musteriId);
  const karsiTaraf = yon === 'GELEN' ? islem.gonderen.ad : islem.alan.ad;
  const isaret = yon === 'GIDEN' ? '−' : yon === 'GELEN' ? '+' : '';
  const tutarRengi =
    islem.karar === 'RET'
      ? 'text-slate-400 line-through dark:text-slate-500'
      : yon === 'GELEN'
        ? 'text-emerald-700 dark:text-emerald-400'
        : '';
  const altBilgi = [
    etiket(ISLEM_TURLERI, islem.tur),
    islem.kategori && islem.kategori !== 'FATURA' ? etiket(KATEGORILER, islem.kategori) : null,
    zamanBicimle(islem.zaman),
  ].filter(Boolean);

  return (
    <li className={`flex items-start justify-between gap-3 py-2.5 ${yeni ? 'icerik-gecisi' : ''}`}>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {musteriId === undefined ? (
            <>
              {islem.gonderen.ad} <span className="text-slate-400">→</span> {islem.alan.ad}
            </>
          ) : yon === 'IC' ? (
            islem.aciklama
          ) : (
            karsiTaraf
          )}
        </p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {altBilgi.join(' · ')}
          {islem.tur === 'HAVALE' && ` · ${islem.aciklama}`}
        </p>
        {islem.uyarilar.length > 0 && (
          <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
            {islem.uyarilar.map((u) => etiket(KURALLAR, u.kural)).join(', ')}
          </p>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-sm font-semibold tabular-nums ${tutarRengi}`}>
          {isaret}
          {kurusuBicimle(islem.tutar_kurus)}
        </p>
        {islem.karar !== 'ONAY' && <KararRozeti karar={islem.karar} />}
      </div>
    </li>
  );
}
