// Kredi kartı borcu ödemesi için uygulama içi onay ve sonuç sayfası.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { apiGonder } from '../../api.js';
import { kullanilabilir, zamanBicimle } from '../../bicim.js';
import { HataKutusu, Kutu, SonucKutusu, birincilDugme, girdiSinifi, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { kalanOdemeTutarlari } from '../../ekstre.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import {
  kalanBorcHesapla,
  odemeDogrula,
  odemeSorgusunuAyristir,
  secenekEtkinMi,
  secenekTutariniHesapla,
  simdiSaniye,
} from '../../kartOdeme.js';
import { kurusuBicimle } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';

// Kredi kartı borcu ödeme seçenekleri, özet, doğrulama, gönderim ve sonuç ekranı.
export default function KartBorcuOdeme() {
  const { ben, ekstre, yenile } = useOutletContext();
  const [aramaParametreleri] = useSearchParams();
  const navigate = useNavigate();
  const gizli = useGizli();

  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const tumBorc = kredi ? Math.max(0, 0 - kredi.bakiye_kurus) : 0;
  const ekstreTutarlari = kalanOdemeTutarlari(ekstre);
  const tutarlar = {
    asgariKalan: Math.min(tumBorc, ekstreTutarlari.asgariKalan),
    donemKalan: Math.min(tumBorc, ekstreTutarlari.donemKalan),
    tumBorc,
  };
  const vadesizBakiye = vadesiz ? kullanilabilir(vadesiz) : 0;

  // Başlangıç ödeme seçeneği ve tutar metni adres sorgusundan alınır.
  const [baslangic] = useState(() => odemeSorgusunuAyristir(aramaParametreleri, tutarlar));
  const [secenek, setSecenek] = useState(baslangic.secenek);
  const [digerMetin, setDigerMetin] = useState(baslangic.digerMetin);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);
  const [tamamlanan, setTamamlanan] = useState(null);
  const sonucRef = useRef(null);

  // Başarılı ödeme sonrasında ekran okuyucu ve klavye odağı sonuç kutusuna taşınır.
  useEffect(() => {
    if (tamamlanan) {
      sonucRef.current?.focus();
    }
  }, [tamamlanan]);

  const etkinSecenek = secenekEtkinMi(secenek, tutarlar) ? secenek : tumBorc > 0 ? 'tum' : 'diger';
  const odenecekKurus = secenekTutariniHesapla(etkinSecenek, tutarlar, digerMetin);
  const kalanBorc = kalanBorcHesapla(tumBorc, odenecekKurus);
  const { gecerli, uyari } = odemeDogrula({
    secenek: etkinSecenek,
    digerMetin,
    odenecekKurus,
    tumBorc,
    vadesizBakiye,
  });

  // Ödeme onaylandığında sunucuya POST gönderir ve sonucu veya hatayı işler.
  const odemeyiOnayla = async (e) => {
    e.preventDefault();
    if (!gecerli || !vadesiz || bekliyor) return;
    setBekliyor(true);
    setHata(null);
    setSonuc(null);
    try {
      const yanit = await apiGonder('/api/ben/kredi-karti-odeme', { tutar_kurus: odenecekKurus });
      if (yanit.karar === 'ONAY') {
        setTamamlanan({
          odenenKurus: odenecekKurus,
          kalanBorcKurus: kalanBorc,
          hesapAd: vadesiz.ad,
          hesapNo: vadesiz.numara,
          islemId: yanit.islem_id,
          // İşlem zamanı, sayfa açıkken eskiyebilecek ben.simdi yerine ödeme anından alınır.
          zaman: simdiSaniye(),
        });
        await yenile();
      } else {
        setSonuc(yanit);
        await yenile();
      }
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  // Radyo seçeneklerinin etiket, açıklama ve tutar tanımları.
  const secenekListesi = [
    {
      kod: 'asgari',
      baslik: 'Asgari ödeme',
      aciklama: tutarlar.asgariKalan > 0 ? 'Son ekstrede kalan asgari tutar' : 'Ödenecek asgari tutar yok',
      tutar: tutarlar.asgariKalan,
      pasif: tutarlar.asgariKalan <= 0,
    },
    {
      kod: 'donem',
      baslik: 'Dönem borcu',
      aciklama: tutarlar.donemKalan > 0 ? 'Son ekstrede kalan dönem borcu' : 'Ödenecek dönem borcu yok',
      tutar: tutarlar.donemKalan,
      pasif: tutarlar.donemKalan <= 0,
    },
    {
      kod: 'tum',
      baslik: 'Tüm borç',
      aciklama: tumBorc > 0 ? 'Güncel kredi kartı borcunun tamamı' : 'Ödenecek kart borcunuz yok',
      tutar: tumBorc,
      pasif: tumBorc <= 0,
    },
    {
      kod: 'diger',
      baslik: 'Başka tutar',
      aciklama: 'Kendi belirlediğiniz tutarı girin',
      tutar: null,
      pasif: false,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Sayfa başlığı ve Kartlar bölümüne dönüş bağlantısı. */}
      {/* Kartlara dön bağlantısı kredi kartları ekranına yönlendirir. */}
      <div className="space-y-2">
        <Link
          to="/kartlar/kredi"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
        >
          <span aria-hidden="true">←</span>
          <span>Kartlara dön</span>
        </Link>
        <BolumBasligi
          baslik="Kart borcu ödeme"
          aciklama="Ödeme tutarını seçin, özeti kontrol edin ve vadesiz hesabınızdan ödemeyi onaylayın."
          okunmamis={ben.okunmamis_bildirim}
          yenile={yenile}
        />
      </div>

      {!kredi || !vadesiz ? (
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">Kredi kartı veya vadesiz hesabınız bulunamadı.</p>
          <div className="mt-4">
            {/* Kartlara dön bağlantısı kredi kartları ekranına yönlendirir. */}
            <Link to="/kartlar/kredi" className={`${ikincilDugme} inline-flex items-center justify-center`}>
              Kartlara dön
            </Link>
          </div>
        </Kutu>
      ) : tamamlanan ? (
        // Ödeme onaylandığında gösterilen odaklanabilir sonuç ekranı.
        <Kutu>
          <div
            ref={sonucRef}
            role="status"
            tabIndex={-1}
            className="space-y-5 outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
              <h2 className="text-lg font-semibold">Ödeme tamamlandı</h2>
              <p className="mt-1 text-sm">Kredi kartı borç ödemeniz vadesiz hesabınızdan başarıyla gerçekleştirildi.</p>
            </div>

            <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 px-4 text-sm dark:divide-slate-800 dark:border-slate-800">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-slate-600 dark:text-slate-400">Ödenen tutar</dt>
                <dd className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {gizliBicimle(gizli, kurusuBicimle(tamamlanan.odenenKurus))}
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-slate-600 dark:text-slate-400">Kalan borç</dt>
                <dd className="font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(tamamlanan.kalanBorcKurus))}
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-slate-600 dark:text-slate-400">Ödemenin yapıldığı hesap</dt>
                <dd className="min-w-0 break-words text-right font-medium">
                  <span>{tamamlanan.hesapAd}</span>{' '}
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">({tamamlanan.hesapNo})</span>
                </dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-slate-600 dark:text-slate-400">İşlem numarası</dt>
                <dd className="font-mono font-medium">#{tamamlanan.islemId}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-slate-600 dark:text-slate-400">İşlem zamanı</dt>
                <dd className="font-medium">{zamanBicimle(tamamlanan.zaman)}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-3">
              {/* Ödeme sonrası Kartlara dön bağlantısı kredi kartları ekranına gider. */}
              <Link to="/kartlar/kredi" className={`${birincilDugme} inline-flex items-center justify-center`}>
                Kartlara dön
              </Link>
              <Link to="/" className={`${ikincilDugme} inline-flex items-center justify-center`}>
                Özet&apos;e dön
              </Link>
            </div>
          </div>
        </Kutu>
      ) : (
        // Ödeme seçenekleri, özet kutusu ve onay/vazgeç düğmelerini içeren form.
        <form onSubmit={odemeyiOnayla} className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Kutu baslik="Ödeme tutarı">
            <fieldset className="space-y-2.5">
              <legend className="sr-only">Ödeme seçeneği</legend>
              {secenekListesi.map((oge) => {
                const secili = etkinSecenek === oge.kod;
                return (
                  <label
                    key={oge.kod}
                    className={`flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-2xl border p-3.5 transition-colors ${
                      oge.pasif
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50/70 opacity-50 dark:border-slate-800 dark:bg-slate-800/30'
                        : secili
                          ? 'cursor-pointer border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                          : 'cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="flex min-w-0 items-start gap-3">
                      <input
                        type="radio"
                        name="odeme-secenegi"
                        value={oge.kod}
                        checked={secili}
                        disabled={oge.pasif || bekliyor}
                        onChange={() => {
                          setSecenek(oge.kod);
                          setHata(null);
                          setSonuc(null);
                        }}
                        className="mt-1 size-4 shrink-0 accent-teal-700 dark:accent-teal-500"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{oge.baslik}</span>
                        <span className="block text-xs text-slate-600 dark:text-slate-400">{oge.aciklama}</span>
                      </span>
                    </span>
                    {oge.tutar !== null && (
                      <span className="shrink-0 text-sm font-semibold tabular-nums">
                        {gizliBicimle(gizli, kurusuBicimle(oge.tutar))}
                      </span>
                    )}
                  </label>
                );
              })}
            </fieldset>

            {etkinSecenek === 'diger' && (
              <div className="mt-4">
                <label className="block space-y-1">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Tutar (TL)</span>
                  <input
                    inputMode="decimal"
                    placeholder="Örn. 250,00"
                    value={digerMetin}
                    disabled={bekliyor}
                    aria-invalid={Boolean(uyari)}
                    aria-describedby={uyari ? 'kart-odeme-uyari' : undefined}
                    onChange={(e) => {
                      setDigerMetin(e.target.value);
                      setHata(null);
                      setSonuc(null);
                    }}
                    className={girdiSinifi}
                  />
                </label>
              </div>
            )}

            {tumBorc <= 0 && (
              <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">Ödenecek kredi kartı borcunuz yok.</p>
            )}
          </Kutu>

          <Kutu baslik="Ödeme özeti">
            <div className="space-y-4">
              <dl className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0">
                  <dt className="text-slate-600 dark:text-slate-400">Toplam borç</dt>
                  <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(tumBorc))}</dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-400">Ödenecek tutar</dt>
                  <dd className="font-baslik text-base font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {odenecekKurus && odenecekKurus > 0 ? gizliBicimle(gizli, kurusuBicimle(odenecekKurus)) : '—'}
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-400">Ödeme sonrası kalan borç</dt>
                  <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(kalanBorc))}</dd>
                </div>
                <div className="min-w-0 space-y-1 break-words py-2.5 last:pb-0">
                  <dt className="text-slate-600 dark:text-slate-400">Ödemenin yapılacağı hesap</dt>
                  <dd className="space-y-0.5">
                    <p className="font-medium">
                      {vadesiz.ad} · <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{vadesiz.numara}</span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Kullanılabilir bakiye:{' '}
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {gizliBicimle(gizli, kurusuBicimle(vadesizBakiye))}
                      </span>
                    </p>
                  </dd>
                </div>
              </dl>

              {uyari && (
                <div
                  id="kart-odeme-uyari"
                  role="alert"
                  className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
                >
                  {uyari}
                </div>
              )}

              {hata && <HataKutusu mesaj={hata} />}
              <SonucKutusu sonuc={sonuc} />

              <div className="flex flex-wrap gap-3 pt-1">
                <button type="submit" disabled={bekliyor || !gecerli} className={birincilDugme}>
                  {bekliyor ? 'Ödeniyor…' : 'Onayla'}
                </button>
                <button
                  type="button"
                  disabled={bekliyor}
                  // Vazgeç düğmesi kredi kartları ekranına döner.
                  onClick={() => navigate('/kartlar/kredi')}
                  className={ikincilDugme}
                >
                  Vazgeç
                </button>
              </div>
            </div>
          </Kutu>
        </form>
      )}
    </div>
  );
}
