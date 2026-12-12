// Karekodla ödeme ve deneme amaçlı kasa ekranı kartı.
import QRCode from 'qrcode';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import { KART_TURLERI, etiket } from '../../bicim.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import {
  birincilDugme,
  girdiSinifi,
  HataKutusu,
  ikincilDugme,
  Kutu,
  SonucKutusu,
  Yukleniyor,
} from '../../bilesenler/ortak.jsx';
import { aylikTaksitOnizleme } from '../../ekstre.js';
import { kategoriAdi, kodBicimiGecerli, kodTemizle } from '../../karekod.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

// Taksit seçenekleri ve alt sınırı (kart harcamasıyla aynı kurallar).
const TAKSIT_SECENEKLERI = [2, 3, 6, 9];
const TAKSIT_EN_AZ_KURUS = 50000;

const SEKMELER = [
  { kod: 'ode', ad: 'Öde' },
  { kod: 'kasa', ad: 'Kasa ekranı (deneme)' },
];

// Karekodla ödeme (kamera/metin) ve deneme kasa karekodu oluşturma bileşeni.
export default function KarekodKarti({ ben, yenile }) {
  const kodGirdiId = useId();
  const statikTutarId = useId();
  const kartSecimId = useId();
  const taksitSecimId = useId();
  const kasaSecimId = useId();
  const kasaTutarId = useId();

  const [sekme, setSekme] = useState('ode');

  // Öde sekmesi durumları.
  const [kameraDestegi, setKameraDestegi] = useState(false);
  const [kameraAcik, setKameraAcik] = useState(false);
  const [kameraHatasi, setKameraHatasi] = useState(null);
  const [kodMetni, setKodMetni] = useState('');
  const [cozuluyor, setCozuluyor] = useState(false);
  const [cozHatasi, setCozHatasi] = useState(null);
  const [cozum, setCozum] = useState(null);
  const [tutarMetni, setTutarMetni] = useState('');
  const [kartId, setKartId] = useState('');
  const [taksit, setTaksit] = useState(1);
  const [odemeHatasi, setOdemeHatasi] = useState(null);
  const [sonuc, setSonuc] = useState(null);
  const [onayAcik, setOnayAcik] = useState(false);
  const [odemeSuruyor, setOdemeSuruyor] = useState(false);
  const [onayHatasi, setOnayHatasi] = useState(null);

  // Kasa ekranı (deneme) sekmesi durumları.
  const [kasalar, setKasalar] = useState(null);
  const [kasalarYukleniyor, setKasalarYukleniyor] = useState(false);
  const [kasalarHatasi, setKasalarHatasi] = useState(null);
  const [seciliKasaId, setSeciliKasaId] = useState('');
  const [kasaTutarMetni, setKasaTutarMetni] = useState('');
  const [olusturuluyor, setOlusturuluyor] = useState(false);
  const [kasaHatasi, setKasaHatasi] = useState(null);
  const [uretilen, setUretilen] = useState(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  const videoRef = useRef(null);
  const akisRef = useRef(null);
  const taramaRef = useRef(null);

  // Tarayıcıda BarcodeDetector ile qr_code desteği olup olmadığını denetler.
  useEffect(() => {
    let iptal = false;
    if (
      typeof window === 'undefined' ||
      !('BarcodeDetector' in window) ||
      !navigator?.mediaDevices?.getUserMedia
    ) {
      return undefined;
    }
    window.BarcodeDetector.getSupportedFormats()
      .then((bicimler) => {
        if (!iptal && Array.isArray(bicimler) && bicimler.includes('qr_code')) {
          setKameraDestegi(true);
        }
      })
      .catch(() => {});
    return () => {
      iptal = true;
    };
  }, []);

  // Kamera akışını ve tarama zamanlayıcısını güvenli biçimde durdurur.
  const kamerayiDurdur = useCallback(() => {
    if (taramaRef.current != null) {
      window.clearInterval(taramaRef.current);
      taramaRef.current = null;
    }
    if (akisRef.current) {
      akisRef.current.getTracks().forEach((iz) => iz.stop());
      akisRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const kamerayiKapat = useCallback(() => {
    kamerayiDurdur();
    setKameraAcik(false);
  }, [kamerayiDurdur]);

  // Bileşen ekrandan kalkarken açık kalan kamera akışını kapatır.
  useEffect(() => () => kamerayiDurdur(), [kamerayiDurdur]);

  // Video öğesi ekrana gelince kamera akışını bağlar.
  useEffect(() => {
    if (!kameraAcik) return undefined;
    const video = videoRef.current;
    const akis = akisRef.current;
    if (video && akis) {
      video.srcObject = akis;
      video.play?.().catch(() => {});
    }
    return undefined;
  }, [kameraAcik]);

  // Karekod metnini sunucuda doğrular ve ödeme özetini açar.
  const koduCoz = useCallback(async (hamMetin) => {
    setCozHatasi(null);
    setOdemeHatasi(null);
    setSonuc(null);
    const temiz = kodTemizle(hamMetin);
    if (!kodBicimiGecerli(temiz)) {
      setCozHatasi('Karekod biçimi geçersiz (ör. KRK1-12-0-A1B2C3).');
      return false;
    }
    setCozuluyor(true);
    try {
      const yanit = await apiGonder('/api/ben/karekod/coz', { kod: temiz });
      setCozum(yanit);
      setKodMetni(yanit.kod);
      setTutarMetni('');
      setTaksit(1);
      return true;
    } catch (e) {
      setCozum(null);
      setCozHatasi(e?.message || 'Karekod okunamadı.');
      return false;
    } finally {
      setCozuluyor(false);
    }
  }, []);

  // Arka kamerayı açar ve ~300 ms aralıklarla karekod tarar.
  const kamerayiAc = async () => {
    setKameraHatasi(null);
    setCozHatasi(null);
    try {
      const akis = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      akisRef.current = akis;
      setKameraAcik(true);
      const okuyucu = new window.BarcodeDetector({ formats: ['qr_code'] });
      let isleniyor = false;
      taramaRef.current = window.setInterval(async () => {
        if (isleniyor) return;
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        isleniyor = true;
        try {
          const sonuclar = await okuyucu.detect(video);
          const ham = sonuclar?.[0]?.rawValue;
          if (ham) {
            kamerayiKapat();
            setKodMetni(ham);
            await koduCoz(ham);
          }
        } catch {
          // Tek karede okuma hatası olursa sonraki karede yeniden denenir.
        } finally {
          isleniyor = false;
        }
      }, 300);
    } catch {
      kamerayiKapat();
      setKameraHatasi('Kamera açılamadı. Tarayıcı izinlerini kontrol edin veya karekod metnini yazın.');
    }
  };

  // Deneme kasa ekranı için iş yeri listesini sunucudan yükler.
  const kasalariYukle = useCallback(async () => {
    setKasalarYukleniyor(true);
    setKasalarHatasi(null);
    try {
      const yanit = await apiAl('/api/ben/karekod/kasalar');
      const liste = yanit?.kasalar ?? [];
      setKasalar(liste);
      if (liste.length > 0) {
        setSeciliKasaId((onceki) => (onceki ? onceki : String(liste[0].is_yeri_id)));
      }
    } catch (e) {
      setKasalarHatasi(e?.message || 'Kasa listesi alınamadı.');
    } finally {
      setKasalarYukleniyor(false);
    }
  }, []);

  const sekmeDegistir = (yeniSekme) => {
    if (yeniSekme !== 'ode') kamerayiKapat();
    setSekme(yeniSekme);
    if (yeniSekme === 'kasa' && kasalar === null && !kasalarYukleniyor) {
      kasalariYukle();
    }
  };

  // Aktif kartlar ve taksit uygunluğu hesabı.
  const aktifKartlar = (ben?.kartlar ?? []).filter((k) => k.durum === 'AKTIF');
  const seciliKartId = aktifKartlar.some((k) => String(k.id) === String(kartId))
    ? String(kartId)
    : String(aktifKartlar[0]?.id ?? '');
  const seciliKart = aktifKartlar.find((k) => String(k.id) === seciliKartId) ?? null;

  const odenecekKurus = cozum ? (cozum.tutar_kurus ?? tutariKurusaCevir(tutarMetni)) : null;
  const taksitUygun = Boolean(
    seciliKart &&
      (seciliKart.tur === 'KREDI' || seciliKart.tur === 'SANAL') &&
      odenecekKurus !== null &&
      odenecekKurus >= TAKSIT_EN_AZ_KURUS,
  );
  const seciliTaksit =
    taksitUygun && (taksit === 1 || TAKSIT_SECENEKLERI.includes(taksit)) ? taksit : 1;

  const devamEt = async (e) => {
    e.preventDefault();
    await koduCoz(kodMetni);
  };

  const odemeOnayiAc = (e) => {
    e.preventDefault();
    setOdemeHatasi(null);
    setSonuc(null);
    if (!seciliKart) {
      setOdemeHatasi('Ödeme için aktif bir kart bulunamadı.');
      return;
    }
    if (odenecekKurus === null) {
      setOdemeHatasi('Geçerli bir tutar girin (ör. 250 veya 250,50).');
      return;
    }
    setOnayHatasi(null);
    setOnayAcik(true);
  };

  // Onaylanan karekod ödemesini sunucuya gönderir; başarıda formu sıfırlar.
  const odemeyiGonder = async () => {
    if (!cozum || !seciliKart || odenecekKurus === null || odemeSuruyor) return;
    setOdemeSuruyor(true);
    setOnayHatasi(null);
    try {
      const govde = {
        kod: cozum.kod,
        kart_id: Number(seciliKart.id),
        taksit: taksitUygun ? seciliTaksit : 1,
      };
      if (cozum.tutar_kurus === null) {
        govde.tutar_kurus = odenecekKurus;
      }
      const yanit = await apiGonder('/api/ben/karekod/ode', govde);
      setOnayAcik(false);
      setSonuc(yanit);
      await yenile?.();
      if (yanit?.karar !== 'RET') {
        setCozum(null);
        setKodMetni('');
        setTutarMetni('');
        setTaksit(1);
      }
    } catch (e) {
      setOnayHatasi(e?.message || 'Ödeme tamamlanamadı.');
    } finally {
      setOdemeSuruyor(false);
    }
  };

  // Deneme kasa ekranında seçili iş yeri için karekod metni ve görseli üretir.
  const karekodOlustur = async (e) => {
    e.preventDefault();
    setKasaHatasi(null);
    setKopyalandi(false);
    const seciliKasa = (kasalar ?? []).find((k) => String(k.is_yeri_id) === String(seciliKasaId));
    if (!seciliKasa) {
      setKasaHatasi('Bir iş yeri seçin.');
      return;
    }
    let tutarKurus = 0;
    const temizTutar = kasaTutarMetni.trim();
    if (temizTutar !== '') {
      const cevrilen = tutariKurusaCevir(temizTutar);
      if (cevrilen === null) {
        setKasaHatasi('Geçerli bir tutar girin ya da statik karekod için boş bırakın.');
        return;
      }
      tutarKurus = cevrilen;
    }
    setOlusturuluyor(true);
    try {
      const yanit = await apiGonder('/api/ben/karekod/olustur', {
        is_yeri_id: Number(seciliKasa.is_yeri_id),
        tutar_kurus: tutarKurus,
      });
      const gorsel = await QRCode.toDataURL(yanit.kod, { margin: 1, width: 240 });
      setUretilen({
        kod: yanit.kod,
        gorsel,
        ad: seciliKasa.ad,
        kategori: seciliKasa.kategori,
        tutar_kurus: tutarKurus > 0 ? tutarKurus : null,
      });
    } catch (err) {
      setKasaHatasi(err?.message || 'Karekod oluşturulamadı.');
    } finally {
      setOlusturuluyor(false);
    }
  };

  const koduKopyala = async () => {
    if (!uretilen?.kod) return;
    try {
      await navigator.clipboard?.writeText(uretilen.kod);
      setKopyalandi(true);
    } catch {
      // Pano erişimi engellenirse sessiz kalınır.
    }
  };

  const buKodlaOde = async () => {
    if (!uretilen?.kod) return;
    setSekme('ode');
    setKodMetni(uretilen.kod);
    await koduCoz(uretilen.kod);
  };

  const onayAyrintilari =
    cozum && seciliKart && odenecekKurus !== null
      ? [
          { etiket: 'İş yeri', deger: cozum.ad },
          { etiket: 'Kategori', deger: kategoriAdi(cozum.kategori) },
          { etiket: 'Tutar', deger: kurusuBicimle(odenecekKurus) },
          {
            etiket: 'Kart',
            deger: `${etiket(KART_TURLERI, seciliKart.tur)} ${seciliKart.numara.slice(-4)}`,
          },
          ...(seciliTaksit > 1 ? [{ etiket: 'Taksit', deger: `${seciliTaksit} taksit` }] : []),
        ]
      : [];

  return (
    <Kutu baslik="Karekodla öde">
      <div
        role="tablist"
        aria-label="Karekod işlemleri"
        className="mb-5 flex flex-wrap gap-1 rounded-3xl bg-slate-100 p-1 dark:bg-slate-800"
      >
        {SEKMELER.map((s) => (
          <button
            key={s.kod}
            type="button"
            role="tab"
            aria-selected={sekme === s.kod}
            onClick={() => sekmeDegistir(s.kod)}
            className={`min-h-11 flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
              sekme === s.kod
                ? 'bg-white font-semibold dark:bg-slate-950'
                : 'font-medium text-slate-700 dark:text-slate-300'
            }`}
          >
            {s.ad}
          </button>
        ))}
      </div>

      {sekme === 'ode' && (
        <div className="space-y-4">
          {kameraDestegi ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {!kameraAcik ? (
                  <button type="button" onClick={kamerayiAc} className={ikincilDugme}>
                    Kamerayla okut
                  </button>
                ) : (
                  <button type="button" onClick={kamerayiKapat} className={ikincilDugme}>
                    Kamerayı kapat
                  </button>
                )}
              </div>
              {kameraAcik && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-black dark:border-slate-700">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    aria-label="Karekod kamera görüntüsü"
                    className="mx-auto block max-h-64 w-full object-cover"
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Bu tarayıcı kamerayla okumayı desteklemiyor; karekodun altındaki metni yazın.
            </p>
          )}

          {kameraHatasi && <HataKutusu mesaj={kameraHatasi} />}

          <form onSubmit={devamEt} className="space-y-3">
            <div>
              <label
                htmlFor={kodGirdiId}
                className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
              >
                Karekod metni
              </label>
              <input
                id={kodGirdiId}
                type="text"
                value={kodMetni}
                onChange={(e) => {
                  setKodMetni(e.target.value);
                  setCozHatasi(null);
                }}
                placeholder="Örn. KRK1-12-0-A1B2C3"
                className={`${girdiSinifi} font-mono uppercase`}
              />
            </div>
            {cozHatasi && <HataKutusu mesaj={cozHatasi} />}
            <button type="submit" disabled={cozuluyor} className={birincilDugme}>
              {cozuluyor ? 'Okunuyor…' : 'Devam'}
            </button>
          </form>

          {cozum && (
            <form
              onSubmit={odemeOnayiAc}
              className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {cozum.ad}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {kategoriAdi(cozum.kategori)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tutar</p>
                  <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {cozum.tutar_kurus !== null ? kurusuBicimle(cozum.tutar_kurus) : 'Tutarı siz girin'}
                  </p>
                </div>
              </div>

              {cozum.tutar_kurus === null && (
                <div>
                  <label
                    htmlFor={statikTutarId}
                    className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
                  >
                    Tutar (TL)
                  </label>
                  <input
                    id={statikTutarId}
                    type="text"
                    inputMode="decimal"
                    value={tutarMetni}
                    onChange={(e) => {
                      setTutarMetni(e.target.value);
                      setOdemeHatasi(null);
                    }}
                    placeholder="Örn. 250,00"
                    className={girdiSinifi}
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor={kartSecimId}
                  className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
                >
                  Kart
                </label>
                {aktifKartlar.length > 0 ? (
                  <select
                    id={kartSecimId}
                    value={seciliKartId}
                    onChange={(e) => setKartId(e.target.value)}
                    className={girdiSinifi}
                  >
                    {aktifKartlar.map((k) => (
                      <option key={k.id} value={k.id}>
                        {etiket(KART_TURLERI, k.tur)} {k.numara.slice(-4)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-sm text-rose-700 dark:text-rose-300">
                    Ödeme yapabileceğiniz aktif kartınız yok.
                  </p>
                )}
              </div>

              {taksitUygun && (
                <div>
                  <label
                    htmlFor={taksitSecimId}
                    className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
                  >
                    Taksit
                  </label>
                  <select
                    id={taksitSecimId}
                    value={seciliTaksit}
                    onChange={(e) => setTaksit(Number(e.target.value))}
                    className={girdiSinifi}
                  >
                    <option value={1}>Peşin ({kurusuBicimle(odenecekKurus)})</option>
                    {TAKSIT_SECENEKLERI.map((n) => {
                      const onizleme = aylikTaksitOnizleme(odenecekKurus, n);
                      const metin = onizleme.farkliIlk
                        ? `${n} taksit (ilk ${kurusuBicimle(onizleme.ilkTaksit)}, sonra ${n - 1} × ${kurusuBicimle(onizleme.digerTaksit)})`
                        : `${n} taksit (${n} × ${kurusuBicimle(onizleme.digerTaksit)})`;
                      return (
                        <option key={n} value={n}>
                          {metin}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {odemeHatasi && <HataKutusu mesaj={odemeHatasi} />}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={!seciliKart || odemeSuruyor}
                  className={birincilDugme}
                >
                  Öde
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCozum(null);
                    setOdemeHatasi(null);
                  }}
                  className={ikincilDugme}
                >
                  Vazgeç
                </button>
              </div>
            </form>
          )}

          <SonucKutusu sonuc={sonuc} />
        </div>
      )}

      {sekme === 'kasa' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Başka bir cihazdan bu karekodu okutarak ödeme yapabilirsiniz.
          </p>

          {kasalarYukleniyor && <Yukleniyor metin="Kasa listesi yükleniyor…" />}

          {!kasalarYukleniyor && kasalarHatasi && (
            <HataKutusu mesaj={kasalarHatasi} tekrarDene={kasalariYukle} />
          )}

          {!kasalarYukleniyor && !kasalarHatasi && kasalar && (
            <form onSubmit={karekodOlustur} className="space-y-3">
              <div>
                <label
                  htmlFor={kasaSecimId}
                  className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
                >
                  İş yeri
                </label>
                <select
                  id={kasaSecimId}
                  value={seciliKasaId}
                  onChange={(e) => setSeciliKasaId(e.target.value)}
                  className={girdiSinifi}
                >
                  {kasalar.map((k) => (
                    <option key={k.is_yeri_id} value={k.is_yeri_id}>
                      {k.ad} · {kategoriAdi(k.kategori)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={kasaTutarId}
                  className="mb-1 block text-sm text-slate-600 dark:text-slate-300"
                >
                  Tutar (TL, isteğe bağlı)
                </label>
                <input
                  id={kasaTutarId}
                  type="text"
                  inputMode="decimal"
                  value={kasaTutarMetni}
                  onChange={(e) => {
                    setKasaTutarMetni(e.target.value);
                    setKasaHatasi(null);
                  }}
                  placeholder="Boş bırakılırsa statik karekod oluşur"
                  className={girdiSinifi}
                />
              </div>

              {kasaHatasi && <HataKutusu mesaj={kasaHatasi} />}

              <button type="submit" disabled={olusturuluyor || kasalar.length === 0} className={birincilDugme}>
                {olusturuluyor ? 'Oluşturuluyor…' : 'Karekod oluştur'}
              </button>
            </form>
          )}

          {uretilen && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-center dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {uretilen.ad}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {kategoriAdi(uretilen.kategori)}
                  {uretilen.tutar_kurus !== null
                    ? ` · ${kurusuBicimle(uretilen.tutar_kurus)}`
                    : ' · Statik karekod'}
                </p>
              </div>

              <div className="inline-block rounded-2xl bg-white p-3 shadow-xs">
                <img
                  src={uretilen.gorsel}
                  alt={`${uretilen.ad} kasa karekodu`}
                  width={240}
                  height={240}
                  className="mx-auto block h-60 w-60"
                />
              </div>

              <p className="break-all font-mono text-sm font-semibold tracking-wider text-slate-900 dark:text-slate-100">
                {uretilen.kod}
              </p>

              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={koduKopyala} className={ikincilDugme}>
                  {kopyalandi ? 'Kopyalandı' : 'Kopyala'}
                </button>
                <button type="button" onClick={buKodlaOde} className={birincilDugme}>
                  Bu kodla öde
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <OnayPenceresi
        acik={onayAcik}
        baslik="Karekod ödemesini onayla"
        aciklama="Ödeme bilgilerini kontrol edip onaylayın."
        ayrintilar={onayAyrintilari}
        onaylaMetni="Ödemeyi onayla"
        bekliyor={odemeSuruyor}
        hata={onayHatasi}
        onayla={odemeyiGonder}
        kapat={() => {
          if (!odemeSuruyor) {
            setOnayAcik(false);
            setOnayHatasi(null);
          }
        }}
      />
    </Kutu>
  );
}
