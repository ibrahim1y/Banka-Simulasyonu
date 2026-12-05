// Kredi kartı limit artırma ve azaltma işlemleri, ön değerlendirme, karşı teklif kabulü ve talep geçmişi ekranı.
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router';
import { ApiHatasi, apiAl, apiGonder } from '../../api.js';
import { KART_TURLERI, etiket, zamanBicimle } from '../../bicim.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { HataKutusu, Kutu, Yukleniyor, birincilDugme, girdiSinifi, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import {
  kartSonDortHane,
  limitHizliSecenekleri,
  limitKararBilgisi,
  limitTalebiDogrula,
} from '../../kartlar.js';
import { tutarlariGizle } from '../../kredi.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';

// Limit kararı için renkli rozet bileşeni.
function LimitKararRozeti({ karar, tur = 'ARTIS', onDegerlendirmeMi = false }) {
  const bilgi = limitKararBilgisi(karar, tur, onDegerlendirmeMi);
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${bilgi.rozetSinifi}`}>
      {bilgi.etiket}
    </span>
  );
}

export default function KartLimitIslemleri() {
  const { kartId } = useParams();
  const { ben, yenile } = useOutletContext();
  const gizli = useGizli();

  const kart = ben.kartlar.find(
    (k) => String(k.id) === String(kartId) && !(k.tur === 'SANAL' && k.durum === 'BLOKE'),
  );
  const krediKartiMi = kart?.tur === 'KREDI';

  const [limitDurum, setLimitDurum] = useState({ yuklendi: false, veri: null, hata: null });
  const [yenileSayaci, setYenileSayaci] = useState(0);
  const [girdi, setGirdi] = useState('');
  const [onSonuc, setOnSonuc] = useState(null);
  const [onHata, setOnHata] = useState(null);
  const [onYukleniyor, setOnYukleniyor] = useState(false);
  const [onayTalebi, setOnayTalebi] = useState(null);
  const [onayHata, setOnayHata] = useState(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [talepHata, setTalepHata] = useState(null);
  const [talepSonucu, setTalepSonucu] = useState(null);

  // Kredi kartı limit bilgilerini ve talep geçmişini sunucudan getirir.
  useEffect(() => {
    if (!krediKartiMi) return undefined;
    let iptal = false;
    apiAl('/api/ben/kredi-karti/limit').then(
      (veri) => {
        if (!iptal) setLimitDurum({ yuklendi: true, veri, hata: null });
      },
      (e) => {
        if (iptal) return;
        if (e instanceof ApiHatasi && e.durum === 404) {
          setLimitDurum({ yuklendi: true, veri: null, hata: null });
        } else {
          setLimitDurum({ yuklendi: true, veri: null, hata: e.message });
        }
      },
    );
    return () => {
      iptal = true;
    };
  }, [krediKartiMi, yenileSayaci]);

  const limitVerisi = limitDurum.veri;
  const mevcutLimitKurus = limitVerisi?.limit_kurus ?? 0;
  const borcKurus = limitVerisi?.borc_kurus ?? 0;
  const kullanilabilirKurus = Math.max(0, mevcutLimitKurus - borcKurus);
  const secenekler = limitVerisi?.secenekler ?? null;

  const yeniLimitKurus = girdi.trim() ? tutariKurusaCevir(girdi) : null;
  const dogrulama =
    limitVerisi && girdi.trim()
      ? limitTalebiDogrula({ yeniLimitKurus, mevcutLimitKurus, borcKurus, secenekler })
      : { gecerli: false, hata: null, tur: null };

  // Girilen yeni limit geçerliyse 400 ms gecikmeyle ön değerlendirme ister.
  useEffect(() => {
    if (!limitVerisi || !dogrulama.gecerli || !yeniLimitKurus) return undefined;
    let iptal = false;
    const zamanlayici = setTimeout(() => {
      if (iptal) return;
      setOnYukleniyor(true);
      setOnHata(null);
      apiAl(`/api/ben/kredi-karti/limit/on-degerlendirme?yeni_limit_kurus=${yeniLimitKurus}`).then(
        (veri) => {
          if (iptal) return;
          setOnSonuc({ ...veri, _istekLimit: yeniLimitKurus, _eskiLimit: mevcutLimitKurus, _sayac: yenileSayaci });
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
      setOnYukleniyor(false);
      setOnHata(null);
    };
  }, [limitVerisi, dogrulama.gecerli, yeniLimitKurus, mevcutLimitKurus, yenileSayaci]);

  if (!kart) {
    return (
      <div className="space-y-4">
        <BolumBasligi baslik="Kart bulunamadı" okunmamis={ben.okunmamis_bildirim} yenile={yenile} />
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">Aradığınız kart bulunamadı.</p>
          <div className="mt-4">
            <Link to="/kartlar" className={`${ikincilDugme} inline-flex items-center justify-center`}>
              Kartlara dön
            </Link>
          </div>
        </Kutu>
      </div>
    );
  }

  const guncelOnSonuc =
    dogrulama.gecerli &&
    onSonuc &&
    onSonuc._istekLimit === yeniLimitKurus &&
    onSonuc._eskiLimit === mevcutLimitKurus &&
    // Talep veya yenileme sonrası eski ön değerlendirme gösterilmez.
    onSonuc._sayac === yenileSayaci
      ? onSonuc
      : null;

  const hizliSecenekler = limitVerisi
    ? limitHizliSecenekleri(mevcutLimitKurus, limitVerisi.en_yuksek_limit_kurus, secenekler?.en_cok_kurus ?? 25_000_000)
    : [];

  // Onay penceresini eski limit, yeni limit ve işlem türüyle açar.
  const onayPenceresiniAc = (istenenKurus, teklifKabulu = false) => {
    if (!limitVerisi || !istenenKurus) return;
    const tur = istenenKurus > mevcutLimitKurus ? 'ARTIS' : 'AZALTMA';
    setOnayHata(null);
    setTalepHata(null);
    setOnayTalebi({
      eskiLimitKurus: mevcutLimitKurus,
      yeniLimitKurus: istenenKurus,
      tur,
      teklifKabulu,
    });
  };

  // Onaylanan limit talebini sunucuya gönderir ve hem limit ekranını hem Hesabım verisini yeniler.
  const talebiGonderOnayla = async () => {
    if (!onayTalebi) return;
    setGonderiliyor(true);
    setOnayHata(null);
    setTalepHata(null);
    setTalepSonucu(null);
    try {
      const yanit = await apiGonder('/api/ben/kredi-karti/limit/talep', {
        yeni_limit_kurus: onayTalebi.yeniLimitKurus,
      });
      setTalepSonucu(yanit);
      setOnayTalebi(null);
      if (yanit.karar === 'ONAY') {
        setGirdi('');
      }
      setYenileSayaci((n) => n + 1);
      await yenile();
    } catch (e) {
      setOnayHata(e.message);
    } finally {
      setGonderiliyor(false);
    }
  };

  const formGonder = (e) => {
    e.preventDefault();
    if (!dogrulama.gecerli || !yeniLimitKurus) {
      setTalepHata(dogrulama.hata ?? 'Geçerli bir yeni limit girin.');
      return;
    }
    onayPenceresiniAc(yeniLimitKurus, false);
  };

  const sonucKutusuRengi = (karar) =>
    ({
      ONAY: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100',
      KARSI_TEKLIF: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
      RET: 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100',
    })[karar] ?? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50';

  const gelirCarpanlari = secenekler?.gelir_carpanlari ?? { 'Çok iyi': 4, İyi: 3, 'Az riskli': 2 };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          to={`/kartlar/${kart.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
        >
          <span aria-hidden="true">←</span>
          <span>Karta dön</span>
        </Link>
        <BolumBasligi
          baslik="Limit işlemleri"
          aciklama={`${etiket(KART_TURLERI, kart.tur)} · ${kartSonDortHane(kart.numara)}`}
          okunmamis={ben.okunmamis_bildirim}
          // Yenile düğmesi bu ekranın kendi verisini de yeniden çeker.
          yenile={async () => {
            setYenileSayaci((n) => n + 1);
            await yenile();
          }}
        />
      </div>

      {!krediKartiMi ? (
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Kart limiti artırma ve azaltma işlemleri yalnızca kredi kartları için yapılabilir.
          </p>
        </Kutu>
      ) : !limitDurum.yuklendi ? (
        <Kutu>
          <Yukleniyor metin="Limit bilgileri yükleniyor…" />
        </Kutu>
      ) : limitDurum.hata ? (
        <HataKutusu mesaj={limitDurum.hata} tekrarDene={() => setYenileSayaci((n) => n + 1)} />
      ) : !limitVerisi ? (
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">Kredi kartı limit bilgisi bulunamadı.</p>
        </Kutu>
      ) : (
        <div className="space-y-6">
          {/* Mevcut limit, güncel borç ve kullanılabilir limit özeti. */}
          <Kutu baslik="Limit özeti">
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Mevcut limit</dt>
                <dd className="mt-1 font-baslik text-lg font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(mevcutLimitKurus))}
                </dd>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Güncel borç</dt>
                <dd className="mt-1 font-baslik text-lg font-semibold tabular-nums">
                  {gizliBicimle(gizli, kurusuBicimle(borcKurus))}
                </dd>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Kullanılabilir limit</dt>
                <dd className="mt-1 font-baslik text-lg font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                  {gizliBicimle(gizli, kurusuBicimle(kullanilabilirKurus))}
                </dd>
              </div>
            </dl>

            {/* Artış uygunluğu bilgilendirme kutusu. */}
            <div
              className={`mt-4 rounded-2xl border p-4 text-sm ${
                limitVerisi.artis_uygun
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100'
                  : 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100'
              }`}
            >
              {limitVerisi.artis_uygun ? (
                <p className="font-semibold">
                  Limitinizi en fazla{' '}
                  <span className="tabular-nums">
                    {gizliBicimle(gizli, kurusuBicimle(limitVerisi.en_yuksek_limit_kurus))}
                  </span>
                  &apos;e yükseltebilirsiniz.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <p className="font-semibold">Şu an limit artışı için uygun görünmüyorsunuz.</p>
                  {limitVerisi.nedenler?.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-xs">
                      {limitVerisi.nedenler.map((n, i) => (
                        <li key={i}>{tutarlariGizle(gizli, n)}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs opacity-90">
                    Limit azaltma taleplerini güncel borcunuzun altına inmemek koşuluyla her zaman gönderebilirsiniz.
                  </p>
                </div>
              )}
            </div>
          </Kutu>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            {/* Yeni limit girişi, hızlı seçim düğmeleri ve gecikmeli ön değerlendirme formu. */}
            <Kutu baslik="Limit değişikliği talebi">
              <form onSubmit={formGonder} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="yeni-limit-girdi" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Yeni limit (TL)
                  </label>
                  <input
                    id="yeni-limit-girdi"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Örn. 25.000"
                    value={girdi}
                    onChange={(e) => {
                      setGirdi(e.target.value);
                      if (talepHata) setTalepHata(null);
                      // Yeni tutar yazılınca önceki talebin sonucu ve karşı teklif düğmesi kalkar.
                      setTalepSonucu(null);
                    }}
                    aria-invalid={Boolean(dogrulama.hata)}
                    aria-describedby={dogrulama.hata ? 'yeni-limit-sinir yeni-limit-hata' : 'yeni-limit-sinir'}
                    className={girdiSinifi}
                  />
                  <p id="yeni-limit-sinir" className="text-xs text-slate-600 dark:text-slate-400">
                    En az {kurusuBicimle(secenekler?.en_az_kurus ?? 100_000)} · En çok{' '}
                    {kurusuBicimle(secenekler?.en_cok_kurus ?? 25_000_000)} ·{' '}
                    {kurusuBicimle(secenekler?.adim_kurus ?? 10_000)} katları
                  </p>
                </div>

                {/* Hızlı limit seçim düğmeleri. */}
                <div className="flex flex-wrap gap-2">
                  {hizliSecenekler.map((s) => (
                    <button
                      key={s.kod}
                      type="button"
                      disabled={s.pasif || gonderiliyor}
                      onClick={() => {
                        setGirdi(String(Math.round(s.yeniLimitKurus / 100)));
                        setTalepHata(null);
                        setTalepSonucu(null);
                      }}
                      className={ikincilDugme}
                    >
                      {s.etiket}
                    </button>
                  ))}
                </div>

                {dogrulama.hata && (
                  <p
                    id="yeni-limit-hata"
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
                  >
                    {/* Hata metnindeki borç tutarı gizlilik modunda maskelenir. */}
                    {tutarlariGizle(gizli, dogrulama.hata)}
                  </p>
                )}

                {/* Ön değerlendirme sonuç alanı ekran okuyuculara duyurulur. */}
                <div aria-live="polite" className="space-y-3">
                  {onYukleniyor && dogrulama.gecerli && (
                    <p className="animate-pulse text-sm text-slate-500 dark:text-slate-400">Ön değerlendirme hesaplanıyor…</p>
                  )}
                  {onHata && dogrulama.gecerli && <HataKutusu mesaj={tutarlariGizle(gizli, onHata)} />}
                  {guncelOnSonuc && (
                    <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">Ön değerlendirme sonucu</h3>
                        <LimitKararRozeti karar={guncelOnSonuc.karar} tur={guncelOnSonuc.tur} onDegerlendirmeMi />
                      </div>
                      {guncelOnSonuc.nedenler?.length > 0 && (
                        <ul className="list-disc space-y-1 pl-5 text-xs text-slate-700 dark:text-slate-300">
                          {guncelOnSonuc.nedenler.map((n, i) => (
                            <li key={i}>{tutarlariGizle(gizli, n)}</li>
                          ))}
                        </ul>
                      )}
                      {guncelOnSonuc.karar === 'KARSI_TEKLIF' && guncelOnSonuc.teklif_limit_kurus > 0 && (
                        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
                          <p>
                            Önerilen limit:{' '}
                            <span className="font-semibold tabular-nums">
                              {gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.teklif_limit_kurus))}
                            </span>
                          </p>
                          <button
                            type="button"
                            disabled={gonderiliyor}
                            onClick={() => onayPenceresiniAc(guncelOnSonuc.teklif_limit_kurus, true)}
                            className={birincilDugme}
                          >
                            Teklifi kabul et ({gizliBicimle(gizli, kurusuBicimle(guncelOnSonuc.teklif_limit_kurus))})
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {talepHata && <HataKutusu mesaj={tutarlariGizle(gizli, talepHata)} />}

                {/* Gönderilen limit talebinin sonucu ve karşı teklif kabul düğmesi. */}
                {talepSonucu && (
                  <div role="status" className={`space-y-2 rounded-2xl border p-4 text-sm ${sonucKutusuRengi(talepSonucu.karar)}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        {talepSonucu.karar === 'ONAY'
                          ? `Limit talebiniz onaylandı. Yeni limitiniz ${gizliBicimle(gizli, kurusuBicimle(talepSonucu.yeni_limit_kurus))}.`
                          : talepSonucu.karar === 'KARSI_TEKLIF'
                            ? 'Talebiniz için karşı teklif oluşturuldu.'
                            : 'Limit talebiniz şu an uygun görülmedi.'}
                      </p>
                      <LimitKararRozeti karar={talepSonucu.karar} tur={talepSonucu.tur} />
                    </div>
                    {talepSonucu.nedenler?.length > 0 && (
                      <ul className="list-disc space-y-1 pl-5 text-xs">
                        {talepSonucu.nedenler.map((n, i) => (
                          <li key={i}>{tutarlariGizle(gizli, n)}</li>
                        ))}
                      </ul>
                    )}
                    {talepSonucu.karar === 'KARSI_TEKLIF' && talepSonucu.teklif_limit_kurus > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={gonderiliyor}
                          onClick={() => onayPenceresiniAc(talepSonucu.teklif_limit_kurus, true)}
                          className={birincilDugme}
                        >
                          Teklifi kabul et ({gizliBicimle(gizli, kurusuBicimle(talepSonucu.teklif_limit_kurus))})
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button type="submit" disabled={gonderiliyor || !dogrulama.gecerli} className={birincilDugme}>
                  {gonderiliyor ? 'Gönderiliyor…' : 'Talep gönder'}
                </button>
              </form>
            </Kutu>

            {/* Son limit talepleri geçmişi ve değerlendirme kuralları kutuları. */}
            <div className="min-w-0 space-y-6">
              <Kutu baslik="Talep geçmişi">
                {!limitVerisi.talepler?.length ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Henüz limit talebiniz bulunmuyor.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
                    {limitVerisi.talepler.map((t) => (
                      <li key={t.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold tabular-nums">
                            {gizliBicimle(gizli, kurusuBicimle(t.eski_limit_kurus))} →{' '}
                            {gizliBicimle(gizli, kurusuBicimle(t.istenen_limit_kurus))}
                          </span>
                          <LimitKararRozeti karar={t.karar} />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {zamanBicimle(t.zaman)}
                          {t.karar === 'KARSI_TEKLIF' && t.teklif_limit_kurus > 0
                            ? ` · Teklif: ${gizliBicimle(gizli, kurusuBicimle(t.teklif_limit_kurus))}`
                            : ''}
                          {t.karar === 'ONAY' && t.yeni_limit_kurus > 0
                            ? ` · Yeni limit: ${gizliBicimle(gizli, kurusuBicimle(t.yeni_limit_kurus))}`
                            : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Kutu>

              <Kutu baslik="Limit kuralları">
                <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>Limit azaltma her zaman yapılabilir; ancak yeni limit güncel borcun altına inemez.</li>
                  <li>
                    Limit artışı için kredi notunun en az 1100 (Az riskli) olması, son 3 ayda düzenli gelir bulunması, son ödeme tarihi
                    geçmiş borç olmaması ve son {secenekler?.artis_bekleme_gun ?? 30} günde limit artışı yapılmamış olması gerekir.
                  </li>
                  <li>
                    En yüksek limit aylık gelirin kredi notuna bağlı katıdır (Çok iyi {gelirCarpanlari['Çok iyi'] ?? 4}x, İyi{' '}
                    {gelirCarpanlari.İyi ?? 3}x, Az riskli {gelirCarpanlari['Az riskli'] ?? 2}x) ve en fazla{' '}
                    {kurusuBicimle(secenekler?.en_cok_kurus ?? 25_000_000)} olabilir.
                  </li>
                  <li>Kart limiti değiştiğinde kredi ve sanal kartların günlük harcama limiti yeni limiti aşmayacak şekilde güncellenir.</li>
                </ul>
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Kurallar kurgusaldır.</p>
              </Kutu>
            </div>
          </div>
        </div>
      )}

      {/* Limit talebi ve karşı teklif kabulü onay penceresi. */}
      <OnayPenceresi
        acik={onayTalebi !== null}
        baslik={onayTalebi?.teklifKabulu ? 'Karşı teklifi onayla' : 'Limit talebini onayla'}
        aciklama={
          onayTalebi
            ? onayTalebi.tur === 'AZALTMA'
              ? 'Kredi kartı limitiniz aşağıdaki tutara düşürülecek.'
              : 'Kredi kartı limit değişikliği talebiniz değerlendirilmek üzere gönderilecek.'
            : ''
        }
        ayrintilar={
          onayTalebi
            ? [
                { etiket: 'İşlem türü', deger: onayTalebi.tur === 'ARTIS' ? 'Limit artışı' : 'Limit azaltma' },
                { etiket: 'Eski limit', deger: gizliBicimle(gizli, kurusuBicimle(onayTalebi.eskiLimitKurus)) },
                { etiket: 'Yeni limit', deger: gizliBicimle(gizli, kurusuBicimle(onayTalebi.yeniLimitKurus)) },
              ]
            : null
        }
        onaylaMetni="Onayla"
        bekliyor={gonderiliyor}
        hata={onayHata ? tutarlariGizle(gizli, onayHata) : null}
        onayla={talebiGonderOnayla}
        kapat={() => {
          if (!gonderiliyor) {
            setOnayTalebi(null);
            setOnayHata(null);
          }
        }}
      />
    </div>
  );
}
