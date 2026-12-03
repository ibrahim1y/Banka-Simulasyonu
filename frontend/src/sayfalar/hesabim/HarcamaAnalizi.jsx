import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { HARCAMA_GRUPLARI, etiket } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { useGrafikRenkleri } from '../../grafikRenkleri.js';
import { kurusuBicimle } from '../../para.js';

// Müşterinin parasının nereye gittiği. Son aylardaki gelir ve gider, bu ayın harcamalarının
// kategorilere dağılımı ve geçen ayla karşılaştırması. Kendi hesapları arasındaki hareketler (kart borcu ödemesi,
// yatırım aktarımı) gelir ya da gider sayılmaz.

const AY_BICIMI = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'short' });
const ayBicimle = (saniye) => AY_BICIMI.format(new Date(saniye * 1000));

const kisaTutar = (kurus) => {
  const tl = kurus / 100;
  if (tl >= 1e6) return `${(tl / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mn`;
  if (tl >= 1e3) return `${Math.round(tl / 1e3).toLocaleString('tr-TR')} bin`;
  return tl.toLocaleString('tr-TR');
};

function Ipucu({ active, payload, label, seriler }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1 text-slate-500 dark:text-slate-400">{ayBicimle(label)}</p>
      {seriler.map((s) => (
        <p key={s.anahtar} className="flex items-center gap-2">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: s.renk }} />
          <span className="font-semibold tabular-nums">{kurusuBicimle(payload.find((p) => p.dataKey === s.anahtar)?.value ?? 0)}</span>
          <span className="text-slate-500 dark:text-slate-400">{s.ad}</span>
        </p>
      ))}
    </div>
  );
}

// Bu ayın gideri, geçen ayın aynı gününe kadarki giderden ne kadar farklı; o dönemde harcama yoksa karşılaştırma yapılmaz.
const fark = (buAy, gecenAy) => {
  if (!gecenAy) return null;
  const oran = Math.round(((buAy - gecenAy) / gecenAy) * 100);
  return oran === 0 ? 'geçen ayın aynı dönemiyle aynı' : `geçen ayın aynı döneminden %${Math.abs(oran)} ${oran > 0 ? 'fazla' : 'az'}`;
};

export default function HarcamaAnalizi({ analiz }) {
  const r = useGrafikRenkleri();
  const gizli = useGizli();
  if (!analiz) return null;
  const { aylar, kategoriler } = analiz;
  const buAy = aylar[aylar.length - 1];
  const seriler = [
    { anahtar: 'gelir_kurus', ad: 'gelen', renk: r.seriAcik },
    { anahtar: 'gider_kurus', ad: 'giden', renk: r.seri },
  ];
  // Bu ay harcama olmayan kategoriler listelenmez.
  const buAyKategoriler = kategoriler.filter((k) => k.bu_ay_kurus > 0);
  const enBuyuk = Math.max(...buAyKategoriler.map((k) => k.bu_ay_kurus), 1);
  const karsilastirma = fark(buAy.gider_kurus, analiz.gecen_ay_ayni_donem_gider_kurus);

  return (
    <Kutu baslik="Harcama analizi">
      <div className="flex flex-wrap gap-x-10 gap-y-3">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-300">Bu ay harcadığın</p>
          <p className="font-baslik text-3xl font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(buAy.gider_kurus))}</p>
          {karsilastirma && <p className="text-xs text-slate-500 dark:text-slate-400">{karsilastirma}</p>}
        </div>
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-300">Bu ay gelen</p>
          <p className="font-baslik text-3xl font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(buAy.gelir_kurus))}</p>
        </div>
      </div>

      {aylar.length > 1 && (
        <div className="mt-5">
          <div className="mb-1 flex gap-4 text-xs text-slate-600 dark:text-slate-300">
            {seriler.map((s) => (
              <span key={s.anahtar} className="flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: s.renk }} />
                {s.ad}
              </span>
            ))}
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={aylar} margin={{ top: 10, right: 4, bottom: 0, left: 0 }} barGap={2}>
                <CartesianGrid vertical={false} stroke={r.izgara} />
                <XAxis
                  dataKey="baslangic"
                  tickFormatter={ayBicimle}
                  tick={{ fill: r.eksen, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  hide={gizli}
                  tickFormatter={kisaTutar}
                  width={64}
                  tick={{ fill: r.eksen, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                {!gizli && <Tooltip cursor={{ fill: r.imlec }} content={<Ipucu seriler={seriler} />} />}
                {seriler.map((s) => (
                  <Bar key={s.anahtar} dataKey={s.anahtar} fill={s.renk} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <h3 className="mt-5 mb-2 text-sm font-semibold">Bu ay nereye gitti</h3>
      {buAyKategoriler.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Bu ay henüz harcama yok.</p>
      ) : (
        <ul className="space-y-3">
          {buAyKategoriler.map((k) => (
            <li key={k.kategori} className="text-sm">
              <div className="flex justify-between gap-2">
                <span>{etiket(HARCAMA_GRUPLARI, k.kategori)}</span>
                <span className="tabular-nums">{gizliBicimle(gizli, kurusuBicimle(k.bu_ay_kurus))}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-2 rounded-full" style={{ width: `${(k.bu_ay_kurus / enBuyuk) * 100}%`, background: r.seri }} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {k.adet.toLocaleString('tr-TR')} işlem
                {k.gecen_ay_kurus > 0 && ` · geçen ay ${gizliBicimle(gizli, kurusuBicimle(k.gecen_ay_kurus))}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Kutu>
  );
}
