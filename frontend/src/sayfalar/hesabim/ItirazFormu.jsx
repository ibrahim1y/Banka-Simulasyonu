// Kart harcaması için açılır itiraz formu penceresi.
import { useId, useState } from 'react';
import { apiGonder } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import BilgiPenceresi from '../../bilesenler/BilgiPenceresi.jsx';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { EN_UZUN_ACIKLAMA, itirazDenetle, NEDENLER } from '../../itiraz.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

// Her işlem açıldığında sıfır durumla başlayan iç form bileşeni.
function ItirazFormuIcerik({ islem, kapat, tamamlandi }) {
  const tutarId = useId();
  const aciklamaId = useId();
  const kartKapatId = useId();

  const [neden, setNeden] = useState(NEDENLER[0].kod);
  const [dogruTutarMetni, setDogruTutarMetni] = useState('');
  const [kartiKapat, setKartiKapat] = useState(true);
  const [aciklama, setAciklama] = useState('');
  const [gonderiyor, setGonderiyor] = useState(false);
  const [hata, setHata] = useState(null);

  const isYeriAdi = islem.alan?.ad || islem.aciklama;
  const dogruKurus = neden === 'TUTAR_FARKLI' ? tutariKurusaCevir(dogruTutarMetni) : null;
  const iadeFarki =
    dogruKurus != null && dogruKurus < islem.tutar_kurus ? islem.tutar_kurus - dogruKurus : null;

  const gonder = async (e) => {
    e.preventDefault();
    setHata(null);
    const denetimHatasi = itirazDenetle({
      neden,
      dogruTutarMetni,
      islemTutarKurus: islem.tutar_kurus,
      aciklama,
    });
    if (denetimHatasi) {
      setHata(denetimHatasi);
      return;
    }

    setGonderiyor(true);
    try {
      await apiGonder('/api/ben/itirazlar', {
        islem_id: islem.id,
        neden,
        aciklama: aciklama.trim() || null,
        dogru_tutar_kurus: neden === 'TUTAR_FARKLI' ? dogruKurus : null,
        karti_kapat: neden === 'TANIMIYORUM' ? kartiKapat : false,
      });
      await tamamlandi?.();
      kapat();
    } catch (err) {
      setHata(err?.message || 'İtiraz gönderilemedi.');
    } finally {
      setGonderiyor(false);
    }
  };

  return (
    <form onSubmit={gonder} className="space-y-5">
      <dl className="grid grid-cols-1 gap-2 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-3 dark:bg-slate-800/60">
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">İş yeri</dt>
          <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">{isYeriAdi}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Tarih</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
            {zamanBicimle(islem.zaman)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">İşlem tutarı</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {kurusuBicimle(islem.tutar_kurus)}
          </dd>
        </div>
      </dl>

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          İtiraz nedeni
        </legend>
        <div className="space-y-2">
          {NEDENLER.map((secenek) => {
            const secili = neden === secenek.kod;
            return (
              <label
                key={secenek.kod}
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors ${
                  secili
                    ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                }`}
              >
                <input
                  type="radio"
                  name="itiraz_nedeni"
                  value={secenek.kod}
                  checked={secili}
                  onChange={() => {
                    setNeden(secenek.kod);
                    setHata(null);
                  }}
                  className="mt-0.5 size-4 accent-teal-700"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {secenek.ad}
                  </span>
                  <span className="block text-xs text-slate-600 dark:text-slate-400">
                    {secenek.aciklama}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {neden === 'TUTAR_FARKLI' && (
        <div>
          <label
            htmlFor={tutarId}
            className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Olması gereken tutar (TL)
          </label>
          <input
            id={tutarId}
            type="text"
            inputMode="decimal"
            value={dogruTutarMetni}
            onChange={(e) => {
              setDogruTutarMetni(e.target.value);
              setHata(null);
            }}
            placeholder="Örn. 150,00"
            className={girdiSinifi}
          />
          {iadeFarki != null && (
            <p className="mt-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
              İade edilecek fark: {kurusuBicimle(iadeFarki)}
            </p>
          )}
        </div>
      )}

      {neden === 'TANIMIYORUM' && (
        <label
          htmlFor={kartKapatId}
          className="flex cursor-pointer items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <input
            id={kartKapatId}
            type="checkbox"
            checked={kartiKapat}
            onChange={(e) => setKartiKapat(e.target.checked)}
            className="size-4 accent-teal-700"
          />
          <span className="font-medium">Kartımı da kapat (önerilir)</span>
        </label>
      )}

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <label
            htmlFor={aciklamaId}
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Açıklama (isteğe bağlı)
          </label>
          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {aciklama.length}/{EN_UZUN_ACIKLAMA}
          </span>
        </div>
        <textarea
          id={aciklamaId}
          rows={3}
          maxLength={EN_UZUN_ACIKLAMA}
          value={aciklama}
          onChange={(e) => {
            setAciklama(e.target.value);
            setHata(null);
          }}
          placeholder="İncelemeyi kolaylaştıracak kısa bir not ekleyebilirsiniz."
          className={`${girdiSinifi} min-h-24 resize-y py-2.5`}
        />
      </div>

      {hata && <HataKutusu mesaj={hata} />}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={gonderiyor}
          onClick={kapat}
          className={`${ikincilDugme} w-full sm:w-auto`}
        >
          Vazgeç
        </button>
        <button
          type="submit"
          disabled={gonderiyor}
          className={`${birincilDugme} w-full sm:w-auto`}
        >
          {gonderiyor ? 'Gönderiliyor…' : 'İtirazı gönder'}
        </button>
      </div>
    </form>
  );
}

// Harcama itirazı açılır pencere sarmalayıcısı.
export default function ItirazFormu({ islem, acik, kapat, tamamlandi }) {
  return (
    <BilgiPenceresi
      acik={Boolean(acik && islem)}
      baslik="Harcama itirazı"
      aciklama="İtirazınız incelenir ve 3 simülasyon günü sonra sabah 11:00'de sonuç bildirilir."
      kapat={kapat}
    >
      {islem && (
        <ItirazFormuIcerik key={islem.id} islem={islem} kapat={kapat} tamamlandi={tamamlandi} />
      )}
    </BilgiPenceresi>
  );
}
