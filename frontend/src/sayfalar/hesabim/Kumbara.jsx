// Kumbara birikim kartı; para üstü biriktirme, hedef belirleme ve para yatırma/çekme işlemleri.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { kullanilabilir } from '../../bicim.js';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
// Kumbara aylık tahmini net faiz hesabı ve oran biçimleyici.
import { aylikNetFaiz, oranYuzdeBicimle } from '../../faiz.js';
import { hedefKalanKurus, hedefYuzdesi } from '../../odemeler.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

export default function Kumbara({ kumbara, vadesiz, yenile }) {
  const gizli = useGizli();
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [hedefAcik, setHedefAcik] = useState(false);
  const [hedefMetin, setHedefMetin] = useState('');
  const [hedefHata, setHedefHata] = useState(null);
  const [yon, setYon] = useState('YATIR');
  const [tutar, setTutar] = useState('');
  const [aktarimHata, setAktarimHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);

  const ayariKaydet = async (paraUstu, hedefKurus) => {
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder('/api/ben/kumbara/ayar', { para_ustu: paraUstu, hedef_kurus: hedefKurus });
      await yenile();
      return true;
    } catch (e) {
      setHata(e.message);
      return false;
    } finally {
      setBekliyor(false);
    }
  };

  const hedefiKaydet = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(hedefMetin);
    if (kurus === null) {
      setHedefHata('Geçerli bir hedef tutarı girin (ör. 5000 veya 2500,50).');
      return;
    }
    setHedefHata(null);
    if (await ayariKaydet(Boolean(kumbara.para_ustu), kurus)) {
      setHedefAcik(false);
    }
  };

  const aktarimiGonder = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) {
      setAktarimHata('Geçerli bir tutar girin (ör. 100 veya 150,50).');
      return;
    }
    setBekliyor(true);
    setAktarimHata(null);
    setHata(null);
    setSonuc(null);
    try {
      const yanit = await apiGonder('/api/ben/kumbara/aktar', { yon, tutar_kurus: kurus });
      setSonuc(yanit);
      if (yanit.karar !== 'RET') setTutar('');
      await yenile();
    } catch (err) {
      setAktarimHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  if (!kumbara) {
    return (
      <Kutu baslik="Kumbara">
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Banka kartı harcamalarının para üstünü otomatik biriktir, kendi hedefine adım adım ulaş.
          </p>
          {hata && <HataKutusu mesaj={hata} />}
          <button
            type="button"
            disabled={bekliyor}
            onClick={() => ayariKaydet(false, null)}
            className={birincilDugme}
          >
            {bekliyor ? 'Açılıyor…' : 'Kumbara aç'}
          </button>
        </div>
      </Kutu>
    );
  }

  const yuzde = hedefYuzdesi(kumbara.bakiye_kurus, kumbara.hedef_kurus);
  const kalan = hedefKalanKurus(kumbara.bakiye_kurus, kumbara.hedef_kurus);
  const paraUstuAcik = Boolean(kumbara.para_ustu);
  // Kumbara yıllık faiz ve stopaj oranlarıyla mevcut bakiyenin aylık tahmini net faizini hesaplar.
  const yillikFaizOnbinde = kumbara.yillik_faiz_onbinde ?? 3000;
  const stopajOnbinde = kumbara.stopaj_onbinde ?? 1750;
  const tahminiAylikNetKurus = aylikNetFaiz(kumbara.bakiye_kurus, yillikFaizOnbinde, stopajOnbinde);

  return (
    <Kutu baslik="Kumbara">
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="font-baslik text-2xl font-semibold tabular-nums">
              {gizliBicimle(gizli, kurusuBicimle(kumbara.bakiye_kurus))}
            </p>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{kumbara.numara}</p>
          </div>
          {yuzde !== null && (
            <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
              %{yuzde}
            </span>
          )}
        </div>

        {yuzde !== null && (
          <div className="space-y-1.5">
            <div
              role="progressbar"
              aria-valuenow={yuzde}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Kumbara hedef ilerlemesi"
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
            >
              <div
                className="h-full rounded-full bg-teal-700 transition-all dark:bg-teal-500"
                style={{ width: `${yuzde}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Hedef: <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(kumbara.hedef_kurus))}</span>
              </span>
              <span>
                {kalan === 0 ? 'Hedefe ulaşıldı!' : `Kalan: ${gizliBicimle(gizli, kurusuBicimle(kalan))}`}
              </span>
            </div>
          </div>
        )}

        {/* Kumbara yıllık faiz kuralı ve mevcut bakiye için aylık tahmini net faiz bilgisi. */}
        <div className="rounded-2xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100">
          <p>
            Yıllık {oranYuzdeBicimle(yillikFaizOnbinde, true)} faiz, ayın ilk günü geçen ayın ortalama bakiyesine işlenir
            (stopaj {oranYuzdeBicimle(stopajOnbinde, true)}).
          </p>
          <p className="mt-1 font-medium text-teal-800 dark:text-teal-300">
            Aylık tahmini net faiz:{' '}
            <span className="font-semibold tabular-nums">
              {gizliBicimle(gizli, kurusuBicimle(tahminiAylikNetKurus))}
            </span>
          </p>
        </div>

        <div className="space-y-3 rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span id="kumbara-para-ustu" className="font-medium">
                Para üstünü biriktir
              </span>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Banka kartı harcamaları bir sonraki 10 TL&apos;ye yuvarlanır, fark kumbaraya aktarılır.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={paraUstuAcik}
              aria-labelledby="kumbara-para-ustu"
              disabled={bekliyor}
              onClick={() => ayariKaydet(!paraUstuAcik, kumbara.hedef_kurus)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                paraUstuAcik ? 'bg-teal-700 dark:bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span
                className={`absolute top-1 left-1 size-5 rounded-full bg-white transition-transform ${
                  paraUstuAcik ? 'translate-x-5' : ''
                }`}
              />
            </button>
          </div>

          {hedefAcik ? (
            <form onSubmit={hedefiKaydet} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
              <label htmlFor="kumbara-hedef-girdi" className="block text-sm text-slate-600 dark:text-slate-300">
                Birikim hedefi (TL)
              </label>
              <input
                id="kumbara-hedef-girdi"
                inputMode="decimal"
                autoComplete="off"
                placeholder="Örn. 5000"
                value={hedefMetin}
                onChange={(e) => {
                  setHedefMetin(e.target.value);
                  if (hedefHata) setHedefHata(null);
                }}
                aria-invalid={Boolean(hedefHata)}
                aria-describedby={hedefHata ? 'kumbara-hedef-hata' : undefined}
                className={girdiSinifi}
              />
              {hedefHata && (
                <p id="kumbara-hedef-hata" role="alert" className="text-sm text-rose-700 dark:text-rose-300">
                  {hedefHata}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={bekliyor} className={birincilDugme}>
                  Kaydet
                </button>
                <button
                  type="button"
                  disabled={bekliyor}
                  onClick={() => {
                    setHedefAcik(false);
                    setHedefHata(null);
                  }}
                  className={ikincilDugme}
                >
                  Vazgeç
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
              <span className="text-slate-600 dark:text-slate-300">
                {kumbara.hedef_kurus ? 'Birikim hedefi tanımlı' : 'Birikim hedefi yok'}
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={bekliyor}
                  onClick={() => {
                    setHedefMetin(kumbara.hedef_kurus ? String(kumbara.hedef_kurus / 100) : '');
                    setHedefHata(null);
                    setHedefAcik(true);
                  }}
                  className="min-h-11 rounded-full px-3 font-semibold text-teal-700 underline disabled:opacity-50 dark:text-teal-400"
                >
                  {kumbara.hedef_kurus ? 'Hedefi değiştir' : 'Hedef belirle'}
                </button>
                {kumbara.hedef_kurus && (
                  <button
                    type="button"
                    disabled={bekliyor}
                    onClick={() => ayariKaydet(paraUstuAcik, null)}
                    className="min-h-11 rounded-full px-3 font-semibold text-rose-700 underline disabled:opacity-50 dark:text-rose-300"
                  >
                    Hedefi kaldır
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {hata && <HataKutusu mesaj={hata} />}

        <form onSubmit={aktarimiGonder} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div role="tablist" aria-label="Kumbara aktarım yönü" className="flex gap-1 rounded-3xl bg-slate-100 p-1 dark:bg-slate-800">
            {[
              { kod: 'YATIR', ad: 'Para yatır' },
              { kod: 'CEK', ad: 'Para çek' },
            ].map((s) => (
              <button
                key={s.kod}
                type="button"
                role="tab"
                aria-selected={yon === s.kod}
                onClick={() => {
                  setYon(s.kod);
                  setAktarimHata(null);
                  setSonuc(null);
                }}
                className={`min-h-11 flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
                  yon === s.kod ? 'bg-white font-semibold dark:bg-slate-950' : 'font-medium text-slate-700 dark:text-slate-300'
                }`}
              >
                {s.ad}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {yon === 'YATIR'
              ? `Vadesiz kullanılabilir bakiye: ${gizliBicimle(gizli, kurusuBicimle(vadesiz ? kullanilabilir(vadesiz) : 0))}`
              : `Kumbara bakiyesi: ${gizliBicimle(gizli, kurusuBicimle(kumbara.bakiye_kurus))}`}
          </p>
          <div className="space-y-1">
            <label htmlFor="kumbara-tutar-girdi" className="block text-sm text-slate-600 dark:text-slate-300">
              Tutar (TL)
            </label>
            <input
              id="kumbara-tutar-girdi"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Örn. 150,00"
              value={tutar}
              onChange={(e) => {
                setTutar(e.target.value);
                if (aktarimHata) setAktarimHata(null);
              }}
              aria-invalid={Boolean(aktarimHata)}
              aria-describedby={aktarimHata ? 'kumbara-aktarim-hata' : undefined}
              className={girdiSinifi}
            />
          </div>
          {aktarimHata && (
            <p id="kumbara-aktarim-hata" role="alert" className="text-sm text-rose-700 dark:text-rose-300">
              {aktarimHata}
            </p>
          )}
          <SonucKutusu sonuc={sonuc} />
          <button type="submit" disabled={bekliyor} className={`${birincilDugme} w-full`}>
            {bekliyor ? 'İşleniyor…' : yon === 'YATIR' ? 'Kumbaraya yatır' : 'Vadesize çek'}
          </button>
        </form>
      </div>
    </Kutu>
  );
}
