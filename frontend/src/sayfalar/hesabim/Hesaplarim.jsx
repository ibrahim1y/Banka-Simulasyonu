import { kullanilabilir } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

// Vadesiz hesabın bakiyesi sayfanın en büyük öğesidir.
export function VadesizBakiye({ hesap }) {
  const [lira, kurus] = kurusuBicimle(hesap.bakiye_kurus).split(',');
  return (
    <section aria-label={hesap.ad}>
      <p className="text-slate-600 dark:text-slate-300">Vadesiz hesabında</p>
      <p className="mt-1 font-baslik text-5xl font-semibold tracking-tight tabular-nums sm:text-7xl">
        {lira}
        <span className="text-slate-500 dark:text-slate-400">,{kurus}</span>
      </p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        {hesap.ad} · <span className="font-mono">{hesap.numara}</span>
      </p>
    </section>
  );
}

// Kredi kartının borcu ve kalan limiti.
export function KrediOzeti({ hesap }) {
  return (
    <Kutu>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">{hesap.ad}</p>
        <p className="font-baslik text-2xl font-semibold tabular-nums">{kurusuBicimle(0 - hesap.bakiye_kurus) /* sıfır borçta "-0" yazılmasın */}</p>
      </div>
      <p className="mt-1 text-right text-sm text-slate-600 dark:text-slate-400">güncel borç</p>
      <p className="mt-3 text-sm">
        Kullanılabilir limit: <span className="font-semibold tabular-nums">{kurusuBicimle(kullanilabilir(hesap))}</span>
        <span className="text-slate-600 dark:text-slate-400"> / {kurusuBicimle(-hesap.alt_sinir_kurus)}</span>
      </p>
    </Kutu>
  );
}
