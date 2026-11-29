// Sayfalarda tekrar tekrar kullanılan küçük bileşenler.
import { KARARLAR, KURALLAR, etiket } from '../bicim.js';

const KARAR_RENKLERI = {
  ONAY: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  UYARI: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  RET: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};

export function KararRozeti({ karar }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${KARAR_RENKLERI[karar] ?? ''}`}>
      {etiket(KARARLAR, karar)}
    </span>
  );
}

export function Kutu({ baslik, sag, children, className = '' }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 ${className}`}>
      {(baslik || sag) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {baslik && <h2 className="text-base font-semibold">{baslik}</h2>}
          {sag}
        </div>
      )}
      {children}
    </section>
  );
}

export function HataKutusu({ mesaj, tekrarDene }) {
  return (
    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
      {mesaj}
      {tekrarDene && (
        <button type="button" onClick={tekrarDene} className="ml-2 font-semibold underline">
          Tekrar dene
        </button>
      )}
    </div>
  );
}

export function Yukleniyor({ metin = 'Yükleniyor…' }) {
  return <p className="animate-pulse text-sm text-slate-500 dark:text-slate-400">{metin}</p>;
}

// İşlem motorunun kararını ve takıldığı kuralları kullanıcıya açıklar.
export function SonucKutusu({ sonuc }) {
  if (!sonuc) return null;
  const baslik = {
    ONAY: 'İşlem onaylandı.',
    UYARI: 'İşlem gerçekleşti, ancak olağandışı bulunarak işaretlendi.',
    RET: 'İşlem reddedildi.',
  }[sonuc.karar];
  const renk = {
    ONAY: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
    UYARI: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200',
    RET: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200',
  }[sonuc.karar];
  return (
    <div role="status" className={`rounded-xl border p-3 text-sm ${renk}`}>
      <p className="font-semibold">{baslik}</p>
      {sonuc.kural_sonuclari.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {sonuc.kural_sonuclari.map((k) => (
            <li key={k.kural} title={etiket(KURALLAR, k.kural)}>
              {k.mesaj}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const girdiSinifi =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950';

export const birincilDugme =
  'rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500';

export const ikincilDugme =
  'rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800';
