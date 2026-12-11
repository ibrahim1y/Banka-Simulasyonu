// Faturalar ve avans kartı (TL ve dövizli fatura desteğiyle) ayrı bileşene taşındı.
import { useId, useState } from 'react';
import { apiGonder } from '../../api.js';
import { tarihBicimle } from '../../bicim.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import { faturaDurumu, onbindeYuzde } from '../../serbest.js';

// Sent cinsinden döviz tutarını tr-TR biçiminde ve birim etiketiyle metne çevirir.
const dovizBicimle = (sent, birim) => {
  const deger = (Number(sent || 0) / 100).toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${deger} ${birim}`;
};

// Kuruş cinsinden döviz kurunu iki ondalıklı tr-TR metnine çevirir.
const kurBicimle = (kurKurus) =>
  (Number(kurKurus || 0) / 100).toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

// Seçilen döviz birimi için alış/satış ortalaması orta kuru kuruş cinsinden hesaplar.
const ortaKurHesapla = (kurlar, birim) => {
  if (!kurlar) return null;
  const kayit = Array.isArray(kurlar) ? kurlar.find((x) => x?.birim === birim) : kurlar[birim];
  if (!kayit) return null;
  const alis = kayit.alis_kurus ?? kayit.alis;
  const satis = kayit.satis_kurus ?? kayit.satis;
  if (alis == null || satis == null) return null;
  return Math.round((Number(alis) + Number(satis)) / 2);
};

// Açık döviz özetini dizi veya birim anahtarlı nesne biçiminden tek tip listeye çevirir.
const acikDovizListesi = (acik) => {
  if (!acik) return [];
  const liste = Array.isArray(acik)
    ? acik
    : Object.entries(acik).map(([birim, deger]) => ({ birim, ...deger }));
  return liste.filter((o) => o && (o.tutar_sent ?? o.toplam_sent ?? 0) > 0);
};

// Kur farkı rozeti için pozitif/negatif/sıfır renk sınıflarını döndürür.
const kurFarkiRozetRengi = (kurus) => {
  if (kurus > 0) return 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300';
  if (kurus < 0) return 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300';
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
};

// Özet satırındaki kur farkı metni için renk sınıfını döndürür.
const kurFarkiMetinRengi = (kurus) => {
  if (kurus > 0) return 'font-medium text-teal-700 dark:text-teal-400';
  if (kurus < 0) return 'font-medium text-rose-700 dark:text-rose-400';
  return 'font-medium text-slate-600 dark:text-slate-400';
};

// Faturalar ve fatura avansı. Kesilen fatura kaydedilir; vadesine en az birkaç gün olan faturaya karşılık
// avans alınır. Avans Gelir Havuzu'na yatar, fatura ödenince havuzdan geri alınır.
export default function FaturaKarti({ veri, onIslem }) {
  const gizli = useGizli();
  const idOnEk = useId();
  const sinir = veri.fatura;
  // Sunucu döviz fatura desteği gönderiyorsa para birimi seçimini ve özetleri etkinleştirir.
  const dovizDestekli = Boolean(veri.doviz_faturalar);
  const [karsiTaraf, setKarsiTaraf] = useState('');
  const [tutarMetin, setTutarMetin] = useState('');
  const [birim, setBirim] = useState('TL');
  const [vadeGun, setVadeGun] = useState(30);
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [avansFatura, setAvansFatura] = useState(null);
  const [avansHata, setAvansHata] = useState(null);
  const [mesaj, setMesaj] = useState(null);

  const etkinBirim = dovizDestekli ? birim : 'TL';
  const dovizSecili = etkinBirim !== 'TL';
  const bicimle = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus));
  // Döviz tutarları ve işaretli kur farkları için gizlilik uyumlu biçimleyiciler.
  const dovizGizliBicimle = (sent, paraBirimi) => gizliBicimle(gizli, dovizBicimle(sent, paraBirimi));
  const farkBicimle = (kurus) => {
    if (gizli) return gizliBicimle(gizli, kurusuBicimle(Math.abs(kurus)));
    if (kurus > 0) return `+${kurusuBicimle(kurus)}`;
    if (kurus < 0) return `−${kurusuBicimle(Math.abs(kurus))}`;
    return kurusuBicimle(0);
  };

  // Dövizli fatura formunda orta kura göre tahmini TL karşılığını hesaplar.
  const ortaKurKurus = dovizSecili ? ortaKurHesapla(veri.doviz_faturalar?.kurlar, etkinBirim) : null;
  const girilenSent = dovizSecili ? tutariKurusaCevir(tutarMetin) : null;
  const tahminiTlKurus =
    ortaKurKurus && girilenSent && girilenSent > 0 ? Math.round((girilenSent * ortaKurKurus) / 100) : null;
  const acikDovizler = dovizDestekli ? acikDovizListesi(veri.doviz_faturalar?.acik) : [];

  // TL ve dövizli faturalar için uygun gönderim gövdesiyle kayıt oluşturur.
  const faturaEkle = async (e) => {
    e.preventDefault();
    setHata(null);
    setMesaj(null);
    const tutar = tutariKurusaCevir(tutarMetin);
    if (!karsiTaraf.trim()) return setHata('Faturayı kestiğiniz kişi veya kurumu yazın.');
    if (dovizSecili) {
      if (tutar === null || tutar <= 0) {
        return setHata('Geçerli bir fatura tutarı yazın.');
      }
    } else if (tutar === null || tutar < sinir.tutar_araligi_kurus[0] || tutar > sinir.tutar_araligi_kurus[1]) {
      return setHata(
        `Fatura tutarı ${kurusuBicimle(sinir.tutar_araligi_kurus[0])} ile ${kurusuBicimle(sinir.tutar_araligi_kurus[1])} arasında olmalı.`,
      );
    }
    setBekliyor(true);
    try {
      const govde = dovizSecili
        ? { karsi_taraf: karsiTaraf.trim(), birim: etkinBirim, doviz_tutar_sent: tutar, vade_gun: Number(vadeGun) }
        : { karsi_taraf: karsiTaraf.trim(), tutar_kurus: tutar, vade_gun: Number(vadeGun) };
      await apiGonder('/api/ben/serbest/faturalar', govde);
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
  const avansDoviz = dovizDestekli ? avansFatura?.doviz : null;

  return (
    <Kutu baslik="Faturalar ve avans">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Kestiğiniz faturanın ödenmesini beklemeden tutarının bir kısmını avans olarak Gelir Havuzu’na alabilirsiniz. Komisyon
        30 gün için {onbindeYuzde(sinir.aylik_komisyon_onbinde)} olup avanstan düşülür; fatura ödendiğinde avans havuzdan
        geri alınır.
      </p>

      {/* Açık dövizli faturalar için birim bazında güncel TL ve kur farkı özeti. */}
      {dovizDestekli && acikDovizler.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {acikDovizler.map((o) => {
            const sent = o.tutar_sent ?? o.toplam_sent ?? 0;
            const guncelTl = o.guncel_tl_kurus ?? o.tl_kurus ?? 0;
            const fark = o.kur_farki_kurus ?? 0;
            return (
              <div
                key={o.birim}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
              >
                <span className="font-semibold tabular-nums">Açık: {dovizGizliBicimle(sent, o.birim)}</span>
                {' · '}
                <span className="tabular-nums">bugün ≈ {bicimle(guncelTl)}</span>{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  (kesimden bu yana{' '}
                  <span className={`tabular-nums ${kurFarkiMetinRengi(fark)}`}>{farkBicimle(fark)}</span>)
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Döviz desteği varsa tutar yanına para birimi seçimi ve kur tahmini eklenir. */}
      <form
        onSubmit={faturaEkle}
        className={`mt-4 grid gap-3 ${
          dovizDestekli
            ? 'grid-cols-2' // dar sütunda dört alan iki satıra bölünür.
            : 'sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]'
        }`}
        noValidate
      >
        <div>
          <label htmlFor={`${idOnEk}-taraf`} className="mb-1 block text-sm font-medium">Fatura kesilen</label>
          <input id={`${idOnEk}-taraf`} className={girdiSinifi} maxLength={60} value={karsiTaraf}
            placeholder="Örn. Ajans" onChange={(e) => setKarsiTaraf(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${idOnEk}-tutar`} className="mb-1 block text-sm font-medium">Tutar ({etkinBirim})</label>
          <input id={`${idOnEk}-tutar`} className={girdiSinifi} inputMode="decimal" value={tutarMetin}
            placeholder={dovizSecili ? 'Örn. 1500' : 'Örn. 50000'} onChange={(e) => setTutarMetin(e.target.value)} />
          {dovizSecili && tahminiTlKurus !== null && (
            <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              ≈ {kurusuBicimle(tahminiTlKurus)} (bugünün orta kuruyla tahmini)
            </p>
          )}
        </div>
        {dovizDestekli && (
          <div>
            <label htmlFor={`${idOnEk}-birim`} className="mb-1 block text-sm font-medium">Birim</label>
            <select id={`${idOnEk}-birim`} className={girdiSinifi} value={birim} onChange={(e) => setBirim(e.target.value)}>
              <option value="TL">TL</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
        )}
        <div>
          <label htmlFor={`${idOnEk}-vade`} className="mb-1 block text-sm font-medium">Vade</label>
          <select id={`${idOnEk}-vade`} className={girdiSinifi} value={vadeGun} onChange={(e) => setVadeGun(e.target.value)}>
            {[7, 15, 30, 45, 60, 90].map((g) => (
              <option key={g} value={g}>{g} gün</option>
            ))}
          </select>
        </div>
        {dovizSecili && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 sm:col-span-full dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            Dövizli fatura ödendiği gün bankanın alış kuruyla TL’ye çevrilip Gelir Havuzu’na geçer. Kur düşebileceği için
            avans oranı %10 daha düşüktür.
          </p>
        )}
        <div className="sm:col-span-full">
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
            const odendi = f.durum === 'ODENDI';
            // Dövizli faturalarda kur ve TL karşılık bilgilerini hazırlar.
            const doviz = dovizDestekli ? f.doviz : null;
            return (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{f.karsi_taraf}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Vade {tarihBicimle(f.vade)}
                    {f.avans_kurus > 0 && ` · Avans ${bicimle(f.avans_kurus)} (komisyon ${bicimle(f.komisyon_kurus)})`}
                  </p>
                  {doviz && (
                    <div className="mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <p className="tabular-nums">
                        Kesim: ≈ {bicimle(f.tutar_kurus)} · kur {kurBicimle(doviz.kesim_kuru_kurus)}
                      </p>
                      {acik && (
                        <p className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          <span>Bugün: ≈ {bicimle(doviz.guncel_tl_kurus)}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${kurFarkiRozetRengi(
                              doviz.kur_farki_kurus,
                            )}`}
                          >
                            {farkBicimle(doviz.kur_farki_kurus)}
                          </span>
                        </p>
                      )}
                      {odendi && (
                        <p className="flex flex-wrap items-center gap-1.5 tabular-nums">
                          <span>
                            Tahsil: {bicimle(doviz.tahsil_tutar_kurus)} (kur {kurBicimle(doviz.tahsil_kuru_kurus)})
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${kurFarkiRozetRengi(
                              doviz.kur_farki_kurus,
                            )}`}
                          >
                            {farkBicimle(doviz.kur_farki_kurus)}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums">
                    {doviz ? dovizGizliBicimle(doviz.tutar_sent, doviz.birim) : bicimle(f.tutar_kurus)}
                  </span>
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

      {/* Dövizli fatura avans önizlemesinde kur payı indirimi satırını gösterir. */}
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
                {
                  etiket: 'Fatura tutarı',
                  deger: avansDoviz
                    ? `${dovizGizliBicimle(avansDoviz.tutar_sent, avansDoviz.birim)} (≈ ${bicimle(avansFatura.tutar_kurus)})`
                    : bicimle(avansFatura.tutar_kurus),
                },
                { etiket: `Avans (${onbindeYuzde(onizleme.oran_onbinde)})`, deger: bicimle(onizleme.avans_kurus) },
                ...(dovizDestekli && onizleme.kur_payi_onbinde > 0
                  ? [{ etiket: 'Kur payı', deger: `${onbindeYuzde(onizleme.kur_payi_onbinde)} düşüldü` }]
                  : []),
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
