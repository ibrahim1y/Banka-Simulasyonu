// Kartlar bölümü: kartlarım, sanal kart, kart ayarları ve kredi kartı borç ödeme.
import { useOutletContext } from 'react-router';
import { Kutu } from '../../bilesenler/ortak.jsx';
import BolumBasligi from './BolumBasligi.jsx';
import { KrediOzeti } from './Hesaplarim.jsx';
import { BorcOde } from './IslemFormlari.jsx';
import Kartlarim from './Kartlarim.jsx';
// Kredi kartı ekstresi ve taksit bileşeni Kartlar bölümüne eklendi.
import KrediKartiEkstresi from './KrediKartiEkstresi.jsx';

export default function KartlarBolumu() {
  // Ekstre verisi Hesabım bağlamından alınır.
  const { ben, ekstre, yenile } = useOutletContext();
  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Kartlar"
        aciklama="Banka, kredi ve sanal kartlarınızı yönetin; günlük limit ve internet izinlerini ayarlayın, kart borcu ödeyin."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      {/* Kredi kartı ekstresi, asgari ödeme ve taksitler Kartlar bölümünün en üstünde gösterilir. */}
      {kredi && <KrediKartiEkstresi ekstre={ekstre} simdi={ben.simdi} yenile={yenile} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Kartlarim kartlar={ben.kartlar} limitAraligi={ben.kart_limit_araligi} yenile={yenile} />
        </div>
        <div className="min-w-0 space-y-5">
          {kredi && <KrediOzeti hesap={kredi} />}
          <Kutu baslik="Kart borcu öde">
            <BorcOde ben={ben} yenile={yenile} />
          </Kutu>
        </div>
      </div>
    </div>
  );
}
