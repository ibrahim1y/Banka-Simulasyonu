// Geniş içerik (ödeme planı gibi) için açılır pencere. Onay penceresiyle aynı görünümdedir;
// mobilde alttan açılır, masaüstünde ortalanır. Odak pencerede tutulur, Escape veya dış tıklama kapatır.
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { odakSirasiHesapla } from '../onay.js';

const ODAKLANABILIR_SECICI =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export default function BilgiPenceresi({ acik, baslik, aciklama, kapat, children }) {
  const baslikId = useId();
  const pencereRef = useRef(null);
  const kapatRef = useRef(null);

  useEffect(() => {
    if (!acik) return undefined;
    const oncekiOdak = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const oncekiTasma = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    kapatRef.current?.focus();
    return () => {
      document.body.style.overflow = oncekiTasma;
      if (oncekiOdak && oncekiOdak.isConnected) oncekiOdak.focus();
    };
  }, [acik]);

  useEffect(() => {
    if (!acik) return undefined;
    const tusDinle = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        kapat();
        return;
      }
      if (e.key === 'Tab') {
        const odaklanabilirler = Array.from(pencereRef.current?.querySelectorAll(ODAKLANABILIR_SECICI) ?? []);
        if (odaklanabilirler.length === 0) return;
        const aktifIndeks = odaklanabilirler.indexOf(document.activeElement);
        e.preventDefault();
        odaklanabilirler[odakSirasiHesapla(aktifIndeks, odaklanabilirler.length, e.shiftKey)]?.focus();
      }
    };
    window.addEventListener('keydown', tusDinle);
    return () => window.removeEventListener('keydown', tusDinle);
  }, [acik, kapat]);

  if (!acik) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) kapat();
      }}
    >
      <div
        ref={pencereRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={baslikId}
        className="flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-xl outline-none sm:max-w-3xl sm:rounded-3xl dark:border dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 sm:px-6 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id={baslikId} className="font-baslik text-lg font-semibold text-slate-900 dark:text-slate-100">
              {baslik}
            </h2>
            {aciklama && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{aciklama}</p>}
          </div>
          <button
            ref={kapatRef}
            type="button"
            onClick={kapat}
            aria-label="Kapat"
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
