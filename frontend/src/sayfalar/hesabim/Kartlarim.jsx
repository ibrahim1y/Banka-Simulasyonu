import { useState } from 'react';
import { apiGonder } from '../../api.js';
// Sanal kart dahil kart türü etiketleri ortak sözlükten alınır.
import { KART_TURLERI, etiket } from '../../bicim.js';
// Sanal kart silme onayı ve gizlilik maskelemesi için bileşenler içe aktarılır.
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { HataKutusu, Kutu, birincilDugme, girdiSinifi } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const buAy = () => {
  const simdi = new Date();
  return `${simdi.getFullYear()}-${String(simdi.getMonth() + 1).padStart(2, '0')}`;
};

// Kartın ayarları: internet alışverişi izni ve müşterinin kendi belirlediği günlük limit.
// Kapalı internet izniyle e-ticaret harcaması reddedilir; mağazada kart kullanılmaya devam eder.
function KartAyarlari({ kart, aralik, kaydet, bekliyor }) {
  const [limitAcik, setLimitAcik] = useState(false);
  const [limit, setLimit] = useState('');
  const [hata, setHata] = useState(null);
  const enCok = aralik?.en_cok_kurus?.[kart.tur];
  const enAz = aralik?.en_az_kurus;
  const internetAcik = Boolean(kart.internet_izni);

  const limitiKaydet = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(limit);
    if (kurus === null || (enAz && kurus < enAz) || (enCok && kurus > enCok)) {
      setHata(`Limit ${kurusuBicimle(enAz ?? 1)} ile ${kurusuBicimle(enCok ?? kurus ?? 0)} arasında olmalı.`);
      return;
    }
    setHata(null);
    if (await kaydet(kart, { gunluk_limit_kurus: kurus })) setLimitAcik(false);
  };

  return (
    <div className="mt-2 space-y-3 rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
      {/* Sanal kart yalnızca internette geçerli olduğu için internet izni anahtarı gösterilmez. */}
      {kart.tur !== 'SANAL' && (
        <div className="flex items-center justify-between gap-3">
          <span id={`internet-${kart.id}`}>İnternet alışverişi</span>
          <button
            type="button"
            role="switch"
            aria-checked={internetAcik}
            aria-labelledby={`internet-${kart.id}`}
            disabled={bekliyor}
            onClick={() => kaydet(kart, { internet_izni: !internetAcik })}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${internetAcik ? 'bg-teal-700 dark:bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'}`}
          >
            <span
              className={`absolute top-1 left-1 size-5 rounded-full bg-white transition-transform ${internetAcik ? 'translate-x-5' : ''}`}
            />
          </button>
        </div>
      )}
      {limitAcik ? (
        <form onSubmit={limitiKaydet} className="space-y-2">
          <label className="block" htmlFor={`limit-${kart.id}`}>
            Yeni günlük limit (TL)
          </label>
          <input
            id={`limit-${kart.id}`}
            inputMode="decimal"
            autoComplete="off"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            aria-invalid={Boolean(hata)}
            aria-describedby={hata ? `limit-hata-${kart.id}` : undefined}
            className={girdiSinifi}
            placeholder={enCok ? `En fazla ${kurusuBicimle(enCok)}` : ''}
          />
          {hata && (
            <p id={`limit-hata-${kart.id}`} role="alert" className="text-rose-700 dark:text-rose-300">
              {hata}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={bekliyor}
              className="min-h-11 rounded-full bg-teal-700 px-5 font-semibold text-white disabled:opacity-50 dark:bg-teal-600"
            >
              Kaydet
            </button>
            <button type="button" onClick={() => setLimitAcik(false)} className="min-h-11 rounded-full px-4 font-semibold">
              Vazgeç
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span>
            Günlük limit <span className="font-semibold tabular-nums">{kurusuBicimle(kart.gunluk_limit_kurus)}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setLimit(String(kart.gunluk_limit_kurus / 100));
              setHata(null);
              setLimitAcik(true);
            }}
            className="min-h-11 rounded-full px-3 font-semibold text-teal-700 underline dark:text-teal-400"
          >
            Değiştir
          </button>
        </div>
      )}
    </div>
  );
}

// Müşterinin kartları. Kart kullanıma kapatılıp yeniden açılabilir; kapalı kartla yapılan ödeme reddedilir.
export default function Kartlarim({ kartlar, limitAraligi, yenile }) {
  // Gizlilik durumu ve sanal kart silme onay penceresi durumları tutulur.
  const gizli = useGizli();
  const [bekleyen, setBekleyen] = useState(null);
  const [hata, setHata] = useState(null);
  const [silinecekKart, setSilinecekKart] = useState(null);
  const [silmeHata, setSilmeHata] = useState(null);

  const durumDegistir = async (kart) => {
    setBekleyen(kart.id);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/durum`, { durum: kart.durum === 'AKTIF' ? 'BLOKE' : 'AKTIF' });
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setBekleyen(null);
    }
  };

  // Ayar kaydedilirse true döner. Bir kartın ayarı kaydedilirken bütün kartların ayarları kilitlenir;
  // böylece iki istek birbirinin kilidini erken açmaz.
  const ayarKaydet = async (kart, ayar) => {
    setBekleyen(kart.id);
    setHata(null);
    try {
      await apiGonder(`/api/ben/kartlar/${kart.id}/ayar`, ayar);
      await yenile();
      return true;
    } catch (e) {
      setHata(e.message);
      return false;
    } finally {
      setBekleyen(null);
    }
  };

  // Kredi kartına bağlı yeni sanal kart oluşturur ve kart listesini yeniler.
  const sanalKartOlustur = async () => {
    setBekleyen('sanal-olustur');
    setHata(null);
    try {
      await apiGonder('/api/ben/sanal-kart');
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setBekleyen(null);
    }
  };

  // Kullanıcıdan onay aldıktan sonra sanal kartı kalıcı olarak siler.
  // Sanal kart silme işlemi tarayıcı confirm yerine uygulama içi onay penceresiyle açılır.
  const sanalKartSil = (kart) => {
    setSilmeHata(null);
    setSilinecekKart(kart);
  };

  // Onaylanan sanal kartı kalıcı olarak siler ve kart listesini yeniler.
  const sanalKartSilOnayla = async () => {
    if (!silinecekKart) return;
    setBekleyen(silinecekKart.id);
    setSilmeHata(null);
    setHata(null);
    try {
      await apiGonder(`/api/ben/sanal-kart/${silinecekKart.id}/sil`);
      await yenile();
      setSilinecekKart(null);
    } catch (e) {
      setSilmeHata(e.message);
    } finally {
      setBekleyen(null);
    }
  };

  // Silinmiş (BLOKE) sanal kartlar listeden gizlenir; aktif sanal kart varlığı izlenir.
  const gorunenKartlar = kartlar.filter((k) => !(k.tur === 'SANAL' && k.durum === 'BLOKE'));
  const aktifSanalKart = kartlar.some((k) => k.tur === 'SANAL' && k.durum === 'AKTIF');

  return (
    <Kutu baslik="Kartlarım">
      {hata && (
        <div className="mb-3">
          <HataKutusu mesaj={hata} />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        {gorunenKartlar.map((kart) => {
          const suresiDolmus = kart.son_kullanma < buAy();
          const [yil, ay] = kart.son_kullanma.split('-');
          // Sanal kart için ayırt edici koyu çivit tonu seçilir.
          const kartRengi =
            kart.tur === 'SANAL'
              ? 'bg-indigo-700 dark:bg-indigo-800'
              : kart.tur === 'KREDI'
                ? 'bg-slate-900 dark:bg-slate-700'
                : 'bg-teal-700';
          return (
            <div key={kart.id}>
              <div
                className={`rounded-3xl p-6 text-white ${kartRengi} ${kart.durum === 'BLOKE' || suresiDolmus ? 'opacity-60' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  {/* Kart türü adı ve sanal kart için ayırt edici rozet gösterilir. */}
                  <span className="flex flex-wrap items-center gap-2">
                    <span>{etiket(KART_TURLERI, kart.tur)}</span>
                    {kart.tur === 'SANAL' && (
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">Yalnızca internet</span>
                    )}
                  </span>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs">Kurgusal</span>
                </div>
                <p className="mt-8 font-baslik text-xl tracking-wider sm:text-2xl">{kart.numara}</p>
                <div className="mt-3 flex items-end justify-between text-xs">
                  <div>
                    <p className="opacity-75">Son kullanma</p>
                    <p className="font-mono">
                      {ay}/{yil.slice(2)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="opacity-75">Günlük limit</p>
                    <p className="tabular-nums">{kurusuBicimle(kart.gunluk_limit_kurus)}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {suresiDolmus ? 'Süresi dolmuş' : kart.durum === 'BLOKE' ? 'Kullanıma kapalı' : 'Kullanıma açık'}
                  </span>
                  {/* Sanal kart dondurulamadığı için kapat/aç yerine silme düğmesi sunulur. */}
                  {!suresiDolmus &&
                    (kart.tur === 'SANAL' ? (
                      <button
                        type="button"
                        onClick={() => sanalKartSil(kart)}
                        disabled={bekleyen !== null}
                        className="min-h-11 rounded-full bg-white px-5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {bekleyen === kart.id ? 'Siliniyor…' : 'Sil'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => durumDegistir(kart)}
                        disabled={bekleyen === kart.id}
                        className="min-h-11 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50"
                      >
                        {kart.durum === 'AKTIF' ? 'Kartı kapat' : 'Kartı aç'}
                      </button>
                    ))}
                </div>
              </div>
              {!suresiDolmus && <KartAyarlari kart={kart} aralik={limitAraligi} kaydet={ayarKaydet} bekliyor={bekleyen !== null} />}
            </div>
          );
        })}
      </div>
      {/* Aktif sanal kart yoksa kısa açıklama ve oluşturma düğmesi gösterilir. */}
      {!aktifSanalKart && (
        <div className="mt-4 space-y-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50">
          <p className="text-slate-600 dark:text-slate-300">
            İnternet alışverişi için ayrı numaralı kart; kredi kartı limitini kullanır, istediğin an silip yenisini alabilirsin.
          </p>
          <button
            type="button"
            onClick={sanalKartOlustur}
            disabled={bekleyen !== null}
            className={birincilDugme}
          >
            {bekleyen === 'sanal-olustur' ? 'Oluşturuluyor…' : 'Sanal kart oluştur'}
          </button>
        </div>
      )}
      {/* Sanal kart silme onay penceresi. */}
      <OnayPenceresi
        acik={silinecekKart !== null}
        baslik="Sanal kartı sil"
        aciklama="Bu sanal kart silinecek ve bir daha kullanılamayacak. İstersen daha sonra yenisini oluşturabilirsin."
        ayrintilar={
          silinecekKart
            ? [
                { etiket: 'Kart numarası', deger: silinecekKart.numara },
                { etiket: 'Günlük limit', deger: gizliBicimle(gizli, kurusuBicimle(silinecekKart.gunluk_limit_kurus)) },
              ]
            : null
        }
        onaylaMetni="Kartı sil"
        tehlikeli
        bekliyor={bekleyen !== null}
        hata={silmeHata}
        onayla={sanalKartSilOnayla}
        kapat={() => {
          if (bekleyen === null) {
            setSilinecekKart(null);
            setSilmeHata(null);
          }
        }}
      />
    </Kutu>
  );
}
