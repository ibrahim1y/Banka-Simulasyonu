// Para transferleri ve ödemeler bölümü: havale/kart formları, para iste, düzenli ödemeler ve tanıdıklarım.
import { useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router';
import { Kutu } from '../../bilesenler/ortak.jsx';
import BekleyenIslemler from './BekleyenIslemler.jsx';
import BolumBasligi from './BolumBasligi.jsx';
import DuzenliOdemeler from './DuzenliOdemeler.jsx';
import IslemFormlari from './IslemFormlari.jsx';
import ParaIste from './ParaIste.jsx';
// Karekod ile ödeme kartı.
import KarekodKarti from './KarekodKarti.jsx';

const GECERLI_SEKMELER = ['havale', 'kart', 'borc'];

export default function OdemelerBolumu() {
  // Taksit seçenekleri ve alt sınırı için ekstre verisi bağlamdan alınır.
  const { ben, istekler, talimatlar, bekleyenIslemler, ekstre, yenile } = useOutletContext();
  const [aramaParametreleri, setAramaParametreleri] = useSearchParams();
  const urlSekme = aramaParametreleri.get('sekme');
  const [yerelSekme, setYerelSekme] = useState('havale');
  const sekme = GECERLI_SEKMELER.includes(urlSekme) ? urlSekme : yerelSekme;

  const sekmeDegistir = (yeni) => {
    setYerelSekme(yeni);
    if (urlSekme) {
      setAramaParametreleri({ sekme: yeni }, { replace: true });
    }
  };

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Para transferleri ve ödemeler"
        aciklama="Havale yapın, kartla ödeme gerçekleştirin, para isteyin ve düzenli ödeme talimatlarınızı yönetin."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      <BekleyenIslemler bekleyenler={bekleyenIslemler} simdi={ben.simdi} yenile={yenile} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {/* Ekstre taksit ayarları işlem formuna iletilir. */}
          <IslemFormlari ben={ben} yenile={yenile} sekme={sekme} setSekme={sekmeDegistir} bekleyenler={bekleyenIslemler} ekstre={ekstre} />
          {/* Karekod ile ödeme ve deneme kasa ekranı kartı. */}
          <KarekodKarti ben={ben} yenile={yenile} />
          <ParaIste ben={ben} istekler={istekler} yenile={yenile} />
          <DuzenliOdemeler ben={ben} talimatlar={talimatlar} yenile={yenile} />
        </div>
        <div className="min-w-0 space-y-5">
          <Kutu baslik="Tanıdıklarım">
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              Bu sanal müşteriler zaman zaman sana para gönderir. Onlara para göndermek için hesap numaralarını kullanabilirsin.
            </p>
            <ul className="space-y-1.5">
              {ben.tanidiklar.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">
                    {t.ad} {t.soyad}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">{t.hesap_no}</span>
                </li>
              ))}
            </ul>
          </Kutu>
        </div>
      </div>
    </div>
  );
}
