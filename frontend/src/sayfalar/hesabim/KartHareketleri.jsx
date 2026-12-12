// Seçilen kartın hareketlerini tarihe göre gruplanmış ve sayfalanmış olarak gösterir.
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { apiAl } from '../../api.js';
import { KART_TURLERI, etiket } from '../../bicim.js';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { HataKutusu, Kutu, Yukleniyor, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { hareketleriGuneGoreGrupla, kartSonDortHane } from '../../kartlar.js';
import { kurusuBicimle } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';

const SAYFA = 30;

export default function KartHareketleri() {
  const { kartId } = useParams();
  const { ben, ekstre, yenile } = useOutletContext();
  const gizli = useGizli();

  const kart = ben.kartlar.find(
    (k) => String(k.id) === String(kartId) && !(k.tur === 'SANAL' && k.durum === 'BLOKE'),
  );

  // Kredi kartında hesap_id, banka ve sanal kartta kart_id süzgeci kullanılır.
  const sorguTemeli = kart
    ? kart.tur === 'KREDI'
      ? `/api/ben/hareketler?hesap_id=${kart.hesap_id}&adet=${SAYFA}`
      : `/api/ben/hareketler?kart_id=${kart.id}&adet=${SAYFA}`
    : null;

  const [durum, setDurum] = useState({
    sorgu: null,
    liste: [],
    sonaGelindi: false,
    hata: null,
  });
  const [eskilerYukleniyor, setEskilerYukleniyor] = useState(false);
  const [yenileSayaci, setYenileSayaci] = useState(0);

  useEffect(() => {
    if (!sorguTemeli) return undefined;
    let iptal = false;
    apiAl(sorguTemeli).then(
      (veri) => {
        if (iptal) return;
        setDurum({
          sorgu: sorguTemeli,
          liste: veri,
          sonaGelindi: veri.length < SAYFA,
          hata: null,
        });
      },
      (e) => {
        if (iptal) return;
        setDurum({
          sorgu: sorguTemeli,
          liste: [],
          sonaGelindi: true,
          hata: e.message,
        });
      },
    );
    return () => {
      iptal = true;
    };
  }, [sorguTemeli, yenileSayaci]);

  if (!kart) {
    return (
      <div className="space-y-4">
        <BolumBasligi baslik="Kart bulunamadı" okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">Aradığınız kart bulunamadı.</p>
          <div className="mt-4">
            <Link to="/kartlar" className={`${ikincilDugme} inline-flex items-center justify-center`}>
              Kartlara dön
            </Link>
          </div>
        </Kutu>
      </div>
    );
  }

  const yukleniyor = durum.sorgu !== sorguTemeli;
  const hareketler = yukleniyor ? [] : durum.liste;
  const hata = yukleniyor ? null : durum.hata;
  const sonaGelindi = yukleniyor ? true : durum.sonaGelindi;

  // En eski hareketin kimliğinden önceki sayfayı getirir.
  const dahaFazlaGoster = async () => {
    const enEski = hareketler[hareketler.length - 1];
    if (!enEski || !sorguTemeli) return;
    // Yanıt gelmeden başka karta geçilirse geç gelen sayfa yeni listeye eklenmez.
    const istekSorgusu = sorguTemeli;
    setEskilerYukleniyor(true);
    try {
      const eskiler = await apiAl(`${sorguTemeli}&once=${enEski.id}`);
      setDurum((onceki) =>
        onceki.sorgu !== istekSorgusu
          ? onceki
          : {
              ...onceki,
              liste: [...onceki.liste, ...eskiler.filter((k) => k.id < enEski.id)],
              sonaGelindi: eskiler.length < SAYFA,
              hata: null,
            },
      );
    } catch (e) {
      setDurum((onceki) => (onceki.sorgu !== istekSorgusu ? onceki : { ...onceki, hata: e.message }));
    } finally {
      setEskilerYukleniyor(false);
    }
  };

  const gruplar = hareketleriGuneGoreGrupla(hareketler, ben.simdi);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to={`/kartlar/${kart.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
        >
          <span aria-hidden="true">←</span>
          <span>Karta dön</span>
        </Link>
        <BolumBasligi
          baslik="Kart hareketleri"
          aciklama={`${etiket(KART_TURLERI, kart.tur)} · ${kartSonDortHane(kart.numara)}`}
          okunmamis={ben.okunmamis_bildirim}
          // Yenile düğmesi bu ekranın kendi verisini de yeniden çeker.
          yenile={async () => {
            setYenileSayaci((n) => n + 1);
            await yenile();
          }}
        />
      </div>

      {/* Kredi kartında bu dönemin harcama toplamı küçük bir özet satırı olarak gösterilir. */}
      {kart.tur === 'KREDI' && ekstre && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-4 py-3 text-sm dark:bg-slate-900">
          <span className="text-slate-600 dark:text-slate-400">Bu dönem harcamaları</span>
          <span className="font-baslik text-base font-semibold tabular-nums">
            {gizliBicimle(gizli, kurusuBicimle(ekstre.bu_donem_harcama_kurus))}
          </span>
        </div>
      )}

      <Kutu baslik="Hareketler">
        {hata && (
          <div className="mb-4">
            <HataKutusu mesaj={hata} tekrarDene={() => setYenileSayaci((n) => n + 1)} />
          </div>
        )}
        {yukleniyor ? (
          <Yukleniyor metin="Kart hareketleri yükleniyor…" />
        ) : gruplar.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Bu kartta henüz hareket yok.</p>
        ) : (
          <div className="space-y-4">
            {gruplar.map((gun) => (
              <div key={gun.anahtar}>
                <h3 className="text-sm font-semibold text-slate-600 dark:text-slate-400">{gun.baslik}</h3>
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {gun.liste.map((islem) => (
                    // İtiraz açıldıktan sonra kart hareketleri ve hesap özeti yenilenir.
                    <IslemSatiri
                      key={islem.id}
                      islem={islem}
                      musteriId={ben.id}
                      itirazDegisti={async () => {
                        setYenileSayaci((n) => n + 1);
                        await yenile();
                      }}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {!yukleniyor && !sonaGelindi && hareketler.length > 0 && (
          <button
            type="button"
            onClick={dahaFazlaGoster}
            disabled={eskilerYukleniyor}
            className={`${ikincilDugme} mt-4 w-full`}
          >
            {eskilerYukleniyor ? 'Yükleniyor…' : 'Daha fazla göster'}
          </button>
        )}
      </Kutu>
    </div>
  );
}
