import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiHatasi, anahtariOku, anahtariYaz, apiAl, apiGonder } from '../api.js';
import { PROFILLER, etiket, yenileriBasaEkle } from '../bicim.js';
import { HataKutusu, Kutu, Yukleniyor } from '../bilesenler/ortak.jsx';
import Bildirimler from './hesabim/Bildirimler.jsx';
import Hareketler from './hesabim/Hareketler.jsx';
import Hesaplarim from './hesabim/Hesaplarim.jsx';
import HosGeldin from './hesabim/HosGeldin.jsx';
import IslemFormlari from './hesabim/IslemFormlari.jsx';
import Kartlarim from './hesabim/Kartlarim.jsx';

const SAYFA = 30;
// Simülasyondaki diğer müşteriler zaman zaman para gönderdiği için sayfa arada bir yenilenir.
const YENILEME_ARALIGI_MS = 15_000;

const getir = () => Promise.all([apiAl('/api/ben'), apiAl(`/api/ben/hareketler?adet=${SAYFA}`)]);

// Ziyaretçinin kendi sanal müşterisinin sayfası.
export default function Hesabim() {
  const [anahtar, setAnahtar] = useState(anahtariOku);
  const [ben, setBen] = useState(null);
  const [hareketler, setHareketler] = useState([]);
  const [sonaGelindi, setSonaGelindi] = useState(false);
  const [eskilerYukleniyor, setEskilerYukleniyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [not, setNot] = useState(null);
  const [olusturuluyor, setOlusturuluyor] = useState(false);

  const uygula = useCallback(([yeniBen, ilkSayfa]) => {
    setBen(yeniBen);
    setHareketler((onceki) => yenileriBasaEkle(onceki, ilkSayfa));
    if (ilkSayfa.length < SAYFA) setSonaGelindi(true);
    setHata(null);
  }, []);

  const hatayiIsle = useCallback((e) => {
    if (e instanceof ApiHatasi && e.durum === 401) {
      // Anahtar sunucuda tanınmıyorsa (ör. simülasyon sıfırlandıysa) yeni müşteri açılması önerilir.
      anahtariYaz(null);
      setAnahtar(null);
      setBen(null);
      setNot('Önceki sanal müşterine ulaşılamadı. Yeni bir müşteri oluşturabilirsin.');
    } else {
      setHata(e.message);
    }
  }, []);

  const yenile = useCallback(() => getir().then(uygula, hatayiIsle), [uygula, hatayiIsle]);

  useEffect(() => {
    if (!anahtar) return undefined;
    let iptal = false;
    const calis = () =>
      getir().then(
        (veri) => !iptal && uygula(veri),
        (e) => !iptal && hatayiIsle(e),
      );
    calis();
    const zamanlayici = setInterval(calis, YENILEME_ARALIGI_MS);
    return () => {
      iptal = true;
      clearInterval(zamanlayici);
    };
  }, [anahtar, uygula, hatayiIsle]);

  const olustur = async () => {
    setOlusturuluyor(true);
    setHata(null);
    try {
      const { anahtar: yeniAnahtar } = await apiGonder('/api/ziyaretci');
      anahtariYaz(yeniAnahtar);
      setHareketler([]);
      setSonaGelindi(false);
      setNot(null);
      setAnahtar(yeniAnahtar);
    } catch (e) {
      setHata(e.message);
    } finally {
      setOlusturuluyor(false);
    }
  };

  const dahaFazla = async () => {
    const enEski = hareketler[hareketler.length - 1];
    setEskilerYukleniyor(true);
    try {
      const eskiler = await apiAl(`/api/ben/hareketler?adet=${SAYFA}&once=${enEski.id}`);
      setHareketler((onceki) => [...onceki, ...eskiler.filter((k) => k.id < onceki[onceki.length - 1].id)]);
      if (eskiler.length < SAYFA) setSonaGelindi(true);
    } catch (e) {
      setHata(e.message);
    } finally {
      setEskilerYukleniyor(false);
    }
  };

  const cik = () => {
    if (!window.confirm('Bu tarayıcı sanal müşterini unutacak. Anahtarı kaydetmediysen bu müşteriye bir daha ulaşamazsın. Devam edilsin mi?')) return;
    anahtariYaz(null);
    setAnahtar(null);
    setBen(null);
    setHareketler([]);
  };

  if (!anahtar) return <HosGeldin olustur={olustur} bekliyor={olusturuluyor} hata={hata} not={not} />;
  if (!ben) return hata ? <HataKutusu mesaj={hata} tekrarDene={yenile} /> : <Yukleniyor metin="Hesabın yükleniyor…" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            Merhaba, {ben.ad} {ben.soyad}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {ben.sehir} · {etiket(PROFILLER, ben.profil)} · kurgusal müşteri
          </p>
        </div>
        <Bildirimler okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
      </div>
      {hata && <HataKutusu mesaj={hata} tekrarDene={yenile} />}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Hesaplarim hesaplar={ben.hesaplar} />
          <IslemFormlari ben={ben} yenile={yenile} />
          <Hareketler
            hareketler={hareketler}
            musteriId={ben.id}
            dahaFazla={dahaFazla}
            sonaGelindi={sonaGelindi}
            yukleniyor={eskilerYukleniyor}
          />
        </div>
        <div className="min-w-0 space-y-4">
          <Kartlarim kartlar={ben.kartlar} yenile={yenile} />
          {/* Yatırım hesabının kendi sayfası var. */}
          <Kutu baslik="Yatırım hesabı">
            <p className="text-sm text-slate-600 dark:text-slate-300">Para aktarımı ve alım-satım Yatırım sayfasında.</p>
            <Link to="/yatirim" className="mt-2 inline-block text-sm font-medium text-teal-700 underline dark:text-teal-400">
              Yatırım sayfasını aç
            </Link>
          </Kutu>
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
          <button type="button" onClick={cik} className="text-xs text-slate-500 underline dark:text-slate-400">
            Bu tarayıcıda sanal müşterimi unut
          </button>
        </div>
      </div>
    </div>
  );
}
