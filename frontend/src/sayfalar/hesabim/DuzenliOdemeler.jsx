// Düzenli havale ve otomatik fatura ödeme talimatları kartı.
import { useEffect, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
// Talimat silme onayı için uygulama içi onay penceresi içe aktarılır.
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { birincilDugme, girdiSinifi, HataKutusu, Kutu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { hesapNoTemizle, odemeGunuGecerliMi } from '../../odemeler.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const BASKA_HESAP = '__baska__';
const GUNLER = Array.from({ length: 28 }, (_, i) => i + 1);

export default function DuzenliOdemeler({ ben, talimatlar, yenile }) {
  const gizli = useGizli();
  const [tur, setTur] = useState('HAVALE');
  const [gun, setGun] = useState('1');
  const [alici, setAlici] = useState(ben.tanidiklar[0]?.hesap_no ?? BASKA_HESAP);
  const [baskaHesap, setBaskaHesap] = useState('');
  const [tutar, setTutar] = useState('');
  const [aciklama, setAciklama] = useState(ben.havale_aciklamalari[0] ?? '');
  const [kurumlar, setKurumlar] = useState(null);
  const [kurumId, setKurumId] = useState('');
  const [formBekliyor, setFormBekliyor] = useState(false);
  const [silinenId, setSilinenId] = useState(null);
  // Silinmek üzere seçilen talimat ve pencere içi hata durumu tutulur.
  const [silinecekTalimat, setSilinecekTalimat] = useState(null);
  const [silmeHata, setSilmeHata] = useState(null);
  const [hata, setHata] = useState(null);
  const [bilgi, setBilgi] = useState(null);

  useEffect(() => {
    if (tur !== 'FATURA' || kurumlar !== null) return undefined;
    let iptal = false;
    apiAl('/api/is-yerleri?kategori=FATURA')
      .then((liste) => {
        if (!iptal) setKurumlar(liste);
      })
      .catch((e) => {
        if (!iptal) setHata(e.message);
      });
    return () => {
      iptal = true;
    };
  }, [tur, kurumlar]);

  const kurumListesi = kurumlar ?? [];
  const seciliKurum = kurumListesi.some((k) => String(k.id) === String(kurumId)) ? kurumId : (kurumListesi[0]?.id ?? '');

  const talimatEkle = async (e) => {
    e.preventDefault();
    const gunSayi = Number(gun);
    if (!odemeGunuGecerliMi(gunSayi)) {
      setHata('Ödeme günü 1 ile 28 arasında olmalıdır.');
      return;
    }

    let govde;
    if (tur === 'HAVALE') {
      const aliciNo = hesapNoTemizle(alici === BASKA_HESAP ? baskaHesap : alici);
      if (!aliciNo) {
        setHata('Alıcı hesap numarasını girin.');
        return;
      }
      const kurus = tutariKurusaCevir(tutar);
      if (kurus === null) {
        setHata('Geçerli bir tutar girin (ör. 500 veya 750,50).');
        return;
      }
      govde = {
        tur: 'HAVALE',
        gun: gunSayi,
        alici_hesap_no: aliciNo,
        tutar_kurus: kurus,
        aciklama,
      };
    } else {
      if (!seciliKurum) {
        setHata('Bir fatura kurumu seçin.');
        return;
      }
      govde = {
        tur: 'FATURA',
        gun: gunSayi,
        is_yeri_id: Number(seciliKurum),
      };
    }

    setFormBekliyor(true);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder('/api/ben/talimatlar', govde);
      await yenile();
      setTutar('');
      setBaskaHesap('');
      setBilgi('Düzenli ödeme talimatı kaydedildi.');
    } catch (err) {
      setHata(err.message);
    } finally {
      setFormBekliyor(false);
    }
  };

  // Talimat silme işlemi tarayıcı confirm yerine uygulama içi onay penceresiyle başlatılır.
  const talimatSil = (talimat) => {
    setSilmeHata(null);
    setSilinecekTalimat(talimat);
  };

  // Onay penceresinden onaylanan talimatı sunucudan siler.
  const talimatSilOnayla = async () => {
    if (!silinecekTalimat) return;
    setSilinenId(silinecekTalimat.id);
    setSilmeHata(null);
    setHata(null);
    setBilgi(null);
    try {
      await apiGonder(`/api/ben/talimatlar/${silinecekTalimat.id}/sil`);
      await yenile();
      setSilinecekTalimat(null);
    } catch (err) {
      setSilmeHata(err.message);
    } finally {
      setSilinenId(null);
    }
  };

  return (
    <Kutu baslik="Düzenli ödemeler">
      <div className="space-y-6">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Talimatlar her ayın seçilen gününde sabah çalışır, bugün verilen talimat yarından itibaren geçerlidir; sonuç bildirimlere düşer.
        </p>

        {talimatlar.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz düzenli ödeme talimatın yok.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {talimatlar.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{t.alici}</p>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {t.tur === 'FATURA' ? 'Fatura' : 'Havale'}
                    </span>
                  </div>
                  <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                    Her ayın {t.gun}. günü · {t.aciklama}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums">
                    {t.tur === 'FATURA' ? 'Fatura tutarı kadar' : gizliBicimle(gizli, kurusuBicimle(t.tutar_kurus))}
                  </span>
                  <button
                    type="button"
                    disabled={silinenId !== null}
                    onClick={() => talimatSil(t)}
                    className="min-h-11 rounded-full px-3 py-1.5 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/60"
                  >
                    {silinenId === t.id ? 'Siliniyor…' : 'Sil'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={talimatEkle} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Yeni talimat</h3>

          <div role="tablist" aria-label="Talimat türü" className="flex gap-1 rounded-3xl bg-slate-100 p-1 dark:bg-slate-800">
            {[
              { kod: 'HAVALE', ad: 'Düzenli havale' },
              { kod: 'FATURA', ad: 'Otomatik fatura' },
            ].map((s) => (
              <button
                key={s.kod}
                type="button"
                role="tab"
                aria-selected={tur === s.kod}
                onClick={() => {
                  setTur(s.kod);
                  setHata(null);
                  setBilgi(null);
                }}
                className={`min-h-11 flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
                  tur === s.kod ? 'bg-white font-semibold dark:bg-slate-950' : 'font-medium text-slate-700 dark:text-slate-300'
                }`}
              >
                {s.ad}
              </button>
            ))}
          </div>

          {tur === 'HAVALE' ? (
            <>
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Alıcı</span>
                <select value={alici} onChange={(e) => setAlici(e.target.value)} className={girdiSinifi}>
                  {ben.tanidiklar.map((t) => (
                    <option key={t.id} value={t.hesap_no}>
                      {t.ad} {t.soyad} ({t.hesap_no})
                    </option>
                  ))}
                  <option value={BASKA_HESAP}>Başka hesap numarası…</option>
                </select>
              </label>

              {alici === BASKA_HESAP && (
                <label className="block space-y-1">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Alıcı hesap numarası</span>
                  <input
                    placeholder="SIM-1000-000123"
                    value={baskaHesap}
                    onChange={(e) => {
                      setBaskaHesap(e.target.value);
                      if (hata) setHata(null);
                    }}
                    aria-invalid={Boolean(hata)}
                    className={`${girdiSinifi} font-mono`}
                  />
                </label>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Ödeme günü</span>
                  <select value={gun} onChange={(e) => setGun(e.target.value)} className={girdiSinifi}>
                    {GUNLER.map((g) => (
                      <option key={g} value={g}>
                        Her ayın {g}. günü
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Tutar (TL)</span>
                  <input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Örn. 1500,00"
                    value={tutar}
                    onChange={(e) => {
                      setTutar(e.target.value);
                      if (hata) setHata(null);
                    }}
                    aria-invalid={Boolean(hata)}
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
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Fatura kurumu</span>
                <select
                  value={seciliKurum}
                  onChange={(e) => setKurumId(e.target.value)}
                  disabled={!kurumListesi.length}
                  className={girdiSinifi}
                >
                  {kurumListesi.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.ad}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Ödeme günü</span>
                <select value={gun} onChange={(e) => setGun(e.target.value)} className={girdiSinifi}>
                  {GUNLER.map((g) => (
                    <option key={g} value={g}>
                      Her ayın {g}. günü
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {hata && <HataKutusu mesaj={hata} />}
          {bilgi && (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              {bilgi}
            </p>
          )}

          <button type="submit" disabled={formBekliyor} className={birincilDugme}>
            {formBekliyor ? 'Kaydediliyor…' : 'Talimat ekle'}
          </button>
        </form>
      </div>
      {/* Düzenli ödeme talimatı silme onay penceresi. */}
      <OnayPenceresi
        acik={silinecekTalimat !== null}
        baslik="Talimatı sil"
        aciklama={
          silinecekTalimat
            ? `Her ayın ${silinecekTalimat.gun}. günü çalışan "${silinecekTalimat.alici}" talimatını silmek istediğinize emin misiniz?`
            : ''
        }
        ayrintilar={
          silinecekTalimat
            ? [
                { etiket: 'Alıcı', deger: silinecekTalimat.alici },
                { etiket: 'Ödeme günü', deger: `Her ayın ${silinecekTalimat.gun}. günü` },
                {
                  etiket: 'Tutar',
                  deger:
                    silinecekTalimat.tur === 'FATURA'
                      ? 'Fatura tutarı kadar'
                      : gizliBicimle(gizli, kurusuBicimle(silinecekTalimat.tutar_kurus)),
                },
              ]
            : null
        }
        onaylaMetni="Talimatı sil"
        tehlikeli
        bekliyor={silinenId !== null}
        hata={silmeHata}
        onayla={talimatSilOnayla}
        kapat={() => {
          if (silinenId === null) {
            setSilinecekTalimat(null);
            setSilmeHata(null);
          }
        }}
      />
    </Kutu>
  );
}
