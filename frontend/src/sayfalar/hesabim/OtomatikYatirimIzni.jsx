// Yatırım platformunun düzenli yatırım talimatları için kullanabileceği aylık otomatik aktarım izni kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const EN_COK_SINIR_KURUS = 10_000_000;

export default function OtomatikYatirimIzni({ izin, izinYenile }) {
  const [sinirMetin, setSinirMetin] = useState('');
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [bilgi, setBilgi] = useState(null);

  const aylikLimit = izin?.aylik_limit_kurus ?? null;
  const kullanilan = izin?.bu_ay_kullanilan_kurus ?? 0;
  const kalan = aylikLimit !== null ? Math.max(0, aylikLimit - kullanilan) : 0;
  const yuzde = aylikLimit && aylikLimit > 0 ? Math.min(100, Math.round((kullanilan / aylikLimit) * 100)) : 0;

  // Aylık otomatik yatırım sınırını doğrular ve sunucuya kaydeder.
  const sinirKaydet = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(sinirMetin);
    if (kurus === null || kurus > EN_COK_SINIR_KURUS) {
      setHata('Aylık sınır 0,01 TL ile 100.000,00 TL arasında olmalıdır.');
      return;
    }
    setBekliyor(true);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder('/api/ben/yatirim/otomatik-izin', { aylik_limit_kurus: kurus });
      setSinirMetin('');
      setBilgi(`Aylık otomatik yatırım sınırı ${kurusuBicimle(kurus)} olarak kaydedildi.`);
      await izinYenile();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  // Mevcut otomatik yatırım iznini kaldırır.
  const izniKaldir = async () => {
    setBekliyor(true);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder('/api/ben/yatirim/otomatik-izin', { aylik_limit_kurus: null });
      setBilgi('Otomatik yatırım izni kaldırıldı.');
      await izinYenile();
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <Kutu
      baslik="Otomatik yatırım izni"
      sag={
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            aylikLimit !== null
              ? 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          {aylikLimit !== null ? 'Açık' : 'Kapalı'}
        </span>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Yatırım platformundaki düzenli yatırım talimatınız için nakit yetmezse, platform bu sınıra kadar hesabınızdan para isteyebilir.
        </p>

        {aylikLimit !== null && (
          <div className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span>
                Aylık sınır: <span className="font-semibold tabular-nums">{kurusuBicimle(aylikLimit)}</span>
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Bu ay kullanılan: <span className="font-semibold tabular-nums">{kurusuBicimle(kullanilan)}</span> · Kalan:{' '}
                <span className="font-semibold tabular-nums">{kurusuBicimle(kalan)}</span>
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={yuzde}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Aylık otomatik yatırım kullanımı"
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
            >
              <div
                className="h-full rounded-full bg-teal-700 transition-all dark:bg-teal-500"
                style={{ width: `${yuzde}%` }}
              />
            </div>
          </div>
        )}

        <form onSubmit={sinirKaydet} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-56 flex-1 space-y-1">
            <span className="text-sm text-slate-600 dark:text-slate-300">Aylık sınır (TL)</span>
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="Örn. 5.000,00 (en fazla 100.000 TL)"
              value={sinirMetin}
              onChange={(e) => {
                setSinirMetin(e.target.value);
                if (hata) setHata(null);
              }}
              className={girdiSinifi}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={bekliyor} className={birincilDugme}>
              {bekliyor ? 'Kaydediliyor…' : aylikLimit !== null ? 'Sınırı güncelle' : 'İzin ver'}
            </button>
            {aylikLimit !== null && (
              <button type="button" disabled={bekliyor} onClick={izniKaldir} className={ikincilDugme}>
                İzni kaldır
              </button>
            )}
          </div>
        </form>

        {hata && <HataKutusu mesaj={hata} />}
        {bilgi && (
          <p role="status" className="text-sm text-teal-800 dark:text-teal-300">
            {bilgi}
          </p>
        )}
      </div>
    </Kutu>
  );
}
