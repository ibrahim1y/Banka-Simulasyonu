// Döviz ve altın kurları, 30 günlük grafik, varlıklarım, al/sat formu ve son işlemler bileşeni.
import { useCallback, useEffect, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import { kullanilabilir, zamanBicimle } from '../../bicim.js';
import { birincilDugme, girdiSinifi, HataKutusu, Kutu, SonucKutusu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import {
  DOVIZ_EN_AZ_TL_KURUS,
  DOVIZ_EN_COK_TL_KURUS,
  DOVIZ_ISLEM_YONLERI,
  miktariBicimle,
  miktariYuzdebireCevir,
  tlKarsiligiHesapla,
  varlikTlDegeri,
} from '../../doviz.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { useGrafikRenkleri } from '../../grafikRenkleri.js';
import { kurusuBicimle } from '../../para.js';

// Son 30 günün orta kur hareketini tema renklerine uyumlu küçük SVG çizgi grafikle gösterir.
function KurGrafigi({ gecmis, ad }) {
  const r = useGrafikRenkleri();
  if (!gecmis?.length) return null;
  const degerler = gecmis.map((g) => g.orta_kurus);
  const enKucuk = Math.min(...degerler);
  const enBuyuk = Math.max(...degerler);
  const aralik = enBuyuk - enKucuk || 1;
  const genislik = 200;
  const yukseklik = 48;
  const pay = 4;
  const noktalar = degerler
    .map((d, idx) => {
      const x = degerler.length === 1 ? genislik / 2 : (idx / (degerler.length - 1)) * genislik;
      const y = yukseklik - pay - ((d - enKucuk) / aralik) * (yukseklik - pay * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const ilk = degerler[0];
  const son = degerler[degerler.length - 1];
  const degisimYuzde = ilk > 0 ? ((son - ilk) / ilk) * 100 : 0;

  return (
    <div className="mt-3">
      <svg
        viewBox={`0 0 ${genislik} ${yukseklik}`}
        role="img"
        aria-label={`${ad} son 30 günlük kur grafiği`}
        className="h-12 w-full overflow-visible"
        preserveAspectRatio="none"
      >
        <polyline
          fill="none"
          stroke={r.seri}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={noktalar}
        />
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>30 gün önce: {kurusuBicimle(ilk)}</span>
        <span className="font-medium tabular-nums">
          {degisimYuzde >= 0 ? '+' : ''}
          {degisimYuzde.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
        </span>
      </div>
    </div>
  );
}

export default function DovizAltin({ vadesiz, yenile }) {
  const gizli = useGizli();
  const [veri, setVeri] = useState(null);
  const [yuklemeHata, setYuklemeHata] = useState(null);
  const [birim, setBirim] = useState('USD');
  const [yon, setYon] = useState('ALIS');
  const [miktarMetin, setMiktarMetin] = useState('');
  const [bekliyor, setBekliyor] = useState(false);
  const [formHata, setFormHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);

  const dovizYukle = useCallback(
    () =>
      apiAl('/api/ben/doviz').then(
        (yeni) => {
          setVeri(yeni);
          setYuklemeHata(null);
        },
        (e) => setYuklemeHata(e.message),
      ),
    [],
  );

  useEffect(() => {
    dovizYukle();
  }, [dovizYukle]);

  if (!veri) {
    return yuklemeHata ? <HataKutusu mesaj={yuklemeHata} tekrarDene={dovizYukle} /> : <Yukleniyor metin="Döviz kurları yükleniyor…" />;
  }

  const kurlar = veri.kurlar ?? [];
  const varliklar = veri.varliklar ?? {};
  const islemler = veri.islemler ?? [];
  const kurSozlugu = Object.fromEntries(kurlar.map((k) => [k.birim, k]));
  const seciliKur = kurSozlugu[birim] ?? kurlar[0] ?? null;

  const miktarYuzdebir = miktariYuzdebireCevir(miktarMetin);
  const uygulanacakKur = seciliKur ? (yon === 'ALIS' ? seciliKur.satis_kurus : seciliKur.alis_kurus) : null;
  const tlOnizleme = seciliKur && miktarYuzdebir ? tlKarsiligiHesapla(miktarYuzdebir, uygulanacakKur, yon) : null;
  const seciliVarlikMiktar = seciliKur ? (varliklar[seciliKur.birim] ?? 0) : 0;

  const toplamVarlikTl = kurlar.reduce((toplam, k) => toplam + varlikTlDegeri(varliklar[k.birim] ?? 0, k.alis_kurus), 0);
  const sahipOlunanlar = kurlar.filter((k) => (varliklar[k.birim] ?? 0) > 0);

  // Alım veya satım emrini doğrular, sunucuya gönderir ve ardından bakiye ile kurları yeniler.
  const islemGonder = async (e) => {
    e.preventDefault();
    if (!seciliKur) return;
    if (miktarYuzdebir === null) {
      setFormHata(`Geçerli bir miktar girin (ör. 10 veya 1,5 ${seciliKur.birim_adi}).`);
      return;
    }
    if (tlOnizleme === null || tlOnizleme < DOVIZ_EN_AZ_TL_KURUS || tlOnizleme > DOVIZ_EN_COK_TL_KURUS) {
      setFormHata('İşlem tutarı 1,00 TL ile 100.000,00 TL arasında olmalıdır.');
      return;
    }
    setBekliyor(true);
    setFormHata(null);
    setSonuc(null);
    try {
      const uc = yon === 'ALIS' ? '/api/ben/doviz/al' : '/api/ben/doviz/sat';
      const yanit = await apiGonder(uc, { birim: seciliKur.birim, miktar: miktarYuzdebir });
      setSonuc(yanit);
      if (yanit?.karar !== 'RET') setMiktarMetin('');
      await Promise.all([dovizYukle(), yenile()]);
    } catch (err) {
      setFormHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <div className="space-y-6">
      {yuklemeHata && <HataKutusu mesaj={yuklemeHata} tekrarDene={dovizYukle} />}

      {/* Amerikan Doları, Euro ve Gram Altın güncel alış-satış kurları ile 30 günlük çizgi grafikler. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {kurlar.map((k) => (
          <Kutu
            key={k.birim}
            baslik={k.ad}
            sag={
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {k.birim}
              </span>
            }
          >
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Alış</p>
                <p className="font-baslik text-lg font-semibold tabular-nums">{kurusuBicimle(k.alis_kurus)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500 dark:text-slate-400">Satış</p>
                <p className="font-baslik text-lg font-semibold tabular-nums">{kurusuBicimle(k.satis_kurus)}</p>
              </div>
            </div>
            <KurGrafigi gecmis={k.gecmis} ad={k.ad} />
          </Kutu>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Birim, yön ve ondalık miktar seçimiyle canlı TL önizlemeli döviz/altın al-sat formu. */}
        <Kutu baslik="Döviz ve altın al / sat">
          <form onSubmit={islemGonder} className="space-y-4">
            {/* Al ve Sat aynı formun yönünü değiştiren iki düğmedir; sekme değil, basılı/basılı değil düğme grubudur. */}
            <div role="group" aria-label="Döviz işlem yönü" className="flex gap-1 rounded-3xl bg-slate-100 p-1 dark:bg-slate-800">
              {[
                { kod: 'ALIS', ad: 'Al' },
                { kod: 'SATIS', ad: 'Sat' },
              ].map((s) => (
                <button
                  key={s.kod}
                  type="button"
                  aria-pressed={yon === s.kod}
                  onClick={() => {
                    setYon(s.kod);
                    setFormHata(null);
                    setSonuc(null);
                  }}
                  className={`min-h-11 flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
                    yon === s.kod ? 'bg-white font-semibold dark:bg-slate-950' : 'font-medium text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {s.ad}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Birim</span>
                <select
                  value={seciliKur?.birim ?? ''}
                  onChange={(e) => {
                    setBirim(e.target.value);
                    setFormHata(null);
                    setSonuc(null);
                  }}
                  className={girdiSinifi}
                >
                  {kurlar.map((k) => (
                    <option key={k.birim} value={k.birim}>
                      {k.ad} ({k.birim})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">
                  Miktar ({seciliKur?.birim_adi ?? 'birim'})
                </span>
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Örn. 10 veya 1,5"
                  value={miktarMetin}
                  onChange={(e) => {
                    setMiktarMetin(e.target.value);
                    if (formHata) setFormHata(null);
                  }}
                  className={girdiSinifi}
                />
              </label>
            </div>

            {seciliKur && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {yon === 'ALIS'
                  ? `Kullanılabilir vadesiz bakiye: ${gizliBicimle(gizli, kurusuBicimle(vadesiz ? kullanilabilir(vadesiz) : 0))} · Satış kuru: ${kurusuBicimle(seciliKur.satis_kurus)}`
                  : `Mevcut ${seciliKur.ad}: ${miktariBicimle(seciliVarlikMiktar, seciliKur.birim_adi)} · Alış kuru: ${kurusuBicimle(seciliKur.alis_kurus)}`}
              </p>
            )}

            {tlOnizleme !== null && seciliKur && (
              <div
                role="status"
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100"
              >
                <span>{yon === 'ALIS' ? 'Ödenecek tahmini tutar' : 'Hesaba geçecek tahmini tutar'}</span>
                <span className="font-baslik text-lg font-semibold tabular-nums">{kurusuBicimle(tlOnizleme)}</span>
              </div>
            )}

            {formHata && <HataKutusu mesaj={formHata} />}
            <SonucKutusu sonuc={sonuc} />

            <button type="submit" disabled={bekliyor || !seciliKur} className={birincilDugme}>
              {bekliyor ? 'İşleniyor…' : yon === 'ALIS' ? `${seciliKur?.ad ?? 'Döviz'} al` : `${seciliKur?.ad ?? 'Döviz'} sat`}
            </button>
          </form>
        </Kutu>

        {/* Müşterinin sahip olduğu döviz ve altın miktarları ile güncel alış kuruyla TL karşılıkları. */}
        <Kutu
          baslik="Varlıklarım"
          sag={
            <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
              Toplam: {gizliBicimle(gizli, kurusuBicimle(toplamVarlikTl))}
            </span>
          }
        >
          {sahipOlunanlar.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Henüz döviz veya altın varlığın yok. Al / sat formundan ilk alışını yapabilirsin.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {sahipOlunanlar.map((k) => {
                const miktar = varliklar[k.birim] ?? 0;
                const tlDeger = varlikTlDegeri(miktar, k.alis_kurus);
                return (
                  <li key={k.birim} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-semibold">{k.ad}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {miktariBicimle(miktar, k.birim_adi)} · Alış {kurusuBicimle(k.alis_kurus)}
                      </p>
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(tlDeger))}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Kutu>
      </div>

      {/* Müşterinin son döviz ve altın alım-satım işlemlerinin listesi. */}
      <Kutu baslik="Son döviz işlemleri">
        {islemler.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz döviz veya altın işlemi yok.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {islemler.map((islem, idx) => {
              const kur = kurSozlugu[islem.birim];
              const alis = islem.yon === 'ALIS';
              return (
                <li key={`${islem.zaman}-${islem.birim}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          alis
                            ? 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                        }`}
                      >
                        {DOVIZ_ISLEM_YONLERI[islem.yon] ?? islem.yon}
                      </span>
                      <span className="font-semibold">
                        {miktariBicimle(islem.miktar, kur?.birim_adi ?? islem.birim)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Kur: {kurusuBicimle(islem.kur_kurus)} · {zamanBicimle(islem.zaman)}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {alis ? '−' : '+'}
                    {gizliBicimle(gizli, kurusuBicimle(islem.tl_kurus))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Kutu>
    </div>
  );
}
