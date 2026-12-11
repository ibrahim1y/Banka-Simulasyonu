// Özet bölümünde kredi kartı özet kartının /kartlar bağlantısı ve ekstre bilgisi için eklemeler.
import { Link } from 'react-router';
import { kullanilabilir, tarihBicimle } from '../../bicim.js';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { kalanOdemeTutarlari, sonOdemeDurumMetni } from '../../ekstre.js';
import { MASKE, gizliBicimle, gizliDegistir, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

// Vadesiz hesabın bakiyesi sayfanın en büyük öğesidir.
export function VadesizBakiye({ hesap, kmhYolu = null }) {
  const gizli = useGizli();
  const ekHesapLimiti = Math.max(0, -(hesap.alt_sinir_kurus ?? 0));
  const [lira, kurus] = kurusuBicimle(hesap.bakiye_kurus).split(',');
  return (
    <section aria-label={hesap.ad}>
      {/* Bakiyeyi gizleme düğmesi. */}
      <div className="flex items-center gap-2">
        <p className="text-slate-600 dark:text-slate-300">Vadesiz hesabında</p>
        <button
          type="button"
          onClick={gizliDegistir}
          aria-pressed={gizli}
          aria-label="Tutarları gizle"
          title={gizli ? 'Tutarları göster' : 'Tutarları gizle'}
          className="flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
            {gizli && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
      <p className="mt-1 font-baslik text-5xl font-semibold tracking-tight tabular-nums sm:text-7xl">
        {gizli ? (
          MASKE
        ) : (
          <>
            {lira}
            <span className="text-slate-500 dark:text-slate-400">,{kurus}</span>
          </>
        )}
      </p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        {hesap.ad} · <span className="font-mono">{hesap.numara}</span>
      </p>
      {/* Ek hesap (KMH) vadesiz hesapla bütünleşik gösterilir: büyük rakam hesabın kendi bakiyesi,
          altında ek hesap limiti dahil harcanabilecek tutar. KMH yoksa ikisi aynıdır. */}
      <dl className="mt-4 grid max-w-md grid-cols-2 gap-3 rounded-2xl bg-white p-4 text-sm dark:bg-slate-900">
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Bakiye</dt>
          <dd className={`mt-0.5 font-semibold tabular-nums ${hesap.bakiye_kurus < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>
            {gizliBicimle(gizli, kurusuBicimle(hesap.bakiye_kurus))}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Kullanılabilir bakiye</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(Math.max(0, kullanilabilir(hesap))))}</dd>
        </div>
        {ekHesapLimiti > 0 && (
          <p className="col-span-2 text-xs text-slate-500 dark:text-slate-400">
            Ek hesap (KMH) limiti {gizliBicimle(gizli, kurusuBicimle(ekHesapLimiti))}
            {hesap.bakiye_kurus < 0 && <> · kullanılan {gizliBicimle(gizli, kurusuBicimle(-hesap.bakiye_kurus))}</>}
            {kmhYolu && (
              <>
                {' · '}
                <Link to={kmhYolu} className="font-medium text-teal-700 underline dark:text-teal-400">
                  Ek hesap ayarları
                </Link>
              </>
            )}
          </p>
        )}
      </dl>
    </section>
  );
}

// Kredi kartının borcu ve kalan limiti.
// Son ekstre varsa son ödeme tarihi ile kalan asgari tutar gösterilir; yol verilirse kart tıklanabilir olur.
export function KrediOzeti({ hesap, ekstre = null, simdi, yol = null }) {
  const gizli = useGizli();
  const sonEkstre = ekstre?.ekstreler?.[0] ?? null;
  const { asgariKalan } = sonEkstre ? kalanOdemeTutarlari(ekstre) : { asgariKalan: 0 };

  const icerik = (
    <Kutu className={yol ? 'transition-shadow hover:ring-2 hover:ring-teal-600/30' : ''}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">{hesap.ad}</p>
        <p className="font-baslik text-2xl font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(0 - hesap.bakiye_kurus)) /* sıfır borçta "-0" yazılmasın */}</p>
      </div>
      <p className="mt-1 text-right text-sm text-slate-600 dark:text-slate-400">güncel borç</p>
      <p className="mt-3 text-sm">
        Kullanılabilir limit: <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(kullanilabilir(hesap)))}</span>
        <span className="text-slate-600 dark:text-slate-400"> / {kurusuBicimle(-hesap.alt_sinir_kurus)}</span>
      </p>
      {sonEkstre && (
        <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <div className="flex items-center justify-between gap-2">
            <span>Son ödeme</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {tarihBicimle(sonEkstre.son_odeme)}
              {sonEkstre.durum !== 'ODENDI' && ` (${sonOdemeDurumMetni(sonEkstre.son_odeme, simdi)})`}
            </span>
          </div>
          {asgariKalan > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span>Kalan asgari</span>
              <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {gizliBicimle(gizli, kurusuBicimle(asgariKalan))}
              </span>
            </div>
          )}
        </div>
      )}
    </Kutu>
  );

  if (yol) {
    return (
      // Kartın tamamı bağlantı olduğundan nereye gittiği ekran okuyucuya ayrıca söylenir; tutarlar da okunmaya devam eder.
      <Link to={yol} className="block rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
        {icerik}
        <span className="sr-only">Ekstre ve kart ayrıntılarına git</span>
      </Link>
    );
  }
  return icerik;
}
