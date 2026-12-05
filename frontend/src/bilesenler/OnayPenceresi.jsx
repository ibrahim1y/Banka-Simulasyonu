// Uygulama içi erişilebilir onay penceresi (mobilde alttan açılan, masaüstünde ortalı kart).
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ilkOdakHedefi, odakSirasiHesapla, pencereRolu } from '../onay.js';
import { birincilDugme, HataKutusu, ikincilDugme } from './ortak.jsx';

const ODAKLANABILIR_SECICI =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const tehlikeDugme =
  'min-h-12 rounded-full bg-rose-700 px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-700';

// Tarayıcı confirm kutusu yerine kullanılan, odak kilitli ve tema uyumlu onay penceresi.
export default function OnayPenceresi({
  acik,
  baslik,
  aciklama,
  ayrintilar = null,
  onaylaMetni = 'Onayla',
  vazgecMetni = 'Vazgeç',
  tehlikeli = false,
  bekliyor = false,
  hata = null,
  onayla,
  kapat,
}) {
  const baslikId = useId();
  const aciklamaId = useId();
  const pencereRef = useRef(null);
  const vazgecRef = useRef(null);
  const onaylaRef = useRef(null);

  // Açılışta arka plan kaydırmasını kilitler, odağı uygun düğmeye taşır; kapanışta önceki odağı geri verir.
  useEffect(() => {
    if (!acik) return undefined;
    const oncekiOdak = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const oncekiTasma = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const hedef = ilkOdakHedefi(tehlikeli) === 'vazgec' ? vazgecRef.current : onaylaRef.current;
    hedef?.focus();

    return () => {
      document.body.style.overflow = oncekiTasma;
      if (oncekiOdak && oncekiOdak.isConnected) {
        oncekiOdak.focus();
      }
    };
  }, [acik, tehlikeli]);

  // Escape ile kapatmayı ve Tab tuşuyla pencere içinde odak döngüsünü yönetir.
  useEffect(() => {
    if (!acik) return undefined;
    const tusDinle = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!bekliyor) kapat();
        return;
      }
      if (e.key === 'Tab') {
        const kapsayici = pencereRef.current;
        if (!kapsayici) return;
        const odaklanabilirler = Array.from(kapsayici.querySelectorAll(ODAKLANABILIR_SECICI));
        if (odaklanabilirler.length === 0) {
          // İşlem sürerken düğmeler pasifse odak pencerenin kendisinde tutulur.
          e.preventDefault();
          kapsayici.focus();
          return;
        }
        const aktifIndeks = odaklanabilirler.indexOf(document.activeElement);
        const sonrakiIndeks = odakSirasiHesapla(aktifIndeks, odaklanabilirler.length, e.shiftKey);
        e.preventDefault();
        odaklanabilirler[sonrakiIndeks]?.focus();
      }
    };
    window.addEventListener('keydown', tusDinle);
    return () => window.removeEventListener('keydown', tusDinle);
  }, [acik, bekliyor, kapat]);

  if (!acik) return null;

  const icerik = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      // Pencere içinden başlayan sürükleme dışarıda bitince kapanmasın diye basış anına bakılır.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !bekliyor) kapat();
      }}
    >
      <div
        ref={pencereRef}
        tabIndex={-1}
        role={pencereRolu(tehlikeli)}
        aria-modal="true"
        aria-labelledby={baslikId}
        aria-describedby={aciklama ? aciklamaId : undefined}
        className="max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl outline-none sm:max-w-md sm:rounded-3xl sm:p-6 dark:border dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 id={baslikId} className="font-baslik text-lg font-semibold text-slate-900 dark:text-slate-100">
          {baslik}
        </h2>
        {aciklama && (
          <p id={aciklamaId} className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {aciklama}
          </p>
        )}

        {ayrintilar?.length > 0 && (
          <dl className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-3.5 text-sm dark:bg-slate-800/60">
            {ayrintilar.map((satir) => (
              <div key={satir.etiket} className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-xs text-slate-600 dark:text-slate-400">{satir.etiket}</dt>
                <dd className="min-w-0 break-words text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {satir.deger}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {hata && (
          <div className="mt-4">
            <HataKutusu mesaj={hata} />
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={vazgecRef}
            type="button"
            disabled={bekliyor}
            onClick={kapat}
            className={`${ikincilDugme} w-full sm:w-auto`}
          >
            {vazgecMetni}
          </button>
          <button
            ref={onaylaRef}
            type="button"
            disabled={bekliyor}
            onClick={onayla}
            className={`${tehlikeli ? tehlikeDugme : birincilDugme} w-full sm:w-auto`}
          >
            {bekliyor ? 'İşleniyor…' : onaylaMetni}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(icerik, document.body) : icerik;
}
