// Son 30 güne ait kural bazlı ret/uyarı sayıları, tutar, 24 saatlik dağılım ve en sık kategoriler raporu.
import { useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import { KATEGORILER, KURALLAR, etiket } from '../../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import { useGrafikRenkleri } from '../../grafikRenkleri.js';
import { kurusuBicimle } from '../../para.js';

// 24 saatlik İstanbul saati dağılımını küçük dikey çubuklarla çizer.
function SaatlikCubuklar({ saatler = [], kuralAdi }) {
  const r = useGrafikRenkleri();
  const liste = Array.isArray(saatler) && saatler.length === 24 ? saatler : Array(24).fill(0);
  const enYuksek = Math.max(...liste, 1);

  return (
    <div className="min-w-[120px]">
      <div
        role="img"
        aria-label={`${kuralAdi} 24 saatlik dağılım`}
        className="flex h-8 items-end gap-[2px]"
      >
        {liste.map((adet, saat) => {
          const oran = adet > 0 ? Math.max(12, Math.round((adet / enYuksek) * 100)) : 0;
          return (
            <span
              key={saat}
              title={`${String(saat).padStart(2, '0')}:00 — ${adet} işlem`}
              className="flex-1 rounded-t-xs bg-slate-200 dark:bg-slate-800"
              style={{
                height: adet > 0 ? `${oran}%` : '2px',
                backgroundColor: adet > 0 ? r.seri : undefined,
              }}
            />
          );
        })}
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] text-slate-400 dark:text-slate-500">
        <span>00</span>
        <span>12</span>
        <span>23</span>
      </div>
    </div>
  );
}

export default function KuralRaporu({ yenilemeSayaci }) {
  const [rapor, setRapor] = useState(null);
  const [hata, setHata] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/panel/kural-raporu').then(
      (veri) => {
        if (!iptal) {
          setRapor(veri);
          setHata(null);
        }
      },
      (e) => {
        if (!iptal) setHata(e.message);
      },
    );
    return () => {
      iptal = true;
    };
  }, [yenilemeSayaci]);

  return (
    <Kutu
      baslik="Kural raporu"
      sag={<span className="text-xs text-slate-500 dark:text-slate-400">Son 30 gün</span>}
    >
      {hata && <HataKutusu mesaj={hata} />}
      {!rapor && !hata && <Yukleniyor metin="Kural raporu yükleniyor…" />}
      {rapor && rapor.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Son 30 günde kural kaydı yok.</p>}
      {rapor && rapor.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm tabular-nums">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Kural</th>
                <th className="py-2 px-3 text-right font-medium">Adet</th>
                <th className="py-2 px-3 text-right font-medium">Ret / Uyarı</th>
                <th className="py-2 px-3 text-right font-medium">Toplam tutar</th>
                <th className="py-2 px-3 font-medium">24 saat dağılım</th>
                <th className="py-2 pl-3 font-medium">En sık kategoriler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rapor.map((k) => {
                const kuralAdi = etiket(KURALLAR, k.kural);
                const enSikKategoriler = Object.entries(k.kategoriler ?? {})
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3);
                return (
                  <tr key={k.kural}>
                    <td className="py-2.5 pr-4 font-medium">{kuralAdi}</td>
                    <td className="py-2.5 px-3 text-right">{k.adet.toLocaleString('tr-TR')}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <span className="text-rose-700 dark:text-rose-300">{k.ret.toLocaleString('tr-TR')} ret</span>
                      {' · '}
                      <span className="text-amber-800 dark:text-amber-300">{k.uyari.toLocaleString('tr-TR')} uyarı</span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">{kurusuBicimle(k.tutar_kurus)}</td>
                    <td className="py-2.5 px-3">
                      <SaatlikCubuklar saatler={k.saatler} kuralAdi={kuralAdi} />
                    </td>
                    <td className="py-2.5 pl-3">
                      {enSikKategoriler.length === 0 ? (
                        <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {enSikKategoriler.map(([kat, sayi]) => (
                            <span
                              key={kat}
                              className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              {etiket(KATEGORILER, kat)} ({sayi.toLocaleString('tr-TR')})
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Kutu>
  );
}
