// Gece saatlerinde yüksek tutarlı havale ve internet alışverişlerini engelleyen güvenlik kartı.
import { useEffect, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import {
  birincilDugme,
  girdiSinifi,
  HataKutusu,
  Kutu,
  Yukleniyor,
} from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const SAATLER = Array.from({ length: 24 }, (_, s) => s);

const HIZLI_ESIKLER = [
  { kurus: 0, metin: '0', etiket: 'Hepsini engelle' },
  { kurus: 100000, metin: '1000', etiket: '1.000 TL' },
  { kurus: 500000, metin: '5000', etiket: '5.000 TL' },
];

const TUR_ADLARI = {
  HAVALE: 'Havale',
  KART_HARCAMA: 'İnternet alışverişi',
};

const saatBicimle = (saat) => `${String(saat).padStart(2, '0')}:00`;

const kurustanGirdiMetni = (kurus) => {
  if (!kurus) return '0';
  if (kurus % 100 === 0) return String(kurus / 100);
  return (kurus / 100).toFixed(2).replace('.', ',');
};

// Sıfır TL (hepsini engelle) tutariKurusaCevir tarafından reddedildiği için ayrı ele alınır.
const esikMetniniKurusaCevir = (metin) => {
  const temiz = String(metin).trim().replace(/\s/g, '');
  if (/^0(?:[,.]0{1,2})?$/.test(temiz)) return 0;
  return tutariKurusaCevir(temiz);
};

const zamanBicimle = (zaman) => {
  const ms = typeof zaman === 'number' && zaman < 1e12 ? zaman * 1000 : zaman;
  return new Date(ms).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function GeceKilidiKarti() {
  const gizli = useGizli();
  const [yukleniyor, setYukleniyor] = useState(true);
  const [yuklemeHatasi, setYuklemeHatasi] = useState(null);
  const [durum, setDurum] = useState(null);

  const [aktif, setAktif] = useState(false);
  const [baslangicSaat, setBaslangicSaat] = useState(0);
  const [bitisSaat, setBitisSaat] = useState(7);
  const [esikMetin, setEsikMetin] = useState('1000');

  const [kaydediyor, setKaydediyor] = useState(false);
  const [kayitHatasi, setKayitHatasi] = useState(null);
  const [kayitMesaji, setKayitMesaji] = useState(null);

  const veriyiUygula = (veri) => {
    setDurum(veri);
    setAktif(Boolean(veri.aktif));
    setBaslangicSaat(Number(veri.baslangic_saat ?? 0));
    setBitisSaat(Number(veri.bitis_saat ?? 7));
    setEsikMetin(kurustanGirdiMetni(Number(veri.esik_kurus ?? 0)));
  };

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/gece-kilidi')
      .then((veri) => {
        if (iptal) return;
        veriyiUygula(veri);
        setYuklemeHatasi(null);
      })
      .catch((h) => {
        if (!iptal) setYuklemeHatasi(h.message);
      })
      .finally(() => {
        if (!iptal) setYukleniyor(false);
      });
    return () => {
      iptal = true;
    };
  }, []);

  const yenidenYukle = async () => {
    setYuklemeHatasi(null);
    try {
      const veri = await apiAl('/api/ben/gece-kilidi');
      veriyiUygula(veri);
    } catch (h) {
      setYuklemeHatasi(h.message);
    } finally {
      setYukleniyor(false);
    }
  };

  const ayniSaat = baslangicSaat === bitisSaat;
  const gecerliEsikKurus = esikMetniniKurusaCevir(esikMetin);

  const kaydet = async (e) => {
    e.preventDefault();
    setKayitHatasi(null);
    setKayitMesaji(null);

    if (ayniSaat) {
      setKayitHatasi('Başlangıç ve bitiş saati aynı olamaz.');
      return;
    }

    const [minEsik, maksEsik] = durum?.esik_araligi_kurus ?? [0, 10000000];
    if (gecerliEsikKurus === null || gecerliEsikKurus < minEsik || gecerliEsikKurus > maksEsik) {
      setKayitHatasi(
        `Eşik tutarı ${kurusuBicimle(minEsik)} ile ${kurusuBicimle(maksEsik)} arasında olmalıdır.`,
      );
      return;
    }

    setKaydediyor(true);
    try {
      await apiGonder('/api/ben/gece-kilidi', {
        aktif,
        baslangic_saat: baslangicSaat,
        bitis_saat: bitisSaat,
        esik_kurus: gecerliEsikKurus,
      });
      await yenidenYukle();
      setKayitMesaji('Gece kilidi ayarları kaydedildi.');
    } catch (h) {
      setKayitHatasi(h.message);
    } finally {
      setKaydediyor(false);
    }
  };

  const durumRozeti = durum ? (
    durum.su_an_kilitli ? (
      <span className="inline-block rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800 dark:bg-rose-900/50 dark:text-rose-300">
        Şu an kilitli
      </span>
    ) : durum.aktif ? (
      <span className="inline-block rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
        Açık
      </span>
    ) : (
      <span className="inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Kapalı
      </span>
    )
  ) : null;

  return (
    <div data-tanitim="gece-kilidi">
      <Kutu baslik="Gece kilidi" sag={durumRozeti}>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Seçtiğiniz saatler arasında belirlediğiniz tutarın üstündeki havaleler ve internet alışverişleri reddedilir.
          Hesabınız ele geçirilse bile gece büyük para çıkışı yapılamaz.
        </p>

        {yukleniyor ? (
          <div className="mt-4">
            <Yukleniyor />
          </div>
        ) : yuklemeHatasi && !durum ? (
          <div className="mt-4">
            <HataKutusu mesaj={yuklemeHatasi} tekrarDene={yenidenYukle} />
          </div>
        ) : (
          <>
            <form onSubmit={kaydet} className="mt-5 space-y-5">
              <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Gece kilidi durumu</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {aktif ? 'Belirlenen saatlerde eşik üstü işlemler engellenir.' : 'Şu an devre dışı.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={aktif}
                  aria-label="Gece kilidini aç veya kapat"
                  onClick={() => {
                    setAktif((onceki) => !onceki);
                    setKayitMesaji(null);
                  }}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    aktif
                      ? 'bg-teal-600 dark:bg-teal-500'
                      : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block size-5 transform rounded-full bg-white shadow-sm transition-transform dark:bg-slate-100 ${
                      aktif ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Başlangıç saati</span>
                  <select
                    value={baslangicSaat}
                    onChange={(e) => {
                      setBaslangicSaat(Number(e.target.value));
                      setKayitMesaji(null);
                    }}
                    className={girdiSinifi}
                  >
                    {SAATLER.map((saat) => (
                      <option key={saat} value={saat}>
                        {saatBicimle(saat)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Bitiş saati</span>
                  <select
                    value={bitisSaat}
                    onChange={(e) => {
                      setBitisSaat(Number(e.target.value));
                      setKayitMesaji(null);
                    }}
                    className={girdiSinifi}
                  >
                    {SAATLER.map((saat) => (
                      <option key={saat} value={saat}>
                        {saatBicimle(saat)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {ayniSaat && (
                <p
                  role="alert"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
                >
                  Başlangıç ve bitiş saati aynı olamaz. Farklı bir saat aralığı seçin.
                </p>
              )}

              <div className="space-y-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Eşik tutarı (TL)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={esikMetin}
                    onChange={(e) => {
                      setEsikMetin(e.target.value);
                      setKayitMesaji(null);
                    }}
                    placeholder="Örn. 1000"
                    className={girdiSinifi}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {HIZLI_ESIKLER.map((secenek) => {
                    const secili = gecerliEsikKurus === secenek.kurus;
                    return (
                      <button
                        key={secenek.kurus}
                        type="button"
                        onClick={() => {
                          setEsikMetin(secenek.metin);
                          setKayitMesaji(null);
                        }}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          secili
                            ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {secenek.etiket}
                      </button>
                    );
                  })}
                </div>
              </div>

              {kayitHatasi && <HataKutusu mesaj={kayitHatasi} />}
              {kayitMesaji && (
                <p
                  role="status"
                  className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-200"
                >
                  {kayitMesaji}
                </p>
              )}

              <div>
                <button type="submit" disabled={kaydediyor || ayniSaat} className={birincilDugme}>
                  {kaydediyor ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
              </div>
            </form>

            <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Son 30 günde engellenen işlem:{' '}
                <span className="tabular-nums text-teal-700 dark:text-teal-400">
                  {durum?.son_30_gun_engellenen ?? 0}
                </span>
              </p>

              {durum?.son_engellenenler?.length > 0 ? (
                <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/40">
                  {durum.son_engellenenler.map((kayit, indeks) => (
                    <li
                      key={`${kayit.zaman}-${indeks}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {TUR_ADLARI[kayit.tur] ?? kayit.tur}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {zamanBicimle(kayit.zaman)}
                          {kayit.aciklama ? ` · ${kayit.aciklama}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                        {gizliBicimle(gizli, kurusuBicimle(kayit.tutar_kurus))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Son 30 günde gece kilidine takılan işlem yok.
                </p>
              )}
            </div>
          </>
        )}
      </Kutu>
    </div>
  );
}
