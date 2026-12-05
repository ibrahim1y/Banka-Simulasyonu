// Kredi kartı ekstresi ve taksitler alt ekranı; son 5 kart hareketini getirip ekstre bileşenine iletir.
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { apiAl } from '../../api.js';
import { KART_TURLERI, etiket } from '../../bicim.js';
import { Kutu, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { kartSonDortHane } from '../../kartlar.js';
import BolumBasligi from './BolumBasligi.jsx';
import KrediKartiEkstresi from './KrediKartiEkstresi.jsx';

export default function KartEkstreSayfasi() {
  const { kartId } = useParams();
  const { ben, ekstre, yenile } = useOutletContext();

  const kart = ben.kartlar.find(
    (k) => String(k.id) === String(kartId) && !(k.tur === 'SANAL' && k.durum === 'BLOKE'),
  );
  const sorgu = kart && kart.tur === 'KREDI' ? `/api/ben/hareketler?hesap_id=${kart.hesap_id}&adet=5` : null;

  const [sonDurum, setSonDurum] = useState({ sorgu: null, liste: [] });
  // Yenile düğmesiyle son hareketler de yeniden çekilir.
  const [yenileSayaci, setYenileSayaci] = useState(0);

  useEffect(() => {
    if (!sorgu) return undefined;
    let iptal = false;
    apiAl(sorgu).then(
      (veri) => {
        if (!iptal) setSonDurum({ sorgu, liste: veri });
      },
      () => {
        if (!iptal) setSonDurum({ sorgu, liste: [] });
      },
    );
    return () => {
      iptal = true;
    };
  }, [sorgu, yenileSayaci]);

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

  const yukleniyor = Boolean(sorgu && sonDurum.sorgu !== sorgu);
  const sonHareketler = yukleniyor ? [] : sonDurum.liste;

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
          baslik="Ekstre ve taksitler"
          aciklama={`${etiket(KART_TURLERI, kart.tur)} · ${kartSonDortHane(kart.numara)}`}
          okunmamis={ben.okunmamis_bildirim}
          // Yenile düğmesi bu ekranın kendi verisini de yeniden çeker.
          yenile={async () => {
            setYenileSayaci((n) => n + 1);
            await yenile();
          }}
        />
      </div>

      {kart.tur !== 'KREDI' ? (
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Ekstre ve taksit bilgileri yalnızca kredi kartları için görüntülenir.
          </p>
        </Kutu>
      ) : ekstre ? (
        <KrediKartiEkstresi
          ekstre={ekstre}
          simdi={ben.simdi}
          sonHareketler={sonHareketler}
          hareketlerYukleniyor={yukleniyor}
          musteriId={ben.id}
          hareketlerYolu={`/kartlar/${kart.id}/hareketler`}
        />
      ) : (
        <Kutu>
          <p className="text-sm text-slate-500 dark:text-slate-400">Ekstre bilgisi bulunamadı.</p>
        </Kutu>
      )}
    </div>
  );
}
