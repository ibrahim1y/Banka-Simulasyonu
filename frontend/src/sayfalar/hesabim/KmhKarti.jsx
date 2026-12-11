// Vadesiz hesaba bağlı ek hesap (KMH) açma, limit yönetimi, kullanım durumu ve faiz geçmişi kartı.
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { apiAl, apiGonder } from '../../api.js';
import {
  Kutu,
  HataKutusu,
  Yukleniyor,
  birincilDugme,
  ikincilDugme,
  girdiSinifi,
} from '../../bilesenler/ortak.jsx';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import { gizliBicimle, useGizli } from '../../gizli.js';

const ORAN_BICIM = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const LIRA_BICIM = new Intl.NumberFormat('tr-TR', {
  maximumFractionDigits: 0,
});

const oraniBicimle = (onbinde) => `%${ORAN_BICIM.format((onbinde ?? 0) / 100)}`;

const kurusuLiraMetnine = (kurus) => {
  if (!kurus || kurus <= 0) return '';
  return LIRA_BICIM.format(Math.round(kurus / 100));
};

function kullanimCubuguRengi(yuzde) {
  if (yuzde < 30) return 'bg-teal-600 dark:bg-teal-500';
  if (yuzde <= 70) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-rose-600 dark:bg-rose-500';
}

function LimitSecici({
  etiket,
  limitMetni,
  onLimitMetniDegis,
  enAzKurus,
  enYuksekKurus,
  adimKurus,
  tutarBicimle,
  hata,
}) {
  const girdiId = useId();
  const kaydiriciId = useId();
  const mevcutKurus = tutariKurusaCevir(limitMetni);
  const kaydiriciDegeri =
    mevcutKurus == null
      ? enAzKurus
      : Math.min(enYuksekKurus, Math.max(enAzKurus, mevcutKurus));

  return (
    <div className="space-y-3">
      <div>
        <label
          htmlFor={girdiId}
          className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200"
        >
          {etiket}
        </label>
        <div className="relative">
          <input
            id={girdiId}
            type="text"
            inputMode="numeric"
            value={limitMetni}
            onChange={(e) => onLimitMetniDegis(e.target.value)}
            placeholder={kurusuLiraMetnine(enYuksekKurus)}
            className={`${girdiSinifi} pr-12 tabular-nums text-slate-900 dark:text-slate-100`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-medium text-slate-500 dark:text-slate-400">
            TL
          </span>
        </div>
      </div>

      <div>
        <label htmlFor={kaydiriciId} className="sr-only">
          Limit kaydırıcısı
        </label>
        <input
          id={kaydiriciId}
          type="range"
          min={enAzKurus}
          max={enYuksekKurus}
          step={adimKurus}
          value={kaydiriciDegeri}
          disabled={enYuksekKurus <= enAzKurus}
          onChange={(e) => onLimitMetniDegis(kurusuLiraMetnine(Number(e.target.value)))}
          className="h-2 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-teal-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-800 dark:accent-teal-500"
        />
        <div className="mt-1 flex justify-between text-xs tabular-nums text-slate-500 dark:text-slate-400">
          <span>{tutarBicimle(enAzKurus)}</span>
          <span>{tutarBicimle(enYuksekKurus)}</span>
        </div>
      </div>

      {hata && <HataKutusu mesaj={hata} />}
    </div>
  );
}

export default function KmhKarti({ yenile }) {
  const gizli = useGizli();
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);
  const [limitMetni, setLimitMetni] = useState('');
  const [formHatasi, setFormHatasi] = useState(null);
  const [limitFormuAcik, setLimitFormuAcik] = useState(false);
  const [onay, setOnay] = useState(null);
  const [bekliyor, setBekliyor] = useState(false);
  const [onayHatasi, setOnayHatasi] = useState(null);

  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus ?? 0));

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/kmh')
      .then((yanit) => {
        if (iptal) return;
        setVeri(yanit);
        setHata(null);
        setLimitMetni(
          kurusuLiraMetnine(yanit.acik ? yanit.limit_kurus : yanit.en_yuksek_limit_kurus),
        );
      })
      .catch((err) => {
        if (iptal) return;
        setHata(err?.message || 'Ek hesap bilgileri alınamadı.');
      })
      .finally(() => {
        if (!iptal) setYukleniyor(false);
      });
    return () => {
      iptal = true;
    };
  }, []);

  const veriyiYenile = useCallback(async ({ sessiz = false } = {}) => {
    if (!sessiz) setYukleniyor(true);
    setHata(null);
    try {
      const yanit = await apiAl('/api/ben/kmh');
      setVeri(yanit);
      setLimitMetni(
        kurusuLiraMetnine(yanit.acik ? yanit.limit_kurus : yanit.en_yuksek_limit_kurus),
      );
    } catch (err) {
      setHata(err?.message || 'Ek hesap bilgileri alınamadı.');
    } finally {
      if (!sessiz) setYukleniyor(false);
    }
  }, []);

  const adimKurus = veri?.limit_adimi_kurus || 50000;
  const enAzKurus = veri?.en_az_limit_kurus ?? adimKurus;
  const enYuksekKurus = veri?.en_yuksek_limit_kurus ?? enAzKurus;

  const limitiDogrula = ({ guncelleme = false } = {}) => {
    const secilenKurus = tutariKurusaCevir(limitMetni);
    if (secilenKurus == null) {
      setFormHatasi('Geçerli bir limit tutarı girin.');
      return null;
    }
    if (secilenKurus < enAzKurus) {
      setFormHatasi(`Limit en az ${tutar(enAzKurus)} olabilir.`);
      return null;
    }
    if (secilenKurus > enYuksekKurus) {
      setFormHatasi(`Limit en fazla ${tutar(enYuksekKurus)} olabilir.`);
      return null;
    }
    if (secilenKurus % adimKurus !== 0) {
      setFormHatasi(`Limit ${kurusuBicimle(adimKurus)} katları olmalıdır.`);
      return null;
    }
    if (guncelleme && secilenKurus < (veri?.kullanilan_kurus ?? 0)) {
      setFormHatasi(`Yeni limit mevcut kullanımın (${tutar(veri.kullanilan_kurus)}) altında olamaz.`);
      return null;
    }
    if (guncelleme && secilenKurus === veri?.limit_kurus) {
      setFormHatasi('Yeni limit mevcut limitle aynı.');
      return null;
    }
    setFormHatasi(null);
    return secilenKurus;
  };

  const oranAyrintilari = () => [
    { etiket: 'Aylık faiz', deger: oraniBicimle(veri.aylik_faiz_onbinde) },
    { etiket: 'Vergi (KKDF+BSMV)', deger: oraniBicimle(veri.vergi_onbinde) },
    { etiket: 'Yıllık maliyet', deger: `~${oraniBicimle(veri.yillik_maliyet_onbinde)}` },
  ];

  const acmaOnayiAc = (e) => {
    e.preventDefault();
    const secilenKurus = limitiDogrula();
    if (secilenKurus == null) return;
    setOnayHatasi(null);
    setOnay({
      tur: 'ac',
      limitKurus: secilenKurus,
      baslik: 'Ek hesap (KMH) açılsın mı?',
      aciklama: 'Onayladığınızda vadesiz hesabınıza ek hesap limiti tanımlanır.',
      ayrintilar: [
        { etiket: 'Limit', deger: tutar(secilenKurus) },
        ...oranAyrintilari(),
      ],
      onaylaMetni: "KMH'yi aç",
      tehlikeli: false,
    });
  };

  const guncellemeOnayiAc = (e) => {
    e.preventDefault();
    const secilenKurus = limitiDogrula({ guncelleme: true });
    if (secilenKurus == null) return;
    setOnayHatasi(null);
    setOnay({
      tur: 'guncelle',
      limitKurus: secilenKurus,
      baslik: 'KMH limiti güncellensin mi?',
      aciklama: 'Yeni limit onayınızdan hemen sonra geçerli olur.',
      ayrintilar: [
        { etiket: 'Mevcut limit', deger: tutar(veri.limit_kurus) },
        { etiket: 'Yeni limit', deger: tutar(secilenKurus) },
        ...oranAyrintilari(),
      ],
      onaylaMetni: 'Limiti kaydet',
      tehlikeli: false,
    });
  };

  const kapatmaOnayiAc = () => {
    setOnayHatasi(null);
    setOnay({
      tur: 'kapat',
      limitKurus: 0,
      baslik: 'Ek hesap (KMH) kapatılsın mı?',
      aciklama: 'Ek hesabınız kapatıldığında vadesiz hesabınız eksi bakiyeye düşemez.',
      ayrintilar: [{ etiket: 'Mevcut limit', deger: tutar(veri.limit_kurus) }],
      onaylaMetni: "KMH'yi kapat",
      tehlikeli: true,
    });
  };

  const onayiKapat = () => {
    if (bekliyor) return;
    setOnay(null);
    setOnayHatasi(null);
  };

  const islemiOnayla = async () => {
    if (!onay || bekliyor) return;
    setBekliyor(true);
    setOnayHatasi(null);
    try {
      await apiGonder('/api/ben/kmh', { limit_kurus: onay.limitKurus });
      setOnay(null);
      setLimitFormuAcik(false);
      setFormHatasi(null);
      await veriyiYenile({ sessiz: true });
      yenile?.();
    } catch (err) {
      setOnayHatasi(err?.message || 'İşlem tamamlanamadı.');
    } finally {
      setBekliyor(false);
    }
  };

  const durumRozeti = veri ? (
    <span
      className={
        veri.acik
          ? 'rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
          : 'rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300'
      }
    >
      {veri.acik ? 'Açık' : 'Kapalı'}
    </span>
  ) : null;

  const kullanimYuzdesi =
    veri?.acik && veri.limit_kurus > 0
      ? Math.min(100, (veri.kullanilan_kurus / veri.limit_kurus) * 100)
      : 0;

  return (
    <Kutu baslik="Ek hesap (KMH)" sag={durumRozeti}>
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        Vadesiz hesabınız bakiyeniz bittiğinde limit kadar eksiye inebilir. Kullandığınız gün kadar
        faiz ödersiniz; faiz her ayın ilk günü geçen ayın gün sonu borçlarına işlenir. Ek hesaptaki
        para yatırıma aktarılamaz.
      </p>

      {yukleniyor && (
        <div className="mt-4">
          <Yukleniyor metin="Ek hesap bilgileri yükleniyor…" />
        </div>
      )}

      {!yukleniyor && hata && (
        <div className="mt-4">
          <HataKutusu mesaj={hata} tekrarDene={() => veriyiYenile()} />
        </div>
      )}

      {!yukleniyor && !hata && veri && (
        <div className="mt-5 space-y-5">
          {!veri.acik && !veri.uygun && (
            <div
              role="status"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
            >
              {veri.neden || 'Şu anda ek hesap açmaya uygun değilsiniz.'}
            </div>
          )}

          {!veri.acik && veri.uygun && (
            <form onSubmit={acmaOnayiAc} className="space-y-4">
              <p className="text-sm text-slate-700 dark:text-slate-200">
                Size açılabilecek en yüksek limit:{' '}
                <strong className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {tutar(enYuksekKurus)}
                </strong>
              </p>

              <LimitSecici
                etiket="Ek hesap limiti"
                limitMetni={limitMetni}
                onLimitMetniDegis={(deger) => {
                  setLimitMetni(deger);
                  setFormHatasi(null);
                }}
                enAzKurus={enAzKurus}
                enYuksekKurus={enYuksekKurus}
                adimKurus={adimKurus}
                tutarBicimle={tutar}
                hata={formHatasi}
              />

              <button type="submit" className={birincilDugme}>
                KMH&apos;yi aç
              </button>
            </form>
          )}

          {veri.acik && (
            <>
              <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Kullanılan tutar</p>
                    <p className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {tutar(veri.kullanilan_kurus)}
                      <span className="ml-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
                        / {tutar(veri.limit_kurus)}
                      </span>
                    </p>
                  </div>
                  <p className="text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200">
                    Kullanılabilir: <span className="font-semibold">{tutar(veri.kullanilabilir_kurus)}</span>
                  </p>
                </div>

                <div
                  role="progressbar"
                  aria-label="KMH limit kullanım oranı"
                  aria-valuenow={Math.round(kullanimYuzdesi)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                >
                  <div
                    className={`h-full rounded-full transition-all ${kullanimCubuguRengi(kullanimYuzdesi)}`}
                    style={{ width: `${kullanimYuzdesi}%` }}
                  />
                </div>
              </div>

              <dl className="space-y-2.5 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400">Aylık faiz</dt>
                  <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {oraniBicimle(veri.aylik_faiz_onbinde)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400">Vergi oranı</dt>
                  <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {oraniBicimle(veri.vergi_onbinde)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400">Yıllık maliyet</dt>
                  <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    ~{oraniBicimle(veri.yillik_maliyet_onbinde)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-600 dark:text-slate-400">
                    Bu ay şimdiye kadar işleyen faiz (tahmini)
                  </dt>
                  <dd className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {tutar(veri.bu_ay_tahakkuk_kurus)}
                  </dd>
                </div>
              </dl>

              {veri.bekleyen_kurus > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
                >
                  Limit dolu olduğu için alınamayan faiz:{' '}
                  <strong className="font-semibold tabular-nums">{tutar(veri.bekleyen_kurus)}</strong>
                </div>
              )}

              {veri.havuz_uyarisi && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
                >
                  <p>
                    Gelir Havuzu&apos;nuzda{' '}
                    <strong className="font-semibold tabular-nums">{tutar(veri.havuz_kurus ?? 0)}</strong>{' '}
                    duruyor. KMH faizi ödemek yerine Serbest Çalışan sayfasından havuzdan vadesize
                    aktarım yapabilirsiniz.
                  </p>
                  <Link
                    to="/serbest"
                    className="mt-2 inline-block font-semibold text-amber-950 underline hover:text-amber-800 dark:text-amber-100 dark:hover:text-amber-300"
                  >
                    Serbest Çalışan sayfasına git
                  </Link>
                </div>
              )}

              {limitFormuAcik ? (
                <form
                  onSubmit={guncellemeOnayiAc}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <LimitSecici
                    etiket="Yeni ek hesap limiti"
                    limitMetni={limitMetni}
                    onLimitMetniDegis={(deger) => {
                      setLimitMetni(deger);
                      setFormHatasi(null);
                    }}
                    enAzKurus={enAzKurus}
                    enYuksekKurus={enYuksekKurus}
                    adimKurus={adimKurus}
                    tutarBicimle={tutar}
                    hata={formHatasi}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={birincilDugme}>
                      Kaydet
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLimitFormuAcik(false);
                        setFormHatasi(null);
                        setLimitMetni(kurusuLiraMetnine(veri.limit_kurus));
                      }}
                      className={`${ikincilDugme} text-slate-700 dark:text-slate-200`}
                    >
                      Vazgeç
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLimitMetni(kurusuLiraMetnine(veri.limit_kurus));
                        setFormHatasi(null);
                        setLimitFormuAcik(true);
                      }}
                      className={`${ikincilDugme} text-slate-800 dark:text-slate-100`}
                    >
                      Limiti değiştir
                    </button>
                    <button
                      type="button"
                      disabled={veri.kullanilan_kurus > 0}
                      onClick={kapatmaOnayiAc}
                      className={`${ikincilDugme} text-rose-700 disabled:cursor-not-allowed dark:text-rose-300`}
                    >
                      KMH&apos;yi kapat
                    </button>
                  </div>
                  {veri.kullanilan_kurus > 0 && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Kapatmak için önce eksi bakiyeyi kapatın.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {veri.gecmis?.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Faiz geçmişi
              </h3>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">Dönem</th>
                      <th className="px-3 py-2 text-right font-medium">Ortalama kullanım</th>
                      <th className="px-3 py-2 text-right font-medium">Faiz</th>
                      <th className="px-3 py-2 text-right font-medium">Vergi</th>
                      <th className="px-3 py-2 text-right font-medium">Alınan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                    {veri.gecmis.map((satir, indeks) => (
                      <tr key={`${satir.donem}-${satir.zaman ?? indeks}`}>
                        <td className="whitespace-nowrap px-3 py-2 font-medium">{satir.donem}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {tutar(satir.ortalama_borc_kurus)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {tutar(satir.faiz_kurus)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {tutar(satir.vergi_kurus)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                          {tutar(satir.alinan_kurus)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">Oranlar kurgusaldır.</p>

      <OnayPenceresi
        acik={Boolean(onay)}
        baslik={onay?.baslik ?? ''}
        aciklama={onay?.aciklama}
        ayrintilar={onay?.ayrintilar}
        onaylaMetni={onay?.onaylaMetni}
        tehlikeli={Boolean(onay?.tehlikeli)}
        bekliyor={bekliyor}
        hata={onayHatasi}
        onayla={islemiOnayla}
        kapat={onayiKapat}
      />
    </Kutu>
  );
}
