// Hesabım ana ekranı (Özet): karşılama, toplam varlık, hızlı işlemler, hesap özetleri, bekleyen işlemler, son 5 hareket ve okunmamış bildirimler.
import { Link, useOutletContext } from 'react-router';
import { PROFILLER, etiket } from '../../bicim.js';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';
import BekleyenIslemler from './BekleyenIslemler.jsx';
import Bildirimler from './Bildirimler.jsx';
import { KrediOzeti, VadesizBakiye } from './Hesaplarim.jsx';

const HIZLI_ISLEMLER = [
  { yol: '/odemeler?sekme=havale', ad: 'Para gönder', cizim: 'M6 18 18 6M9 6h9v9', vurgulu: true },
  { yol: '/odemeler?sekme=kart', ad: 'Kart ile öde', cizim: 'M3 6h18v12H3zM3 10.5h18', vurgulu: false },
  { yol: '/doviz', ad: 'Döviz al', cizim: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6', vurgulu: false },
  { yol: '/yatirim', ad: 'Yatırım', cizim: 'M3 17l6-6 4 4 8-9', vurgulu: false },
];

function YuvarlakSimge({ cizim, vurgulu }) {
  return (
    <span
      className={`flex size-14 items-center justify-center rounded-full transition-colors ${
        vurgulu
          ? 'bg-teal-700 text-white group-hover:bg-teal-800 dark:bg-teal-600'
          : 'bg-slate-200 group-hover:bg-slate-300 dark:bg-slate-800 dark:group-hover:bg-slate-700'
      }`}
    >
      <svg
        aria-hidden="true"
        width="22"
        height="22"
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

export default function OzetBolumu() {
  // Kredi kartı özet kartında son ekstre bilgisini göstermek için ekstre bağlamdan alınır.
  const { ben, hareketler, vadeli, bekleyenIslemler, ekstre, yenile } = useOutletContext();
  const gizli = useGizli();

  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const acikVadeliler = (vadeli?.hesaplar ?? []).filter((h) => h.durum === 'ACIK');
  const vadeliToplam = acikVadeliler.reduce((t, h) => t + h.anapara_kurus, 0);
  const kumbaraBakiye = ben.kumbara?.bakiye_kurus ?? 0;
  const toplamVarlik = (vadesiz?.bakiye_kurus ?? 0) + kumbaraBakiye + vadeliToplam;
  const sonBes = hareketler.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">
            Merhaba, {ben.ad} {ben.soyad}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {ben.sehir} · {etiket(PROFILLER, ben.profil)} · kurgusal müşteri
          </p>
        </div>
        <Bildirimler okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
      </div>

      {ben.okunmamis_bildirim > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100"
        >
          <span>{ben.okunmamis_bildirim} okunmamış bildiriminiz var.</span>
          <Link to="/guvenlik" className="font-semibold text-teal-800 underline dark:text-teal-300">
            Bildirimleri gör
          </Link>
        </div>
      )}

      <BekleyenIslemler bekleyenler={bekleyenIslemler} simdi={ben.simdi} yenile={yenile} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <div className="space-y-4">
            <VadesizBakiye hesap={vadesiz} />
            {(kumbaraBakiye > 0 || vadeliToplam > 0) && (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Toplam varlık (vadesiz + birikim):{' '}
                <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(toplamVarlik))}
                </span>
              </p>
            )}
          </div>

          <div className="grid max-w-md grid-cols-4 gap-2">
            {HIZLI_ISLEMLER.map((i) => (
              <Link
                key={i.ad}
                to={i.yol}
                className="group flex flex-col items-center gap-2 text-center text-[13px] font-medium sm:text-sm"
              >
                <YuvarlakSimge cizim={i.cizim} vurgulu={i.vurgulu} />
                {i.ad}
              </Link>
            ))}
          </div>

          <Kutu
            baslik="Son hareketler"
            sag={
              <Link to="/hesaplar" className="text-sm font-medium text-teal-700 underline dark:text-teal-400">
                Tüm hareketler
              </Link>
            }
          >
            {sonBes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Henüz hareket yok.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {sonBes.map((islem) => (
                  <IslemSatiri key={islem.id} islem={islem} musteriId={ben.id} />
                ))}
              </ul>
            )}
          </Kutu>
        </div>

        <div className="min-w-0 space-y-4">
          {/* Kredi kartı özet kartı son ekstre bilgilerini gösterir ve tıklanınca Kartlar bölümüne gider. */}
          {kredi && <KrediOzeti hesap={kredi} ekstre={ekstre} simdi={ben.simdi} yol="/kartlar" />}

          <Kutu
            baslik="Birikim özeti"
            sag={
              <Link to="/birikim" className="text-xs font-medium text-teal-700 underline dark:text-teal-400">
                Yönet
              </Link>
            }
          >
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Kumbara</dt>
                <dd className="font-semibold tabular-nums">
                  {ben.kumbara ? gizliBicimle(gizli, kurusuBicimle(kumbaraBakiye)) : 'Açık değil'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">Vadeli mevduat ({acikVadeliler.length} açık)</dt>
                <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(vadeliToplam))}</dd>
              </div>
            </dl>
          </Kutu>

          <Kutu baslik="Yatırım hesabı">
            <p className="text-sm text-slate-600 dark:text-slate-300">Para aktarımı ve alım-satım Yatırım sayfasında.</p>
            <Link to="/yatirim" className="mt-2 inline-block text-sm font-medium text-teal-700 underline dark:text-teal-400">
              Yatırım sayfasını aç
            </Link>
          </Kutu>
        </div>
      </div>
    </div>
  );
}
