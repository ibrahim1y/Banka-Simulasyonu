import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { gunBicimle } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { useGrafikRenkleri } from '../../grafikRenkleri.js';
import { kurusuBicimle } from '../../para.js';

const kisaTutar = (kurus) => {
  const tl = kurus / 100;
  if (tl >= 1e6) return `${(tl / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mn`;
  if (tl >= 1e3) return `${Math.round(tl / 1e3).toLocaleString('tr-TR')} bin`;
  return tl.toLocaleString('tr-TR');
};

// Araç ipucunda önce değer (belirgin), sonra etiketi gelir; seriler kısa bir çizgiyle işaretlenir.
function Ipucu({ active, payload, label, satirlar }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1 text-slate-500 dark:text-slate-400">{gunBicimle(label)}</p>
      {satirlar.map((s) => {
        const deger = payload.find((p) => p.dataKey === s.anahtar)?.value ?? 0;
        return (
          <p key={s.anahtar} className="flex items-center gap-2">
            {s.renk && <span className="inline-block h-0.5 w-3" style={{ background: s.renk }} />}
            <span className="font-semibold tabular-nums">{s.bicim(deger)}</span>
            <span className="text-slate-500 dark:text-slate-400">{s.ad}</span>
          </p>
        );
      })}
    </div>
  );
}

function TabloGorunumu({ gunler }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-slate-500 dark:text-slate-400">Tablo olarak göster</summary>
      <div className="mt-2 max-h-60 overflow-auto">
        <table className="w-full text-left tabular-nums">
          <thead className="text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-1 font-medium">Gün</th>
              <th className="py-1 text-right font-medium">İşlem</th>
              <th className="py-1 text-right font-medium">Hacim</th>
              <th className="py-1 text-right font-medium">Uyarı</th>
              <th className="py-1 text-right font-medium">Ret</th>
            </tr>
          </thead>
          <tbody>
            {[...gunler].reverse().map((g) => (
              <tr key={g.gun} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1">{gunBicimle(g.gun)}</td>
                <td className="py-1 text-right">{g.adet.toLocaleString('tr-TR')}</td>
                <td className="py-1 text-right">{kurusuBicimle(g.hacim_kurus)}</td>
                <td className="py-1 text-right">{g.uyari}</td>
                <td className="py-1 text-right">{g.ret}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const eksenOzellikleri = (renk) => ({
  tick: { fill: renk, fontSize: 11 },
  tickLine: false,
  axisLine: false,
});

// Son 30 günün işlem hacmi. Tek seri olduğu için lejant yok; başlık seriyi adlandırır.
export function HacimGrafigi({ gunler }) {
  const r = useGrafikRenkleri();
  return (
    <Kutu baslik="Son 30 günün işlem hacmi">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={gunler} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke={r.izgara} />
            <XAxis dataKey="gun" tickFormatter={gunBicimle} {...eksenOzellikleri(r.eksen)} minTickGap={24} />
            <YAxis tickFormatter={kisaTutar} width={52} {...eksenOzellikleri(r.eksen)} />
            <Tooltip
              cursor={{ fill: r.imlec }}
              content={<Ipucu satirlar={[{ anahtar: 'hacim_kurus', ad: 'işlem hacmi', bicim: kurusuBicimle }]} />}
            />
            <Bar dataKey="hacim_kurus" fill={r.seri} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <TabloGorunumu gunler={gunler} />
    </Kutu>
  );
}

// Uyarı alan ve reddedilen işlemlerin günlük sayısı. İki seri: lejant ve çizgi sonu etiketleri birlikte.
export function KararGrafigi({ gunler }) {
  const r = useGrafikRenkleri();
  const seriler = [
    { anahtar: 'uyari', ad: 'uyarı alan', renk: r.uyari, bicim: (d) => d.toLocaleString('tr-TR') },
    { anahtar: 'ret', ad: 'reddedilen', renk: r.ret, bicim: (d) => d.toLocaleString('tr-TR') },
  ];
  return (
    <Kutu
      baslik="Uyarı alan ve reddedilen işlemler"
      sag={
        <div className="flex gap-3 text-xs text-slate-600 dark:text-slate-300">
          {seriler.map((s) => (
            <span key={s.anahtar} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4" style={{ background: s.renk }} />
              {s.ad}
            </span>
          ))}
        </div>
      }
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={gunler} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={r.izgara} />
            <XAxis dataKey="gun" tickFormatter={gunBicimle} {...eksenOzellikleri(r.eksen)} minTickGap={24} />
            <YAxis allowDecimals={false} width={36} {...eksenOzellikleri(r.eksen)} />
            <Tooltip cursor={{ stroke: r.eksen, strokeDasharray: '3 3' }} content={<Ipucu satirlar={seriler} />} />
            {seriler.map((s) => (
              <Line
                key={s.anahtar}
                dataKey={s.anahtar}
                stroke={s.renk}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Kutu>
  );
}

// Kart harcamalarının kategorilere dağılımı. Yatay çubuklar, her birinin değeri yanında yazılı.
export function KategoriDagilimi({ kategoriler, etiketle }) {
  const r = useGrafikRenkleri();
  const enBuyuk = Math.max(...kategoriler.map((k) => k.tutar_kurus), 1);
  return (
    <Kutu baslik="Kart harcamaları (son 30 gün)">
      <ul className="space-y-2">
        {kategoriler.map((k) => (
          <li key={k.kategori} className="text-sm">
            <div className="flex justify-between gap-2">
              <span>{etiketle(k.kategori)}</span>
              <span className="tabular-nums text-slate-600 dark:text-slate-300">
                {kurusuBicimle(k.tutar_kurus)} · {k.adet.toLocaleString('tr-TR')} işlem
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-2 rounded-full" style={{ width: `${(k.tutar_kurus / enBuyuk) * 100}%`, background: r.seri }} />
            </div>
          </li>
        ))}
      </ul>
    </Kutu>
  );
}
