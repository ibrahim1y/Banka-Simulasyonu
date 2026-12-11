// Serbest çalışanların tampon hedefi üstünde kalan havuz fazlasını yatırıma aktarma ayarlarını yönetir.
import { useState } from 'react';
import { Link } from 'react-router';
import { apiGonder } from '../../api.js';
import { HataKutusu, Kutu, birincilDugme } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../../para.js';

export default function SerbestYatirimAyari({ yatirim, yenile }) {
  const [aktif, setAktif] = useState(Boolean(yatirim?.aktif));
  const [oranOnbinde, setOranOnbinde] = useState(yatirim?.oran_onbinde ?? 5000);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [kaydedildi, setKaydedildi] = useState(false);

  // Sunucudaki ayar değişince bileşen üst taraftaki key ile yeniden kurulur ve bu ilk değerleri alır.
  if (!yatirim) return null;

  const oranlar = Array.isArray(yatirim.oranlar) && yatirim.oranlar.length > 0 ? yatirim.oranlar : [2500, 5000, 10000];
  const korunanKurus = yatirim.korunan_kurus ?? 0;
  const fazlaKurus = yatirim.fazla_kurus ?? 0;
  const aktarilabilirKurus = yatirim.aktarilabilir_kurus ?? 0;
  const buAyAktarilanKurus = yatirim.bu_ay_aktarilan_kurus ?? 0;
  const enAzKurus = yatirim.en_az_kurus ?? 0;
  const fazlaYetersiz = enAzKurus > 0 && fazlaKurus < enAzKurus;

  const kaydet = async () => {
    setKaydediliyor(true);
    setHata(null);
    setKaydedildi(false);
    try {
      await apiGonder('/api/ben/serbest/yatirim-ayar', {
        aktif,
        oran_onbinde: oranOnbinde,
      });
      if (yenile) await yenile();
      setKaydedildi(true);
    } catch (e) {
      setHata(e.message);
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Kutu baslik="Tampon fazlasını yatırıma aktar">
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        Gelir Havuzu&apos;nda tampon hedefinin ve bir aylık maaşın üstünde kalan paranın seçtiğiniz oranı ayda bir kez yatırım hesabınıza gönderilir. Aktarım Yatırım sayfası açıkken yapılır.
      </p>

      <div className="mt-5 space-y-4">
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Otomatik yatırım aktarımı</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{aktif ? 'Açık' : 'Kapalı'}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aktif}
            aria-label="Tampon fazlasını yatırıma aktar"
            disabled={kaydediliyor}
            onClick={() => {
              setAktif((onceki) => !onceki);
              setKaydedildi(false);
            }}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              aktif ? 'bg-teal-600 dark:bg-teal-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform dark:bg-slate-950 ${
                aktif ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">Aktarım oranı</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Aktarım oranı">
            {oranlar.map((oran) => {
              const secili = oranOnbinde === oran;
              return (
                <button
                  key={oran}
                  type="button"
                  role="radio"
                  aria-checked={secili}
                  disabled={kaydediliyor}
                  onClick={() => {
                    setOranOnbinde(oran);
                    setKaydedildi(false);
                  }}
                  className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    secili
                      ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  %{Math.round(oran / 100)}
                </button>
              );
            })}
          </div>
        </div>

        {hata && <HataKutusu mesaj={hata} />}

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={kaydet} disabled={kaydediliyor} className={birincilDugme}>
            {kaydediliyor ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
          {kaydedildi && !hata && (
            <span role="status" className="text-xs font-medium text-teal-700 dark:text-teal-300">
              Ayarlar kaydedildi.
            </span>
          )}
        </div>
      </div>

      <dl className="mt-5 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 text-sm tabular-nums dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-slate-600 dark:text-slate-400">Korunan tutar</dt>
          <dd className="font-semibold text-slate-900 dark:text-slate-100">{kurusuBicimle(korunanKurus)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-slate-600 dark:text-slate-400">Havuzdaki fazla</dt>
          <dd className="font-semibold text-slate-900 dark:text-slate-100">{kurusuBicimle(fazlaKurus)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2 py-2.5">
          <dt className="text-slate-600 dark:text-slate-400">Bu ay aktarılabilir</dt>
          <dd className="font-semibold text-teal-700 dark:text-teal-300">{kurusuBicimle(aktarilabilirKurus)}</dd>
        </div>
        {buAyAktarilanKurus > 0 && (
          <div className="flex items-center justify-between gap-2 py-2.5">
            <dt className="text-slate-600 dark:text-slate-400">Bu ay aktarılan</dt>
            <dd className="font-semibold text-emerald-700 dark:text-emerald-300">{kurusuBicimle(buAyAktarilanKurus)}</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 space-y-2.5">
        {buAyAktarilanKurus > 0 && (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            Bu ayın aktarımı yapıldı.
          </p>
        )}

        {fazlaYetersiz && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            Aktarım için fazla en az {kurusuBicimle(enAzKurus)} olmalı.
          </p>
        )}

        {yatirim.aktif && aktarilabilirKurus > 0 && (
          <Link
            to="/yatirim"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-teal-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700"
          >
            Yatırım sayfasını aç ve aktar
          </Link>
        )}
      </div>
    </Kutu>
  );
}
