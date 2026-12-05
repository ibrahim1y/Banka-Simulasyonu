// Seçilen kartın internet izni, günlük limit, geçici kapatma/açma ve sanal kart silme ayarları ekranı.
import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { apiGonder } from '../../api.js';
import { KART_TURLERI, etiket } from '../../bicim.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { HataKutusu, Kutu, birincilDugme, girdiSinifi, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
// Limit hata metnindeki tutarlar gizlilik modunda maskelenir.
import { tutarlariGizle } from '../../kredi.js';
import { kartDurumBilgisi, kartNumarasiMaskele, kartSonDortHane, kartSuresiDolmusMu } from '../../kartlar.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';

export default function KartAyarlari() {
  const { kartId } = useParams();
  const { ben, yenile } = useOutletContext();
  const navigate = useNavigate();
  const gizli = useGizli();

  const kart = ben.kartlar.find(
    (k) => String(k.id) === String(kartId) && !(k.tur === 'SANAL' && k.durum === 'BLOKE'),
  );

  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [limitAcik, setLimitAcik] = useState(false);
  const [limitMetin, setLimitMetin] = useState('');
  const [limitHata, setLimitHata] = useState(null);
  const [kapatOnayAcik, setKapatOnayAcik] = useState(false);
  const [kapatHata, setKapatHata] = useState(null);
  const [silOnayAcik, setSilOnayAcik] = useState(false);
  const [silHata, setSilHata] = useState(null);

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

  const suresiDolmus = kartSuresiDolmusMu(kart);
  const durum = kartDurumBilgisi(kart);
  const internetAcik = Boolean(kart.internet_izni);
  const aralik = ben.kart_limit_araligi;
  const enAz = aralik?.en_az_kurus;
  const enCok = aralik?.en_cok_kurus?.[kart.tur];

  // İnternet izni veya günlük limit değişikliğini sunucuya kaydeder.
  const ayarKaydet = async (ayar) => {
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/ayar`, ayar);
      await yenile();
      return true;
    } catch (e) {
      setHata(e.message);
      return false;
    } finally {
      setBekliyor(false);
    }
  };

  // Yeni günlük harcama limitini doğrulayıp kaydeder.
  const limitiKaydet = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(limitMetin);
    if (kurus === null || (enAz && kurus < enAz) || (enCok && kurus > enCok)) {
      setLimitHata(`Limit ${kurusuBicimle(enAz ?? 1)} ile ${kurusuBicimle(enCok ?? kurus ?? 0)} arasında olmalı.`);
      return;
    }
    setLimitHata(null);
    if (await ayarKaydet({ gunluk_limit_kurus: kurus })) {
      setLimitAcik(false);
    }
  };

  // Kartı geçici olarak kullanıma kapatma onayını uygular.
  const kartiKapatOnayla = async () => {
    setBekliyor(true);
    setKapatHata(null);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/durum`, { durum: 'BLOKE' });
      await yenile();
      setKapatOnayAcik(false);
    } catch (e) {
      setKapatHata(e.message);
    } finally {
      setBekliyor(false);
    }
  };

  // Kapalı kartı yeniden kullanıma açar.
  const kartiAc = async () => {
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/durum`, { durum: 'AKTIF' });
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setBekliyor(false);
    }
  };

  // Sanal kartı kalıcı olarak siler ve kredi kartları ekranına döner.
  const sanalKartiSilOnayla = async () => {
    setBekliyor(true);
    setSilHata(null);
    setHata(null);
    try {
      await apiGonder(`/api/ben/sanal-kart/${kart.id}/sil`);
      await yenile();
      setSilOnayAcik(false);
      navigate('/kartlar/kredi', { replace: true });
    } catch (e) {
      setSilHata(e.message);
    } finally {
      setBekliyor(false);
    }
  };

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
          baslik="Kart ayarları"
          aciklama={`${etiket(KART_TURLERI, kart.tur)} · ${kartSonDortHane(kart.numara)}`}
          okunmamis={ben.okunmamis_bildirim}
          yenile={yenile}
        />
      </div>

      {hata && <HataKutusu mesaj={hata} />}

      {suresiDolmus ? (
        <Kutu>
          <p className="text-sm text-slate-600 dark:text-slate-300">Süresi dolmuş kartın ayarları değiştirilemez.</p>
        </Kutu>
      ) : (
        <div className="space-y-6">
          {/* İnternet alışverişi izni ve günlük harcama limiti ayarları. */}
          <Kutu baslik="Harcama izinleri ve limit">
            <div className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
              {kart.tur !== 'SANAL' && (
                <div className="flex items-center justify-between gap-4 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p id={`internet-${kart.id}`} className="font-semibold">
                      İnternet alışverişi
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Kapalıyken e-ticaret harcamaları reddedilir; mağaza harcamaları etkilenmez.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={internetAcik}
                    aria-labelledby={`internet-${kart.id}`}
                    disabled={bekliyor}
                    onClick={() => ayarKaydet({ internet_izni: !internetAcik })}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                      internetAcik ? 'bg-teal-700 dark:bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 size-5 rounded-full bg-white transition-transform ${
                        internetAcik ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>
              )}

              <div className="py-3 first:pt-0 last:pb-0">
                {limitAcik ? (
                  <form onSubmit={limitiKaydet} className="space-y-2.5">
                    <label className="block font-semibold" htmlFor={`limit-${kart.id}`}>
                      Yeni günlük limit (TL)
                    </label>
                    <input
                      id={`limit-${kart.id}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={limitMetin}
                      onChange={(e) => setLimitMetin(e.target.value)}
                      aria-invalid={Boolean(limitHata)}
                      aria-describedby={limitHata ? `limit-hata-${kart.id}` : undefined}
                      className={girdiSinifi}
                      placeholder={enCok && !gizli ? `En fazla ${kurusuBicimle(enCok)}` : ''}
                    />
                    {limitHata && (
                      <p id={`limit-hata-${kart.id}`} role="alert" className="text-rose-700 dark:text-rose-300">
                        {tutarlariGizle(gizli, limitHata)}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={bekliyor} className={birincilDugme}>
                        Kaydet
                      </button>
                      <button type="button" onClick={() => setLimitAcik(false)} className={ikincilDugme}>
                        Vazgeç
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">Günlük harcama limiti</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mevcut limit:{' '}
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {gizliBicimle(gizli, kurusuBicimle(kart.gunluk_limit_kurus))}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLimitMetin(String(kart.gunluk_limit_kurus / 100));
                        setLimitHata(null);
                        setLimitAcik(true);
                      }}
                      className={ikincilDugme}
                    >
                      Değiştir
                    </button>
                  </div>
                )}
              </div>
            </div>
          </Kutu>

          {/* Fiziksel kartlarda geçici kapatma/açma, sanal kartta kalıcı silme işlemi. */}
          <Kutu baslik={kart.tur === 'SANAL' ? 'Sanal kartı sil' : 'Kart durumu'}>
            {kart.tur === 'SANAL' ? (
              <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
                <p className="max-w-lg text-slate-600 dark:text-slate-300">
                  Sanal kartı sildiğinizde bir daha kullanılamaz; isterseniz Kredi kartları ekranından yeni bir sanal kart oluşturabilirsiniz.
                </p>
                <button
                  type="button"
                  disabled={bekliyor}
                  onClick={() => {
                    setSilHata(null);
                    setSilOnayAcik(true);
                  }}
                  className="min-h-11 rounded-full bg-rose-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-800 disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-700"
                >
                  Kartı sil
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Kullanım durumu</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${durum.acikRozetSinifi}`}>
                      {durum.etiket}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {kart.durum === 'AKTIF'
                      ? 'Kartı geçici olarak kapattığınızda yeni harcamalar reddedilir; istediğiniz zaman yeniden açabilirsiniz.'
                      : 'Kartınız şu an kullanıma kapalı. Yeniden harcama yapmak için kartı açabilirsiniz.'}
                  </p>
                </div>
                {kart.durum === 'AKTIF' ? (
                  <button
                    type="button"
                    disabled={bekliyor}
                    onClick={() => {
                      setKapatHata(null);
                      setKapatOnayAcik(true);
                    }}
                    className="min-h-11 rounded-full bg-rose-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-800 disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-700"
                  >
                    Kartı kapat
                  </button>
                ) : (
                  <button type="button" disabled={bekliyor} onClick={kartiAc} className={birincilDugme}>
                    {bekliyor ? 'Açılıyor…' : 'Kartı aç'}
                  </button>
                )}
              </div>
            )}
          </Kutu>
        </div>
      )}

      {/* Kartı geçici olarak kapatma onay penceresi. */}
      <OnayPenceresi
        acik={kapatOnayAcik}
        baslik="Kartı kullanıma kapat"
        aciklama="Kartınız geçici olarak kullanıma kapatılacak. Kapalıyken kartla ödeme yapılamaz; istediğiniz zaman yeniden açabilirsiniz."
        ayrintilar={[
          { etiket: 'Kart', deger: `${etiket(KART_TURLERI, kart.tur)}` },
          { etiket: 'Kart numarası', deger: kartNumarasiMaskele(kart.numara) },
        ]}
        onaylaMetni="Kartı kapat"
        tehlikeli
        bekliyor={bekliyor}
        hata={kapatHata}
        onayla={kartiKapatOnayla}
        kapat={() => {
          if (!bekliyor) {
            setKapatOnayAcik(false);
            setKapatHata(null);
          }
        }}
      />

      {/* Sanal kart silme onay penceresi. */}
      <OnayPenceresi
        acik={silOnayAcik}
        baslik="Sanal kartı sil"
        aciklama="Bu sanal kart silinecek ve bir daha kullanılamayacak. İstersen daha sonra yenisini oluşturabilirsin."
        ayrintilar={[
          { etiket: 'Kart numarası', deger: kartNumarasiMaskele(kart.numara) },
          { etiket: 'Günlük limit', deger: gizliBicimle(gizli, kurusuBicimle(kart.gunluk_limit_kurus)) },
        ]}
        onaylaMetni="Kartı sil"
        tehlikeli
        bekliyor={bekliyor}
        hata={silHata}
        onayla={sanalKartiSilOnayla}
        kapat={() => {
          if (!bekliyor) {
            setSilOnayAcik(false);
            setSilHata(null);
          }
        }}
      />
    </div>
  );
}
