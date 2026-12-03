import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { HataKutusu, Kutu, girdiSinifi } from '../../bilesenler/ortak.jsx';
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
  const [bekleyen, setBekleyen] = useState(null);
  const [hata, setHata] = useState(null);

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

  return (
    <Kutu baslik="Kartlarım">
      {hata && (
        <div className="mb-3">
          <HataKutusu mesaj={hata} />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        {kartlar.map((kart) => {
          const suresiDolmus = kart.son_kullanma < buAy();
          const [yil, ay] = kart.son_kullanma.split('-');
          return (
            <div key={kart.id}>
              <div
                className={`rounded-3xl p-6 text-white ${kart.tur === 'KREDI' ? 'bg-slate-900 dark:bg-slate-700' : 'bg-teal-700'} ${kart.durum === 'BLOKE' || suresiDolmus ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center justify-between text-sm">
                  <span>{kart.tur === 'KREDI' ? 'Kredi kartı' : 'Banka kartı'}</span>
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
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {suresiDolmus ? 'Süresi dolmuş' : kart.durum === 'BLOKE' ? 'Kullanıma kapalı' : 'Kullanıma açık'}
                  </span>
                  {!suresiDolmus && (
                    <button
                      type="button"
                      onClick={() => durumDegistir(kart)}
                      disabled={bekleyen === kart.id}
                      className="min-h-11 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {kart.durum === 'AKTIF' ? 'Kartı kapat' : 'Kartı aç'}
                    </button>
                  )}
                </div>
              </div>
              {!suresiDolmus && <KartAyarlari kart={kart} aralik={limitAraligi} kaydet={ayarKaydet} bekliyor={bekleyen !== null} />}
            </div>
          );
        })}
      </div>
    </Kutu>
  );
}
