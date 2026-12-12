// Seçilen kartın özet rakamlarını ve alt ekranlara giden işlem menüsünü gösterir.
import { Link, useOutletContext, useParams } from 'react-router';
import { KART_TURLERI, etiket, kullanilabilir, tarihBicimle } from '../../bicim.js';
import { Kutu, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { kalanOdemeTutarlari, sonrakiKesimTarihi } from '../../ekstre.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kartDurumBilgisi, kartSonDortHane } from '../../kartlar.js';
import { kurusuBicimle } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';
import KartGorseli from './KartGorseli.jsx';
// Kartlar bölümünde harcama itirazlarını gösteren kart (KartlarBolumu yalnızca yönlendirme yapar).
import ItirazlarKarti from './ItirazlarKarti.jsx';

// İşlem menüsü satırlarının ortak simgesi.
function MenuSimgesi({ cizim }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-teal-700 dark:bg-slate-800 dark:text-teal-400">
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={cizim} />
      </svg>
    </span>
  );
}

export default function KartAyrintisi() {
  const { kartId } = useParams();
  const { ben, ekstre, yenile } = useOutletContext();
  const gizli = useGizli();

  // Müşteriye ait etkin (silinmemiş) kart bulunur.
  const kart = ben.kartlar.find(
    (k) => String(k.id) === String(kartId) && !(k.tur === 'SANAL' && k.durum === 'BLOKE'),
  );

  if (!kart) {
    return (
      <div className="space-y-4">
        <BolumBasligi baslik="Kart bulunamadı" okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Aradığınız kart bulunamadı veya kullanımdan kaldırılmış olabilir.
          </p>
          <div className="mt-4">
            <Link to="/kartlar" className={`${ikincilDugme} inline-flex items-center justify-center`}>
              Kartlara dön
            </Link>
          </div>
        </Kutu>
      </div>
    );
  }

  const listeYolu = kart.tur === 'BANKA' ? '/kartlar/banka' : '/kartlar/kredi';
  const listeMetni = kart.tur === 'BANKA' ? 'Banka kartlarına dön' : 'Kredi kartlarına dön';
  // Rakamlar kartın bağlı olduğu hesaptan alınır.
  const kartHesabi = ben.hesaplar.find((h) => h.id === kart.hesap_id);
  const krediHesabi = kartHesabi?.tur === 'KREDI_KARTI' ? kartHesabi : null;
  const vadesizHesap = kartHesabi?.tur === 'VADESIZ' ? kartHesabi : null;
  const guncelBorc = krediHesabi ? Math.max(0, 0 - krediHesabi.bakiye_kurus) : 0;
  const krediLimiti = krediHesabi ? Math.max(0, 0 - (krediHesabi.alt_sinir_kurus ?? 0)) : 0;
  const kullanilabilirKredi = krediHesabi ? kullanilabilir(krediHesabi) : 0;
  const vadesizBakiye = vadesizHesap ? kullanilabilir(vadesizHesap) : 0;
  const sonEkstre = ekstre?.ekstreler?.[0] ?? null;
  const { donemKalan } = kalanOdemeTutarlari(ekstre);
  const sonrakiKesim = ekstre ? sonrakiKesimTarihi(ekstre.kesim_gunu, ben.simdi) : null;
  const durum = kartDurumBilgisi(kart);

  // Kart türüne göre alt ekranlara giden işlem menüsü öğeleri hazırlanır.
  const menuOgeleri =
    kart.tur === 'KREDI'
      ? [
          {
            yol: `/kartlar/${kart.id}/hareketler`,
            baslik: 'Kart hareketleri',
            altBilgi: 'Harcamalar, ödemeler ve faiz hareketleri',
            cizim: 'M4 6h16M4 12h16M4 18h10',
          },
          {
            yol: `/kartlar/${kart.id}/ekstre`,
            baslik: 'Ekstre ve taksitler',
            altBilgi: sonEkstre
              ? `Son ödeme ${tarihBicimle(sonEkstre.son_odeme)}`
              : sonrakiKesim
                ? `İlk hesap kesimi ${tarihBicimle(sonrakiKesim)}`
                : 'Dönem özeti ve taksitler',
            cizim: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6',
          },
          {
            yol: '/kartlar/borc-ode',
            baslik: 'Borç öde',
            altBilgi:
              guncelBorc > 0
                ? `Güncel borç ${gizliBicimle(gizli, kurusuBicimle(guncelBorc))}`
                : 'Ödenecek borç yok',
            cizim: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
          },
          {
            yol: `/kartlar/${kart.id}/limit`,
            baslik: 'Limit işlemleri',
            altBilgi: `Mevcut limit ${gizliBicimle(gizli, kurusuBicimle(krediLimiti))}`,
            cizim: 'M12 19V5M5 12l7-7 7 7',
          },
          {
            yol: `/kartlar/${kart.id}/ayarlar`,
            baslik: 'Kart ayarları',
            altBilgi: `${durum.etiket} · İnternet ${kart.internet_izni ? 'açık' : 'kapalı'}`,
            cizim: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
          },
        ]
      : kart.tur === 'BANKA'
        ? [
            {
              yol: `/kartlar/${kart.id}/hareketler`,
              baslik: 'Kart hareketleri',
              altBilgi: 'Bu kartla yapılan harcamalar',
              cizim: 'M4 6h16M4 12h16M4 18h10',
            },
            {
              yol: `/kartlar/${kart.id}/ayarlar`,
              baslik: 'Kart ayarları',
              altBilgi: `${durum.etiket} · İnternet ${kart.internet_izni ? 'açık' : 'kapalı'}`,
              cizim: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
            },
          ]
        : [
            {
              yol: `/kartlar/${kart.id}/hareketler`,
              baslik: 'Kart hareketleri',
              altBilgi: 'Bu sanal kartla yapılan harcamalar',
              cizim: 'M4 6h16M4 12h16M4 18h10',
            },
            {
              yol: `/kartlar/${kart.id}/ayarlar`,
              baslik: 'Kart ayarları',
              altBilgi: 'Günlük limit ve kartı silme',
              cizim: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
            },
          ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to={listeYolu}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
        >
          <span aria-hidden="true">←</span>
          <span>{listeMetni}</span>
        </Link>
        <BolumBasligi
          baslik={`${etiket(KART_TURLERI, kart.tur)} · ${kartSonDortHane(kart.numara)}`}
          okunmamis={ben.okunmamis_bildirim}
          yenile={yenile}
        />
      </div>

      {/* Üstte kart görseli ve en fazla 3-4 temel rakam. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0">
          <KartGorseli kart={kart} />
        </div>
        <Kutu className="flex flex-col justify-center">
          {kart.tur === 'KREDI' ? (
            <dl className="grid grid-cols-2 gap-4 text-sm [&>div]:min-w-0">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Güncel borç</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl">
                  {gizliBicimle(gizli, kurusuBicimle(guncelBorc))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Kullanılabilir limit</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl text-teal-700 dark:text-teal-400">
                  {gizliBicimle(gizli, kurusuBicimle(kullanilabilirKredi))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Kart limiti</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(krediLimiti))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">
                  {sonEkstre ? 'Son ödeme' : 'Sonraki kesim'}
                </dt>
                <dd className="mt-1 font-semibold">
                  {sonEkstre ? (
                    <>
                      <span>{tarihBicimle(sonEkstre.son_odeme)}</span>
                      {donemKalan > 0 && (
                        <span className="block text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                          {gizliBicimle(gizli, kurusuBicimle(donemKalan))}
                        </span>
                      )}
                    </>
                  ) : sonrakiKesim ? (
                    tarihBicimle(sonrakiKesim)
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
            </dl>
          ) : kart.tur === 'BANKA' ? (
            <dl className="grid grid-cols-2 gap-4 text-sm [&>div]:min-w-0">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Hesap bakiyesi</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl">
                  {gizliBicimle(gizli, kurusuBicimle(vadesizBakiye))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Günlük harcama limiti</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl text-teal-700 dark:text-teal-400">
                  {gizliBicimle(gizli, kurusuBicimle(kart.gunluk_limit_kurus))}
                </dd>
              </div>
            </dl>
          ) : (
            <dl className="grid grid-cols-2 gap-4 text-sm [&>div]:min-w-0">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Kullanılabilir limit</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl text-teal-700 dark:text-teal-400">
                  {gizliBicimle(gizli, kurusuBicimle(kullanilabilirKredi))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Günlük harcama limiti</dt>
                <dd className="mt-1 break-words font-baslik text-lg font-semibold tabular-nums sm:text-xl">
                  {gizliBicimle(gizli, kurusuBicimle(kart.gunluk_limit_kurus))}
                </dd>
              </div>
            </dl>
          )}
        </Kutu>
      </div>

      {/* Alt ekranlara giden simgeli işlem menüsü. */}
      <Kutu baslik="Kart işlemleri">
        <nav aria-label="Kart işlemleri">
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {menuOgeleri.map((oge) => (
              <li key={oge.yol}>
                <Link
                  to={oge.yol}
                  className="flex min-h-14 items-center justify-between gap-3 rounded-2xl px-2 py-3 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:hover:bg-slate-800/50"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <MenuSimgesi cizim={oge.cizim} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-900 dark:text-slate-100">{oge.baslik}</span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{oge.altBilgi}</span>
                    </span>
                  </span>
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0 text-slate-400"
                  >
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Kutu>
      {/* Müşterinin harcama itirazları listesi. */}
      <ItirazlarKarti yenile={yenile} />
    </div>
  );
}
