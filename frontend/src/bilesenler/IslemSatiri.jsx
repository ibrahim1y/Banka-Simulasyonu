import { ISLEM_TURLERI, KATEGORILER, KURALLAR, etiket, islemYonu, zamanBicimle } from '../bicim.js';
import { kurusuBicimle } from '../para.js';
import { KararRozeti } from './ortak.jsx';
// Gider etiketi düzenleyicisi.
import { useState } from 'react';
import EtiketDuzenleyici from '../sayfalar/hesabim/EtiketDuzenleyici.jsx';

// Bir işlemin liste satırı.
// musteriId verilirse işlem o müşterinin gözünden gösterilir (gelen/giden, karşı taraf).
// Verilmezse banka panelindeki gibi gönderen ve alan birlikte gösterilir.
// onSec verilirse satır tıklanabilir olur (ör. panelde işlemin müşterisini açmak için).
// ayrintili verilirse kural adları yerine kuralların açıklama mesajları gösterilir.
// etiketDegisti verilirse müşterinin giderlerinde etiket düğmesi ve düzenleyicisi gösterilir.
export default function IslemSatiri({ islem, musteriId, yeni = false, onSec, ayrintili = false, etiketDegisti, etiketAdlari }) {
  const [etiketAcik, setEtiketAcik] = useState(false);
  const etiketlenebilir = Boolean(etiketDegisti && islem.etiketlenebilir);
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
    <li
      className={`flex items-start justify-between gap-3 py-3.5 ${yeni ? 'icerik-gecisi' : ''} ${
        onSec ? 'cursor-pointer rounded px-1 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none dark:hover:bg-slate-800/50 dark:focus:bg-slate-800/50' : ''
      }`}
      {...(onSec && {
        role: 'button',
        tabIndex: 0,
        onClick: onSec,
        onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSec()),
      })}
    >
      <div className={`min-w-0 ${etiketAcik ? 'flex-1' : ''}`}>
        <p className="truncate font-semibold">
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
        <p className="truncate text-sm text-slate-600 dark:text-slate-400">
          {altBilgi.join(' · ')}
          {islem.tur === 'HAVALE' && ` · ${islem.aciklama}`}
        </p>
        {islem.uyarilar.length > 0 && (
          <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
            {ayrintili ? islem.uyarilar.map((u) => u.mesaj).join(' · ') : islem.uyarilar.map((u) => etiket(KURALLAR, u.kural)).join(', ')}
          </p>
        )}
        {/* Etiket rozeti; kuraldan gelen etiket soluk gösterilir. Tıklanınca düzenleyici açılır. */}
        {etiketlenebilir && !etiketAcik && (
          <button
            type="button"
            onClick={() => setEtiketAcik(true)}
            aria-label={islem.etiket ? `${islem.etiket} etiketini değiştir` : 'Bu gidere etiket ver'}
            className={`mt-1 inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-medium ${
              islem.etiket
                ? islem.etiket_kuraldan
                  ? 'border border-dashed border-teal-600/60 text-teal-800 dark:text-teal-300'
                  : 'bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {islem.etiket ? `# ${islem.etiket}` : '+ Etiket'}
          </button>
        )}
        {etiketAcik && (
          <EtiketDuzenleyici islem={islem} adlar={etiketAdlari} kapat={() => setEtiketAcik(false)} kaydedildi={etiketDegisti} />
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className={`font-semibold tabular-nums ${tutarRengi}`}>
          {isaret}
          {kurusuBicimle(islem.tutar_kurus)}
        </p>
        {islem.karar !== 'ONAY' && <KararRozeti karar={islem.karar} />}
      </div>
    </li>
  );
}
