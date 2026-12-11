// Krediler bölümü: kredi notu, ihtiyaç kredisi başvurusu, açık/kapanmış krediler, başvuru geçmişi ve kurallar.
import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { apiAl, apiGonder } from '../../api.js';
import { tarihBicimle, zamanBicimle } from '../../bicim.js';
// Kredi başvuru onayı için uygulama içi onay penceresi ve ayrıntı yardımcısı içe aktarılır.
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
// Ödeme planı açılır pencerede gösterilir.
import BilgiPenceresi from '../../bilesenler/BilgiPenceresi.jsx';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import { krediBasvuruAyrintilari } from '../../onay.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import {
  BASVURU_KARAR_RENKLERI,
  TAKSIT_DURUM_RENKLERI,
  basvuruKararEtiketi,
  notAraligiMetni,
  onbindeYuzdeBicimle,
  taksitDurumEtiketi,
  tutarlariGizle,
} from '../../kredi.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';
// Serbest faizli kredi hesaplayıcı Birikim bölümünden buraya taşındı.
import KrediHesaplayici from './KrediHesaplayici.jsx';
import KrediNotuKarti from './KrediNotuKarti.jsx';

const VARSAYILAN_VADELER = [3, 6, 12, 24, 36];

// Başvuru veya ön değerlendirme kararını renkli rozet olarak gösterir.
function BasvuruKararRozeti({ karar, onDegerlendirmeMi = false }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        BASVURU_KARAR_RENKLERI[karar] ?? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {basvuruKararEtiketi(karar, onDegerlendirmeMi)}
    </span>
  );
}

// Taksit durumunu renkli rozet olarak gösterir.
function TaksitDurumRozeti({ durum }) {
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
        TAKSIT_DURUM_RENKLERI[durum] ?? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {taksitDurumEtiketi(durum)}
    </span>
  );
}

// Yatay kaydırılabilir ödeme planı tablosu (ön değerlendirme veya açık kredi için ortak).
// Dar ekranda her taksit alt alta bir kart olarak gösterilir, böylece yatay kaydırma gerekmez;
// geniş ekranda tablo pencereye tam sığar.
function OdemePlaniTablosu({ plan, durumGoster = false, gizli, baslikId }) {
  if (!plan?.length) return null;
  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus));
  return (
    <>
    <ol aria-labelledby={baslikId} className="space-y-2 md:hidden">
      {plan.map((s) => (
        <li key={s.sira} className="rounded-2xl border border-slate-200 p-3 text-sm dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">
              {s.sira}. taksit <span className="font-normal text-slate-500 dark:text-slate-400">· {tarihBicimle(s.vade)}</span>
            </p>
            <p className="font-semibold tabular-nums">{tutar(s.taksit_kurus)}</p>
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Anapara</dt>
              <dd>{tutar(s.anapara_kurus)}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Faiz</dt>
              <dd>{tutar(s.faiz_kurus)}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Vergi</dt>
              <dd>{tutar(s.vergi_kurus)}</dd>
            </div>
          </dl>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-xs dark:border-slate-800">
            {durumGoster ? (
              <>
                <span className="text-slate-500 dark:text-slate-400">Durum</span>
                <span>
                  <TaksitDurumRozeti durum={s.durum} />
                  {s.gecikme_faizi_kurus > 0 && (
                    <span className="ml-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                      +{tutar(s.gecikme_faizi_kurus)}
                    </span>
                  )}
                </span>
              </>
            ) : (
              <>
                <span className="text-slate-500 dark:text-slate-400">Kalan anapara</span>
                <span className="tabular-nums">{tutar(s.kalan_anapara_kurus)}</span>
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
    <div
      role="region"
      aria-labelledby={baslikId}
      tabIndex={0}
      className="hidden overflow-x-auto rounded-2xl border border-slate-200 focus-visible:outline-none md:block focus-visible:ring-2 focus-visible:ring-teal-600 dark:border-slate-800"
    >
      <table className="w-full min-w-[580px] border-collapse text-left text-xs">
        <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-semibold">Taksit</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Vade</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Taksit tutarı</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Anapara</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Faiz</th>
            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Vergi</th>
            {durumGoster ? (
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Durum</th>
            ) : (
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Kalan anapara</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-slate-800">
          {plan.map((s) => (
            <tr key={s.sira}>
              <td className="whitespace-nowrap px-3 py-2 font-medium">{s.sira}</td>
              <td className="whitespace-nowrap px-3 py-2">{tarihBicimle(s.vade)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                {gizliBicimle(gizli, kurusuBicimle(s.taksit_kurus))}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right">
                {gizliBicimle(gizli, kurusuBicimle(s.anapara_kurus))}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right">
                {gizliBicimle(gizli, kurusuBicimle(s.faiz_kurus))}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right">
                {gizliBicimle(gizli, kurusuBicimle(s.vergi_kurus))}
              </td>
              {durumGoster ? (
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <TaksitDurumRozeti durum={s.durum} />
                  {s.gecikme_faizi_kurus > 0 && (
                    <span className="ml-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                      +{gizliBicimle(gizli, kurusuBicimle(s.gecikme_faizi_kurus))}
                    </span>
                  )}
                </td>
              ) : (
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {gizliBicimle(gizli, kurusuBicimle(s.kalan_anapara_kurus))}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

// İhtiyaç kredisi ön değerlendirme ve başvuru formu bileşeni.
function KrediBasvuruFormu({ secenekler, yenile }) {
  const gizli = useGizli();
  const vadeler = secenekler?.vadeler ?? VARSAYILAN_VADELER;
  const enAzKurus = secenekler?.en_az_kurus ?? 500_000;
  const enCokKurus = secenekler?.en_cok_kurus ?? 25_000_000;

  const [tutar, setTutar] = useState('10.000');
  const [vadeAy, setVadeAy] = useState(vadeler.includes(12) ? 12 : vadeler[0]);
  const [onSonuc, setOnSonuc] = useState(null);
  const [onHata, setOnHata] = useState(null);
  const [onYukleniyor, setOnYukleniyor] = useState(false);
  const [planAcik, setPlanAcik] = useState(false);
  const [basvuruyor, setBasvuruyor] = useState(false);
  // Başvuru onay penceresinin bekleyen verisi ve hata mesajı tutulur.
  const [onayBasvuru, setOnayBasvuru] = useState(null);
  const [onayHata, setOnayHata] = useState(null);
  const [basvuruHata, setBasvuruHata] = useState(null);
  const [basvuruSonucu, setBasvuruSonucu] = useState(null);
  // Başvurudan sonra not ve açık krediler değiştiği için ön değerlendirme yeniden istenir.
  const [onYenile, setOnYenile] = useState(0);

  const tutarKurus = tutariKurusaCevir(tutar);
  const aralikIcinde = tutarKurus !== null && tutarKurus >= enAzKurus && tutarKurus <= enCokKurus;

  // Tutar veya vade değişince 400 ms gecikmeyle sunucudan ön değerlendirme alır.
  useEffect(() => {
    if (!aralikIcinde || !vadeAy) return undefined;
    let iptal = false;
    const zamanlayici = setTimeout(() => {
      if (iptal) return;
      setOnYukleniyor(true);
      setOnHata(null);
      apiAl(`/api/ben/kredi/on-degerlendirme?tutar_kurus=${tutarKurus}&vade_ay=${vadeAy}`).then(
        (veri) => {
          if (iptal) return;
          setOnSonuc({ ...veri, _istekTutar: tutarKurus, _istekVade: vadeAy });
          setOnYukleniyor(false);
        },
        (e) => {
          if (iptal) return;
          setOnHata(e.message);
          setOnYukleniyor(false);
        },
      );
    }, 400);
    return () => {
      iptal = true;
      clearTimeout(zamanlayici);
      // İptal edilen istek yükleniyor durumunu ve eski hatayı ekranda bırakmasın.
      setOnYukleniyor(false);
      setOnHata(null);
    };
  }, [aralikIcinde, tutarKurus, vadeAy, onYenile]);

  const guncelOnSonuc =
    aralikIcinde && onSonuc && onSonuc._istekTutar === tutarKurus && onSonuc._istekVade === vadeAy ? onSonuc : null;

  // Kullanıcıdan onay alıp ihtiyaç kredisi başvurusunu sunucuya gönderir.
  // Karşı teklif, teklifin verildiği vadeyle kabul edilir; formda sonradan seçilen vade kullanılmaz.
  // Tarayıcı confirm yerine tutar, vade ve ön değerlendirme özetini gösteren onay penceresini açar.
  const basvur = (istenenTutarKurus, teklifKabulu = false, istenenVade = vadeAy) => {
    if (!istenenTutarKurus || !istenenVade) return;
    const ozetKaynak = teklifKabulu
      ? basvuruSonucu?.taksit_kurus > 0
        ? basvuruSonucu
        : guncelOnSonuc?.karar === 'KARSI_TEKLIF' &&
            guncelOnSonuc.teklif_tutar_kurus === istenenTutarKurus &&
            guncelOnSonuc._istekVade === istenenVade
          ? guncelOnSonuc
          : null
      : // Karşı teklifte ön değerlendirmenin taksiti istenen tutara değil teklife aittir; gösterilmez.
        guncelOnSonuc?.karar === 'ONAY'
        ? guncelOnSonuc
        : null;
    setOnayHata(null);
    setOnayBasvuru({ tutarKurus: istenenTutarKurus, vadeAy: istenenVade, teklifKabulu, onSonuc: ozetKaynak });
  };

  // Onay penceresinden onaylanan ihtiyaç kredisi başvurusunu sunucuya gönderir.
  const basvurOnayla = async () => {
    if (!onayBasvuru) return;
    setBasvuruyor(true);
    setOnayHata(null);
    setBasvuruHata(null);
    setBasvuruSonucu(null);
    try {
      const yanit = await apiGonder('/api/ben/kredi/basvuru', {
        tutar_kurus: onayBasvuru.tutarKurus,
        vade_ay: onayBasvuru.vadeAy,
      });
      setBasvuruSonucu(yanit);
      setOnYenile((n) => n + 1);
      await yenile();
      setOnayBasvuru(null);
    } catch (e) {
      setOnayHata(e.message);
    } finally {
      setBasvuruyor(false);
    }
  };

  const formGonder = (e) => {
    e.preventDefault();
    if (!aralikIcinde) {
      setBasvuruHata(`Kredi tutarı ${kurusuBicimle(enAzKurus)} ile ${kurusuBicimle(enCokKurus)} arasında olmalıdır.`);
      return;
    }
    basvur(tutarKurus, false);
  };

  const sonucRenk = (karar) =>
    ({
      ONAY: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100',
      KARSI_TEKLIF: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
      RET: 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100',
    })[karar] ?? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50';

  return (
    <Kutu baslik="İhtiyaç kredisi başvurusu">
      <form onSubmit={formGonder} className="space-y-5">
        <div className="space-y-1">
          <label htmlFor="kredi-tutar-girdi" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Kredi tutarı (TL)
          </label>
          <input
            id="kredi-tutar-girdi"
            aria-describedby="kredi-tutar-sinir"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 10.000"
            value={tutar}
            onChange={(e) => {
              setTutar(e.target.value);
              if (basvuruHata) setBasvuruHata(null);
            }}
            aria-invalid={tutar.trim() !== '' && !aralikIcinde}
            className={girdiSinifi}
          />
          <p id="kredi-tutar-sinir" className="text-xs text-slate-600 dark:text-slate-400">
            En az {kurusuBicimle(enAzKurus)} · En çok {kurusuBicimle(enCokKurus)}
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">Vade seçimi</legend>
          <div className="flex flex-wrap gap-2">
            {vadeler.map((v) => {
              const secili = vadeAy === v;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={secili}
                  onClick={() => {
                    setVadeAy(v);
                    if (basvuruHata) setBasvuruHata(null);
                  }}
                  className={`min-h-11 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                    secili
                      ? 'border-teal-600 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {v} ay
                </button>
              );
            })}
          </div>
        </fieldset>

        {tutar.trim() !== '' && !aralikIcinde && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
            Kredi tutarı {kurusuBicimle(enAzKurus)} ile {kurusuBicimle(enCokKurus)} arasında olmalıdır.
          </p>
        )}

        {/* Ön değerlendirme güncellendiğinde ekran okuyucuya duyurulur. */}
        <div aria-live="polite" className="space-y-4">
        {onYukleniyor && aralikIcinde && (
          <p className="animate-pulse text-sm text-slate-500 dark:text-slate-400">Ön değerlendirme hesaplanıyor…</p>
        )}
        {onHata && aralikIcinde && <HataKutusu mesaj={onHata} />}

        {/* Ön değerlendirme sonuç kutusu ve açılır ödeme planı. */}
        {guncelOnSonuc && (
          <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="on-degerlendirme-baslik" className="text-sm font-semibold">
                Ön değerlendirme sonucu
              </h3>
              <BasvuruKararRozeti karar={guncelOnSonuc.karar} onDegerlendirmeMi />
            </div>

            {guncelOnSonuc.nedenler?.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700 dark:text-slate-300">
                {guncelOnSonuc.nedenler.map((n, idx) => (
                  <li key={idx}>{tutarlariGizle(gizli, n)}</li>
                ))}
              </ul>
            )}

            {guncelOnSonuc.karar !== 'RET' && (
              <>
                {guncelOnSonuc.karar === 'KARSI_TEKLIF' && (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
                    Önerilen kredi tutarı:{' '}
                    <span className="font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.teklif_tutar_kurus))}
                    </span>
                  </p>
                )}

                <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3.5 text-sm sm:grid-cols-3 dark:bg-slate-800/50">
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Aylık taksit</dt>
                    <dd className="mt-0.5 font-baslik text-base font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.taksit_kurus))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Toplam geri ödeme</dt>
                    <dd className="mt-0.5 font-baslik text-base font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.toplam_geri_odeme_kurus))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Toplam faiz</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.toplam_faiz_kurus))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Toplam vergi</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.toplam_vergi_kurus))}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Aylık faiz</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">
                      {onbindeYuzdeBicimle(guncelOnSonuc.aylik_faiz_onbinde)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Yıllık maliyet</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">
                      {onbindeYuzdeBicimle(guncelOnSonuc.yillik_maliyet_onbinde)}
                    </dd>
                  </div>
                </dl>

                {guncelOnSonuc.plan?.length > 0 && (
                  <div className="space-y-3">
                    {/* Plan sayfa içinde açılmak yerine tam sığan bir pencerede gösterilir. */}
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setPlanAcik(true)}
                      className={ikincilDugme}
                    >
                      Ödeme planını göster
                    </button>
                    <BilgiPenceresi
                      acik={planAcik}
                      baslik="Ödeme planı"
                      aciklama={`${gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.tutar_kurus))} · ${guncelOnSonuc.vade_ay} ay vade · ön değerlendirme`}
                      kapat={() => setPlanAcik(false)}
                    >
                      <OdemePlaniTablosu
                        plan={guncelOnSonuc.plan}
                        gizli={gizli}
                        baslikId="on-degerlendirme-baslik"
                      />
                    </BilgiPenceresi>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </div>

        {basvuruHata && <HataKutusu mesaj={tutarlariGizle(gizli, basvuruHata)} />}

        {/* Kesin başvuru sonucu mesajı ve karşı teklif kabul düğmesi. */}
        {basvuruSonucu && (
          <div role="status" className={`space-y-2 rounded-2xl border p-4 text-sm ${sonucRenk(basvuruSonucu.karar)}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {basvuruSonucu.karar === 'ONAY'
                  ? 'Başvurunuz onaylandı. Kredi tutarı vadesiz hesabınıza yatırıldı.'
                  : basvuruSonucu.karar === 'KARSI_TEKLIF'
                    ? 'Başvurunuz için karşı teklif oluşturuldu.'
                    : 'Kredi başvurunuz şu an uygun görülmedi.'}
              </p>
              <BasvuruKararRozeti karar={basvuruSonucu.karar} />
            </div>
            {basvuruSonucu.nedenler?.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {basvuruSonucu.nedenler.map((n, idx) => (
                  <li key={idx}>{tutarlariGizle(gizli, n)}</li>
                ))}
              </ul>
            )}
            {basvuruSonucu.karar === 'KARSI_TEKLIF' && basvuruSonucu.teklif_tutar_kurus > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  disabled={basvuruyor}
                  onClick={() => basvur(basvuruSonucu.teklif_tutar_kurus, true, basvuruSonucu.vade_ay)}
                  className={birincilDugme}
                >
                  {basvuruyor
                    ? 'Gönderiliyor…'
                    : `Teklifi kabul et (${gizliBicimle(gizli, kurusuBicimle(basvuruSonucu.teklif_tutar_kurus))}, ${basvuruSonucu.vade_ay} ay)`}
                </button>
              </div>
            )}
          </div>
        )}

        <div>
          <button type="submit" disabled={basvuruyor || !aralikIcinde} className={birincilDugme}>
            {basvuruyor ? 'Başvuru gönderiliyor…' : 'Başvur'}
          </button>
        </div>
      </form>
      {/* İhtiyaç kredisi başvurusu ve karşı teklif kabulü onay penceresi. */}
      <OnayPenceresi
        acik={onayBasvuru !== null}
        baslik={onayBasvuru?.teklifKabulu ? 'Karşı teklifi onayla' : 'Kredi başvurusunu onayla'}
        aciklama={
          onayBasvuru
            ? onayBasvuru.teklifKabulu
              ? 'Önerilen karşı teklif koşullarıyla ihtiyaç kredisi başvurunuz gönderilecek.'
              : 'Aşağıdaki bilgilerle ihtiyaç kredisi başvurunuz gönderilecek.'
            : ''
        }
        ayrintilar={
          onayBasvuru
            ? krediBasvuruAyrintilari({
                tutarKurus: onayBasvuru.tutarKurus,
                vadeAy: onayBasvuru.vadeAy,
                onSonuc: onayBasvuru.onSonuc,
                gizli,
              })
            : null
        }
        onaylaMetni="Onayla"
        bekliyor={basvuruyor}
        hata={onayHata ? tutarlariGizle(gizli, onayHata) : null}
        onayla={basvurOnayla}
        kapat={() => {
          if (!basvuruyor) {
            setOnayBasvuru(null);
            setOnayHata(null);
          }
        }}
      />
    </Kutu>
  );
}

// Tek bir açık ihtiyaç kredisi kartı, ödeme planı ve erken kapama işlemi.
function AcikKrediKarti({ kredi, yenile }) {
  const gizli = useGizli();
  const [planAcik, setPlanAcik] = useState(false);
  const [kapamaAcik, setKapamaAcik] = useState(false);
  const [kapatiliyor, setKapatiliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [mesaj, setMesaj] = useState(null);

  const ilerlemeYuzde = kredi.vade_ay > 0 ? Math.min(100, Math.round((kredi.odenen_taksit / kredi.vade_ay) * 100)) : 0;
  const sonraki = kredi.sonraki_taksit;
  const gecikmede = sonraki?.durum === 'GECIKMEDE';
  const erken = kredi.erken_kapama;

  // Erken kapama dökümünü onaylatıp krediyi kapatma isteği gönderir.
  // Erken kapama dökümü ve onay düğmesi sayfa içinde olduğundan ikinci tarayıcı onayı kaldırıldı.
  const erkenKapat = async () => {
    if (!erken) return;
    setKapatiliyor(true);
    setHata(null);
    setMesaj(null);
    try {
      const yanit = await apiGonder(`/api/ben/kredi/${kredi.id}/kapat`);
      // Tutar ham tutulur, gizlilik gösterim anında uygulanır.
      setMesaj(yanit.toplam_kurus);
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setKapatiliyor(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-baslik text-lg font-semibold tabular-nums">
            {gizliBicimle(gizli, kurusuBicimle(kredi.tutar_kurus))}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {kredi.vade_ay} ay · Aylık {onbindeYuzdeBicimle(kredi.aylik_faiz_onbinde)} · Yıllık maliyet{' '}
            {onbindeYuzdeBicimle(kredi.yillik_maliyet_onbinde)} · Başlangıç {tarihBicimle(kredi.baslangic)}
          </p>
        </div>
        <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
          Aktif
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3 text-sm sm:grid-cols-3 dark:bg-slate-800/50">
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Aylık taksit</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(kredi.taksit_kurus))}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Kalan anapara</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">
            {gizliBicimle(gizli, kurusuBicimle(kredi.kalan_anapara_kurus))}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500 dark:text-slate-400">Ödenen taksit</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">
            {kredi.odenen_taksit} / {kredi.vade_ay}
          </dd>
        </div>
      </dl>

      {/* Ödenen taksit ilerleme çubuğu. */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
          <span>Taksit ilerlemesi</span>
          <span className="tabular-nums">%{ilerlemeYuzde}</span>
        </div>
        <div
          role="progressbar"
          aria-label="Ödenen kredi taksiti oranı"
          aria-valuenow={kredi.odenen_taksit}
          aria-valuemin={0}
          aria-valuemax={kredi.vade_ay}
          className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
        >
          <div className="h-full rounded-full bg-teal-700 transition-all dark:bg-teal-500" style={{ width: `${ilerlemeYuzde}%` }} />
        </div>
      </div>

      {/* Sonraki taksit bilgisi ve gecikme uyarısı. */}
      {sonraki && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            gecikmede
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
              : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {gecikmede ? 'Gecikmiş taksit' : 'Sonraki taksit'} (#{sonraki.sira}):{' '}
              <span className="font-semibold">{tarihBicimle(sonraki.vade)}</span>
            </span>
            <span className="font-semibold tabular-nums">
              {gizliBicimle(gizli, kurusuBicimle(sonraki.taksit_kurus))}
            </span>
          </div>
          {gecikmede && (
            <p className="mt-1 font-medium">
              Taksit gecikmede. İşleyen gecikme faizi ve vergisi:{' '}
              <span className="tabular-nums">{gizliBicimle(gizli, kurusuBicimle(sonraki.gecikme_faizi_kurus ?? 0))}</span>
            </p>
          )}
        </div>
      )}

      {/* Ödeme planı açma ve erken kapatma düğmeleri. */}
      <div className="flex flex-wrap gap-2">
        {/* Ödeme planı pencerede açılır. */}
        <button type="button" aria-haspopup="dialog" onClick={() => setPlanAcik(true)} className={ikincilDugme}>
          Ödeme planı
        </button>
        {erken && (
          <button
            type="button"
            aria-expanded={kapamaAcik}
            onClick={() => setKapamaAcik((onceki) => !onceki)}
            className={ikincilDugme}
          >
            {kapamaAcik ? 'Erken kapamayı gizle' : 'Erken kapat'}
          </button>
        )}
      </div>

      {kapamaAcik && erken && (
        <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
          <p className="font-semibold">Erken kapama dökümü</p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <dt className="text-amber-800 dark:text-amber-300">Kalan anapara</dt>
              <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(erken.anapara_kurus))}</dd>
            </div>
            <div>
              <dt className="text-amber-800 dark:text-amber-300">İşleyen faiz</dt>
              <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(erken.faiz_kurus))}</dd>
            </div>
            <div>
              <dt className="text-amber-800 dark:text-amber-300">Vergi</dt>
              <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(erken.vergi_kurus))}</dd>
            </div>
            <div>
              <dt className="text-amber-800 dark:text-amber-300">Toplam</dt>
              <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(erken.toplam_kurus))}</dd>
            </div>
          </dl>
          <button type="button" disabled={kapatiliyor} onClick={erkenKapat} className={birincilDugme}>
            {kapatiliyor ? 'Kapatılıyor…' : 'Erken kapamayı onayla'}
          </button>
        </div>
      )}

      {hata && <HataKutusu mesaj={tutarlariGizle(gizli, hata)} />}
      {mesaj && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          Kredi erken kapatıldı. Toplam {gizliBicimle(gizli, kurusuBicimle(mesaj))} tahsil edildi.
        </p>
      )}

      <BilgiPenceresi
        acik={planAcik}
        baslik="Ödeme planı"
        aciklama={`${gizliBicimle(gizli, kurusuBicimle(kredi.tutar_kurus))} · ${kredi.vade_ay} ay · ${kredi.odenen_taksit}/${kredi.vade_ay} taksit ödendi`}
        kapat={() => setPlanAcik(false)}
      >
        <OdemePlaniTablosu plan={kredi.plan} durumGoster gizli={gizli} baslikId={`kredi-plan-${kredi.id}`} />
      </BilgiPenceresi>
    </div>
  );
}

// Hesabım altındaki Krediler bölümü ana bileşeni.
export default function KredilerBolumu() {
  const { ben, kredi, yenile } = useOutletContext();
  const gizli = useGizli();

  const krediler = kredi?.krediler ?? [];
  const acikKrediler = krediler.filter((k) => k.durum === 'AKTIF');
  const kapanmisKrediler = krediler.filter((k) => k.durum === 'KAPANDI');
  const basvurular = kredi?.basvurular ?? [];
  const notAraliklari = kredi?.secenekler?.not_araliklari ?? [];

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Krediler"
        aciklama="Kredi notunuzu inceleyin, ihtiyaç kredisi ön değerlendirmesi yapın, kredi hesaplayın ve açık kredilerinizi yönetin."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      {!kredi ? (
        <Kutu>
          <p className="text-sm text-slate-500 dark:text-slate-400">Kredi bilgileri yükleniyor…</p>
        </Kutu>
      ) : (
        <div className="space-y-6">
          {/* tanıtım turunun hedefleri. */}
          <div data-tanitim="kredi-notu">
            <KrediNotuKarti krediNotu={kredi.kredi_notu} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-6">
              <KrediBasvuruFormu secenekler={kredi.secenekler} yenile={yenile} />
              {/* Ek hesap vadesiz hesapla birlikte Hesaplar sayfasında yönetilir. */}
              <Kutu baslik="Ek hesap (KMH)">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Ek hesap vadesiz hesabınıza bağlıdır; limitini ve kullanımını hesabınızla birlikte görürsünüz.
                </p>
                <Link to="/hesaplar#ek-hesap" className={`${ikincilDugme} mt-3 inline-flex items-center`}>
                  Hesaplar sayfasında aç
                </Link>
              </Kutu>

              {/* Kurallar ve not aralıkları bilgi kutusu. */}
              <Kutu baslik="Kurallar ve faiz aralıkları">
                <div className="space-y-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <ul className="list-disc space-y-1.5 pl-4">
                    <li>
                      Kredi notu 1–1900 aralığında beş bileşenle hesaplanır: düzenli gelir (475), ödeme geçmişi (570),
                      kart limiti kullanımı (380), ilişki süresi (285) ve mevcut kredi borcu (190).
                    </li>
                    <li>
                      İhtiyaç kredisi için en az 1100 kredi notu (Az riskli) ve son 3 ayda düzenli gelir gerekir. Toplam aylık
                      taksitler aylık gelirin %40&apos;ını geçemez; tutar notun gelir çarpanıyla da sınırlıdır.
                    </li>
                    <li>
                      Aylık faize {onbindeYuzdeBicimle(kredi.secenekler?.vergi_onbinde ?? 3000)} vergi eklenir. Taksitler
                      vade günü sabahı vadesiz hesaptan alınır; bakiye yetmezse her sabah yeniden denenir ve aylık{' '}
                      {onbindeYuzdeBicimle(kredi.secenekler?.gecikme_faiz_onbinde ?? 405)} gecikme faizi işler.
                    </li>
                    <li>
                      Erken kapamada kalan anapara ve işleyen faiz ödenir. Aynı anda en fazla 2 açık ihtiyaç kredisi
                      bulunabilir.
                    </li>
                  </ul>

                  {notAraliklari.length > 0 && (
                    <div
                      role="region"
                      aria-label="Not aralıkları ve faiz oranları"
                      tabIndex={0}
                      className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800"
                    >
                      <table className="w-full min-w-[380px] border-collapse text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">Not aralığı</th>
                            <th scope="col" className="px-3 py-2 font-semibold">Etiket</th>
                            <th scope="col" className="px-3 py-2 text-right font-semibold">Aylık faiz</th>
                            <th scope="col" className="px-3 py-2 text-right font-semibold">Gelir çarpanı</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-slate-800">
                          {notAraliklari.map((a, idx) => (
                            <tr key={a.en_az}>
                              <td className="whitespace-nowrap px-3 py-2 font-medium">
                                {notAraligiMetni(notAraliklari, idx, kredi.kredi_notu?.en_cok ?? 1900)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2">{a.etiket}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {a.aylik_faiz_onbinde === null ? 'Kredi verilmez' : onbindeYuzdeBicimle(a.aylik_faiz_onbinde)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {a.gelir_carpani > 0 ? `${a.gelir_carpani}x` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <p className="text-slate-500 dark:text-slate-400">
                    Oranlar kurgusaldır; kredi notu bankanın kendi değerlendirmesidir.
                  </p>
                </div>
              </Kutu>

              {/* Başvurudan bağımsız, faizi kullanıcının girdiği bilgilendirme amaçlı kredi hesaplayıcı. */}
              <KrediHesaplayici />
            </div>

            <div className="min-w-0 space-y-6">
              {/* Açık ihtiyaç kredileri listesi. */}
              <Kutu
                baslik="Açık kredilerim"
                sag={
                  acikKrediler.length > 0 && (
                    <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
                      {acikKrediler.length} açık
                    </span>
                  )
                }
              >
                {acikKrediler.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Açık ihtiyaç krediniz bulunmuyor.</p>
                ) : (
                  <div className="space-y-4">
                    {acikKrediler.map((k) => (
                      <AcikKrediKarti key={k.id} kredi={k} yenile={yenile} />
                    ))}
                  </div>
                )}
              </Kutu>

              {/* Kapanmış ihtiyaç kredileri kısa listesi. */}
              {kapanmisKrediler.length > 0 && (
                <Kutu baslik="Kapanmış krediler">
                  <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                    {kapanmisKrediler.map((k) => (
                      <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="font-semibold tabular-nums">
                            {gizliBicimle(gizli, kurusuBicimle(k.tutar_kurus))} · {k.vade_ay} ay
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Başlangıç {tarihBicimle(k.baslangic)}
                            {k.kapanis ? ` · Kapanış ${tarihBicimle(k.kapanis)}` : ''}
                          </p>
                        </div>
                        <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Kapandı
                        </span>
                      </li>
                    ))}
                  </ul>
                </Kutu>
              )}

              {/* Kredi başvuru geçmişi listesi. */}
              <Kutu baslik="Başvuru geçmişi">
                {basvurular.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Henüz kredi başvurunuz yok.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                    {basvurular.map((b) => (
                      <li key={b.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold tabular-nums">
                            {gizliBicimle(gizli, kurusuBicimle(b.tutar_kurus))} · {b.vade_ay} ay
                          </p>
                          <BasvuruKararRozeti karar={b.karar} />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {zamanBicimle(b.zaman)} · Not: <span className="font-semibold tabular-nums">{b.skor}</span>
                          {b.karar === 'KARSI_TEKLIF' && b.teklif_tutar_kurus
                            ? ` · Teklif: ${gizliBicimle(gizli, kurusuBicimle(b.teklif_tutar_kurus))}`
                            : ''}
                        </p>
                        {b.nedenler?.length > 0 && (
                          <ul className="list-disc pl-4 text-xs text-slate-600 dark:text-slate-400">
                            {b.nedenler.map((n, idx) => (
                              <li key={idx}>{tutarlariGizle(gizli, n)}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Kutu>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
