// Son 30 güne ait müşteri grupları özet tablosu (profil bazında bakiye, gelir, harcama ve uyarı oranı).
import { useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import { PROFILLER, etiket } from '../../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

export default function MusteriGruplari({ yenilemeSayaci }) {
  const [gruplar, setGruplar] = useState(null);
  const [hata, setHata] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/panel/musteri-gruplari').then(
      (veri) => {
        if (!iptal) {
          setGruplar(veri);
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
      baslik="Müşteri grupları"
      sag={<span className="text-xs text-slate-500 dark:text-slate-400">Son 30 gün</span>}
    >
      {hata && <HataKutusu mesaj={hata} />}
      {!gruplar && !hata && <Yukleniyor metin="Müşteri grupları yükleniyor…" />}
      {gruplar && gruplar.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Grup verisi yok.</p>}
      {gruplar && gruplar.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm tabular-nums">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Profil</th>
                <th className="py-2 px-3 text-right font-medium">Müşteri sayısı</th>
                <th className="py-2 px-3 text-right font-medium">Ort. bakiye</th>
                <th className="py-2 px-3 text-right font-medium">Ort. aylık gelir</th>
                <th className="py-2 px-3 text-right font-medium">Ort. aylık harcama</th>
                <th className="py-2 pl-3 text-right font-medium">Uyarı oranı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {gruplar.map((g) => (
                <tr key={g.profil}>
                  <td className="py-2.5 pr-4 font-medium">{etiket(PROFILLER, g.profil)}</td>
                  <td className="py-2.5 px-3 text-right">{g.musteri_sayisi.toLocaleString('tr-TR')}</td>
                  <td className="py-2.5 px-3 text-right">{kurusuBicimle(g.ortalama_bakiye_kurus)}</td>
                  <td className="py-2.5 px-3 text-right">{kurusuBicimle(g.ortalama_gelir_kurus)}</td>
                  <td className="py-2.5 px-3 text-right">{kurusuBicimle(g.ortalama_harcama_kurus)}</td>
                  <td className="py-2.5 pl-3 text-right">
                    %{(g.uyari_orani * 100).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Kutu>
  );
}
