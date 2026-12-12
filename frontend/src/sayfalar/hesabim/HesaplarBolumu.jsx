// Hesaplar ve hareketler bölümü: hesap listesi, takma ad, tüm hareketler ve harcama analizi.
import { useLocation, useOutletContext } from 'react-router';
// Gider etiketleri özeti.
import { useCallback, useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import EtiketOzeti from './EtiketOzeti.jsx';
import { Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';
import HarcamaAnalizi from './HarcamaAnalizi.jsx';
import Hareketler from './Hareketler.jsx';
import { KrediOzeti, VadesizBakiye } from './Hesaplarim.jsx';
import TakmaAdKarti from './TakmaAdKarti.jsx';
// Ortak hesap kartı içe aktarılır.
import OrtakHesapKarti from './OrtakHesapKarti.jsx';
// kredili mevduat hesabı (ek hesap) kartı.
import KmhKarti from './KmhKarti.jsx';

export default function HesaplarBolumu() {
  // KrediOzeti bağlantısı ve son ekstre bilgisi için ekstre bağlamdan alınır.
  const { ben, hareketler, analiz, vadeli, ekstre, dahaFazla, sonaGelindi, eskilerYukleniyor, yenile, etiketleriTazele } = useOutletContext();
  const gizli = useGizli();
  // "#ek-hesap" veya "#hareketler" bağlantısıyla gelindiğinde ilgili karta kaydırılır.
  const { hash } = useLocation();
  // Grafik ve ek hesap kartı sonradan yüklenip yukarıdaki alanı büyüttüğü için kaydırma içerik oturduktan sonra yinelenir.
  useEffect(() => {
    if (hash !== '#ek-hesap' && hash !== '#hareketler') return undefined;
    const kaydir = () => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
    const zamanlayicilar = [100, 700, 1500].map((ms) => window.setTimeout(kaydir, ms));
    return () => zamanlayicilar.forEach((z) => window.clearTimeout(z));
  }, [hash]);
  // Etiket özeti ayrı getirilir; etiket değişince özet ve yüklü hareketlerin etiketleri yenilenir.
  const [etiketOzeti, setEtiketOzeti] = useState(null);
  const ozetiGetir = useCallback(() => apiAl('/api/ben/etiketler').then(setEtiketOzeti, () => {}), []);
  useEffect(() => {
    ozetiGetir();
  }, [ozetiGetir, hareketler.length]);
  const etiketDegisti = useCallback(() => {
    ozetiGetir();
    etiketleriTazele();
  }, [ozetiGetir, etiketleriTazele]);

  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const krediKarti = ben.kartlar.find((k) => k.tur === 'KREDI');
  const krediKartiYolu = krediKarti ? `/kartlar/${krediKarti.id}` : '/kartlar/kredi';
  // İhtiyaç kredisi hesapları kalan borç olarak listelenmek üzere ayrılır.
  // Borcu kalmayan, kapanmış kredilerin hesapları listelenmez.
  const krediHesaplari = ben.hesaplar.filter((h) => h.tur === 'KREDI' && h.bakiye_kurus < 0);
  const acikVadeliler = (vadeli?.hesaplar ?? []).filter((h) => h.durum === 'ACIK');

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Hesaplar ve hareketler"
        aciklama="Hesap bakiyeleriniz, kolay adresiniz, harcama analiziniz ve tüm hesap hareketleriniz."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <VadesizBakiye hesap={vadesiz} kmhYolu="#ek-hesap" />
          {/* Ek hesap yönetimi Krediler'den vadesiz hesabın yanına taşındı. */}
          <div id="ek-hesap" data-tanitim="kmh" className="scroll-mt-24">
            <KmhKarti yenile={yenile} />
          </div>
          <HarcamaAnalizi analiz={analiz} />
          {/* Hareketler kapalı başlar; "Tüm hareketler" bağlantısıyla gelindiğinde açık açılır. */}
          <div id="hareketler" className="scroll-mt-24">
          <Hareketler
            acikBasla={hash === '#hareketler'}
            hareketler={hareketler}
            musteriId={ben.id}
            dahaFazla={dahaFazla}
            sonaGelindi={sonaGelindi}
            yukleniyor={eskilerYukleniyor}
            etiketDegisti={etiketDegisti}
            etiketAdlari={etiketOzeti?.etiketler.map((e) => e.etiket) ?? []}
            // İtiraz açıldıktan sonra hesap özeti ve hareket listesi yenilenir.
            itirazDegisti={() => {
              yenile();
              etiketleriTazele();
            }}
          />
          </div>
        </div>
        <div className="min-w-0 space-y-5">
          {/* Hesaplar bölümündeki KrediOzeti kartı yeni kart ayrıntı adresine bağlanır. */}
          {kredi && <KrediOzeti hesap={kredi} ekstre={ekstre} simdi={ben.simdi} yol={krediKartiYolu} />}
          {/* Kredi hesapları da diğer hesaplar kutusunda kalan borç olarak gösterilir. */}
          {(ben.kumbara || acikVadeliler.length > 0 || krediHesaplari.length > 0) && (
            <Kutu baslik="Diğer hesaplarım">
              <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                {ben.kumbara && (
                  <li className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-medium">Kumbara</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{ben.kumbara.numara}</p>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(ben.kumbara.bakiye_kurus))}
                    </span>
                  </li>
                )}
                {acikVadeliler.map((h) => (
                  <li key={h.hesap_id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-medium">Vadeli hesap ({h.vade_gun} gün)</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{h.numara}</p>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(h.anapara_kurus))}
                    </span>
                  </li>
                ))}
                {/* Kredi hesaplarının eksi bakiyesi "Kalan borç" olarak eksi işaretsiz gösterilir. */}
                {krediHesaplari.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{h.ad}</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{h.numara}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold tabular-nums">
                        {gizliBicimle(gizli, kurusuBicimle(Math.max(0, 0 - h.bakiye_kurus)))}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Kalan borç</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Kutu>
          )}
          <EtiketOzeti ozet={etiketOzeti} degisti={etiketDegisti} />
          {/* Ortak hesap kartı gider etiketlerinin hemen altında gösterilir. */}
          <OrtakHesapKarti yenile={yenile} />
          <TakmaAdKarti takmaAd={ben.takma_ad} yenile={yenile} />
        </div>
      </div>
    </div>
  );
}
