import { kullanilabilir } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { MASKE, gizliBicimle, gizliDegistir, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

// Vadesiz hesabın bakiyesi sayfanın en büyük öğesidir.
export function VadesizBakiye({ hesap }) {
  const gizli = useGizli();
  const [lira, kurus] = kurusuBicimle(hesap.bakiye_kurus).split(',');
  return (
    <section aria-label={hesap.ad}>
      {/* Bakiyeyi gizleme düğmesi. */}
      <div className="flex items-center gap-2">
        <p className="text-slate-600 dark:text-slate-300">Vadesiz hesabında</p>
        <button
          type="button"
          onClick={gizliDegistir}
          aria-pressed={gizli}
          aria-label="Tutarları gizle"
          title={gizli ? 'Tutarları göster' : 'Tutarları gizle'}
          className="flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
            {gizli && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
      <p className="mt-1 font-baslik text-5xl font-semibold tracking-tight tabular-nums sm:text-7xl">
        {gizli ? (
          MASKE
        ) : (
          <>
            {lira}
            <span className="text-slate-500 dark:text-slate-400">,{kurus}</span>
          </>
        )}
      </p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        {hesap.ad} · <span className="font-mono">{hesap.numara}</span>
      </p>
    </section>
  );
}

// Kredi kartının borcu ve kalan limiti.
export function KrediOzeti({ hesap }) {
  const gizli = useGizli();
  return (
    <Kutu>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">{hesap.ad}</p>
        <p className="font-baslik text-2xl font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(0 - hesap.bakiye_kurus)) /* sıfır borçta "-0" yazılmasın */}</p>
      </div>
      <p className="mt-1 text-right text-sm text-slate-600 dark:text-slate-400">güncel borç</p>
      <p className="mt-3 text-sm">
        Kullanılabilir limit: <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(kullanilabilir(hesap)))}</span>
        <span className="text-slate-600 dark:text-slate-400"> / {kurusuBicimle(-hesap.alt_sinir_kurus)}</span>
      </p>
    </Kutu>
  );
}
