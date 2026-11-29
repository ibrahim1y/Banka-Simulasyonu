import { kullanilabilir } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

// Müşterinin hesaplarının bakiye özeti.
export default function Hesaplarim({ hesaplar }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {hesaplar.map((h) =>
        h.tur === 'KREDI_KARTI' ? (
          <Kutu key={h.id}>
            <p className="text-sm text-slate-500 dark:text-slate-400">{h.ad}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{kurusuBicimle(0 - h.bakiye_kurus) /* sıfır borçta "-0" yazılmasın */}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">güncel borç</p>
            <p className="mt-2 text-sm">
              Kullanılabilir limit: <span className="font-semibold tabular-nums">{kurusuBicimle(kullanilabilir(h))}</span>
              <span className="text-slate-500 dark:text-slate-400"> / {kurusuBicimle(-h.alt_sinir_kurus)}</span>
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">{h.numara}</p>
          </Kutu>
        ) : (
          <Kutu key={h.id}>
            <p className="text-sm text-slate-500 dark:text-slate-400">{h.ad}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{kurusuBicimle(h.bakiye_kurus)}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">bakiye</p>
            <p className="mt-2 font-mono text-xs text-slate-500 dark:text-slate-400">{h.numara}</p>
          </Kutu>
        ),
      )}
    </div>
  );
}
