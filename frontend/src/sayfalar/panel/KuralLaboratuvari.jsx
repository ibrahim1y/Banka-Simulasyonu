// Banka panelinde kural eşiklerini geçmiş işlemler üzerinde sınayan Kural Laboratuvarı bileşeni.
import { useEffect, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import { ISLEM_TURLERI, KURALLAR, etiket, zamanBicimle } from '../../bicim.js';
import {
  birincilDugme,
  girdiSinifi,
  HataKutusu,
  ikincilDugme,
  Kutu,
  Yukleniyor,
} from '../../bilesenler/ortak.jsx';
import {
  alanlariGrupla,
  birimEtiketi,
  degisenAyarlariAyikla,
  farkHesapla,
  gorunenDegereCevir,
  gorunenSinirlar,
} from '../../kuralLab.js';
import { kurusuBicimle } from '../../para.js';

// Kural laboratuvarı sonuçlarında artış/azalış yönüne göre fark rozeti renkleri.
const FARK_RENKLERI = {
  artis: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  azalis: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  ayni: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

// Mevcut ve yeni sayı arasındaki farkı renkli rozet olarak gösterir.
function FarkRozeti({ mevcut, yeni }) {
  const { yon, metin } = farkHesapla(mevcut, yeni);
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${FARK_RENKLERI[yon]}`}>
      {metin}
    </span>
  );
}

// Varsayılan kural ayarlarını formun görünen metin girdilerine dönüştürür.
function girdileriHazirla(ayarlar, alanlar) {
  const sonuc = {};
  for (const alan of alanlar ?? []) {
    const gorunen = gorunenDegereCevir(ayarlar?.[alan.anahtar], alan.birim);
    sonuc[alan.anahtar] = gorunen === '' ? '' : String(gorunen);
  }
  return sonuc;
}

// Yeni işaretlenen veya artık işaretlenmeyen örnek işlemleri en fazla 10 satır olarak listeler.
function OrnekTablo({ baslik, kayitlar = [] }) {
  const satirlar = kayitlar.slice(0, 10);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
        {baslik} ({kayitlar.length.toLocaleString('tr-TR')})
      </h3>
      {satirlar.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Bu grupta örnek işlem yok.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[32rem] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <th className="px-3 py-2 font-semibold">Zaman</th>
                <th className="px-3 py-2 font-semibold">Müşteri</th>
                <th className="px-3 py-2 font-semibold">Tür</th>
                <th className="px-3 py-2 text-right font-semibold">Tutar</th>
                <th className="px-3 py-2 font-semibold">Kurallar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {satirlar.map((s) => (
                <tr key={s.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">
                    {zamanBicimle(s.zaman)}
                  </td>
                  <td className="px-3 py-2 font-medium">{s.musteri_ad}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">
                    {etiket(ISLEM_TURLERI, s.tur)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                    {kurusuBicimle(s.tutar_kurus)}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {(s.kurallar ?? []).map((k) => etiket(KURALLAR, k)).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Banka panelinde kural eşiklerini deneyip etkisini canlı gösteren kart bileşeni.
export default function KuralLaboratuvari() {
  const [tanim, setTanim] = useState(null);
  const [yuklemeHatasi, setYuklemeHatasi] = useState(null);
  const [yukleSayaci, setYukleSayaci] = useState(0);
  const [girdiler, setGirdiler] = useState({});
  const [gun, setGun] = useState(3);
  const [hesaplaniyor, setHesaplaniyor] = useState(false);
  const [formHata, setFormHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/panel/kural-laboratuvari').then(
      (veri) => {
        if (iptal) return;
        setTanim(veri);
        setGirdiler(girdileriHazirla(veri.ayarlar, veri.alanlar));
        const secenekler = veri.gun_secenekleri ?? [];
        setGun(secenekler.includes(3) ? 3 : (secenekler[0] ?? 3));
        setYuklemeHatasi(null);
      },
      (e) => {
        if (!iptal) setYuklemeHatasi(e.message);
      },
    );
    return () => {
      iptal = true;
    };
  }, [yukleSayaci]);

  // Tüm kural eşiklerini sunucudan gelen varsayılan değerlere döndürür.
  const varsayilanaDon = () => {
    if (!tanim) return;
    setGirdiler(girdileriHazirla(tanim.ayarlar, tanim.alanlar));
    setFormHata(null);
  };

  // Değişen kural ayarlarını doğrular ve sunucuda geçmiş işlemler üzerinde dener.
  const denemeyiBaslat = async (e) => {
    e.preventDefault();
    if (!tanim) return;
    const { hata, degisenler } = degisenAyarlariAyikla(tanim.ayarlar, girdiler, tanim.alanlar);
    if (hata) {
      setFormHata(hata);
      return;
    }
    setHesaplaniyor(true);
    setFormHata(null);
    try {
      const yanit = await apiGonder('/api/panel/kural-laboratuvari', {
        gun,
        ayarlar: degisenler,
      });
      setSonuc(yanit);
    } catch (err) {
      setFormHata(err.message);
    } finally {
      setHesaplaniyor(false);
    }
  };

  const gruplar = alanlariGrupla(tanim?.alanlar);

  return (
    <Kutu baslik="Kural laboratuvarı">
      <div className="space-y-5">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Uyarı kurallarının eşiklerini değiştirip geçmiş işlemlerde kaç uyarının etkileneceğini görün.{' '}
          <span className="font-medium text-slate-800 dark:text-slate-100">
            Deneme yalnız hesaplama yapar; bankanın gerçek kuralları değişmez.
          </span>
        </p>

        {yuklemeHatasi && (
          <HataKutusu
            mesaj={yuklemeHatasi}
            tekrarDene={() => {
              setYuklemeHatasi(null);
              setYukleSayaci((s) => s + 1);
            }}
          />
        )}

        {!tanim && !yuklemeHatasi && <Yukleniyor metin="Kural ayarları yükleniyor…" />}

        {tanim && (
          <form onSubmit={denemeyiBaslat} className="space-y-5">
            <div className="space-y-4">
              {gruplar.map((grup) => (
                <fieldset
                  key={grup.kural}
                  className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800"
                >
                  <legend className="px-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {etiket(KURALLAR, grup.kural)}
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {grup.alanlar.map((alan) => {
                      const { enAz, enCok } = gorunenSinirlar(alan);
                      const birim = birimEtiketi(alan.birim);
                      const id = `kural-lab-${alan.anahtar}`;
                      return (
                        <div key={alan.anahtar} className="space-y-1">
                          <label htmlFor={id} className="block text-sm text-slate-700 dark:text-slate-300">
                            {alan.ad} <span className="text-xs text-slate-500 dark:text-slate-400">({birim})</span>
                          </label>
                          <input
                            id={id}
                            type="number"
                            min={enAz}
                            max={enCok}
                            step={alan.birim === 'kurus' ? 'any' : '1'}
                            value={girdiler[alan.anahtar] ?? ''}
                            onChange={(e) => {
                              const deger = e.target.value;
                              setGirdiler((onceki) => ({ ...onceki, [alan.anahtar]: deger }));
                              if (formHata) setFormHata(null);
                            }}
                            className={girdiSinifi}
                          />
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Aralık: {enAz.toLocaleString('tr-TR')} – {enCok.toLocaleString('tr-TR')} {birim}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="İnceleme dönemi">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Dönem:</span>
                {(tanim.gun_secenekleri ?? []).map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={gun === g}
                    disabled={hesaplaniyor}
                    onClick={() => setGun(g)}
                    className={`min-h-11 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                      gun === g
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    Son {g} gün
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={hesaplaniyor} className={birincilDugme}>
                  {hesaplaniyor ? 'Hesaplanıyor…' : 'Dene'}
                </button>
                <button type="button" disabled={hesaplaniyor} onClick={varsayilanaDon} className={ikincilDugme}>
                  Varsayılana dön
                </button>
              </div>
            </div>
          </form>
        )}

        {formHata && <HataKutusu mesaj={formHata} />}

        {hesaplaniyor && (
          <div role="status" aria-live="polite">
            <Yukleniyor metin="Geçmiş işlemler üzerinde kural eşikleri deneniyor…" />
          </div>
        )}

        {sonuc && !hesaplaniyor && (
          <div aria-live="polite" className="space-y-5 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
                <p className="text-xs text-slate-500 dark:text-slate-400">İncelenen işlem (son {sonuc.gun} gün)</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{sonuc.islem_sayisi.toLocaleString('tr-TR')}</p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/50">
                <p className="text-xs text-slate-500 dark:text-slate-400">Toplam işaretlenen işlem</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold tabular-nums">
                    {sonuc.isaretli.mevcut.toLocaleString('tr-TR')} → {sonuc.isaretli.yeni.toLocaleString('tr-TR')}
                  </span>
                  <FarkRozeti mevcut={sonuc.isaretli.mevcut} yeni={sonuc.isaretli.yeni} />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Kural bazlı karşılaştırma</h3>
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[20rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <th className="px-3 py-2 font-semibold">Kural</th>
                      <th className="px-3 py-2 text-right font-semibold">Mevcut</th>
                      <th className="px-3 py-2 text-right font-semibold">Yeni</th>
                      <th className="px-3 py-2 text-right font-semibold">Fark</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(sonuc.kurallar ?? []).map((k) => (
                      <tr key={k.kural}>
                        <td className="px-3 py-2 font-medium">{k.ad || etiket(KURALLAR, k.kural)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {k.mevcut.toLocaleString('tr-TR')}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {k.yeni.toLocaleString('tr-TR')}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <FarkRozeti mevcut={k.mevcut} yeni={k.yeni} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <OrnekTablo baslik="Yeni işaretlenen işlemler" kayitlar={sonuc.yeni_isaretlenen} />
              <OrnekTablo baslik="Artık işaretlenmeyen işlemler" kayitlar={sonuc.artik_isaretlenmeyen} />
            </div>
          </div>
        )}
      </div>
    </Kutu>
  );
}
