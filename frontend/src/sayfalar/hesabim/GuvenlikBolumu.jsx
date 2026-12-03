// Güvenlik bölümü: son girişler, onay bekleyen işlemler, bildirimler ve güvenlik eğitimi.
import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router';
import { apiAl, apiGonder } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import { HataKutusu, ikincilDugme, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import BekleyenIslemler from './BekleyenIslemler.jsx';
import BolumBasligi from './BolumBasligi.jsx';
import GuvenlikEgitimi from './GuvenlikEgitimi.jsx';
import SonGirisler from './SonGirisler.jsx';

// Güvenlik sayfası içinde müşterinin tüm bildirimlerini gösteren kart.
function BildirimListesiKarti({ okunmamis, yenile }) {
  const [liste, setListe] = useState(null);
  const [hata, setHata] = useState(null);
  const [isleniyor, setIsleniyor] = useState(false);

  const yukle = useCallback(
    () =>
      apiAl('/api/ben/bildirimler').then(
        (veri) => {
          setListe(veri ?? []);
          setHata(null);
        },
        (e) => setHata(e.message),
      ),
    [],
  );

  useEffect(() => {
    yukle();
  }, [yukle, okunmamis]);

  const tumunuOkunduYap = async () => {
    setIsleniyor(true);
    setHata(null);
    try {
      await apiGonder('/api/ben/bildirimler/okundu');
      await Promise.all([yukle(), yenile()]);
    } catch (e) {
      setHata(e.message);
    } finally {
      setIsleniyor(false);
    }
  };

  return (
    <Kutu
      baslik="Bildirimler"
      sag={
        okunmamis > 0 && (
          <button type="button" disabled={isleniyor} onClick={tumunuOkunduYap} className={ikincilDugme}>
            {isleniyor ? 'İşleniyor…' : 'Tümünü okundu say'}
          </button>
        )
      }
    >
      {hata && <HataKutusu mesaj={hata} />}
      {liste === null && !hata && <Yukleniyor metin="Bildirimler yükleniyor…" />}
      {liste?.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Bildirim yok.</p>}
      {liste && liste.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {liste.map((b) => (
            <li key={b.id} className="py-3 first:pt-0 last:pb-0">
              <p className={`text-sm ${b.okundu ? '' : 'font-semibold'}`}>{b.mesaj}</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(b.zaman)}</p>
            </li>
          ))}
        </ul>
      )}
    </Kutu>
  );
}

export default function GuvenlikBolumu() {
  const { ben, bekleyenIslemler, oturumSayaci, yenile, cik } = useOutletContext();

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Güvenlik"
        aciklama="Son giriş geçmişinizi inceleyin, bildirimlerinizi takip edin ve dolandırıcılık senaryolarıyla pratik yapın."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      <BekleyenIslemler bekleyenler={bekleyenIslemler} simdi={ben.simdi} yenile={yenile} />

      <div className="grid gap-6 lg:grid-cols-2">
        <SonGirisler oturumSayaci={oturumSayaci} />
        <BildirimListesiKarti okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
      </div>

      <GuvenlikEgitimi />

      <div className="pt-2">
        <button type="button" onClick={cik} className="text-xs text-slate-500 underline dark:text-slate-400">
          Bu tarayıcıda sanal müşterimi unut
        </button>
      </div>
    </div>
  );
}
