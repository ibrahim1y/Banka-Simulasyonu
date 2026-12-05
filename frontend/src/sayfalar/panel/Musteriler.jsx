import { useEffect, useRef, useState } from 'react';
import { apiAl } from '../../api.js';
// Panel müşteri ayrıntısında sanal kart türü de ortak sözlükten etiketlenir.
import { KART_TURLERI, PROFILLER, etiket, kullanilabilir } from '../../bicim.js';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { girdiSinifi, HataKutusu, ikincilDugme, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
// Panel müşteri ayrıntısında kredi notu renkleri için yardımcı içe aktarılır.
import { notRengi } from '../../kredi.js';
import { kurusuBicimle } from '../../para.js';

// Müşteri arama. Yazmayı bıraktıktan kısa süre sonra arar; her tuşta sunucuya gitmez.
export function MusteriArama({ musteriSec }) {
  const [ara, setAra] = useState('');
  const [sonuclar, setSonuclar] = useState(null);
  const [hata, setHata] = useState(null);

  useEffect(() => {
    let iptal = false;
    const zamanlayici = setTimeout(() => {
      apiAl(`/api/panel/musteriler?adet=12&ara=${encodeURIComponent(ara)}`).then(
        (liste) => {
          if (iptal) return;
          setSonuclar(liste);
          setHata(null);
        },
        (e) => !iptal && setHata(e.message),
      );
    }, 300);
    return () => {
      iptal = true;
      clearTimeout(zamanlayici);
    };
  }, [ara]);

  return (
    <Kutu baslik="Müşteriler">
      <input
        type="search"
        value={ara}
        onChange={(e) => setAra(e.target.value)}
        placeholder="Ad, soyad, şehir veya hesap numarası"
        aria-label="Müşteri ara"
        className={girdiSinifi}
      />
      {hata && (
        <div className="mt-2">
          <HataKutusu mesaj={hata} />
        </div>
      )}
      {sonuclar === null && !hata && <Yukleniyor />}
      {sonuclar?.length === 0 && <p className="mt-2 text-sm text-slate-500">Eşleşen müşteri yok.</p>}
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {sonuclar?.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => musteriSec(m.id)}
              className="flex w-full items-center justify-between gap-2 rounded px-1 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {m.ad} {m.soyad}
                  {m.ziyaretci ? <span className="ml-1.5 rounded bg-teal-100 px-1 text-xs text-teal-800 dark:bg-teal-900 dark:text-teal-200">ziyaretçi</span> : null}
                </span>
                <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                  {m.sehir} · {etiket(PROFILLER, m.profil)} · {m.hesap_no}
                </span>
              </span>
              <span className="shrink-0 text-sm tabular-nums">{kurusuBicimle(m.bakiye_kurus)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Kutu>
  );
}

// Seçilen müşterinin ayrıntısı, ekranın üstünde açılan bir pencerede.
export function MusteriDetayi({ musteriId, kapat }) {
  const [detay, setDetay] = useState(null);
  const [hata, setHata] = useState(null);
  const kapatDugmesi = useRef(null);

  useEffect(() => {
    let iptal = false;
    apiAl(`/api/panel/musteriler/${musteriId}`).then(
      (d) => !iptal && setDetay(d),
      (e) => !iptal && setHata(e.message),
    );
    kapatDugmesi.current?.focus();
    const tus = (e) => e.key === 'Escape' && kapat();
    window.addEventListener('keydown', tus);
    return () => {
      iptal = true;
      window.removeEventListener('keydown', tus);
    };
  }, [musteriId, kapat]);

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 sm:p-8" onClick={kapat}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Müşteri ayrıntısı"
        onClick={(e) => e.stopPropagation()}
        className="acilir-gecis w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          {detay ? (
            <div>
              <h2 className="text-xl font-bold">
                {detay.ad} {detay.soyad}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {detay.sehir} · {detay.dogum_yili} doğumlu · {etiket(PROFILLER, detay.profil)}
                {detay.ziyaretci ? ' · ziyaretçinin müşterisi' : ''}
              </p>
            </div>
          ) : (
            <span />
          )}
          <button ref={kapatDugmesi} type="button" onClick={kapat} className={ikincilDugme}>
            Kapat
          </button>
        </div>
        {hata && <HataKutusu mesaj={hata} />}
        {!detay && !hata && <Yukleniyor />}
        {detay && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {detay.hesaplar.map((h) => (
                <div key={h.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {h.ad} · <span className="font-mono">{h.numara}</span>
                  </p>
                  <p className="text-lg font-semibold tabular-nums">
                    {/* Kredi kartı ve ihtiyaç kredisi hesapları eksi işaretsiz borç olarak gösterilir. */}
                    {h.tur === 'KREDI_KARTI'
                      ? `${kurusuBicimle(0 - h.bakiye_kurus)} borç`
                      : h.tur === 'KREDI'
                        ? `${kurusuBicimle(Math.max(0, 0 - h.bakiye_kurus))} kalan borç`
                        : kurusuBicimle(h.bakiye_kurus)}
                  </p>
                  {h.tur === 'KREDI_KARTI' && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Kullanılabilir: {kurusuBicimle(kullanilabilir(h))}</p>
                  )}
                </div>
              ))}
            </div>
            {/* Banka paneli müşteri ayrıntısında kredi notu ve küçük bileşen çubukları. */}
            {detay.kredi_notu && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Kredi notu</h3>
                  <div className="flex items-center gap-2">
                    <span className="font-baslik text-lg font-bold tabular-nums">
                      {detay.kredi_notu.skor}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        /{detay.kredi_notu.en_cok ?? 1900}
                      </span>
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${notRengi(detay.kredi_notu.etiket).rozet}`}
                    >
                      {detay.kredi_notu.etiket}
                    </span>
                  </div>
                </div>
                {detay.kredi_notu.bilesenler?.length > 0 && (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {detay.kredi_notu.bilesenler.map((b) => {
                      const yuzde = b.en_cok > 0 ? Math.min(100, Math.max(0, Math.round((b.puan / b.en_cok) * 100))) : 0;
                      return (
                        <li key={b.kod} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-slate-600 dark:text-slate-300">{b.ad}</span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {b.puan}/{b.en_cok}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={b.ad}
                            aria-valuenow={b.puan}
                            aria-valuemin={0}
                            aria-valuemax={b.en_cok}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                          >
                            <div
                              className={`h-full rounded-full ${notRengi(detay.kredi_notu.etiket).cubuk}`}
                              style={{ width: `${yuzde}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            <div>
              <h3 className="mb-1 text-sm font-semibold">Kartlar</h3>
              <ul className="space-y-1 text-sm">
                {detay.kartlar.map((k) => (
                  <li key={k.id} className="flex flex-wrap justify-between gap-2">
                    <span className="font-mono">{k.numara}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {/* Banka, kredi ve sanal kart etiketleri tek sözlükten gösterilir. */}
                      {etiket(KART_TURLERI, k.tur)} · {k.son_kullanma} · {k.durum === 'BLOKE' ? 'kapalı' : 'açık'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 text-sm font-semibold">Son işlemler</h3>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {detay.son_islemler.map((islem) => (
                  <IslemSatiri key={islem.id} islem={islem} musteriId={detay.id} />
                ))}
              </ul>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{detay.tanidiklar.length} tanıdık · kurgusal kişi</p>
          </div>
        )}
      </div>
    </div>
  );
}
