// Serbest çalışanlar için maaş kesintisiyle biriken izin fonu ve izin planlama kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import {
  birincilDugme,
  girdiSinifi,
  HataKutusu,
  ikincilDugme,
  Kutu,
} from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

const DURUM_ETIKETLERI = {
  PLANLI: {
    ad: 'Planlandı',
    sinif: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  },
  KULLANILDI: {
    ad: 'Kullanıldı',
    sinif: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  },
  IPTAL: {
    ad: 'İptal',
    sinif: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

const yarinTarihi = () => {
  const tarih = new Date();
  tarih.setDate(tarih.getDate() + 1);
  const yil = tarih.getFullYear();
  const ay = String(tarih.getMonth() + 1).padStart(2, '0');
  const gun = String(tarih.getDate()).padStart(2, '0');
  return `${yil}-${ay}-${gun}`;
};

const gunMetniBicimle = (gunMetni) => {
  if (!gunMetni) return '—';
  const [yil, ay, gun] = gunMetni.split('-').map(Number);
  return new Date(yil, ay - 1, gun).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const gunEkle = (gunMetni, ekGun) => {
  const [yil, ay, gun] = gunMetni.split('-').map(Number);
  const tarih = new Date(yil, ay - 1, gun + ekGun);
  return tarih.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
};

const unixTarihBicimle = (sn) =>
  new Date(sn * 1000).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

export default function SerbestIzinFonu({ izin, yenile }) {
  const gizli = useGizli();
  const yarin = yarinTarihi();

  const [acilisHafta, setAcilisHafta] = useState(2);
  const [ayarBekliyor, setAyarBekliyor] = useState(false);
  const [ayarHatasi, setAyarHatasi] = useState(null);

  const [baslangicGun, setBaslangicGun] = useState(yarin);
  const [planHafta, setPlanHafta] = useState(1);
  const [onayAcik, setOnayAcik] = useState(false);
  const [planBekliyor, setPlanBekliyor] = useState(false);
  const [planHatasi, setPlanHatasi] = useState(null);

  const [iptalEdilenId, setIptalEdilenId] = useState(null);
  const [listeHatasi, setListeHatasi] = useState(null);

  if (!izin) return null;

  const [minHafta, maksHafta] = izin.hedef_hafta_araligi ?? [1, 6];
  const haftaSecenekleri = Array.from(
    { length: Math.max(0, maksHafta - minHafta + 1) },
    (_, i) => minHafta + i,
  );

  const ayarKaydet = async (aktif, hedefHafta) => {
    setAyarHatasi(null);
    setAyarBekliyor(true);
    try {
      await apiGonder('/api/ben/serbest/izin-ayar', {
        aktif,
        hedef_hafta: hedefHafta,
      });
      await yenile();
    } catch (h) {
      setAyarHatasi(h.message);
    } finally {
      setAyarBekliyor(false);
    }
  };

  const etkinHedefHafta = izin.acik ? izin.hedef_hafta : acilisHafta;
  const etkinPlanHafta = Math.min(planHafta, Math.max(1, etkinHedefHafta));
  const planHaftaSecenekleri = Array.from(
    { length: Math.max(1, etkinHedefHafta) },
    (_, i) => i + 1,
  );

  const haftalikKurus =
    izin.acik && izin.hedef_hafta > 0 ? Math.round(izin.hedef_kurus / izin.hedef_hafta) : 0;
  const tahminiAktarimKurus = izin.acik
    ? Math.min(etkinPlanHafta * haftalikKurus, izin.bakiye_kurus)
    : 0;

  const izniPlanla = async () => {
    setPlanHatasi(null);
    setPlanBekliyor(true);
    try {
      await apiGonder('/api/ben/serbest/izinler', {
        baslangic_gun: baslangicGun,
        hafta: etkinPlanHafta,
      });
      setOnayAcik(false);
      await yenile();
    } catch (h) {
      setPlanHatasi(h.message);
    } finally {
      setPlanBekliyor(false);
    }
  };

  const izniIptalEt = async (id) => {
    setListeHatasi(null);
    setIptalEdilenId(id);
    try {
      await apiGonder(`/api/ben/serbest/izinler/${id}/iptal`);
      await yenile();
    } catch (h) {
      setListeHatasi(h.message);
    } finally {
      setIptalEdilenId(null);
    }
  };

  const ilerlemeYuzdesi =
    izin.acik && izin.hedef_kurus > 0
      ? Math.min(100, Math.round((izin.bakiye_kurus / izin.hedef_kurus) * 100))
      : 0;

  const karsilananHaftaMetni = izin.acik
    ? (izin.karsilanan_hafta_onda / 10).toFixed(1).replace('.', ',')
    : '0,0';

  const durumRozeti = izin.acik ? (
    izin.aktif ? (
      <span className="inline-block rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
        Aktif
      </span>
    ) : (
      <span className="inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Durduruldu
      </span>
    )
  ) : null;

  return (
    <div data-tanitim="serbest-izin">
      <Kutu baslik="İzin fonu" sag={durumRozeti}>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Serbest çalışanın ücretli izni yoktur. Her ay maaşınız ödendiğinde Gelir Havuzu&apos;ndan küçük bir pay izin
          fonuna ayrılır. İzne çıktığınız sabah izin haftalarının geliri fondan Gelir Havuzu&apos;na aktarılır;
          çalışmadığınız haftalarda da maaşınız aksamaz.
        </p>

        {!izin.acik ? (
          <div className="mt-5 space-y-4">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Yılda kaç hafta izin?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {haftaSecenekleri.map((hafta) => {
                  const secili = acilisHafta === hafta;
                  return (
                    <button
                      key={hafta}
                      type="button"
                      disabled={ayarBekliyor}
                      onClick={() => setAcilisHafta(hafta)}
                      className={`min-h-10 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                        secili
                          ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {hafta} hafta
                    </button>
                  );
                })}
              </div>
            </div>

            {ayarHatasi && <HataKutusu mesaj={ayarHatasi} />}

            <button
              type="button"
              disabled={ayarBekliyor}
              onClick={() => ayarKaydet(true, acilisHafta)}
              className={birincilDugme}
            >
              {ayarBekliyor ? 'Açılıyor…' : 'İzin fonunu aç'}
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {izin.izinde && (
              <div
                role="status"
                className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              >
                Şu an izindesiniz, iyi tatiller!
              </div>
            )}

            <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(izin.bakiye_kurus))} /{' '}
                  {gizliBicimle(gizli, kurusuBicimle(izin.hedef_kurus))}
                </p>
                <p className="text-sm font-medium text-teal-700 dark:text-teal-300">
                  {karsilananHaftaMetni} hafta karşılanıyor
                </p>
              </div>

              <div
                role="progressbar"
                aria-valuenow={ilerlemeYuzdesi}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="İzin fonu doluluk oranı"
                className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
              >
                <div
                  className="h-full rounded-full bg-teal-600 transition-all dark:bg-teal-500"
                  style={{ width: `${ilerlemeYuzdesi}%` }}
                />
              </div>

              <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
                Aylık pay:{' '}
                <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {gizliBicimle(gizli, kurusuBicimle(izin.aylik_pay_kurus))}
                </span>
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Yıllık izin hedefi</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {haftaSecenekleri.map((hafta) => {
                      const secili = izin.hedef_hafta === hafta;
                      return (
                        <button
                          key={hafta}
                          type="button"
                          disabled={ayarBekliyor || secili}
                          onClick={() => ayarKaydet(izin.aktif, hafta)}
                          className={`min-h-9 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                            secili
                              ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {hafta} hafta
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={ayarBekliyor}
                  onClick={() => ayarKaydet(!izin.aktif, izin.hedef_hafta)}
                  className={ikincilDugme}
                >
                  {ayarBekliyor ? 'Güncelleniyor…' : izin.aktif ? 'Fonu durdur' : 'Fonu başlat'}
                </button>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fonu durdurduğunuzda biriken tutar fonda kalır; yalnızca yeni maaşlardan pay ayrılmaz.
              </p>

              {ayarHatasi && <HataKutusu mesaj={ayarHatasi} />}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPlanHatasi(null);
                setOnayAcik(true);
              }}
              className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800"
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">İzin planla</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Başlangıç tarihi</span>
                  <input
                    type="date"
                    min={yarin}
                    required
                    value={baslangicGun}
                    onChange={(e) => setBaslangicGun(e.target.value)}
                    className={girdiSinifi}
                  />
                </label>

                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Süre</span>
                  <select
                    value={etkinPlanHafta}
                    onChange={(e) => setPlanHafta(Number(e.target.value))}
                    className={girdiSinifi}
                  >
                    {planHaftaSecenekleri.map((hafta) => (
                      <option key={hafta} value={hafta}>
                        {hafta} hafta
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <button type="submit" disabled={!baslangicGun} className={birincilDugme}>
                  İzin planla
                </button>
              </div>
            </form>

            <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Planlanan ve geçmiş izinler</h3>
              {listeHatasi && (
                <div className="mt-3">
                  <HataKutusu mesaj={listeHatasi} />
                </div>
              )}

              {izin.izinler?.length > 0 ? (
                <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/40">
                  {izin.izinler.map((kayit) => {
                    const rozet = DURUM_ETIKETLERI[kayit.durum] ?? {
                      ad: kayit.durum,
                      sinif: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                    };
                    return (
                      <li
                        key={kayit.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {unixTarihBicimle(kayit.baslangic)} – {unixTarihBicimle(kayit.bitis)}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                            <span>{kayit.hafta} hafta</span>
                            <span className={`inline-block rounded-full px-2 py-0.5 font-semibold ${rozet.sinif}`}>
                              {rozet.ad}
                            </span>
                            {kayit.durum === 'KULLANILDI' && kayit.odenen_kurus > 0 && (
                              <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                {gizliBicimle(gizli, kurusuBicimle(kayit.odenen_kurus))} aktarıldı
                              </span>
                            )}
                          </div>
                        </div>

                        {kayit.durum === 'PLANLI' && (
                          <button
                            type="button"
                            disabled={iptalEdilenId === kayit.id}
                            onClick={() => izniIptalEt(kayit.id)}
                            className="rounded-full bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:bg-rose-950 dark:text-rose-300 dark:hover:bg-rose-900/60"
                          >
                            {iptalEdilenId === kayit.id ? 'İptal ediliyor…' : 'İptal et'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Henüz planlanmış bir izniniz yok.</p>
              )}
            </div>
          </div>
        )}
      </Kutu>

      <OnayPenceresi
        acik={onayAcik}
        baslik="İzin planını onayla"
        aciklama="İzne çıktığınız sabah, planladığınız haftaların tutarı izin fonundan Gelir Havuzu'na aktarılır."
        ayrintilar={[
          { etiket: 'Başlangıç', deger: gunMetniBicimle(baslangicGun) },
          { etiket: 'Bitiş', deger: baslangicGun ? gunEkle(baslangicGun, etkinPlanHafta * 7) : '—' },
          { etiket: 'Süre', deger: `${etkinPlanHafta} hafta` },
          {
            etiket: 'Fondan aktarılacak',
            deger: `≈ ${gizliBicimle(gizli, kurusuBicimle(tahminiAktarimKurus))}`,
          },
        ]}
        onaylaMetni="İzni planla"
        bekliyor={planBekliyor}
        hata={planHatasi}
        onayla={izniPlanla}
        kapat={() => setOnayAcik(false)}
      />
    </div>
  );
}
