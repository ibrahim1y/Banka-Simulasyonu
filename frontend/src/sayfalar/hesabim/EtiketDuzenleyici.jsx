// Hareket satırının altında açılan gider etiketi düzenleyicisi.
import { useId, useState } from 'react';
import { apiGonder } from '../../api.js';
import { EN_UZUN_ETIKET, etiketMetniDenetle } from '../../etiketler.js';

export default function EtiketDuzenleyici({ islem, adlar = [], kapat, kaydedildi }) {
  const kimlik = useId();
  const [metin, setMetin] = useState(islem.etiket ?? '');
  // Etiket kuraldan geldiyse kural varsayılan olarak işaretli gelir; değiştirmek kuralı da günceller.
  const [kural, setKural] = useState(Boolean(islem.etiket_kuraldan));
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);

  const gonder = async (etiketMetni) => {
    const { etiket, hata: denetimHatasi } = etiketMetniDenetle(etiketMetni);
    if (denetimHatasi) return setHata(denetimHatasi);
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder(`/api/ben/islemler/${islem.id}/etiket`, { etiket, kural });
      kaydedildi();
      kapat();
    } catch (h) {
      setHata(h.message);
    } finally {
      setBekliyor(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        gonder(metin);
      }}
      className="mt-2 space-y-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60"
    >
      <div className="flex gap-2">
        <label htmlFor={`${kimlik}-etiket`} className="sr-only">
          Etiket
        </label>
        <input
          id={`${kimlik}-etiket`}
          list={`${kimlik}-adlar`}
          value={metin}
          maxLength={EN_UZUN_ETIKET + 10}
          onChange={(e) => setMetin(e.target.value)}
          placeholder="Ör. Kira, Spor, Tatil"
          autoFocus
          className="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-400 bg-white px-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-600 dark:bg-slate-950"
        />
        <datalist id={`${kimlik}-adlar`}>
          {adlar.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <button
          type="submit"
          disabled={bekliyor}
          className="min-h-10 rounded-full bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
        >
          Kaydet
        </button>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
        <input type="checkbox" checked={kural} onChange={(e) => setKural(e.target.checked)} className="size-4 accent-teal-700" />
        {islem.alan.ad} için tüm giderlere uygula (sonrakiler dahil)
      </label>
      {hata && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {hata}
        </p>
      )}
      <div className="flex gap-3 text-sm">
        {islem.etiket && (
          <button type="button" disabled={bekliyor} onClick={() => gonder('')} className="font-medium text-red-700 hover:underline dark:text-red-400">
            Etiketi kaldır
          </button>
        )}
        <button type="button" onClick={kapat} className="font-medium text-slate-600 hover:underline dark:text-slate-400">
          Vazgeç
        </button>
      </div>
    </form>
  );
}
