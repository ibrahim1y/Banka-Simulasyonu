// Kullanıcının tüm varlık ve borç gruplarını tek kartta özetleyerek net varlığını gösterir.
import { useCallback, useEffect, useState } from 'react';
import { apiAl } from '../../api.js';
import { HataKutusu, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

const VARLIK_GRUPLARI = [
  {
    kod: 'NAKIT',
    ad: 'Nakit',
    cubuk: 'bg-teal-600 dark:bg-teal-500',
    nokta: 'bg-teal-600 dark:bg-teal-400',
  },
  {
    kod: 'BIRIKIM',
    ad: 'Birikim',
    cubuk: 'bg-sky-600 dark:bg-sky-500',
    nokta: 'bg-sky-600 dark:bg-sky-400',
  },
  {
    kod: 'DOVIZ',
    ad: 'Döviz ve altın',
    cubuk: 'bg-amber-500 dark:bg-amber-400',
    nokta: 'bg-amber-500 dark:bg-amber-400',
  },
  {
    kod: 'YATIRIM',
    ad: 'Yatırım',
    cubuk: 'bg-indigo-600 dark:bg-indigo-500',
    nokta: 'bg-indigo-600 dark:bg-indigo-400',
  },
];

const BORC_GRUPLARI = [
  {
    kod: 'KART',
    ad: 'Kredi kartı',
    cubuk: 'bg-rose-600 dark:bg-rose-500',
    nokta: 'bg-rose-600 dark:bg-rose-400',
  },
  {
    kod: 'KREDI',
    ad: 'Kredi',
    cubuk: 'bg-rose-500 dark:bg-rose-400',
    nokta: 'bg-rose-500 dark:bg-rose-400',
  },
  {
    kod: 'AVANS',
    ad: 'Avans',
    cubuk: 'bg-rose-400 dark:bg-rose-300',
    nokta: 'bg-rose-400 dark:bg-rose-300',
  },
  // eksideki vadesiz hesap ek hesap (KMH) borcu olarak gösterilir.
  {
    kod: 'KMH',
    ad: 'Ek hesap (KMH)',
    cubuk: 'bg-orange-600 dark:bg-orange-500',
    nokta: 'bg-orange-600 dark:bg-orange-400',
  },
];

const miktariBicimle = (miktar, birim) => {
  const sayi = (Number(miktar || 0) / 100).toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const birimEtiketi = birim === 'XAU' ? 'gram' : birim || '';
  return birimEtiketi ? `${sayi} ${birimEtiketi}` : sayi;
};

const gruplaraAyir = (kalemler, tanimlar) => {
  const harita = new Map();
  for (const kalem of kalemler ?? []) {
    const liste = harita.get(kalem.grup) ?? [];
    liste.push(kalem);
    harita.set(kalem.grup, liste);
  }

  const sonuc = [];
  for (const tanim of tanimlar) {
    const liste = harita.get(tanim.kod);
    if (liste && liste.length > 0) {
      const toplam = liste.reduce((t, k) => t + (k.kurus ?? 0), 0);
      sonuc.push({ ...tanim, kalemler: liste, toplam });
      harita.delete(tanim.kod);
    }
  }
  for (const [kod, liste] of harita.entries()) {
    const toplam = liste.reduce((t, k) => t + (k.kurus ?? 0), 0);
    sonuc.push({
      kod,
      ad: kod,
      cubuk: 'bg-slate-500 dark:bg-slate-400',
      nokta: 'bg-slate-500 dark:bg-slate-400',
      kalemler: liste,
      toplam,
    });
  }
  return sonuc;
};

export default function NetVarlik() {
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);
  const gizli = useGizli();

  // Yükleniyor durumu çağıran tarafta açılır; etkide eşzamanlı durum güncellemesi yapılmaz.
  const yukle = useCallback(() => {
    let iptal = false;
    apiAl('/api/ben/net-varlik').then(
      (yanit) => {
        if (!iptal) {
          setVeri(yanit);
          setHata(null);
          setYukleniyor(false);
        }
      },
      (e) => {
        if (!iptal) {
          setHata(e.message);
          setYukleniyor(false);
        }
      },
    );
    return () => {
      iptal = true;
    };
  }, []);

  useEffect(() => yukle(), [yukle]);

  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus ?? 0));

  if (yukleniyor && !veri) {
    return (
      <Kutu baslik="Net varlık">
        <Yukleniyor metin="Net varlık yükleniyor…" />
      </Kutu>
    );
  }

  if (hata && !veri) {
    return (
      <Kutu baslik="Net varlık">
        <HataKutusu mesaj={hata} tekrarDene={yukle} />
      </Kutu>
    );
  }

  if (!veri) return null;

  const toplamVarlik = veri.toplam_varlik_kurus ?? 0;
  const toplamBorc = veri.toplam_borc_kurus ?? 0;
  const netKurus = veri.net_kurus ?? 0;
  const vergiyeAyrilan = veri.vergiye_ayrilan_kurus ?? 0;

  const varlikGruplari = gruplaraAyir(veri.varliklar, VARLIK_GRUPLARI);
  const borcGruplari = gruplaraAyir(veri.borclar, BORC_GRUPLARI);
  const olcek = Math.max(toplamVarlik, toplamBorc, 1);

  return (
    <Kutu baslik="Net varlık">
      {hata && (
        <div className="mb-4">
          <HataKutusu mesaj={hata} tekrarDene={yukle} />
        </div>
      )}

      <div>
        <p
          className={`text-3xl font-bold tracking-tight tabular-nums ${
            netKurus < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {tutar(netKurus)}
        </p>
        <p className="mt-1 text-sm text-slate-600 tabular-nums dark:text-slate-400">
          Varlıklar <span className="font-semibold text-slate-800 dark:text-slate-200">{tutar(toplamVarlik)}</span>
          {' · '}
          Borçlar <span className="font-semibold text-slate-800 dark:text-slate-200">{tutar(toplamBorc)}</span>
        </p>

        {vergiyeAyrilan > 0 && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 tabular-nums dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
            Bunun <span className="font-semibold">{tutar(vergiyeAyrilan)}</span> tutarı vergi ve prim için ayrıldı; harcanabilir net:{' '}
            <span className="font-semibold">{tutar(netKurus - vergiyeAyrilan)}</span>
          </p>
        )}
      </div>

      <div className="mt-5 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-slate-600 tabular-nums dark:text-slate-400">
            <span className="font-medium">Varlıklar</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{tutar(toplamVarlik)}</span>
          </div>
          <div
            role="img"
            aria-label="Varlık dağılım çubuğu"
            className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            {varlikGruplari.map((grup) => {
              const genislik = Math.max(0, (grup.toplam / olcek) * 100);
              if (genislik <= 0) return null;
              return (
                <span
                  key={grup.kod}
                  title={`${grup.ad}: ${tutar(grup.toplam)}`}
                  className={`${grup.cubuk} h-full transition-all`}
                  style={{ width: `${genislik}%` }}
                />
              );
            })}
          </div>
          {varlikGruplari.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums dark:text-slate-400">
              {varlikGruplari.map((grup) => (
                <span key={grup.kod} className="inline-flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-full ${grup.nokta}`} />
                  <span>{grup.ad}</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{tutar(grup.toplam)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-slate-600 tabular-nums dark:text-slate-400">
            <span className="font-medium">Borçlar</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{tutar(toplamBorc)}</span>
          </div>
          <div
            role="img"
            aria-label="Borç dağılım çubuğu"
            className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            {borcGruplari.map((grup) => {
              const genislik = Math.max(0, (grup.toplam / olcek) * 100);
              if (genislik <= 0) return null;
              return (
                <span
                  key={grup.kod}
                  title={`${grup.ad}: ${tutar(grup.toplam)}`}
                  className={`${grup.cubuk} h-full transition-all`}
                  style={{ width: `${genislik}%` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {varlikGruplari.map((grup) => (
          <div
            key={grup.kod}
            className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2 text-sm tabular-nums dark:border-slate-700/80">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <span className={`h-2.5 w-2.5 rounded-full ${grup.nokta}`} />
                {grup.ad}
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{tutar(grup.toplam)}</span>
            </div>

            <ul className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {grup.kalemler.map((kalem, indeks) => (
                <li key={`${grup.kod}-${kalem.ad}-${indeks}`} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-200">{kalem.ad}</p>
                      {kalem.grup === 'DOVIZ' && kalem.miktar != null && (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {gizliBicimle(gizli, miktariBicimle(kalem.miktar, kalem.birim))}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-medium text-slate-900 dark:text-slate-100">{tutar(kalem.kurus)}</span>
                  </div>
                  {kalem.grup === 'YATIRIM' && (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Hisselerin güncel değeri yatırım platformunda görünür; burada platforma aktarılan net tutar sayılır.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}

        {borcGruplari.map((grup) => (
          <div
            key={grup.kod}
            className="rounded-2xl border border-rose-200/70 bg-rose-50/40 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/20"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-rose-200/70 pb-2 text-sm tabular-nums dark:border-rose-900/50">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <span className={`h-2.5 w-2.5 rounded-full ${grup.nokta}`} />
                {grup.ad}
              </span>
              <span className="font-semibold text-rose-700 dark:text-rose-300">{tutar(grup.toplam)}</span>
            </div>

            <ul className="divide-y divide-rose-200/50 dark:divide-rose-900/40">
              {grup.kalemler.map((kalem, indeks) => (
                <li
                  key={`${grup.kod}-${kalem.ad}-${indeks}`}
                  className="flex items-baseline justify-between gap-3 py-2 text-sm tabular-nums first:pt-0 last:pb-0"
                >
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">{kalem.ad}</span>
                  <span className="shrink-0 font-medium text-rose-700 dark:text-rose-300">{tutar(kalem.kurus)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Kutu>
  );
}
