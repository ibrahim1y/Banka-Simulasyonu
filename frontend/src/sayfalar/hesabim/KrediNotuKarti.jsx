// Kredi notu yarım daire göstergesi, bileşen çubukları ve yükseltme ipuçları kartı.
import { Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { notRengi, notYukseltmeIpuclari } from '../../kredi.js';
import { kurusuBicimle } from '../../para.js';

// Yarım daire kredi notu göstergesi (SVG).
function YarimDaireGosterge({ skor, enCok, etiket }) {
  const oran = enCok > 0 ? Math.min(1, Math.max(0, skor / enCok)) : 0;
  const yaricap = 78;
  const yayUzunlugu = Math.PI * yaricap;
  const bosluk = yayUzunlugu * (1 - oran);
  const renk = notRengi(etiket);

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox="0 0 200 115"
        role="img"
        aria-label={`Kredi notu ${skor} / ${enCok}, ${etiket}`}
        className="w-full max-w-[220px]"
      >
        {/* Arka plan yarım daire yayı. */}
        <path
          d="M 22 100 A 78 78 0 0 1 178 100"
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        {/* Skora göre dolan renkli yarım daire yayı. */}
        <path
          d="M 22 100 A 78 78 0 0 1 178 100"
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={yayUzunlugu}
          strokeDashoffset={bosluk}
          className={`transition-all duration-500 ${renk.yay}`}
        />
        <text
          x="100"
          y="80"
          textAnchor="middle"
          className="fill-slate-900 font-baslik text-4xl font-bold tabular-nums dark:fill-slate-100"
        >
          {skor}
        </text>
        <text
          x="100"
          y="102"
          textAnchor="middle"
          className="fill-slate-500 text-xs font-medium dark:fill-slate-400"
        >
          / {enCok}
        </text>
      </svg>
      <span className={`mt-1 inline-block rounded-full px-3 py-0.5 text-xs font-semibold ${renk.rozet}`}>
        {etiket}
      </span>
    </div>
  );
}

// Müşterinin kredi notu, beş bileşen dağılımı ve iyileştirme ipuçları kartı.
export default function KrediNotuKarti({ krediNotu }) {
  const gizli = useGizli();
  if (!krediNotu) return null;

  const enCok = krediNotu.en_cok ?? 1900;
  const bilesenler = krediNotu.bilesenler ?? [];
  const ipuclari = notYukseltmeIpuclari(bilesenler, 2);
  const renk = notRengi(krediNotu.etiket);

  return (
    <Kutu
      baslik="Kredi notu"
      sag={
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${renk.rozet}`}>
          {krediNotu.etiket}
        </span>
      }
    >
      <div className="space-y-6">
        <div className="grid items-center gap-6 sm:grid-cols-[220px_minmax(0,1fr)]">
          <YarimDaireGosterge skor={krediNotu.skor} enCok={enCok} etiket={krediNotu.etiket} />

          <div className="min-w-0 space-y-3">
            <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3.5 text-sm dark:bg-slate-800/50">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Aylık düzenli gelir</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(krediNotu.aylik_gelir_kurus ?? 0))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Mevcut aylık taksit</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(krediNotu.mevcut_taksit_kurus ?? 0))}
                </dd>
              </div>
            </dl>

            {/* Beş kredi notu bileşeninin ilerleme çubukları ve açıklamaları. */}
            <ul className="space-y-3">
              {bilesenler.map((b) => {
                const yuzde = b.en_cok > 0 ? Math.min(100, Math.max(0, Math.round((b.puan / b.en_cok) * 100))) : 0;
                const cubukSinifi =
                  yuzde >= 75
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : yuzde >= 45
                      ? 'bg-amber-500 dark:bg-amber-400'
                      : 'bg-rose-600 dark:bg-rose-500';
                return (
                  <li key={b.kod} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{b.ad}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                        {b.puan} / {b.en_cok}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={b.ad}
                      aria-valuenow={b.puan}
                      aria-valuemin={0}
                      aria-valuemax={b.en_cok}
                      className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                    >
                      <div className={`h-full rounded-full transition-all ${cubukSinifi}`} style={{ width: `${yuzde}%` }} />
                    </div>
                    {b.aciklama && <p className="text-xs text-slate-500 dark:text-slate-400">{b.aciklama}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* En düşük puanlı bileşenlere göre not yükseltme ipuçları. */}
        {ipuclari.length > 0 && (
          <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100">
            <p className="font-semibold">Notunu yükseltmek için</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              {ipuclari.map((i) => (
                <li key={i.kod}>
                  <span className="font-medium">{i.ad}:</span> {i.ipucu}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Kutu>
  );
}
