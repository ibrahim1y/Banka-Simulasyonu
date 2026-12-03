// Birikim bölümü: vadeli mevduat, kumbara, kategori bütçeleri ve kredi hesaplayıcı.
import { useOutletContext } from 'react-router';
import BolumBasligi from './BolumBasligi.jsx';
import Butceler from './Butceler.jsx';
import KrediHesaplayici from './KrediHesaplayici.jsx';
import Kumbara from './Kumbara.jsx';
import VadeliMevduat from './VadeliMevduat.jsx';

export default function BirikimBolumu() {
  const { ben, vadeli, yenile } = useOutletContext();
  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Birikim"
        aciklama="Vadeli mevduat ve kumbara ile birikim yapın, aylık kategori bütçelerinizi takip edin ve kredi hesaplayın."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <VadeliMevduat vadeli={vadeli} vadesiz={vadesiz} yenile={yenile} />
          <Butceler butceler={ben.butceler} yenile={yenile} />
          <KrediHesaplayici />
        </div>
        <div className="min-w-0">
          <Kumbara kumbara={ben.kumbara} vadesiz={vadesiz} yenile={yenile} />
        </div>
      </div>
    </div>
  );
}
