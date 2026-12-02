import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { aktarimHizmeti } from '../aktarim.js';
import { ApiHatasi, anahtariOku, apiAl, apiGonder } from '../api.js';
import { birincilDugme, HataKutusu, Kutu, Yukleniyor } from '../bilesenler/ortak.jsx';
import { bagliMi, platformBaglantisi, platformKokeni, yatirimAnahtari } from '../disHesap.js';
import { kurusuBicimle } from '../para.js';
import { useTema } from '../tema.js';
import YatirimHesabi from './hesabim/YatirimHesabi.jsx';

const baglanti = platformBaglantisi();
const hizmet = aktarimHizmeti({
  baglanti,
  api: {
    gonder: (kimlik, tutar) => apiGonder('/api/ben/yatirim/gonder', { kimlik, tutar_kurus: tutar }),
    cek: (kimlik, tutar) => apiGonder('/api/ben/yatirim/cek', { kimlik, tutar_kurus: tutar }),
    tamamla: (kimlik) => apiGonder(`/api/ben/yatirim/${kimlik}/tamamla`),
    vazgec: (kimlik) => apiGonder(`/api/ben/yatirim/${kimlik}/vazgec`),
  },
});

const YENILEME_ARALIGI_MS = 15_000;
const DURUM_METNI = {
  BEKLENIYOR: 'Yatırım platformu açılıyor. Sunucusu uykudaysa bir dakika kadar sürebilir.',
  ACILIYOR: 'Yatırım hesabın açılıyor…',
};

// Platformun gösterildiği çerçeve. Çerçeve sayfaya konur konmaz dinlenmeye başlanır.
function PlatformCercevesi({ hesap, durumBildir }) {
  const cerceve = useRef(null);
  useLayoutEffect(() => baglanti.bagla(cerceve.current, hesap, durumBildir), [hesap, durumBildir]);
  return (
    <iframe
      ref={cerceve}
      src={platformKokeni()}
      title="Yatırım platformu"
      allow="fullscreen"
      sandbox="allow-scripts allow-same-origin allow-forms"
      className="h-[88vh] min-h-[640px] w-full rounded-3xl bg-slate-50 dark:bg-slate-950"
    />
  );
}

// Müşterinin yatırım sayfası: bankayla para aktarımı ve altında yatırım platformu.
export default function Yatirim() {
  const [anahtar] = useState(anahtariOku);
  const [ben, setBen] = useState(null);
  const [hesap, setHesap] = useState(null);
  const [durum, setDurum] = useState({ ad: 'BEKLENIYOR' });
  const [deneme, setDeneme] = useState(0);
  const [hata, setHata] = useState(null);
  const [musteriYok, setMusteriYok] = useState(!anahtar);

  const yenile = useCallback(
    () =>
      apiAl('/api/ben').then(
        (yeni) => {
          setBen(yeni);
          setHata(null);
        },
        (e) => (e instanceof ApiHatasi && e.durum === 401 ? setMusteriYok(true) : setHata(e.message)),
      ),
    [],
  );
  // Platform bankayla aynı temada görünür.
  const tema = useTema();
  useEffect(() => baglanti.temaBildir(tema), [tema]);
  const durumBildir = useCallback((ad, neden) => setDurum({ ad, neden }), []);

  useEffect(() => {
    if (!anahtar) return undefined;
    yenile();
    const zamanlayici = setInterval(yenile, YENILEME_ARALIGI_MS);
    return () => clearInterval(zamanlayici);
  }, [anahtar, yenile]);

  const ad = ben && `${ben.ad} ${ben.soyad}`;
  useEffect(() => {
    if (!anahtar || !ad) return undefined;
    let iptal = false;
    yatirimAnahtari(anahtar).then(
      (yatirim) => !iptal && setHesap({ yatirimAnahtari: yatirim, ad }),
      () => !iptal && setHata('Tarayıcı yatırım anahtarını oluşturamadı.'),
    );
    return () => {
      iptal = true;
    };
  }, [anahtar, ad]);

  if (!bagliMi()) {
    return (
      <Kutu baslik="Yatırım hesabı">
        <p className="text-sm text-slate-600 dark:text-slate-300">Yatırım platformu bağlı değil.</p>
      </Kutu>
    );
  }
  if (musteriYok) {
    return (
      <Kutu baslik="Yatırım hesabı">
        <p className="text-sm text-slate-600 dark:text-slate-300">Yatırım hesabın, sanal müşterine bağlı. Önce bir müşteri oluştur.</p>
        <Link to="/" className="mt-2 inline-block text-sm font-medium text-teal-700 underline dark:text-teal-400">
          Hesabım sayfasına git
        </Link>
      </Kutu>
    );
  }
  if (!ben || !hesap) return hata ? <HataKutusu mesaj={hata} tekrarDene={yenile} /> : <Yukleniyor metin="Hesabın yükleniyor…" />;

  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Yatırım</h1>
        {vadesiz && (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Vadesiz hesap: <span className="font-semibold tabular-nums">{kurusuBicimle(vadesiz.bakiye_kurus)}</span>
          </p>
        )}
      </div>
      {hata && <HataKutusu mesaj={hata} tekrarDene={yenile} />}
      <YatirimHesabi hizmet={hizmet} acik={durum.ad === 'ACIK'} yenile={yenile} />
      {DURUM_METNI[durum.ad] && (
        <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
          {DURUM_METNI[durum.ad]}
        </p>
      )}
      {durum.ad === 'HATA' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700 dark:text-red-400">
          <span>{durum.neden}</span>
          <button type="button" onClick={() => setDeneme(deneme + 1)} className={birincilDugme}>
            Yeniden dene
          </button>
        </div>
      )}
      <PlatformCercevesi key={deneme} hesap={hesap} durumBildir={durumBildir} />
    </div>
  );
}
