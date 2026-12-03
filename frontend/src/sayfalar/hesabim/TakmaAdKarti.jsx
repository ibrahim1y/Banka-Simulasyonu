// Müşterinin vadesiz hesabına kolay adres (takma ad) tanımlama, değiştirme ve kaldırma kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import { takmaAdHatasi, takmaAdTemizle } from '../../takmaAd.js';

export default function TakmaAdKarti({ takmaAd, yenile }) {
  const [duzenliyor, setDuzenliyor] = useState(false);
  const [deger, setDeger] = useState('');
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [bilgi, setBilgi] = useState(null);

  const duzenlemeyiAc = () => {
    setDeger(takmaAd ?? '');
    setHata(null);
    setBilgi(null);
    setDuzenliyor(true);
  };

  const kaydet = async (e) => {
    e.preventDefault();
    const dogrulamaHatasi = takmaAdHatasi(deger);
    if (dogrulamaHatasi) {
      setHata(dogrulamaHatasi);
      return;
    }
    const temiz = takmaAdTemizle(deger);
    setBekliyor(true);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder('/api/ben/takma-ad', { ad: temiz });
      await yenile();
      setDuzenliyor(false);
      setBilgi(`Takma adın @${temiz} olarak kaydedildi.`);
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  const kaldir = async () => {
    setBekliyor(true);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder('/api/ben/takma-ad', { ad: null });
      await yenile();
      setDuzenliyor(false);
      setBilgi('Takma adın kaldırıldı.');
    } catch (err) {
      setHata(err.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <Kutu baslik="Takma ad (kolay adres)">
      {!duzenliyor ? (
        <div className="space-y-3">
          {takmaAd ? (
            <>
              <p className="font-mono text-lg font-semibold text-teal-700 dark:text-teal-400">@{takmaAd}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Başka müşteriler bu takma adla vadesiz hesabına para gönderebilir.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={duzenlemeyiAc} disabled={bekliyor} className={ikincilDugme}>
                  Değiştir
                </button>
                <button
                  type="button"
                  onClick={kaldir}
                  disabled={bekliyor}
                  className="min-h-11 rounded-full px-4 py-2 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/60"
                >
                  {bekliyor ? 'Kaldırılıyor…' : 'Kaldır'}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Vadesiz hesabına bir takma ad tanımlayarak hesap numarası paylaşmadan para alabilirsin.
              </p>
              <button type="button" onClick={duzenlemeyiAc} disabled={bekliyor} className={ikincilDugme}>
                Takma ad tanımla
              </button>
            </>
          )}
          {hata && <HataKutusu mesaj={hata} />}
          {bilgi && (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              {bilgi}
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={kaydet} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="takma-ad-girdi" className="block text-sm text-slate-600 dark:text-slate-300">
              Takma ad
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 font-mono text-base text-slate-500 dark:text-slate-400"
              >
                @
              </span>
              <input
                id="takma-ad-girdi"
                autoComplete="off"
                spellCheck={false}
                placeholder="deniz.kaya"
                value={deger}
                onChange={(e) => {
                  setDeger(e.target.value);
                  if (hata) setHata(null);
                }}
                aria-invalid={Boolean(hata)}
                aria-describedby={hata ? 'takma-ad-hata' : 'takma-ad-ipucu'}
                className={`${girdiSinifi} pl-9 font-mono`}
              />
            </div>
            <p id="takma-ad-ipucu" className="text-xs text-slate-500 dark:text-slate-400">
              3–20 karakter, harfle başlar; yalnız a-z, 0-9, nokta (.) ve alt çizgi (_).
            </p>
          </div>
          {hata && (
            <p id="takma-ad-hata" role="alert" className="text-sm text-rose-700 dark:text-rose-300">
              {hata}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={bekliyor} className={birincilDugme}>
              {bekliyor ? 'Kaydediliyor…' : 'Kaydet'}
            </button>
            <button
              type="button"
              onClick={() => {
                setDuzenliyor(false);
                setHata(null);
              }}
              disabled={bekliyor}
              className={ikincilDugme}
            >
              Vazgeç
            </button>
          </div>
        </form>
      )}
    </Kutu>
  );
}
