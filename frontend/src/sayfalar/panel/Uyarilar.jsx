import { useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { HataKutusu, ikincilDugme, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';

const SAYFA = 25;
const FILTRELER = [
  { kod: '', ad: 'Hepsi' },
  { kod: 'UYARI', ad: 'Uyarı alanlar' },
  { kod: 'RET', ad: 'Reddedilenler' },
];

// Kurallara takılan işlemler: uyarı alanlar (gerçekleşti ama işaretlendi) ve reddedilenler.
export default function Uyarilar({ musteriSec, yenilemeSayaci }) {
  const [filtre, setFiltre] = useState('');
  const [liste, setListe] = useState(null);
  const [sonaGelindi, setSonaGelindi] = useState(false);
  const [hata, setHata] = useState(null);

  const adres = (once) =>
    `/api/panel/islemler?sadece_uyarili=true&adet=${SAYFA}${filtre ? `&karar=${filtre}` : ''}${once ? `&once=${once}` : ''}`;

  useEffect(() => {
    let iptal = false;
    apiAl(adres()).then(
      (ilk) => {
        if (iptal) return;
        setListe(ilk);
        setSonaGelindi(ilk.length < SAYFA);
        setHata(null);
      },
      (e) => !iptal && setHata(e.message),
    );
    return () => {
      iptal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- adres yalnızca filtreye bağlı
  }, [filtre, yenilemeSayaci]);

  const dahaFazla = async () => {
    try {
      const eskiler = await apiAl(adres(liste[liste.length - 1].id));
      setListe((onceki) => [...onceki, ...eskiler]);
      setSonaGelindi(eskiler.length < SAYFA);
    } catch (e) {
      setHata(e.message);
    }
  };

  return (
    <Kutu
      baslik="Kurallara takılan işlemler"
      sag={
        <select value={filtre} onChange={(e) => setFiltre(e.target.value)} aria-label="Karar filtresi"
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-950">
          {FILTRELER.map((f) => (
            <option key={f.kod} value={f.kod}>
              {f.ad}
            </option>
          ))}
        </select>
      }
    >
      {hata && <HataKutusu mesaj={hata} />}
      {liste === null && !hata && <Yukleniyor />}
      {liste && (
        <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {liste.map((islem) => (
            <IslemSatiri
              key={islem.id}
              islem={islem}
              ayrintili
              onSec={() => musteriSec(islem.gonderen.musteri_id ?? islem.alan.musteri_id)}
            />
          ))}
        </ul>
      )}
      {liste && !sonaGelindi && (
        <button type="button" onClick={dahaFazla} className={`${ikincilDugme} mt-3 w-full`}>
          Daha eski işlemler
        </button>
      )}
    </Kutu>
  );
}
