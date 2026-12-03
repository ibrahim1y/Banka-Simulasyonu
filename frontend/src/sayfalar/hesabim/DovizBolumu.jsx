// Döviz ve Altın bölümü: güncel kurlar, varlıklarım, al-sat formu ve son işlemler.
import { useOutletContext } from 'react-router';
import BolumBasligi from './BolumBasligi.jsx';
import DovizAltin from './DovizAltin.jsx';

export default function DovizBolumu() {
  const { ben, yenile } = useOutletContext();
  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Döviz ve Altın"
        aciklama="Güncel kur hareketlerini izleyin, Amerikan Doları, Euro ve Gram Altın alıp satın."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />
      <DovizAltin vadesiz={vadesiz} yenile={yenile} />
    </div>
  );
}
