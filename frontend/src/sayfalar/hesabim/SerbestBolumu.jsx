// Serbest Çalışan bölümü: Gelir Havuzu, Vergi ve Prim Kumbarası, aylık sabit maaş ve tampon takibi.
import { useCallback, useEffect, useId, useState } from 'react';
import { useOutletContext } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiAl, apiGonder } from '../../api.js';
import { kullanilabilir, tarihBicimle, zamanBicimle } from '../../bicim.js';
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
import { gizliBicimle, useGizli } from '../../gizli.js';
import { useGrafikRenkleri } from '../../grafikRenkleri.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import {
  AKTARIM_YONLERI,
  faturaDurumu,
  grafikVerisi,
  MAAS_DURUM_RENKLERI,
  maasDurumEtiketi,
  onbindeYuzde,
  TAMPON_RENKLERI,
  tamponDoluluk,
  tamponDurumu,
  tamponHaftaMetni,
  yuzdeOnbindeCevir,
} from '../../serbest.js';
import BolumBasligi from './BolumBasligi.jsx';
// gelir bağımlılığı kartı ve tampon fazlasını yatırıma aktarma ayarı.
import SerbestBagimlilik from './SerbestBagimlilik.jsx';
import SerbestYatirimAyari from './SerbestYatirimAyari.jsx';
import SerbestIzinFonu from './SerbestIzinFonu.jsx';

const MAAS_GUNLERI = Array.from({ length: 28 }, (_, i) => i + 1);

// Kuruş tutarını form girdisine uygun TL metnine çevirir.
const kurusuGirdiyeCevir = (kurus) => {
  if (kurus == null) return '';
  const tam = Math.floor(kurus / 100);
  const kalan = kurus % 100;
  return kalan === 0 ? String(tam) : `${tam},${String(kalan).padStart(2, '0')}`;
};

// Onbinde oranı girdi metnine çevirir (ör. 1500 -> "15", 1250 -> "12,5").
const onbindeGirdiyeCevir = (onbinde) => {
  if (onbinde == null) return '';
  const yuzde = onbinde / 100;
  return Number.isInteger(yuzde) ? String(yuzde) : String(yuzde).replace('.', ',');
};

// Beklenen aylık gelir ve vergi oranına göre 100 TL'ye yuvarlanmış aylık maaş önerisi hesaplar.
const onerilenMaasTahmini = (beklenenKurus, oranOnbinde) => {
  if (!beklenenKurus || oranOnbinde === null) return null;
  const tahmin = Math.floor((((beklenenKurus * (10000 - oranOnbinde)) / 10000) * 0.7) / 10000) * 10000;
  return tahmin > 0 ? tahmin : null;
};

// Grafik Y eksenindeki TL değerlerini kısa biçimde gösterir.
const kisaTl = (tl) => {
  if (tl >= 1e6) return `${(tl / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} mn`;
  if (tl >= 1e3) return `${Math.round(tl / 1e3).toLocaleString('tr-TR')} bin`;
  return tl.toLocaleString('tr-TR');
};

// Aylık gelir ve maaş grafiğinin fare üzeri bilgi kutusu.
function GrafikIpucu({ active, payload, label, seriler }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1 text-slate-500 dark:text-slate-400">{label}</p>
      {seriler.map((s) => {
        const deger = payload.find((p) => p.dataKey === s.anahtar)?.value ?? 0;
        return (
          <p key={s.anahtar} className="flex items-center gap-2">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: s.renk }} />
            <span className="font-semibold tabular-nums">{kurusuBicimle(Math.round(deger * 100))}</span>
            <span className="text-slate-500 dark:text-slate-400">{s.ad}</span>
          </p>
        );
      })}
    </div>
  );
}

// Programa katılım ve mevcut ayarları güncelleme için ortak form bileşeni.
function AyarFormu({ veri, guncelleme = false, onBasarili }) {
  const gizli = useGizli();
  const idOnEk = useId();
  const mevcutAyar = veri.ayar ?? null;
  const ilkTur = veri.turler.find((t) => t.kod === mevcutAyar?.tur) ?? veri.turler[0] ?? null;

  const [tur, setTur] = useState(ilkTur?.kod ?? '');
  const [vergiMetin, setVergiMetin] = useState(
    onbindeGirdiyeCevir(mevcutAyar?.vergi_orani_onbinde ?? ilkTur?.vergi_orani_onbinde ?? 1500),
  );
  const [beklenenMetin, setBeklenenMetin] = useState(
    mevcutAyar?.beklenen_gelir_kurus ? kurusuGirdiyeCevir(mevcutAyar.beklenen_gelir_kurus) : '',
  );
  const [maasGunu, setMaasGunu] = useState(mevcutAyar?.maas_gunu ?? 1);
  const [maasMetin, setMaasMetin] = useState(
    mevcutAyar?.maas_kurus ? kurusuGirdiyeCevir(mevcutAyar.maas_kurus) : '',
  );
  const [tahminKullan, setTahminKullan] = useState(false);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);

  const seciliTur = veri.turler.find((t) => t.kod === tur) ?? null;
  const [minVergi, maxVergi] = veri.vergi_orani_araligi;
  const [minMaas, maxMaas] = veri.maas_araligi_kurus;

  // Beklenen gelir veya vergi oranı değiştirildiyse istemcide aynı formülle önerilen maaşı hesaplar.
  const beklenenKurus = tutariKurusaCevir(beklenenMetin);
  const oranOnbinde = yuzdeOnbindeCevir(vergiMetin);
  // En az 3 aylık geçmişe dayanan öneri varsa form alanları değişse de o gösterilir; beyana dayalı
  // tahmin yalnızca geçmiş yokken kullanılır.
  const gecmiseDayali = (veri.onerilen_maas?.ay_sayisi ?? 0) >= 3;
  const istemciTahmini = tahminKullan && !gecmiseDayali ? onerilenMaasTahmini(beklenenKurus, oranOnbinde) : null;
  const oneriKurus = istemciTahmini ?? veri.onerilen_maas?.tutar_kurus ?? null;
  const oneriDayanak = istemciTahmini
    ? 'Beklenen aylık gelirin vergi sonrası %70’i (100 TL’ye yuvarlandı).'
    : veri.onerilen_maas?.dayanak ?? '';

  const turSec = (secilen) => {
    setTur(secilen.kod);
    setVergiMetin(onbindeGirdiyeCevir(secilen.vergi_orani_onbinde));
    setTahminKullan(true);
    if (hata) setHata(null);
  };

  const gonder = async (e) => {
    e.preventDefault();
    setHata(null);

    if (!tur) {
      setHata('Lütfen çalışma türünüzü seçin.');
      return;
    }
    const vergiOnbinde = yuzdeOnbindeCevir(vergiMetin);
    if (vergiOnbinde === null || vergiOnbinde < minVergi || vergiOnbinde > maxVergi) {
      setHata(`Vergi ve prim payı ${onbindeYuzde(minVergi)} ile ${onbindeYuzde(maxVergi)} arasında olmalıdır.`);
      return;
    }
    const beklenen = tutariKurusaCevir(beklenenMetin);
    if (beklenen === null) {
      setHata('Geçerli bir beklenen ortalama aylık gelir girin (ör. 60000).');
      return;
    }
    const maas = tutariKurusaCevir(maasMetin);
    if (maas === null || maas < minMaas || maas > maxMaas) {
      setHata(`Aylık maaş ${kurusuBicimle(minMaas)} ile ${kurusuBicimle(maxMaas)} arasında olmalıdır.`);
      return;
    }

    setBekliyor(true);
    try {
      await apiGonder('/api/ben/serbest/ayar', {
        tur,
        vergi_orani_onbinde: vergiOnbinde,
        maas_kurus: maas,
        maas_gunu: Number(maasGunu),
        beklenen_gelir_kurus: beklenen,
      });
      await onBasarili();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <form onSubmit={gonder} className="space-y-5">
      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-slate-700 dark:text-slate-200">Çalışma türü</legend>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {veri.turler.map((t) => {
            const secili = t.kod === tur;
            const radyoId = `${idOnEk}-tur-${t.kod}`;
            return (
              <label
                key={t.kod}
                htmlFor={radyoId}
                className={`flex cursor-pointer flex-col justify-between gap-2 rounded-2xl border p-3.5 transition-colors ${
                  secili
                    ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    id={radyoId}
                    type="radio"
                    name={`${idOnEk}-tur`}
                    value={t.kod}
                    aria-label={t.ad}
                    checked={secili}
                    onChange={() => turSec(t)}
                    className="mt-1 accent-teal-700 dark:accent-teal-500"
                  />
                  <div className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{t.ad}</span>
                    <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">
                      Varsayılan pay: {onbindeYuzde(t.vergi_orani_onbinde)}
                    </span>
                  </div>
                </div>
              </label>
            );
          })}
        </div>
        {seciliTur?.aciklama && (
          <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            {seciliTur.aciklama}
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-vergi`} className="block text-sm text-slate-700 dark:text-slate-300">
            Vergi ve prim payı (%)
          </label>
          <input
            id={`${idOnEk}-vergi`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 15"
            value={vergiMetin}
            onChange={(e) => {
              setVergiMetin(e.target.value);
              setTahminKullan(true);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {onbindeYuzde(minVergi)} – {onbindeYuzde(maxVergi)} aralığında belirlenebilir.
          </p>
        </div>

        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-beklenen`} className="block text-sm text-slate-700 dark:text-slate-300">
            Beklenen ortalama aylık gelir (TL)
          </label>
          <input
            id={`${idOnEk}-beklenen`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 60000"
            value={beklenenMetin}
            onChange={(e) => {
              setBeklenenMetin(e.target.value);
              setTahminKullan(true);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-gun`} className="block text-sm text-slate-700 dark:text-slate-300">
            Maaş günü
          </label>
          <select
            id={`${idOnEk}-gun`}
            value={maasGunu}
            onChange={(e) => {
              setMaasGunu(Number(e.target.value));
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          >
            {MAAS_GUNLERI.map((gun) => (
              <option key={gun} value={gun}>
                Her ayın {gun}. günü
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-maas`} className="block text-sm text-slate-700 dark:text-slate-300">
            Aylık maaş (TL)
          </label>
          <input
            id={`${idOnEk}-maas`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 30000"
            value={maasMetin}
            onChange={(e) => {
              setMaasMetin(e.target.value);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {kurusuBicimle(minMaas)} – {kurusuBicimle(maxMaas)} aralığında.
          </p>
        </div>
      </div>

      {oneriKurus !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm dark:border-teal-900 dark:bg-teal-950/50">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-teal-950 dark:text-teal-100">
              Önerilen maaş:{' '}
              <span className="tabular-nums">{gizliBicimle(gizli, kurusuBicimle(oneriKurus))}</span>
            </p>
            {oneriDayanak && <p className="text-xs text-teal-900/80 dark:text-teal-200/80">{oneriDayanak}</p>}
          </div>
          <button
            type="button"
            disabled={bekliyor}
            onClick={() => {
              setMaasMetin(kurusuGirdiyeCevir(oneriKurus));
              if (hata) setHata(null);
            }}
            className="min-h-10 shrink-0 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-teal-800 shadow-xs transition-colors hover:bg-teal-100 disabled:opacity-50 dark:bg-teal-900/70 dark:text-teal-100 dark:hover:bg-teal-900"
          >
            Öneriyi kullan
          </button>
        </div>
      )}

      {guncelleme && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Yeni ayarlar yarından itibaren geçerli olur.
        </p>
      )}

      {hata && <HataKutusu mesaj={hata} />}

      <button type="submit" disabled={bekliyor} className={`${birincilDugme} w-full sm:w-auto`}>
        {bekliyor ? 'Kaydediliyor…' : guncelleme ? 'Ayarları kaydet' : 'Programa katıl'}
      </button>
    </form>
  );
}

// Program henüz aktif değilken gösterilen tanıtım ve katılım ekranı.
function KatilimEkrani({ veri, onKatildi }) {
  const dusukOranYuzde = Math.round((10000 - veri.dusuk_maas_onbinde) / 100);
  const ayarAnahtari = veri.ayar
    ? `${veri.ayar.tur}-${veri.ayar.vergi_orani_onbinde}-${veri.ayar.maas_kurus}-${veri.ayar.maas_gunu}-${veri.ayar.beklenen_gelir_kurus}`
    : 'yeni';

  return (
    <div className="space-y-6">
      <Kutu baslik="Program nasıl çalışır?">
        {veri.katildi && !veri.aktif && (
          <p className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/50 dark:text-amber-200">
            Programdan daha önce ayrıldınız. Eski ayarlarınız aşağıda hazır; dilediğiniz gibi düzenleyip yeniden katılabilirsiniz.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Gelir Havuzu</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Düzensiz iş gelirleriniz ayrı bir havuz hesabında toplanır, harcamalarınızla karışmaz.
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Düzenli maaş</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Ayın seçtiğiniz gününde Gelir Havuzu’ndan vadesiz hesabınıza sabit maaş aktarılır.
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Vergi ve Prim Kumbarası</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Her gelirden belirlediğiniz vergi ve prim payı otomatik olarak ayrı kumbaraya ayrılır.
            </p>
          </div>
        </div>
        <p className="mt-4 rounded-2xl border border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
          <strong className="font-semibold text-slate-800 dark:text-slate-100">Tampon kuralı:</strong> Havuzda kalan
          para tamponunuzdur; hedef en az {veri.tampon_hedef_hafta} haftalık maaştır. Tampon, maaş ödendikten sonra{' '}
          {veri.tampon_alt_hafta} haftanın altına inecekse o ay maaş %{dusukOranYuzde} düşük ödenir; havuz boşsa
          ödeme yapılmaz.
        </p>
      </Kutu>

      <Kutu baslik={veri.katildi ? 'Programa yeniden katıl' : 'Programa katıl'}>
        <AyarFormu key={ayarAnahtari} veri={veri} onBasarili={onKatildi} />
      </Kutu>
    </div>
  );
}

// Önerilen maaşın ana ekrandaki kartı. Öneri mevcut maaştan farklıysa fark gösterilir ve maaş onayla tek
// tıkla öneriye çekilir; yeni maaş ertesi günden geçerlidir.
function OneriKarti({ veri, onGuncellendi }) {
  const gizli = useGizli();
  const [onayAcik, setOnayAcik] = useState(false);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const oneri = veri.onerilen_maas;
  const maas = veri.ayar.maas_kurus;
  if (!oneri) return null;
  const [enAz, enCok] = veri.maas_araligi_kurus;
  const uygulanabilir = oneri.tutar_kurus >= enAz && oneri.tutar_kurus <= enCok;
  const farkYuzde = maas > 0 ? Math.round(((oneri.tutar_kurus - maas) / maas) * 100) : 0;
  const gecmiseDayali = oneri.ay_sayisi >= 3;
  const bicimle = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus));

  let durumMetni;
  if (!uygulanabilir) durumMetni = 'Gelir geçmişiniz henüz bir maaş önermek için yeterli değil.';
  else if (Math.abs(farkYuzde) < 1) durumMetni = 'Maaşınız öneriyle uyumlu.';
  else if (farkYuzde < 0)
    durumMetni = `Öneri, şu anki maaşınızdan %${-farkYuzde} düşük; bu maaşla kötü aylarda tampon erir ve maaş düşük ödenebilir.`;
  else durumMetni = `Gelirleriniz şu anki maaşınızdan %${farkYuzde} daha yüksek bir maaşı karşılıyor.`;

  const uygula = async () => {
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder('/api/ben/serbest/ayar', { ...veri.ayar, maas_kurus: oneri.tutar_kurus });
      setOnayAcik(false);
      await onGuncellendi();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <Kutu
      baslik="Önerilen maaş"
      sag={<span className="text-sm font-semibold tabular-nums">{uygulanabilir ? bicimle(oneri.tutar_kurus) : '—'}</span>}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{oneri.dayanak}.</p>
      <p
        className={`mt-2 text-sm ${
          uygulanabilir && farkYuzde <= -1 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'
        }`}
      >
        {durumMetni}
      </p>
      {!gecmiseDayali && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Üç tam aylık geçmiş oluşunca öneri gerçek gelirlerinize göre hesaplanır ve belirgin değişirse size bildirilir.
        </p>
      )}
      {uygulanabilir && Math.abs(farkYuzde) >= 1 && (
        <button type="button" className={`${ikincilDugme} mt-3`} onClick={() => setOnayAcik(true)}>
          Maaşı {bicimle(oneri.tutar_kurus)} yap
        </button>
      )}
      <OnayPenceresi
        acik={onayAcik}
        baslik="Maaşı öneriye göre güncelle"
        aciklama="Yeni maaş yarından itibaren geçerli olur; diğer ayarlarınız değişmez."
        ayrintilar={[
          { etiket: 'Şu anki maaş', deger: bicimle(maas) },
          { etiket: 'Yeni maaş', deger: bicimle(oneri.tutar_kurus) },
        ]}
        onaylaMetni="Maaşı güncelle"
        bekliyor={bekliyor}
        hata={hata}
        onayla={uygula}
        kapat={() => {
          if (!bekliyor) setOnayAcik(false);
        }}
      />
    </Kutu>
  );
}

// Gelir Havuzu tampon göstergesi ve hedef durumu kartı.
function TamponKarti({ veri: ham }) {
  // Tampon hedefi gelir bağımlılığına göre 6, 8 veya 10 haftadır.
  const veri = { ...ham, tampon_hedef_hafta: ham.bagimlilik?.tampon_hedef_hafta ?? ham.tampon_hedef_hafta };
  const durum = tamponDurumu(veri.tampon_hafta_onda, veri.tampon_hedef_hafta, veri.tampon_alt_hafta);
  const renk = TAMPON_RENKLERI[durum];
  const doluluk = tamponDoluluk(veri.tampon_hafta_onda, veri.tampon_hedef_hafta);
  const dusukOranYuzde = Math.round((10000 - veri.dusuk_maas_onbinde) / 100);

  const aciklama = {
    iyi: 'Tamponunuz hedefin üzerinde; maaşınız düzenli ve tam ödenir.',
    orta: `Tamponunuz hedefin altında; gelirlerinizle ${veri.tampon_hedef_hafta} haftalık hedefe yaklaşabilirsiniz.`,
    riskli: `Bir sonraki maaş %${dusukOranYuzde} düşük ödenebilir.`,
  }[durum];

  return (
    <Kutu
      baslik="Gelir tamponu"
      sag={
        <span className={`text-sm font-semibold tabular-nums ${renk.metin}`}>
          {tamponHaftaMetni(veri.tampon_hafta_onda)}
        </span>
      }
    >
      <div className="space-y-3">
        <div className="relative pt-1">
          <div
            role="progressbar"
            aria-valuenow={doluluk}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Gelir tamponu doluluk oranı"
            className="h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          >
            <div className={`h-full rounded-full transition-all ${renk.cubuk}`} style={{ width: `${doluluk}%` }} />
          </div>
          {/* Hedef çizgisi: doluluk hesabında hedefin 1,5 katı %100 olduğundan hedef %66,67 noktasındadır. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 h-5 w-0.5 bg-slate-700/70 dark:bg-slate-300/70"
            style={{ left: '66.67%' }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span>Alt sınır: {veri.tampon_alt_hafta} hafta</span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            Hedef {veri.tampon_hedef_hafta} hafta
          </span>
        </div>
        <p className={`text-sm ${durum === 'riskli' ? renk.metin : 'text-slate-600 dark:text-slate-300'}`}>
          {aciklama}
        </p>
      </div>
    </Kutu>
  );
}

// Gelir Havuzu'nun kredi notuna etkisi. Havuza gelen net gelir kredi değerlendirmesinde gelir sayılır;
// tampon zayıfsa ya da vergi kumbarası boşaltıldıysa düzenli gelir puanı düşer.
function KrediEtkisiKarti({ kredi }) {
  const gizli = useGizli();
  const notu = kredi?.kredi_notu;
  if (!notu?.nakit_akisi) return null;
  const gelir = notu.bilesenler.find((b) => b.kod === 'GELIR');
  const nakit = notu.nakit_akisi;
  return (
    <Kutu
      baslik="Kredi notunuza etkisi"
      sag={
        <span className="text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          Not {notu.skor} / {notu.en_cok}
        </span>
      }
    >
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-600 dark:text-slate-400">Kredide sayılan aylık gelir</dt>
          <dd className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(notu.aylik_gelir_kurus))}</dd>
        </div>
        {gelir && (
          <div>
            <dt className="text-slate-600 dark:text-slate-400">Düzenli gelir puanı</dt>
            <dd className="font-semibold tabular-nums">
              {gelir.puan} / {gelir.en_cok}
              {/* Düşüş yalnız gelir varken nota uygulanır; gelir yokken gösterilmez. */}
              {nakit.puan_dusumu > 0 && notu.aylik_gelir_kurus > 0 && (
                <span className="ml-2 text-xs font-semibold text-rose-700 dark:text-rose-400">−{nakit.puan_dusumu}</span>
              )}
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
        Gelir Havuzu’na gelen gelir, vergi payı düşülerek kredi başvurularında gelir sayılır.
      </p>
      {nakit.notlar.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-700 dark:text-rose-400">
          {nakit.notlar.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">
          Tamponunuz hedefte ve vergi payınız yerinde; havuzunuz notunuzu düşürmüyor.
        </p>
      )}
    </Kutu>
  );
}

// Faturalar ve fatura avansı. Kesilen fatura kaydedilir; vadesine en az birkaç gün olan faturaya karşılık
// avans alınır. Avans Gelir Havuzu'na yatar, fatura ödenince havuzdan geri alınır.
function FaturaKarti({ veri, onIslem }) {
  const gizli = useGizli();
  const idOnEk = useId();
  const sinir = veri.fatura;
  const [karsiTaraf, setKarsiTaraf] = useState('');
  const [tutarMetin, setTutarMetin] = useState('');
  const [vadeGun, setVadeGun] = useState(30);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [avansFatura, setAvansFatura] = useState(null);
  const [avansHata, setAvansHata] = useState(null);
  const [mesaj, setMesaj] = useState(null);
  const bicimle = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus));

  const faturaEkle = async (e) => {
    e.preventDefault();
    setHata(null);
    setMesaj(null);
    const tutar = tutariKurusaCevir(tutarMetin);
    if (!karsiTaraf.trim()) return setHata('Faturayı kestiğiniz kişi veya kurumu yazın.');
    if (tutar === null || tutar < sinir.tutar_araligi_kurus[0] || tutar > sinir.tutar_araligi_kurus[1]) {
      return setHata(
        `Fatura tutarı ${kurusuBicimle(sinir.tutar_araligi_kurus[0])} ile ${kurusuBicimle(sinir.tutar_araligi_kurus[1])} arasında olmalı.`,
      );
    }
    setBekliyor(true);
    try {
      await apiGonder('/api/ben/serbest/faturalar', { karsi_taraf: karsiTaraf.trim(), tutar_kurus: tutar, vade_gun: Number(vadeGun) });
      setKarsiTaraf('');
      setTutarMetin('');
      setMesaj('Fatura kaydedildi.');
      await onIslem();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  const iptalEt = async (fatura) => {
    setHata(null);
    setMesaj(null);
    try {
      await apiGonder(`/api/ben/serbest/faturalar/${fatura.id}/iptal`);
      await onIslem();
    } catch (err) {
      setHata(err.message);
    }
  };

  const avansAl = async () => {
    setBekliyor(true);
    setAvansHata(null);
    try {
      const sonuc = await apiGonder(`/api/ben/serbest/faturalar/${avansFatura.id}/avans`);
      setAvansFatura(null);
      setMesaj(`${kurusuBicimle(sonuc.net_kurus)} avans Gelir Havuzu’na yattı.`);
      await onIslem();
    } catch (err) {
      setAvansHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  const onizleme = avansFatura?.avans_onizleme;
  return (
    <Kutu baslik="Faturalar ve avans">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Kestiğiniz faturanın ödenmesini beklemeden tutarının bir kısmını avans olarak Gelir Havuzu’na alabilirsiniz. Komisyon
        30 gün için {onbindeYuzde(sinir.aylik_komisyon_onbinde)} olup avanstan düşülür; fatura ödendiğinde avans havuzdan
        geri alınır.
      </p>

      <form onSubmit={faturaEkle} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]" noValidate>
        <div>
          <label htmlFor={`${idOnEk}-taraf`} className="mb-1 block text-sm font-medium">Fatura kesilen</label>
          <input id={`${idOnEk}-taraf`} className={girdiSinifi} maxLength={60} value={karsiTaraf}
            placeholder="Örn. Ajans" onChange={(e) => setKarsiTaraf(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${idOnEk}-tutar`} className="mb-1 block text-sm font-medium">Tutar (TL)</label>
          <input id={`${idOnEk}-tutar`} className={girdiSinifi} inputMode="decimal" value={tutarMetin}
            placeholder="Örn. 50000" onChange={(e) => setTutarMetin(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${idOnEk}-vade`} className="mb-1 block text-sm font-medium">Vade</label>
          <select id={`${idOnEk}-vade`} className={girdiSinifi} value={vadeGun} onChange={(e) => setVadeGun(e.target.value)}>
            {[7, 15, 30, 45, 60, 90].map((g) => (
              <option key={g} value={g}>{g} gün</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <button type="submit" className={birincilDugme} disabled={bekliyor}>Faturayı kaydet</button>
        </div>
      </form>

      <div aria-live="polite" className="mt-3 space-y-2">
        {hata && <HataKutusu mesaj={hata} />}
        {mesaj && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{mesaj}</p>}
      </div>

      {veri.faturalar.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Henüz fatura kaydetmediniz.</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
          {veri.faturalar.map((f) => {
            const durum = faturaDurumu(f);
            const acik = f.durum === 'BEKLIYOR';
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{f.karsi_taraf}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Vade {tarihBicimle(f.vade)}
                    {f.avans_kurus > 0 && ` · Avans ${bicimle(f.avans_kurus)} (komisyon ${bicimle(f.komisyon_kurus)})`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums">{bicimle(f.tutar_kurus)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${durum.renk}`}>{durum.etiket}</span>
                  {acik && f.avans_onizleme && (
                    <>
                      <button
                        type="button"
                        className={ikincilDugme}
                        disabled={!f.avans_onizleme.uygun || bekliyor}
                        title={f.avans_onizleme.uygun ? undefined : f.avans_onizleme.nedenler.join(' ')}
                        onClick={() => {
                          setAvansHata(null);
                          setAvansFatura(f);
                        }}
                      >
                        Avans al
                      </button>
                      <button type="button" className={ikincilDugme} disabled={bekliyor} onClick={() => iptalEt(f)}>
                        İptal
                      </button>
                    </>
                  )}
                </div>
                {acik && f.avans_onizleme && !f.avans_onizleme.uygun && (
                  <p className="w-full text-xs text-slate-500 dark:text-slate-400">{f.avans_onizleme.nedenler[0]}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <OnayPenceresi
        acik={avansFatura !== null}
        baslik="Fatura avansı al"
        aciklama={
          avansFatura
            ? `${avansFatura.karsi_taraf} faturası için avans Gelir Havuzu’na yatırılacak. Fatura ödendiğinde avansın tamamı havuzdan geri alınır.`
            : ''
        }
        ayrintilar={
          onizleme
            ? [
                { etiket: 'Fatura tutarı', deger: bicimle(avansFatura.tutar_kurus) },
                { etiket: `Avans (${onbindeYuzde(onizleme.oran_onbinde)})`, deger: bicimle(onizleme.avans_kurus) },
                { etiket: `Komisyon (${onizleme.kalan_gun} gün)`, deger: bicimle(onizleme.komisyon_kurus) },
                { etiket: 'Havuza yatacak', deger: bicimle(onizleme.net_kurus) },
              ]
            : null
        }
        onaylaMetni="Avansı al"
        bekliyor={bekliyor}
        hata={avansHata}
        onayla={avansAl}
        kapat={() => {
          if (!bekliyor) setAvansFatura(null);
        }}
      />
    </Kutu>
  );
}

// Son 6 ayın net gelir ve ödenen maaş karşılaştırma grafiği.
function AylikGrafikKarti({ aylar }) {
  const r = useGrafikRenkleri();
  const gizli = useGizli();
  const veri = grafikVerisi(aylar, gizli);
  const seriler = [
    { anahtar: 'gelir', ad: 'Net gelir', renk: r.seri },
    { anahtar: 'maas', ad: 'Ödenen maaş', renk: r.seriAcik },
  ];

  return (
    <Kutu baslik="Son 6 ay: gelir ve maaş">
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
        {seriler.map((s) => (
          <span key={s.anahtar} className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: s.renk }} />
            {s.ad}
          </span>
        ))}
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={veri} margin={{ top: 10, right: 4, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke={r.izgara} />
            <XAxis dataKey="ay" tick={{ fill: r.eksen, fontSize: 11 }} tickLine={false} axisLine={false} />
            <YAxis
              hide={gizli}
              tickFormatter={kisaTl}
              width={60}
              tick={{ fill: r.eksen, fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            {!gizli && <Tooltip cursor={{ fill: r.imlec }} content={<GrafikIpucu seriler={seriler} />} />}
            {seriler.map((s) => (
              <Bar
                key={s.anahtar}
                dataKey={s.anahtar}
                fill={s.renk}
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Gelir dalgalansa da maaş sabit kalır.</p>
    </Kutu>
  );
}

// Müşteriden ödeme alma (tahsilat) formu; vergi payı önizlemesini anlık gösterir.
function OdemeAlKarti({ veri, onIslem }) {
  const gizli = useGizli();
  const idOnEk = useId();
  const [kaynak, setKaynak] = useState('');
  const [tutar, setTutar] = useState('');
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);

  const [minTahsilat, maxTahsilat] = veri.tahsilat_araligi_kurus;
  const tutarKurus = tutariKurusaCevir(tutar);
  const vergiPayiKurus =
    tutarKurus !== null ? Math.round((tutarKurus * veri.ayar.vergi_orani_onbinde) / 10000) : null;
  const havuzaNetKurus = tutarKurus !== null && vergiPayiKurus !== null ? tutarKurus - vergiPayiKurus : null;

  const gonder = async (e) => {
    e.preventDefault();
    setHata(null);
    setSonuc(null);

    const temizKaynak = kaynak.trim();
    if (temizKaynak.length < 1 || temizKaynak.length > 60) {
      setHata('Ödeme kaynağı 1 ile 60 karakter arasında olmalıdır.');
      return;
    }
    if (tutarKurus === null || tutarKurus < minTahsilat || tutarKurus > maxTahsilat) {
      setHata(`Tutar ${kurusuBicimle(minTahsilat)} ile ${kurusuBicimle(maxTahsilat)} arasında olmalıdır.`);
      return;
    }

    setBekliyor(true);
    try {
      const yanit = await apiGonder('/api/ben/serbest/tahsilat', {
        kaynak_adi: temizKaynak,
        tutar_kurus: tutarKurus,
      });
      setSonuc(yanit);
      if (yanit.karar !== 'RET') {
        setKaynak('');
        setTutar('');
      }
      await onIslem();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <Kutu baslik="Müşteriden ödeme al">
      <form onSubmit={gonder} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-kaynak`} className="block text-sm text-slate-600 dark:text-slate-300">
            Gelir kaynağı
          </label>
          <input
            id={`${idOnEk}-kaynak`}
            list={`${idOnEk}-kaynaklar`}
            maxLength={60}
            autoComplete="off"
            placeholder="Örn. Ajans proje ödemesi"
            value={kaynak}
            onChange={(e) => {
              setKaynak(e.target.value);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
          <datalist id={`${idOnEk}-kaynaklar`}>
            {veri.kaynaklar.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </div>

        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-tutar`} className="block text-sm text-slate-600 dark:text-slate-300">
            Tutar (TL)
          </label>
          <input
            id={`${idOnEk}-tutar`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 25000"
            value={tutar}
            onChange={(e) => {
              setTutar(e.target.value);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
        </div>

        {vergiPayiKurus !== null && havuzaNetKurus !== null && (
          <dl className="space-y-1.5 rounded-2xl bg-slate-50 px-3.5 py-3 text-xs dark:bg-slate-800/60">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-600 dark:text-slate-400">
                Vergi kumbarasına ({onbindeYuzde(veri.ayar.vergi_orani_onbinde)})
              </dt>
              <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {gizliBicimle(gizli, kurusuBicimle(vergiPayiKurus))}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-600 dark:text-slate-400">Gelir Havuzu’na net</dt>
              <dd className="font-semibold tabular-nums text-teal-800 dark:text-teal-300">
                {gizliBicimle(gizli, kurusuBicimle(havuzaNetKurus))}
              </dd>
            </div>
          </dl>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400">Günde en fazla 5 ödeme kaydedebilirsiniz.</p>

        <div aria-live="polite" className="space-y-2">
          {hata && <HataKutusu mesaj={hata} />}
          <SonucKutusu sonuc={sonuc} />
        </div>

        <button type="submit" disabled={bekliyor} className={`${birincilDugme} w-full`}>
          {bekliyor ? 'İşleniyor…' : 'Ödemeyi kaydet'}
        </button>
      </form>
    </Kutu>
  );
}

// Vadesiz hesap, Gelir Havuzu ve Vergi Kumbarası arasında para aktarım formu.
function AktarimKarti({ veri, vadesiz, onIslem }) {
  const gizli = useGizli();
  const idOnEk = useId();
  const [yon, setYon] = useState('HAVUZA');
  const [tutar, setTutar] = useState('');
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);

  const kaynakBakiyeMetni = {
    HAVUZA: `Vadesiz kullanılabilir bakiye: ${gizliBicimle(gizli, kurusuBicimle(vadesiz ? kullanilabilir(vadesiz) : 0))}`,
    HAVUZDAN: `Gelir Havuzu bakiyesi: ${gizliBicimle(gizli, kurusuBicimle(veri.havuz.bakiye_kurus))}`,
    VERGIDEN: `Vergi ve Prim Kumbarası bakiyesi: ${gizliBicimle(gizli, kurusuBicimle(veri.vergi.bakiye_kurus))}`,
  }[yon];

  const gonder = async (e) => {
    e.preventDefault();
    setHata(null);
    setSonuc(null);

    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) {
      setHata('Geçerli bir tutar girin (ör. 1000 veya 250,50).');
      return;
    }

    setBekliyor(true);
    try {
      const yanit = await apiGonder('/api/ben/serbest/aktar', { yon, tutar_kurus: kurus });
      setSonuc(yanit);
      if (yanit.karar !== 'RET') setTutar('');
      await onIslem();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <Kutu baslik="Hesaplar arası aktarım">
      <form onSubmit={gonder} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-yon`} className="block text-sm text-slate-600 dark:text-slate-300">
            Aktarım yönü
          </label>
          <select
            id={`${idOnEk}-yon`}
            value={yon}
            onChange={(e) => {
              setYon(e.target.value);
              setHata(null);
              setSonuc(null);
            }}
            className={girdiSinifi}
          >
            {Object.entries(AKTARIM_YONLERI).map(([kod, ad]) => (
              <option key={kod} value={kod}>
                {ad}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400">{kaynakBakiyeMetni}</p>

        <div className="space-y-1">
          <label htmlFor={`${idOnEk}-tutar`} className="block text-sm text-slate-600 dark:text-slate-300">
            Tutar (TL)
          </label>
          <input
            id={`${idOnEk}-tutar`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Örn. 5000"
            value={tutar}
            onChange={(e) => {
              setTutar(e.target.value);
              if (hata) setHata(null);
            }}
            className={girdiSinifi}
          />
        </div>

        <div aria-live="polite" className="space-y-2">
          {hata && <HataKutusu mesaj={hata} />}
          <SonucKutusu sonuc={sonuc} />
        </div>

        <button type="submit" disabled={bekliyor} className={`${birincilDugme} w-full`}>
          {bekliyor ? 'Aktarılıyor…' : 'Aktar'}
        </button>
      </form>
    </Kutu>
  );
}

// Son gelirler ve son maaş ödemeleri listelerini gösterir.
function HareketListeleri({ tahsilatlar, maaslar }) {
  const gizli = useGizli();

  return (
    <div className="grid gap-6 2xl:grid-cols-2">
      <Kutu baslik="Son gelirler">
        {!tahsilatlar?.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz kaydedilmiş gelir yok.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {tahsilatlar.map((t, indeks) => (
              <li key={`${t.zaman}-${t.kaynak_adi}-${indeks}`} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {t.kaynak_adi}
                      </span>
                      {t.elle === 1 && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Sizin kaydınız
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(t.zaman)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {gizliBicimle(gizli, kurusuBicimle(t.tutar_kurus))}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      Vergi: {gizliBicimle(gizli, kurusuBicimle(t.vergi_payi_kurus))}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Kutu>

      <Kutu baslik="Son maaşlar">
        {!maaslar?.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz maaş ödemesi yapılmadı.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {maaslar.map((m, indeks) => (
              <li key={`${m.zaman}-${m.durum}-${indeks}`} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                        MAAS_DURUM_RENKLERI[m.durum] ?? ''
                      }`}
                    >
                      {maasDurumEtiketi(m.durum)}
                    </span>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(m.zaman)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {gizliBicimle(gizli, kurusuBicimle(m.odenen_kurus))}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      İstenen: {gizliBicimle(gizli, kurusuBicimle(m.istenen_kurus))}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Kutu>
    </div>
  );
}

// Açılır/kapanır program ayarları ve programdan ayrılma kartı.
function AyarlarKarti({ veri, onGuncellendi, onAyrildi }) {
  const gizli = useGizli();
  const [acik, setAcik] = useState(false);
  const [kayitMesaji, setKayitMesaji] = useState(null);
  const [ayrilOnayAcik, setAyrilOnayAcik] = useState(false);
  const [ayrilBekliyor, setAyrilBekliyor] = useState(false);
  const [ayrilHata, setAyrilHata] = useState(null);

  const turAdi = veri.turler.find((t) => t.kod === veri.ayar.tur)?.ad ?? veri.ayar.tur;
  const ayarAnahtari = `${veri.ayar.tur}-${veri.ayar.vergi_orani_onbinde}-${veri.ayar.maas_kurus}-${veri.ayar.maas_gunu}-${veri.ayar.beklenen_gelir_kurus}`;

  const programdanAyril = async () => {
    setAyrilBekliyor(true);
    setAyrilHata(null);
    try {
      await apiGonder('/api/ben/serbest/ayril');
      setAyrilOnayAcik(false);
      await onAyrildi();
    } catch (err) {
      setAyrilHata(err.message);
    } finally {
      setAyrilBekliyor(false);
    }
  };

  return (
    <Kutu
      baslik="Program ayarları"
      sag={
        <button
          type="button"
          aria-expanded={acik}
          onClick={() => {
            setAcik((onceki) => !onceki);
            setKayitMesaji(null);
          }}
          className={ikincilDugme}
        >
          {acik ? 'Gizle' : 'Düzenle'}
        </button>
      }
    >
      <dl className="space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-600 dark:text-slate-400">Çalışma türü</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100">{turAdi}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-600 dark:text-slate-400">Vergi ve prim payı</dt>
          <dd className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
            {onbindeYuzde(veri.ayar.vergi_orani_onbinde)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-600 dark:text-slate-400">Maaş günü</dt>
          <dd className="font-medium text-slate-900 dark:text-slate-100">Her ayın {veri.ayar.maas_gunu}. günü</dd>
        </div>
      </dl>

      <div aria-live="polite">
        {kayitMesaji && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          >
            {kayitMesaji}
          </p>
        )}
      </div>

      {acik && (
        <div className="mt-5 space-y-5 border-t border-slate-200 pt-5 dark:border-slate-800">
          <AyarFormu
            key={ayarAnahtari}
            veri={veri}
            guncelleme
            onBasarili={async () => {
              await onGuncellendi();
              setAcik(false);
              setKayitMesaji('Ayarlarınız kaydedildi. Yeni ayarlar yarından itibaren geçerli olacak.');
            }}
          />

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setAyrilHata(null);
                setAyrilOnayAcik(true);
              }}
              className="min-h-11 w-full rounded-full border border-rose-300 bg-rose-50 px-5 py-2 text-sm font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-950"
            >
              Programdan ayrıl
            </button>
          </div>
        </div>
      )}

      <OnayPenceresi
        acik={ayrilOnayAcik}
        baslik="Serbest Çalışan programından ayrıl"
        aciklama="Programdan ayrıldığınızda Gelir Havuzu ve Vergi ve Prim Kumbarası’ndaki tüm bakiye vadesiz hesabınıza aktarılır. Dilediğiniz zaman yeniden katılabilirsiniz."
        ayrintilar={[
          { etiket: 'Gelir Havuzu', deger: gizliBicimle(gizli, kurusuBicimle(veri.havuz.bakiye_kurus)) },
          { etiket: 'Vergi ve Prim Kumbarası', deger: gizliBicimle(gizli, kurusuBicimle(veri.vergi.bakiye_kurus)) },
        ]}
        onaylaMetni="Programdan ayrıl"
        tehlikeli
        bekliyor={ayrilBekliyor}
        hata={ayrilHata}
        onayla={programdanAyril}
        kapat={() => {
          if (!ayrilBekliyor) setAyrilOnayAcik(false);
        }}
      />
    </Kutu>
  );
}

// Serbest Çalışan ana bölüm bileşeni.
export default function SerbestBolumu() {
  const { ben, kredi, yenile } = useOutletContext();
  const gizli = useGizli();
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);

  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');

  // Serbest çalışan verisini sunucudan çeker.
  const veriyiGetir = useCallback(async () => {
    try {
      const yanit = await apiAl('/api/ben/serbest');
      setVeri(yanit);
      setHata(null);
    } catch (err) {
      setHata(err.message);
    } finally {
      setYukleniyor(false);
    }
  }, []);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/serbest')
      .then((yanit) => {
        if (iptal) return;
        setVeri(yanit);
        setHata(null);
      })
      .catch((err) => {
        if (iptal) return;
        setHata(err.message);
      })
      .finally(() => {
        if (!iptal) setYukleniyor(false);
      });
    return () => {
      iptal = true;
    };
  }, []);

  // Her başarılı işlemden sonra hem bölüm verisini hem genel hesap özetini yeniler.
  const hepsiniYenile = useCallback(async () => {
    await Promise.all([veriyiGetir(), yenile()]);
  }, [veriyiGetir, yenile]);

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Serbest Çalışan"
        aciklama="Düzensiz gelirinizi Gelir Havuzu'nda toplayın, her ay düzenli maaş alın, vergi payınız ayrı dursun."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      {yukleniyor ? (
        <Kutu>
          <Yukleniyor metin="Serbest Çalışan bilgileri yükleniyor…" />
        </Kutu>
      ) : hata && !veri ? (
        <Kutu>
          <HataKutusu
            mesaj={hata}
            tekrarDene={() => {
              setYukleniyor(true);
              veriyiGetir();
            }}
          />
        </Kutu>
      ) : !veri?.katildi || !veri?.aktif ? (
        <KatilimEkrani veri={veri} onKatildi={hepsiniYenile} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          {/* Sol geniş sütun: özet rakamlar, tampon, aylık grafik ve son hareketler. */}
          <div className="min-w-0 space-y-6">
            {hata && <HataKutusu mesaj={hata} tekrarDene={veriyiGetir} />}

            {/* tanıtım turu bu özet satırını işaretler. */}
            <div data-tanitim="serbest-ozet" className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-4">
              <Kutu className="flex flex-col justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-300">Gelir Havuzu</p>
                <p className="mt-2 font-baslik text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(veri.havuz.bakiye_kurus))}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Net iş gelirleriniz</p>
              </Kutu>

              <Kutu className="flex flex-col justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-300">Vergi ve Prim Kumbarası</p>
                <p className="mt-2 font-baslik text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(veri.vergi.bakiye_kurus))}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Ayrılan pay: {onbindeYuzde(veri.ayar.vergi_orani_onbinde)}
                </p>
              </Kutu>

              <Kutu className="flex flex-col justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-300">Aylık maaş</p>
                <p className="mt-2 font-baslik text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(veri.ayar.maas_kurus))}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {veri.sonraki_maas ? `Sonraki: ${tarihBicimle(veri.sonraki_maas)}` : `Her ayın ${veri.ayar.maas_gunu}. günü`}
                </p>
              </Kutu>
            </div>

            <OneriKarti veri={veri} onGuncellendi={hepsiniYenile} />
            <TamponKarti veri={veri} />
            {/* tanıtım turunun hedefleri data-tanitim ile işaretlenir. */}
            {veri.bagimlilik && (
              <div data-tanitim="serbest-bagimlilik">
                <SerbestBagimlilik bagimlilik={veri.bagimlilik} tamponHaftaOnda={veri.tampon_hafta_onda} />
              </div>
            )}
            <KrediEtkisiKarti kredi={kredi} />
            <AylikGrafikKarti aylar={veri.aylar} />
            <div data-tanitim="serbest-fatura">
              <FaturaKarti veri={veri} onIslem={hepsiniYenile} />
            </div>
            <HareketListeleri tahsilatlar={veri.son_tahsilatlar} maaslar={veri.son_maaslar} />
          </div>

          {/* Sağ sütun: ödeme alma, hesaplar arası aktarım ve program ayarları. */}
          <div className="min-w-0 space-y-6">
            <OdemeAlKarti veri={veri} onIslem={hepsiniYenile} />
            <AktarimKarti veri={veri} vadesiz={vadesiz} onIslem={hepsiniYenile} />
            {veri.yatirim && (
              <div data-tanitim="serbest-yatirim">
                <SerbestYatirimAyari
                  key={`${veri.yatirim.aktif}-${veri.yatirim.oran_onbinde}`}
                  yatirim={veri.yatirim}
                  yenile={hepsiniYenile}
                />
              </div>
            )}
            {/* izin fonu kartı. */}
            {veri.izin && <SerbestIzinFonu izin={veri.izin} yenile={hepsiniYenile} />}
            <AyarlarKarti veri={veri} onGuncellendi={hepsiniYenile} onAyrildi={hepsiniYenile} />
          </div>
        </div>
      )}
    </div>
  );
}
