import { ISLEM_TURLERI, KATEGORILER, KURALLAR, etiket, islemYonu, zamanBicimle } from '../bicim.js';
import { kurusuBicimle } from '../para.js';
import { KararRozeti } from './ortak.jsx';
// Gider etiketi düzenleyicisi.
import { useState } from 'react';
import EtiketDuzenleyici from '../sayfalar/hesabim/EtiketDuzenleyici.jsx';
// Harcama itirazı formu ve durum rozeti yardımcıları.
import { durumEtiketi, durumRengi } from '../itiraz.js';
import ItirazFormu from '../sayfalar/hesabim/ItirazFormu.jsx';

// Bir işlemin liste satırı.
// musteriId verilirse işlem o müşterinin gözünden gösterilir (gelen/giden, karşı taraf).
// Verilmezse banka panelindeki gibi gönderen ve alan birlikte gösterilir.
// onSec verilirse satır tıklanabilir olur (ör. panelde işlemin müşterisini açmak için).
// ayrintili verilirse kural adları yerine kuralların açıklama mesajları gösterilir.
// etiketDegisti verilirse müşterinin giderlerinde etiket düğmesi ve düzenleyicisi gösterilir.
// itirazDegisti verilirse uygun kart harcamalarında itiraz düğmesi ve açılır formu gösterilir.
export default function IslemSatiri({ islem, musteriId, yeni = false, onSec, ayrintili = false, etiketDegisti, etiketAdlari, itirazDegisti }) {
  const [etiketAcik, setEtiketAcik] = useState(false);
  const [itirazAcik, setItirazAcik] = useState(false);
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
        {/* Uygun kart harcamasında itiraz düğmesi, açılmış itirazda durum rozeti gösterilir. */}
        {itirazDegisti && islem.itiraz_edilebilir && (
          <button
            type="button"
            onClick={() => setItirazAcik(true)}
            className="mt-1 ml-1 inline-flex min-h-8 items-center rounded-full border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            İtiraz et
          </button>
        )}
        {islem.itiraz && (
          <span
            className={`mt-1 ml-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${durumRengi(islem.itiraz.durum)}`}
          >
            İtiraz: {durumEtiketi(islem.itiraz.durum)}
          </span>
        )}
        {itirazDegisti && islem.itiraz_edilebilir && (
          <ItirazFormu
            islem={islem}
            acik={itirazAcik}
            kapat={() => setItirazAcik(false)}
            tamamlandi={itirazDegisti}
          />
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
