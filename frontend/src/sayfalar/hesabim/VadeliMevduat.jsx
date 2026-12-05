// Vadeli mevduat açma, canlı getiri önizleme, açık hesap takibi ve erken bozma kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { kullanilabilir, tarihBicimle } from '../../bicim.js';
// Vadeli hesap bozma onayı için uygulama içi onay penceresi içe aktarılır.
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { birincilDugme, girdiSinifi, HataKutusu, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { oranYuzdeBicimle, vadeliFaiz } from '../../faiz.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const GUN_SANIYE = 86_400;

const DURUM_ETIKETLERI = {
  ACIK: 'Açık',
  KAPANDI: 'Kapandı',
  BOZULDU: 'Bozuldu',
};

const DURUM_RENKLERI = {
  ACIK: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300',
  KAPANDI: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  BOZULDU: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

// Vadeli hesap durumunu (Açık, Kapandı, Bozuldu) renkli rozet olarak gösterir.
function DurumRozeti({ durum }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${DURUM_RENKLERI[durum] ?? ''}`}>
      {DURUM_ETIKETLERI[durum] ?? durum}
    </span>
  );
}

// Hesabım sayfasındaki vadeli mevduat yönetim kartı.
export default function VadeliMevduat({ vadeli, vadesiz, yenile }) {
  const gizli = useGizli();
  const [simdiSaniye] = useState(() => Math.floor(Date.now() / 1000));
  const [vadeGun, setVadeGun] = useState(null);
  const [tutar, setTutar] = useState('');
  const [formBekliyor, setFormBekliyor] = useState(false);
  const [formHata, setFormHata] = useState(null);
  const [formSonuc, setFormSonuc] = useState(null);
  const [bozulanId, setBozulanId] = useState(null);
  // Bozulacak vadeli hesap ve pencere içi hata durumu tutulur.
  const [bozulacak, setBozulacak] = useState(null);
  const [bozmaHata, setBozmaHata] = useState(null);
  const [listeHata, setListeHata] = useState(null);
  const [bozmaSonucu, setBozmaSonucu] = useState(null);

  const secenekler = vadeli?.secenekler ?? [];
  const hesaplar = vadeli?.hesaplar ?? [];
  const enAzKurus = vadeli?.en_az_kurus ?? 0;

  const seciliSecenek = secenekler.find((s) => s.vade_gun === vadeGun) ?? secenekler[0] ?? null;
  const tutarKurus = tutariKurusaCevir(tutar);
  const canliHesap =
    tutarKurus !== null && seciliSecenek
      ? vadeliFaiz(tutarKurus, seciliSecenek.yillik_faiz_onbinde, seciliSecenek.vade_gun, seciliSecenek.stopaj_onbinde)
      : null;
  const vadeTarihiSaniye = seciliSecenek ? simdiSaniye + seciliSecenek.vade_gun * GUN_SANIYE : null;

  const acikHesaplar = hesaplar.filter((h) => h.durum === 'ACIK');
  const gecmisHesaplar = hesaplar.filter((h) => h.durum !== 'ACIK');

  const vadeliAc = async (e) => {
    e.preventDefault();
    if (!seciliSecenek) {
      setFormHata('Vade seçenekleri yüklenemedi, lütfen tekrar deneyin.');
      return;
    }
    if (tutarKurus === null) {
      setFormHata('Geçerli bir tutar girin (ör. 10000 veya 2500,50).');
      return;
    }
    setFormBekliyor(true);
    setFormHata(null);
    setFormSonuc(null);
    try {
      const yanit = await apiGonder('/api/ben/vadeli', {
        tutar_kurus: tutarKurus,
        vade_gun: seciliSecenek.vade_gun,
      });
      setFormSonuc(yanit);
      if (yanit?.karar !== 'RET') setTutar('');
      await yenile();
    } catch (err) {
      setFormHata(err.message);
    } finally {
      setFormBekliyor(false);
    }
  };

  // Vadeli bozma işlemi tarayıcı confirm yerine uygulama içi onay penceresiyle başlatılır.
  const hesabiBoz = (hesap, beklenenBrutKurus) => {
    setBozmaHata(null);
    setBozulacak({ hesap, beklenenBrutKurus });
  };

  // Onaylanan vadeli hesabı vadesinden önce bozar ve sonucu günceller.
  const hesabiBozOnayla = async () => {
    if (!bozulacak) return;
    setBozulanId(bozulacak.hesap.hesap_id);
    setBozmaHata(null);
    setListeHata(null);
    setBozmaSonucu(null);
    try {
      const yanit = await apiGonder(`/api/ben/vadeli/${bozulacak.hesap.hesap_id}/boz`);
      setBozmaSonucu(yanit);
      await yenile();
      setBozulacak(null);
    } catch (err) {
      setBozmaHata(err.message);
    } finally {
      setBozulanId(null);
    }
  };

  return (
    <Kutu
      baslik="Vadeli mevduat"
      sag={
        acikHesaplar.length > 0 && (
          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
            {acikHesaplar.length} açık
          </span>
        )
      }
    >
      <div className="space-y-6">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Oranlar kurgusaldır; stopaj 6 aya kadar %17,5, 1 yıla kadar %15.
        </p>

        <form onSubmit={vadeliAc} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">Vade seçimi</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {secenekler.map((s) => {
                const secili = seciliSecenek?.vade_gun === s.vade_gun;
                return (
                  <button
                    key={s.vade_gun}
                    type="button"
                    aria-pressed={secili}
                    onClick={() => {
                      setVadeGun(s.vade_gun);
                      if (formHata) setFormHata(null);
                    }}
                    className={`min-h-14 rounded-2xl border px-3 py-2 text-left transition-colors ${
                      secili
                        ? 'border-teal-600 bg-teal-50 text-teal-950 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-100'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="block text-sm font-semibold">{s.vade_gun} gün</span>
                    <span className="block text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      Yıllık {oranYuzdeBicimle(s.yillik_faiz_onbinde)}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-1">
            <label htmlFor="vadeli-tutar-girdi" className="block text-sm text-slate-600 dark:text-slate-300">
              Tutar (TL)
            </label>
            <input
              id="vadeli-tutar-girdi"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Örn. 10000"
              value={tutar}
              onChange={(e) => {
                setTutar(e.target.value);
                if (formHata) setFormHata(null);
              }}
              aria-invalid={Boolean(formHata)}
              aria-describedby={formHata ? 'vadeli-form-hata' : undefined}
              className={girdiSinifi}
            />
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Vadesiz kullanılabilir bakiye:{' '}
              <span className="font-semibold tabular-nums">
                {gizliBicimle(gizli, kurusuBicimle(vadesiz ? kullanilabilir(vadesiz) : 0))}
              </span>
              {enAzKurus > 0 && ` · En az ${kurusuBicimle(enAzKurus)}`}
            </p>
          </div>

          {canliHesap && seciliSecenek && (
            <div
              role="status"
              className="space-y-2 rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-teal-800 dark:text-teal-300">
                <span>
                  {seciliSecenek.vade_gun} gün · Yıllık {oranYuzdeBicimle(seciliSecenek.yillik_faiz_onbinde)}
                </span>
                {vadeTarihiSaniye && <span>Vade tarihi: {tarihBicimle(vadeTarihiSaniye)}</span>}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-teal-800 dark:text-teal-300">Brüt faiz</dt>
                  <dd className="font-semibold tabular-nums">
                    {gizliBicimle(gizli, kurusuBicimle(canliHesap.brutFaizKurus))}
                  </dd>
                </div>
                <div>
                  <dt className="text-teal-800 dark:text-teal-300">
                    Stopaj ({oranYuzdeBicimle(seciliSecenek.stopaj_onbinde, true)})
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    −{gizliBicimle(gizli, kurusuBicimle(canliHesap.stopajKurus))}
                  </dd>
                </div>
                <div>
                  <dt className="text-teal-800 dark:text-teal-300">Net faiz</dt>
                  <dd className="font-semibold tabular-nums">
                    {gizliBicimle(gizli, kurusuBicimle(canliHesap.netFaizKurus))}
                  </dd>
                </div>
                <div>
                  <dt className="text-teal-800 dark:text-teal-300">Vade sonu toplam</dt>
                  <dd className="font-semibold tabular-nums">
                    {gizliBicimle(gizli, kurusuBicimle(canliHesap.vadeSonuToplamKurus))}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {formHata && (
            <div id="vadeli-form-hata">
              <HataKutusu mesaj={formHata} />
            </div>
          )}
          <SonucKutusu sonuc={formSonuc} />

          <button type="submit" disabled={formBekliyor || !seciliSecenek} className={birincilDugme}>
            {formBekliyor ? 'Açılıyor…' : 'Vadeli hesap aç'}
          </button>
        </form>

        {listeHata && <HataKutusu mesaj={listeHata} />}
        <SonucKutusu sonuc={bozmaSonucu} />

        <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Açık vadeli hesaplar</h3>
            {acikHesaplar.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Açık vadeli hesabın yok.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {acikHesaplar.map((h) => {
                  const beklenen = vadeliFaiz(h.anapara_kurus, h.yillik_faiz_onbinde, h.vade_gun, h.stopaj_onbinde);
                  const beklenenBrut = beklenen?.brutFaizKurus ?? 0;
                  const beklenenNet = beklenen?.netFaizKurus ?? 0;
                  const kalanGun = Math.max(0, Math.ceil((h.vade_sonu - simdiSaniye) / GUN_SANIYE));
                  return (
                    <li key={h.hesap_id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold tabular-nums">
                              {gizliBicimle(gizli, kurusuBicimle(h.anapara_kurus))}
                            </p>
                            <DurumRozeti durum={h.durum} />
                          </div>
                          <p className="font-mono text-xs text-slate-500 dark:text-slate-400">{h.numara}</p>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                            {h.vade_gun} gün · Yıllık {oranYuzdeBicimle(h.yillik_faiz_onbinde)} · Vade sonu{' '}
                            {tarihBicimle(h.vade_sonu)} ({kalanGun === 0 ? 'bugün doluyor' : `${kalanGun} gün kaldı`})
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right">
                            <p className="text-xs text-slate-500 dark:text-slate-400">Beklenen net faiz</p>
                            <p className="text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                              +{gizliBicimle(gizli, kurusuBicimle(beklenenNet))}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={bozulanId !== null}
                            onClick={() => hesabiBoz(h, beklenenBrut)}
                            className="min-h-11 rounded-full px-3 py-1.5 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/60"
                          >
                            {bozulanId === h.hesap_id ? 'Bozuluyor…' : 'Boz'}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {gecmisHesaplar.length > 0 && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Geçmiş vadeli hesaplar</h3>
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {gecmisHesaplar.map((h) => {
                  const netFaiz = Math.max(0, (h.brut_faiz_kurus ?? 0) - (h.stopaj_kurus ?? 0));
                  return (
                    <li key={h.hesap_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium tabular-nums">
                            {gizliBicimle(gizli, kurusuBicimle(h.anapara_kurus))}
                          </span>
                          <DurumRozeti durum={h.durum} />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {h.vade_gun} gün · {oranYuzdeBicimle(h.yillik_faiz_onbinde)} ·{' '}
                          {tarihBicimle(h.kapanis ?? h.vade_sonu)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                        {h.durum === 'KAPANDI'
                          ? `Net +${gizliBicimle(gizli, kurusuBicimle(netFaiz))}`
                          : 'Faizsiz kapandı'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
      {/* Vadeli mevduat erken bozma onay penceresi. */}
      <OnayPenceresi
        acik={bozulacak !== null}
        baslik="Vadeli hesabı boz"
        aciklama={
          bozulacak
            ? `${bozulacak.hesap.numara} numaralı vadeli hesabı vadesinden önce bozmak istediğinize emin misiniz? Bu işlemde beklenen brüt faiz getirisi kaybedilir ve yalnızca anaparanız vadesiz hesaba aktarılır.`
            : ''
        }
        ayrintilar={
          bozulacak
            ? [
                { etiket: 'Hesap numarası', deger: bozulacak.hesap.numara },
                { etiket: 'Anapara', deger: gizliBicimle(gizli, kurusuBicimle(bozulacak.hesap.anapara_kurus)) },
                {
                  etiket: 'Kaybedilecek brüt faiz',
                  deger: gizliBicimle(gizli, kurusuBicimle(bozulacak.beklenenBrutKurus)),
                },
              ]
            : null
        }
        onaylaMetni="Hesabı boz"
        tehlikeli
        bekliyor={bozulanId !== null}
        hata={bozmaHata}
        onayla={hesabiBozOnayla}
        kapat={() => {
          if (bozulanId === null) {
            setBozulacak(null);
            setBozmaHata(null);
          }
        }}
      />
    </Kutu>
  );
}
