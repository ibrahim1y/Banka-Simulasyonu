// Sayfalar arasında gezinerek ilgili kartları vurgulayan etkileşimli tanıtım turu kaplaması.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  TANITIM_ADIMLARI,
  tanitimAdimi,
  tanitimAdiminiYaz,
  tanitimiBitir,
} from '../tanitim.js';
import { birincilDugme, ikincilDugme } from './ortak.jsx';

const VURGU_SINIFLARI = [
  'ring-4',
  'ring-amber-400',
  'ring-offset-4',
  'rounded-3xl',
  'dark:ring-amber-300',
  'dark:ring-offset-slate-950',
];

const ARAMA_SURESI_MS = 4000;

const aboneOl = (dinleyici) => {
  window.addEventListener('tanitim-degisti', dinleyici);
  window.addEventListener('storage', dinleyici);
  return () => {
    window.removeEventListener('tanitim-degisti', dinleyici);
    window.removeEventListener('storage', dinleyici);
  };
};

export default function TanitimTuru() {
  const adimIndeksi = useSyncExternalStore(aboneOl, tanitimAdimi, () => null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [bulunanHedef, setBulunanHedef] = useState(null);

  const gecerliAdim =
    adimIndeksi !== null && adimIndeksi >= 0 && adimIndeksi < TANITIM_ADIMLARI.length
      ? TANITIM_ADIMLARI[adimIndeksi]
      : null;

  // Adımın sayfası farklıysa ilgili rotaya yönlendir.
  useEffect(() => {
    if (!gecerliAdim) return;
    if (pathname !== gecerliAdim.yol) {
      navigate(gecerliAdim.yol);
    }
  }, [gecerliAdim, pathname, navigate]);

  // Hedef öğeyi 4 saniyeye kadar arar; bulunca ortalar ve geçici vurgu halkası ekler.
  useEffect(() => {
    if (!gecerliAdim || pathname !== gecerliAdim.yol) return undefined;

    let iptal = false;
    let vurguluOge = null;
    let rafId = null;
    let zamanlayiciId = null;
    const baslangic = Date.now();
    const secici = `[data-tanitim="${gecerliAdim.hedef}"]`;

    const ara = () => {
      if (iptal) return;
      const oge = document.querySelector(secici);
      if (oge) {
        vurguluOge = oge;
        oge.classList.add(...VURGU_SINIFLARI);
        oge.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setBulunanHedef(gecerliAdim.hedef);
        return;
      }
      if (Date.now() - baslangic < ARAMA_SURESI_MS) {
        zamanlayiciId = window.setTimeout(() => {
          rafId = window.requestAnimationFrame(ara);
        }, 120);
      }
    };

    rafId = window.requestAnimationFrame(ara);

    return () => {
      iptal = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (zamanlayiciId !== null) window.clearTimeout(zamanlayiciId);
      if (vurguluOge) {
        vurguluOge.classList.remove(...VURGU_SINIFLARI);
      }
    };
  }, [gecerliAdim, pathname]);

  // Sağ/Sol ok ve Escape tuşlarıyla turda gezinme.
  useEffect(() => {
    if (!gecerliAdim) return undefined;
    const tusDinle = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        tanitimiBitir();
        return;
      }
      const etiket = e.target?.tagName;
      if (etiket === 'INPUT' || etiket === 'TEXTAREA' || etiket === 'SELECT') return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (adimIndeksi >= TANITIM_ADIMLARI.length - 1) {
          tanitimiBitir();
        } else {
          tanitimAdiminiYaz(adimIndeksi + 1);
        }
      } else if (e.key === 'ArrowLeft' && adimIndeksi > 0) {
        e.preventDefault();
        tanitimAdiminiYaz(adimIndeksi - 1);
      }
    };
    window.addEventListener('keydown', tusDinle);
    return () => window.removeEventListener('keydown', tusDinle);
  }, [gecerliAdim, adimIndeksi]);

  if (!gecerliAdim) return null;

  const sonAdim = adimIndeksi >= TANITIM_ADIMLARI.length - 1;
  const hedefBulundu = bulunanHedef === gecerliAdim.hedef && pathname === gecerliAdim.yol;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-50 flex justify-center">
      <div
        role="dialog"
        aria-live="polite"
        aria-label="Uygulama tanıtım turu"
        className="pointer-events-auto w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            Tanıtım · {adimIndeksi + 1} / {TANITIM_ADIMLARI.length}
          </span>
          <button
            type="button"
            onClick={tanitimiBitir}
            aria-label="Turu kapat"
            title="Turu kapat"
            className="flex size-8 items-center justify-center rounded-full text-lg leading-none text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            ×
          </button>
        </div>

        <h2 className="mt-2.5 text-base font-semibold text-slate-900 dark:text-slate-100">
          {gecerliAdim.baslik}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {gecerliAdim.metin}
        </p>

        {!hedefBulundu && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Bu bölüm henüz yükleniyor…
          </p>
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={adimIndeksi === 0}
            onClick={() => tanitimAdiminiYaz(adimIndeksi - 1)}
            className={ikincilDugme}
          >
            Geri
          </button>
          <button
            type="button"
            onClick={() => {
              if (sonAdim) {
                tanitimiBitir();
              } else {
                tanitimAdiminiYaz(adimIndeksi + 1);
              }
            }}
            className={birincilDugme}
          >
            {sonAdim ? 'Bitir' : 'İleri'}
          </button>
        </div>
      </div>
    </div>
  );
}
