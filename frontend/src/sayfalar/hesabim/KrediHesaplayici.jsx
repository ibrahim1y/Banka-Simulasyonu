// Yalnızca bilgilendirme amaçlı, KKDF (%15) ve BSMV (%15) dahil tüketici kredisi hesaplayıcı kartı.
import { useState } from 'react';
import { girdiSinifi, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
// Hesaplanan ödeme planı açılır pencerede gösterilir.
import BilgiPenceresi from '../../bilesenler/BilgiPenceresi.jsx';
import { krediPlani } from '../../faiz.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const EN_AZ_VADE = 3;
const EN_FAZLA_VADE = 36;

// Kullanıcının virgül veya nokta ile yazdığı aylık faiz oranını sayıya çevirir.
const faizOraniniCevir = (metin) => {
  const temiz = String(metin ?? '').trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,4})?$/.test(temiz)) return null;
  const sayi = Number(temiz);
  return Number.isFinite(sayi) && sayi >= 0 && sayi <= 100 ? sayi : null;
};

// Hesabım sayfasındaki tüketici kredisi hesaplayıcı kartı.
export default function KrediHesaplayici() {
  const [tutar, setTutar] = useState('50000');
  const [vade, setVade] = useState('12');
  const [aylikFaiz, setAylikFaiz] = useState('3,50');
  const [planAcik, setPlanAcik] = useState(false);

  const anaparaKurus = tutariKurusaCevir(tutar);
  const vadeSayi = /^\d+$/.test(String(vade).trim()) ? Number(vade) : NaN;
  const vadeGecerli = Number.isInteger(vadeSayi) && vadeSayi >= EN_AZ_VADE && vadeSayi <= EN_FAZLA_VADE;
  const faizYuzde = faizOraniniCevir(aylikFaiz);

  let hata = null;
  if (anaparaKurus === null) {
    hata = 'Geçerli bir kredi tutarı girin (ör. 50000 veya 25000,50).';
  } else if (!vadeGecerli) {
    hata = `Vade ${EN_AZ_VADE} ile ${EN_FAZLA_VADE} ay arasında tam sayı olmalıdır.`;
  } else if (faizYuzde === null) {
    hata = 'Geçerli bir aylık faiz oranı girin (ör. 3,50).';
  }

  const plan = !hata ? krediPlani(anaparaKurus, vadeSayi, faizYuzde) : null;

  return (
    <Kutu baslik="Kredi hesaplayıcı">
      <div className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Bu bir hesaplayıcıdır, kredi kullandırılmaz. Tüketici kredisinde aylık akdi faize %15 KKDF ve %15 BSMV eklenir.
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span className="text-sm text-slate-600 dark:text-slate-300">Kredi tutarı (TL)</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="Örn. 50000"
              value={tutar}
              onChange={(e) => setTutar(e.target.value)}
              aria-invalid={anaparaKurus === null}
              className={girdiSinifi}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-slate-600 dark:text-slate-300">Vade (3–36 ay)</span>
            <input
              type="number"
              min={EN_AZ_VADE}
              max={EN_FAZLA_VADE}
              step={1}
              value={vade}
              onChange={(e) => setVade(e.target.value)}
              aria-invalid={!vadeGecerli}
              className={girdiSinifi}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm text-slate-600 dark:text-slate-300">Aylık faiz (%)</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="Örn. 3,50"
              value={aylikFaiz}
              onChange={(e) => setAylikFaiz(e.target.value)}
              aria-invalid={faizYuzde === null}
              className={girdiSinifi}
            />
          </label>
        </div>

        {hata && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
            {hata}
          </p>
        )}

        {plan && (
          <div className="space-y-4">
            <dl className="grid gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-3 dark:bg-slate-800/50">
              <div>
                <dt className="text-xs text-slate-600 dark:text-slate-400">Aylık taksit</dt>
                <dd className="mt-0.5 font-baslik text-lg font-semibold tabular-nums">
                  {kurusuBicimle(plan.aylikTaksitKurus)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600 dark:text-slate-400">Toplam geri ödeme</dt>
                <dd className="mt-0.5 font-baslik text-lg font-semibold tabular-nums">
                  {kurusuBicimle(plan.toplamOdemeKurus)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600 dark:text-slate-400">Toplam faiz + vergi</dt>
                <dd className="mt-0.5 font-baslik text-lg font-semibold tabular-nums">
                  {kurusuBicimle(plan.toplamFaizVergiKurus)}
                </dd>
              </div>
            </dl>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Vergiler dahil efektif aylık oran:{' '}
              <span className="font-semibold tabular-nums">
                %{plan.efektifAylikOranYuzde.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </p>

            <div>
              <button type="button" aria-haspopup="dialog" onClick={() => setPlanAcik(true)} className={ikincilDugme}>
                Ödeme planını göster
              </button>
            </div>

            <BilgiPenceresi
              acik={planAcik}
              baslik="Ödeme planı"
              aciklama={`${kurusuBicimle(anaparaKurus)} · ${vadeSayi} ay · aylık %${aylikFaiz} faiz (hesaplayıcı)`}
              kapat={() => setPlanAcik(false)}
            >
              {/* Dar ekranda her ay alt alta bir kart olarak gösterilir; yatay kaydırma gerekmez. */}
              <ol className="space-y-2 md:hidden">
                {plan.satirlar.map((s) => (
                  <li key={s.ay} className="rounded-2xl border border-slate-200 p-3 text-sm dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{s.ay}. ay</p>
                      <p className="font-semibold tabular-nums">{kurusuBicimle(s.taksitKurus)}</p>
                    </div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-xs tabular-nums">
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Anapara</dt>
                        <dd>{kurusuBicimle(s.anaparaKurus)}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Faiz</dt>
                        <dd>{kurusuBicimle(s.faizKurus)}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">KKDF + BSMV</dt>
                        <dd>{kurusuBicimle(s.kkdfKurus + s.bsmvKurus)}</dd>
                      </div>
                    </dl>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400">Kalan anapara</span>
                      <span className="tabular-nums">{kurusuBicimle(s.kalanAnaparaKurus)}</span>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 md:block dark:border-slate-800">
                <table className="w-full min-w-[34rem] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <th scope="col" className="px-3 py-2.5 font-semibold">Ay</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Taksit</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Faiz</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">KKDF</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">BSMV</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Anapara</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-semibold">Kalan anapara</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-slate-800">
                    {plan.satirlar.map((s) => (
                      <tr key={s.ay}>
                        <td className="px-3 py-2 font-medium">{s.ay}</td>
                        <td className="px-3 py-2 text-right font-semibold">{kurusuBicimle(s.taksitKurus)}</td>
                        <td className="px-3 py-2 text-right">{kurusuBicimle(s.faizKurus)}</td>
                        <td className="px-3 py-2 text-right">{kurusuBicimle(s.kkdfKurus)}</td>
                        <td className="px-3 py-2 text-right">{kurusuBicimle(s.bsmvKurus)}</td>
                        <td className="px-3 py-2 text-right">{kurusuBicimle(s.anaparaKurus)}</td>
                        <td className="px-3 py-2 text-right">{kurusuBicimle(s.kalanAnaparaKurus)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BilgiPenceresi>
          </div>
        )}
      </div>
    </Kutu>
  );
}
