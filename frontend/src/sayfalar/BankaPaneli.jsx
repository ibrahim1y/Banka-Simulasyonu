import { useCallback, useEffect, useState } from 'react';
import { apiAl } from '../api.js';
import { KATEGORILER, KURALLAR, etiket, zamanBicimle } from '../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../bilesenler/ortak.jsx';
import { kurusuBicimle } from '../para.js';
import CanliAkis from './panel/CanliAkis.jsx';
import { HacimGrafigi, KararGrafigi, KategoriDagilimi } from './panel/Grafikler.jsx';
import { MusteriArama, MusteriDetayi } from './panel/Musteriler.jsx';
import Uyarilar from './panel/Uyarilar.jsx';
// Kural eşiklerini geçmiş işlemler üzerinde sınayan laboratuvar bölümü eklendi.
import KuralLaboratuvari from './panel/KuralLaboratuvari.jsx';
// Banka paneline müşteri grupları özet kartı eklendi.
import MusteriGruplari from './panel/MusteriGruplari.jsx';
// Banka paneline ayrıntılı kural raporu kartı eklendi.
import KuralRaporu from './panel/KuralRaporu.jsx';
// kara para senaryoları ve para akış ağı.
import AmlSenaryolari from './panel/AmlSenaryolari.jsx';

// Özet rakamlar ve grafikler yarım dakikada bir yenilenir; canlı akış kendi bağlantısıyla anında gelir.
const YENILEME_ARALIGI_MS = 30_000;

function OzetKarti({ baslik, deger, alt }) {
  return (
    <Kutu>
      <p className="text-sm text-slate-500 dark:text-slate-400">{baslik}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{deger}</p>
      {alt && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{alt}</p>}
    </Kutu>
  );
}

// Bütün bankanın akışının izlendiği sayfa.
export default function BankaPaneli() {
  const [ozet, setOzet] = useState(null);
  const [hata, setHata] = useState(null);
  const [seciliMusteri, setSeciliMusteri] = useState(null);
  const [yenilemeSayaci, setYenilemeSayaci] = useState(0);

  useEffect(() => {
    let iptal = false;
    const getir = () =>
      apiAl('/api/panel/ozet').then(
        (o) => {
          if (iptal) return;
          setOzet(o);
          setHata(null);
          setYenilemeSayaci((s) => s + 1);
        },
        (e) => !iptal && setHata(e.message),
      );
    getir();
    const zamanlayici = setInterval(getir, YENILEME_ARALIGI_MS);
    return () => {
      iptal = true;
      clearInterval(zamanlayici);
    };
  }, []);

  const musteriSec = useCallback((id) => id && setSeciliMusteri(id), []);
  const kapat = useCallback(() => setSeciliMusteri(null), []);

  if (!ozet) return hata ? <HataKutusu mesaj={hata} /> : <Yukleniyor metin="Banka paneli yükleniyor…" />;
  const b = ozet.bugun;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Banka Paneli</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Simülasyon zamanı: {zamanBicimle(ozet.simulasyon_zamani)} · bütün kişiler ve işlemler kurgusaldır
          </p>
        </div>
      </div>
      {hata && <HataKutusu mesaj={hata} />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <OzetKarti baslik="Müşteri" deger={ozet.musteri_sayisi.toLocaleString('tr-TR')} />
        <OzetKarti baslik="Toplam mevduat" deger={kurusuBicimle(ozet.toplam_mevduat_kurus)} alt="vadesiz hesaplar" />
        <OzetKarti baslik="Kredi kartı borcu" deger={kurusuBicimle(ozet.toplam_kredi_borcu_kurus)} />
        <OzetKarti
          baslik="Bugünkü işlemler"
          deger={b.adet.toLocaleString('tr-TR')}
          alt={`${kurusuBicimle(b.hacim_kurus)} · ${b.uyari} uyarı · ${b.ret} ret`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <HacimGrafigi gunler={ozet.son_30_gun} />
        <KararGrafigi gunler={ozet.son_30_gun} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <CanliAkis musteriSec={musteriSec} />
          <Uyarilar musteriSec={musteriSec} yenilemeSayaci={yenilemeSayaci} />
        </div>
        <div className="min-w-0 space-y-4">
          <MusteriArama musteriSec={musteriSec} />
          <KategoriDagilimi kategoriler={ozet.kategoriler} etiketle={(k) => etiket(KATEGORILER, k)} />
          <Kutu baslik="Kurallar (son 30 gün)">
            <ul className="space-y-1.5 text-sm">
              {ozet.kurallar.map((k) => (
                <li key={`${k.kural}-${k.seviye}`} className="flex justify-between gap-2">
                  <span>
                    {etiket(KURALLAR, k.kural)}{' '}
                    <span className="text-xs text-slate-500 dark:text-slate-400">({k.seviye === 'RET' ? 'ret' : 'uyarı'})</span>
                  </span>
                  <span className="tabular-nums">{k.adet.toLocaleString('tr-TR')}</span>
                </li>
              ))}
            </ul>
          </Kutu>
        </div>
      </div>

      {/* Profil bazlı müşteri grupları özeti kartı. */}
      <MusteriGruplari yenilemeSayaci={yenilemeSayaci} />

      {/* Kural bazlı ret/uyarı, saatlik dağılım ve kategori raporu kartı. */}
      <KuralRaporu yenilemeSayaci={yenilemeSayaci} />

      {/* Banka paneline kural eşiklerini deneme bölümü eklendi. */}
      <KuralLaboratuvari />

      {/* kara para örüntüleri ve para akış ağı. */}
      <div data-tanitim="aml">
        <AmlSenaryolari />
      </div>

      {seciliMusteri && <MusteriDetayi musteriId={seciliMusteri} kapat={kapat} />}
    </div>
  );
}
