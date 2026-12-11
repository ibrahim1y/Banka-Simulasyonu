import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { aktarimHizmeti } from '../aktarim.js';
import { ApiHatasi, anahtariOku, apiAl, apiGonder } from '../api.js';
import { birincilDugme, HataKutusu, Kutu, Yukleniyor } from '../bilesenler/ortak.jsx';
import { bagliMi, platformBaglantisi, platformKokeni, yatirimAnahtari } from '../disHesap.js';
import { kurusuBicimle } from '../para.js';
import { useTema } from '../tema.js';
import YatirimHesabi from './hesabim/YatirimHesabi.jsx';
// Aylık otomatik yatırım izni yönetim kartı Yatırım sayfasına eklenir.
import OtomatikYatirimIzni from './hesabim/OtomatikYatirimIzni.jsx';

const baglanti = platformBaglantisi();
const hizmet = aktarimHizmeti({
  baglanti,
  api: {
    // Otomatik para taleplerinde otomatik: true alanı gönderilir.
    // Tampon fazlası Gelir Havuzu'ndan gönderilir (havuz: true).
    gonder: (kimlik, tutar, secenekler) =>
      apiGonder('/api/ben/yatirim/gonder', {
        kimlik,
        tutar_kurus: tutar,
        ...(secenekler?.otomatik ? { otomatik: true } : {}),
        ...(secenekler?.havuz ? { havuz: true } : {}),
      }),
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
// Çerçeve bağlantısı platformdan gelen fiyat alarmı bildirimi ve otomatik para talebi işleyicilerini de bağlar.
function PlatformCercevesi({ hesap, durumBildir, bildirimGelince, paraTalebiGelince }) {
  const cerceve = useRef(null);
  useLayoutEffect(
    () => baglanti.bagla(cerceve.current, hesap, durumBildir, { bildirimGelince, paraTalebiGelince }),
    [hesap, durumBildir, bildirimGelince, paraTalebiGelince],
  );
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
  // Otomatik yatırım izni verisi, son otomatik talep bilgi satırı ve tekil işleme kümesi.
  const [otomatikIzin, setOtomatikIzin] = useState(null);
  const [otomatikBilgi, setOtomatikBilgi] = useState(null);
  const islenenTalepler = useRef(new Set());
  // Platform açılınca bu ayın tampon fazlası bir kez aktarılır.
  const havuzDenendi = useRef(false);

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

  // Aylık otomatik yatırım izni durumunu sunucudan yeniler.
  const izinYenile = useCallback(
    () =>
      apiAl('/api/ben/yatirim/otomatik-izin').then(
        (veri) => setOtomatikIzin(veri),
        () => {},
      ),
    [],
  );

  // Platform bankayla aynı temada görünür.
  const tema = useTema();
  useEffect(() => baglanti.temaBildir(tema), [tema]);
  const durumBildir = useCallback((ad, neden) => setDurum({ ad, neden }), []);

  // Yatırım platformundan gelen fiyat alarmı bildirimini bankaya kuruş cinsinden iletir.
  const bildirimGelince = useCallback((mesaj) => {
    const { sembol, hedef, fiyat, yon } = mesaj.veri;
    apiGonder('/api/ben/bildirimler/fiyat-alarmi', {
      sembol,
      hedef_kurus: Math.round(hedef * 100),
      fiyat_kurus: Math.round(fiyat * 100),
      yon,
    }).catch(() => {});
  }, []);

  // Yatırım platformundan gelen otomatik para talebini kullanıcıya sormadan bir kez işler ve sonucu platforma bildirir.
  const paraTalebiGelince = useCallback(
    async (mesaj) => {
      if (islenenTalepler.current.has(mesaj.kimlik)) return;
      islenenTalepler.current.add(mesaj.kimlik);
      const tutarKurus = mesaj.veri.tutarKurus;
      const tutarMetni = `${(tutarKurus / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
      try {
        const sonuc = await hizmet.gonder(tutarKurus, { otomatik: true });
        if (sonuc.tur === 'TAMAM') {
          baglanti.yanitGonder(mesaj.kimlik, true, { durum: 'GONDERILDI' });
          setOtomatikBilgi({ basarili: true, metin: `Otomatik yatırım: ${tutarMetni} platforma gönderildi` });
        } else {
          const neden =
            sonuc.tur === 'RET'
              ? (sonuc.sonuc?.kural_sonuclari?.[0]?.mesaj ?? 'İşlem banka kurallarınca reddedildi.')
              : (sonuc.mesaj ?? 'Aktarım tamamlanamadı.');
          baglanti.yanitGonder(mesaj.kimlik, false, { durum: 'REDDEDILDI' }, neden);
          setOtomatikBilgi({ basarili: false, metin: `Otomatik yatırım reddedildi: ${neden}` });
        }
      } catch (e) {
        const neden = e?.message || 'Otomatik yatırım gerçekleştirilemedi.';
        baglanti.yanitGonder(mesaj.kimlik, false, { durum: 'REDDEDILDI' }, neden);
        setOtomatikBilgi({ basarili: false, metin: `Otomatik yatırım reddedildi: ${neden}` });
      } finally {
        yenile();
        izinYenile();
      }
    },
    [yenile, izinYenile],
  );

  useEffect(() => {
    if (!anahtar) return undefined;
    yenile();
    // Sayfa açılışında otomatik yatırım izni bilgisi de yüklenir.
    izinYenile();
    const zamanlayici = setInterval(yenile, YENILEME_ARALIGI_MS);
    return () => clearInterval(zamanlayici);
  }, [anahtar, yenile, izinYenile]);

  // Serbest çalışan tampon fazlasını yatırıma aktarmayı açtıysa, platform hazır olunca bu ayın
  // aktarılabilir tutarı Gelir Havuzu'ndan gönderilir. Sayfa açık kaldıkça yeniden denenmez; sonuç bilgi satırında görünür.
  useEffect(() => {
    if (durum.ad !== 'ACIK' || havuzDenendi.current) return;
    havuzDenendi.current = true;
    (async () => {
      let serbest;
      try {
        serbest = await apiAl('/api/ben/serbest');
      } catch {
        return;
      }
      const tutarKurus = serbest?.yatirim?.aktif ? serbest.yatirim.aktarilabilir_kurus : 0;
      if (!serbest?.aktif || !tutarKurus) return;
      const tutarMetni = kurusuBicimle(tutarKurus);
      try {
        const sonuc = await hizmet.gonder(tutarKurus, { havuz: true });
        if (sonuc.tur === 'TAMAM') {
          setOtomatikBilgi({ basarili: true, metin: `Tampon fazlası: ${tutarMetni} Gelir Havuzu'ndan yatırım hesabına gönderildi` });
        } else if (sonuc.tur === 'BEKLIYOR') {
          setOtomatikBilgi({ basarili: true, metin: `Tampon fazlası: ${tutarMetni} aktarımı platformun yanıtını bekliyor` });
        } else {
          const neden = sonuc.sonuc?.kural_sonuclari?.[0]?.mesaj ?? sonuc.mesaj ?? 'Aktarım tamamlanamadı.';
          setOtomatikBilgi({ basarili: false, metin: `Tampon fazlası aktarılamadı: ${neden}` });
        }
      } catch (e) {
        setOtomatikBilgi({ basarili: false, metin: `Tampon fazlası aktarılamadı: ${e?.message || 'Bankaya ulaşılamadı.'}` });
      } finally {
        yenile();
      }
    })();
  }, [durum.ad, yenile]);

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
      {/* Yatırım hesabına aktarım ve otomatik yatırım izni kartları yan yana veya alt alta gösterilir. */}
      <YatirimHesabi hizmet={hizmet} acik={durum.ad === 'ACIK'} yenile={yenile} />
      <OtomatikYatirimIzni izin={otomatikIzin} izinYenile={izinYenile} />
      {otomatikBilgi && (
        <p
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-sm ${
            otomatikBilgi.basarili
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200'
          }`}
        >
          {otomatikBilgi.metin}
        </p>
      )}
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
      <PlatformCercevesi
        key={deneme}
        hesap={hesap}
        durumBildir={durumBildir}
        bildirimGelince={bildirimGelince}
        paraTalebiGelince={paraTalebiGelince}
      />
    </div>
  );
}
