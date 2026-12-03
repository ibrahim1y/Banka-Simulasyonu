// Hesabım alt bölümlerinin ortak başlık, açıklama ve bildirim zili şeridi.
import Bildirimler from './Bildirimler.jsx';

export default function BolumBasligi({ baslik, aciklama, okunmamis, yenile }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{baslik}</h1>
        {aciklama && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{aciklama}</p>}
      </div>
      <Bildirimler okunmamis={okunmamis} yenile={yenile} />
    </div>
  );
}
