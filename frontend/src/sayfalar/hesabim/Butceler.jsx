// Aylık kategori bütçesi listesi, ilerleme çubuğu, düzenleme/kaldırma ve yeni bütçe formu.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { KATEGORILER, etiket } from '../../bicim.js';
import { HataKutusu, Kutu, birincilDugme, girdiSinifi, ikincilDugme } from '../../bilesenler/ortak.jsx';
import { butceOzeti, uygunButceKategorileri } from '../../butce.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

// Bütçe durumuna göre ilerleme çubuğu ve durum rozeti renk sınıfları (açık/koyu tema uyumlu).
const CUBUK_RENKLERI = {
  normal: 'bg-teal-700 dark:bg-teal-500',
  uyari: 'bg-amber-500 dark:bg-amber-400',
  asildi: 'bg-rose-600 dark:bg-rose-500',
};

const ROZET_RENKLERI = {
  normal: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300',
  uyari: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  asildi: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};

const DURUM_EKI = {
  normal: '',
  uyari: ' · Uyarı',
  asildi: ' · Aşıldı',
};

// Hesabım sayfasında aylık kategori bütçelerini yöneten kart bileşeni.
export default function Butceler({ butceler = [], yenile }) {
  const gizli = useGizli();
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState(null);
  const [duzenlenen, setDuzenlenen] = useState(null);
  const [duzenLimit, setDuzenLimit] = useState('');
  const [duzenHata, setDuzenHata] = useState(null);
  const [yeniKategori, setYeniKategori] = useState('');
  const [yeniLimit, setYeniLimit] = useState('');
  const [formHata, setFormHata] = useState(null);

  const bosKategoriler = uygunButceKategorileri(butceler);
  const seciliKategori = bosKategoriler.includes(yeniKategori) ? yeniKategori : (bosKategoriler[0] ?? '');

  // Bütçe ekleme, güncelleme veya kaldırma (limit_kurus: null) isteğini gönderir.
  const butceGonder = async (kategori, limitKurus) => {
    setBekliyor(true);
    setHata(null);
    try {
      await apiGonder('/api/ben/butce', { kategori, limit_kurus: limitKurus });
      await yenile();
      return true;
    } catch (e) {
      setHata(e.message);
      return false;
    } finally {
      setBekliyor(false);
    }
  };

  // Yeni kategori bütçesi formunu doğrular ve kaydeder.
  const yeniButceEkle = async (e) => {
    e.preventDefault();
    if (!seciliKategori) return;
    const kurus = tutariKurusaCevir(yeniLimit);
    if (kurus === null) {
      setFormHata('Geçerli bir aylık limit girin (ör. 2000 veya 1500,50).');
      return;
    }
    setFormHata(null);
    if (await butceGonder(seciliKategori, kurus)) {
      setYeniLimit('');
    }
  };

  // Düzenlenen bütçenin yeni limitini doğrular ve kaydeder.
  const duzenlemeyiKaydet = async (e, kategori) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(duzenLimit);
    if (kurus === null) {
      setDuzenHata('Geçerli bir aylık limit girin (ör. 2000 veya 1500,50).');
      return;
    }
    setDuzenHata(null);
    if (await butceGonder(kategori, kurus)) {
      setDuzenlenen(null);
      setDuzenLimit('');
    }
  };

  // Mevcut bir kategori bütçesini limit_kurus: null göndererek kaldırır.
  const butceKaldir = async (kategori) => {
    if (await butceGonder(kategori, null)) {
      if (duzenlenen === kategori) {
        setDuzenlenen(null);
        setDuzenHata(null);
      }
    }
  };

  return (
    <Kutu baslik="Bütçelerim">
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Kartla harcama bütçenin %80&apos;ine ve tamamına ulaşınca bildirim gelir; harcama engellenmez.
        </p>

        {hata && <HataKutusu mesaj={hata} />}

        {butceler.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz aylık kategori bütçesi tanımlamadın.</p>
        ) : (
          <ul className="space-y-3">
            {butceler.map((b) => {
              const { yuzde, cubukYuzde, durum, kalanKurus } = butceOzeti(b.harcanan_kurus, b.limit_kurus);
              const kategoriAdi = etiket(KATEGORILER, b.kategori);
              const acikDuzenleme = duzenlenen === b.kategori;

              return (
                <li key={b.kategori} className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{kategoriAdi}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${ROZET_RENKLERI[durum]}`}>
                      %{yuzde}
                      {DURUM_EKI[durum]}
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-valuenow={Math.min(100, yuzde)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${kategoriAdi} bütçe kullanımı`}
                    className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                  >
                    <div
                      className={`h-full rounded-full transition-all ${CUBUK_RENKLERI[durum]}`}
                      style={{ width: `${cubukYuzde}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <span className="tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(b.harcanan_kurus))} / {gizliBicimle(gizli, kurusuBicimle(b.limit_kurus))}
                    </span>
                    <span className="tabular-nums">
                      {kalanKurus >= 0
                        ? `Kalan: ${gizliBicimle(gizli, kurusuBicimle(kalanKurus))}`
                        : `Aşım: ${gizliBicimle(gizli, kurusuBicimle(Math.abs(kalanKurus)))}`}
                    </span>
                  </div>

                  {acikDuzenleme ? (
                    <form onSubmit={(e) => duzenlemeyiKaydet(e, b.kategori)} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                      <label htmlFor={`butce-limit-${b.kategori}`} className="block text-sm text-slate-600 dark:text-slate-300">
                        Yeni aylık limit (TL)
                      </label>
                      <input
                        id={`butce-limit-${b.kategori}`}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="Örn. 2500"
                        value={duzenLimit}
                        onChange={(e) => {
                          setDuzenLimit(e.target.value);
                          if (duzenHata) setDuzenHata(null);
                        }}
                        aria-invalid={Boolean(duzenHata)}
                        aria-describedby={duzenHata ? `butce-hata-${b.kategori}` : undefined}
                        className={girdiSinifi}
                      />
                      {duzenHata && (
                        <p id={`butce-hata-${b.kategori}`} role="alert" className="text-sm text-rose-700 dark:text-rose-300">
                          {duzenHata}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button type="submit" disabled={bekliyor} className={birincilDugme}>
                          Kaydet
                        </button>
                        <button
                          type="button"
                          disabled={bekliyor}
                          onClick={() => {
                            setDuzenlenen(null);
                            setDuzenHata(null);
                          }}
                          className={ikincilDugme}
                        >
                          Vazgeç
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={bekliyor}
                        onClick={() => {
                          setDuzenlenen(b.kategori);
                          setDuzenLimit(String(b.limit_kurus / 100));
                          setDuzenHata(null);
                        }}
                        className="min-h-11 rounded-full px-3 text-sm font-semibold text-teal-700 underline disabled:opacity-50 dark:text-teal-400"
                      >
                        Düzenle
                      </button>
                      <button
                        type="button"
                        disabled={bekliyor}
                        onClick={() => butceKaldir(b.kategori)}
                        className="min-h-11 rounded-full px-3 text-sm font-semibold text-rose-700 underline disabled:opacity-50 dark:text-rose-300"
                      >
                        Kaldır
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Bütçesi tanımlı olmayan kategoriler için yeni aylık bütçe ekleme formu. */}
        {bosKategoriler.length > 0 && (
          <form onSubmit={yeniButceEkle} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Yeni bütçe ekle</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Kategori</span>
                <select
                  value={seciliKategori}
                  onChange={(e) => setYeniKategori(e.target.value)}
                  className={girdiSinifi}
                >
                  {bosKategoriler.map((kod) => (
                    <option key={kod} value={kod}>
                      {etiket(KATEGORILER, kod)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Aylık limit (TL)</span>
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Örn. 2000"
                  value={yeniLimit}
                  onChange={(e) => {
                    setYeniLimit(e.target.value);
                    if (formHata) setFormHata(null);
                  }}
                  aria-invalid={Boolean(formHata)}
                  aria-describedby={formHata ? 'butce-yeni-hata' : undefined}
                  className={girdiSinifi}
                />
              </label>
            </div>
            {formHata && (
              <p id="butce-yeni-hata" role="alert" className="text-sm text-rose-700 dark:text-rose-300">
                {formHata}
              </p>
            )}
            <button type="submit" disabled={bekliyor} className={birincilDugme}>
              {bekliyor ? 'Kaydediliyor…' : 'Bütçe ekle'}
            </button>
          </form>
        )}
      </div>
    </Kutu>
  );
}
