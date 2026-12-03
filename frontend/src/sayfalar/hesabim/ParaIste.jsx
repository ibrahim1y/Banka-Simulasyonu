// Para isteme, hesap bölüştürme ve gelen/giden istek yönetimi kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { bolusmePayi, hesapNoTemizle, istekleriSirala } from '../../odemeler.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const EN_FAZLA_KISI = 10;

const DURUM_ETIKETLERI = {
  BEKLIYOR: 'Bekliyor',
  ODENDI: 'Ödendi',
  REDDEDILDI: 'Reddedildi',
  IPTAL: 'Geri alındı',
};

const DURUM_RENKLERI = {
  BEKLIYOR: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  ODENDI: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  REDDEDILDI: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  IPTAL: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function DurumRozeti({ durum }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${DURUM_RENKLERI[durum] ?? ''}`}>
      {DURUM_ETIKETLERI[durum] ?? durum}
    </span>
  );
}

export default function ParaIste({ ben, istekler, yenile }) {
  const gizli = useGizli();
  const [seciliTanidiklar, setSeciliTanidiklar] = useState([]);
  const [elleEklenenler, setElleEklenenler] = useState([]);
  const [hesapGirdi, setHesapGirdi] = useState('');
  const [tutar, setTutar] = useState('');
  const [kendisiDahil, setKendisiDahil] = useState(false);
  const [aciklama, setAciklama] = useState(ben.havale_aciklamalari[0] ?? '');
  const [formBekliyor, setFormBekliyor] = useState(false);
  const [formHata, setFormHata] = useState(null);
  const [formBilgi, setFormBilgi] = useState(null);
  const [islemBekleyen, setIslemBekleyen] = useState(null);
  const [listeHata, setListeHata] = useState(null);
  const [odemeSonucu, setOdemeSonucu] = useState(null);

  const seciliNolar = [...seciliTanidiklar, ...elleEklenenler];
  const gelen = istekleriSirala(istekler?.gelen);
  const giden = istekleriSirala(istekler?.giden);
  const bekleyenGelenSayisi = gelen.filter((i) => i.durum === 'BEKLIYOR').length;

  const tanidikDegistir = (hesapNo) => {
    setFormHata(null);
    setFormBilgi(null);
    setSeciliTanidiklar((onceki) => {
      if (onceki.includes(hesapNo)) return onceki.filter((h) => h !== hesapNo);
      if (onceki.length + elleEklenenler.length >= EN_FAZLA_KISI) {
        setFormHata(`En fazla ${EN_FAZLA_KISI} kişi seçebilirsiniz.`);
        return onceki;
      }
      return [...onceki, hesapNo];
    });
  };

  const hesapEkle = () => {
    const temiz = hesapNoTemizle(hesapGirdi);
    if (!temiz) return;
    if (seciliNolar.includes(temiz)) {
      setFormHata('Bu hesap numarası zaten eklendi.');
      return;
    }
    if (seciliNolar.length >= EN_FAZLA_KISI) {
      setFormHata(`En fazla ${EN_FAZLA_KISI} kişi seçebilirsiniz.`);
      return;
    }
    setFormHata(null);
    setFormBilgi(null);
    setElleEklenenler((onceki) => [...onceki, temiz]);
    setHesapGirdi('');
  };

  const elleEkleneniKaldir = (hesapNo) => {
    setElleEklenenler((onceki) => onceki.filter((h) => h !== hesapNo));
  };

  const tutarKurus = tutariKurusaCevir(tutar);
  const pay = tutarKurus !== null && seciliNolar.length > 0 ? bolusmePayi(tutarKurus, seciliNolar.length, kendisiDahil) : null;

  const istegiGonder = async (e) => {
    e.preventDefault();
    if (seciliNolar.length === 0) {
      setFormHata('En az bir kişi seçin veya hesap numarası ekleyin.');
      return;
    }
    if (tutarKurus === null) {
      setFormHata('Geçerli bir tutar girin (ör. 300 veya 150,50).');
      return;
    }
    setFormBekliyor(true);
    setFormHata(null);
    setFormBilgi(null);
    try {
      await apiGonder('/api/ben/istekler', {
        hesap_nolar: seciliNolar,
        toplam_kurus: tutarKurus,
        aciklama,
        kendisi_dahil: kendisiDahil,
      });
      await yenile();
      setSeciliTanidiklar([]);
      setElleEklenenler([]);
      setTutar('');
      setKendisiDahil(false);
      setFormBilgi(`${seciliNolar.length} kişiye para isteği gönderildi.`);
    } catch (err) {
      setFormHata(err.message);
    } finally {
      setFormBekliyor(false);
    }
  };

  const yanitla = async (istekId, ode) => {
    setIslemBekleyen(istekId);
    setListeHata(null);
    setOdemeSonucu(null);
    try {
      const sonuc = await apiGonder(`/api/ben/istekler/${istekId}/yanitla`, { ode });
      if (sonuc) setOdemeSonucu(sonuc);
      await yenile();
    } catch (err) {
      setListeHata(err.message);
    } finally {
      setIslemBekleyen(null);
    }
  };

  const iptalEt = async (istekId) => {
    setIslemBekleyen(istekId);
    setListeHata(null);
    setOdemeSonucu(null);
    try {
      await apiGonder(`/api/ben/istekler/${istekId}/iptal`);
      await yenile();
    } catch (err) {
      setListeHata(err.message);
    } finally {
      setIslemBekleyen(null);
    }
  };

  return (
    <Kutu
      baslik="Para iste"
      sag={
        bekleyenGelenSayisi > 0 && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            {bekleyenGelenSayisi} bekleyen
          </span>
        )
      }
    >
      <div className="space-y-6">
        <form onSubmit={istegiGonder} className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Tanıdıklarından veya başka hesaplardan tek seferde para iste ya da hesabı bölüştür. Sanal kişiler para isteğini ertesi gün yanıtlar.
          </p>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Kişiler ({seciliNolar.length}/{EN_FAZLA_KISI})
            </legend>
            {ben.tanidiklar.length > 0 && (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {ben.tanidiklar.map((t) => {
                  const secili = seciliTanidiklar.includes(t.hesap_no);
                  return (
                    <label
                      key={t.id}
                      className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors ${
                        secili
                          ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/50'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={secili}
                        onChange={() => tanidikDegistir(t.hesap_no)}
                        className="size-4 shrink-0 accent-teal-700"
                      />
                      <span className="min-w-0 truncate">
                        <span className="font-medium">
                          {t.ad} {t.soyad}
                        </span>
                        <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">{t.hesap_no}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                aria-label="Başka hesap numarası"
                placeholder="Başka hesap no (ör. SIM-1000-000123)"
                value={hesapGirdi}
                onChange={(e) => {
                  setHesapGirdi(e.target.value);
                  if (formHata) setFormHata(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    hesapEkle();
                  }
                }}
                className={`${girdiSinifi} font-mono`}
              />
              <button type="button" onClick={hesapEkle} className={`${ikincilDugme} shrink-0`}>
                Ekle
              </button>
            </div>

            {elleEklenenler.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {elleEklenenler.map((no) => (
                  <span
                    key={no}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-mono text-xs dark:bg-slate-800"
                  >
                    {no}
                    <button
                      type="button"
                      onClick={() => elleEkleneniKaldir(no)}
                      aria-label={`${no} hesabını kaldır`}
                      className="font-sans text-slate-500 hover:text-rose-700 dark:text-slate-400 dark:hover:text-rose-300"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm text-slate-600 dark:text-slate-300">Toplam tutar (TL)</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                placeholder="Örn. 600,00"
                value={tutar}
                onChange={(e) => {
                  setTutar(e.target.value);
                  if (formHata) setFormHata(null);
                }}
                aria-invalid={Boolean(formHata)}
                aria-describedby={formHata ? 'para-iste-hata' : undefined}
                className={girdiSinifi}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-slate-600 dark:text-slate-300">Açıklama</span>
              <select value={aciklama} onChange={(e) => setAciklama(e.target.value)} className={girdiSinifi}>
                {ben.havale_aciklamalari.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={kendisiDahil}
              onChange={(e) => setKendisiDahil(e.target.checked)}
              className="size-4 shrink-0 accent-teal-700"
            />
            <span>Hesabı bölüştür (ben de dahilim)</span>
          </label>

          {pay && (
            <p
              role="status"
              className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200"
            >
              {kendisiDahil ? (
                <>
                  {pay.toplamKisi} kişi bölüşüyor · Kişi başı{' '}
                  <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(pay.payKurus))}</span>
                  {pay.kalanKurus > 0 && ` (senin payın ${gizliBicimle(gizli, kurusuBicimle(pay.kendiPayiKurus))})`}
                </>
              ) : seciliNolar.length === 1 ? (
                <>
                  1 kişiden <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(tutarKurus))}</span> istenecek.
                </>
              ) : (
                <>
                  {seciliNolar.length} kişiden isteniyor · Kişi başı{' '}
                  <span className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(pay.payKurus))}</span>
                  {pay.kalanKurus > 0 && ` (ilk kişiye ${gizliBicimle(gizli, kurusuBicimle(pay.ilkKisiPayiKurus))})`}
                </>
              )}
            </p>
          )}

          {formHata && (
            <div id="para-iste-hata">
              <HataKutusu mesaj={formHata} />
            </div>
          )}
          {formBilgi && (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              {formBilgi}
            </p>
          )}

          <button type="submit" disabled={formBekliyor} className={birincilDugme}>
            {formBekliyor ? 'Gönderiliyor…' : 'Para iste'}
          </button>
        </form>

        {listeHata && <HataKutusu mesaj={listeHata} />}
        <SonucKutusu sonuc={odemeSonucu} />

        <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Gelen istekler</h3>
            {gelen.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Gelen para isteği yok.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {gelen.map((i) => (
                  <li key={i.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{i.karsi_taraf}</p>
                        <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                          {i.aciklama} · {zamanBicimle(i.olusturma)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(i.tutar_kurus))}</p>
                        <DurumRozeti durum={i.durum} />
                      </div>
                    </div>
                    {i.durum === 'BEKLIYOR' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={islemBekleyen !== null}
                          onClick={() => yanitla(i.id, true)}
                          className="min-h-11 rounded-full bg-teal-700 px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-700"
                        >
                          {islemBekleyen === i.id ? 'İşleniyor…' : 'Öde'}
                        </button>
                        <button
                          type="button"
                          disabled={islemBekleyen !== null}
                          onClick={() => yanitla(i.id, false)}
                          className={ikincilDugme}
                        >
                          Reddet
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Giden istekler</h3>
            {giden.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Gönderdiğin para isteği yok.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {giden.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{i.karsi_taraf}</p>
                      <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                        {i.aciklama} · {zamanBicimle(i.olusturma)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(i.tutar_kurus))}</p>
                        <DurumRozeti durum={i.durum} />
                      </div>
                      {i.durum === 'BEKLIYOR' && (
                        <button
                          type="button"
                          disabled={islemBekleyen !== null}
                          onClick={() => iptalEt(i.id)}
                          className="min-h-11 rounded-full px-3 py-1.5 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/60"
                        >
                          {islemBekleyen === i.id ? 'İptal…' : 'Geri al'}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Kutu>
  );
}
