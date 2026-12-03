// Kurgusal dolandırıcılık senaryolarıyla güvenli bankacılık eğitimi sunan Hesabım kartı.
import { useState } from 'react';
import { birincilDugme, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import {
  DOLANDIRICILIK_SENARYOLARI,
  GUVENLIK_KURALLARI,
  bosIlerleme,
  ilerlemeyiKaydet,
  ilerlemeyiOku,
  puan,
  senaryoyuYanitla,
} from '../../dolandiricilik.js';

// Senaryo kanalına göre küçük SVG simge yolları.
const KANAL_CIZIMLERI = {
  SMS: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H8l-4 3V6a1 1 0 0 1 1-1z',
  Telefon: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z',
  'E-posta': 'M3 6h18v12H3zM3 7l9 6 9-6',
  Mesaj: 'M21 12a8 8 0 0 1-8 8H5l2-3a8 8 0 1 1 14-5z',
};

// Senaryonun iletişim kanalını simge ve etiketle birlikte gösterir.
function KanalRozeti({ kanal }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={KANAL_CIZIMLERI[kanal] ?? KANAL_CIZIMLERI.Mesaj} />
      </svg>
      {kanal}
    </span>
  );
}

// Hesabım sayfasında kurgusal dolandırıcılık senaryolarını sırayla çözdüren Güvenlik kartı.
export default function GuvenlikEgitimi() {
  const [ilerleme, setIlerleme] = useState(() => ilerlemeyiOku());
  const [sira, setSira] = useState(0);

  const toplam = DOLANDIRICILIK_SENARYOLARI.length;
  const senaryo = DOLANDIRICILIK_SENARYOLARI[sira] ?? DOLANDIRICILIK_SENARYOLARI[0];
  const seciliIndex = ilerleme.yanitlar[senaryo.id];
  const yanitlandi = seciliIndex !== undefined;
  const secilen = yanitlandi ? senaryo.secenekler[seciliIndex] : null;
  const mevcutPuan = puan(ilerleme);
  const tamamlanan = Object.keys(ilerleme.yanitlar).length;

  // Seçilen yanıtı ilerlemeye kaydeder.
  const secenekSec = (idx) => {
    const yeni = senaryoyuYanitla(ilerleme, senaryo.id, idx);
    setIlerleme(yeni);
    ilerlemeyiKaydet(yeni);
  };

  // Tüm senaryo yanıtlarını sıfırlayıp ilk senaryoya döner.
  const bastanBasla = () => {
    const bos = bosIlerleme();
    setIlerleme(bos);
    ilerlemeyiKaydet(bos);
    setSira(0);
  };

  return (
    <Kutu
      baslik="Güvenlik"
      sag={
        <span className="rounded-full bg-teal-100 px-3 py-1 text-xs font-semibold tabular-nums text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
          Puan: {mevcutPuan}/{toplam}
        </span>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Senaryo {sira + 1} / {toplam}
            </span>
            <KanalRozeti kanal={senaryo.kanal} />
          </div>
          <button
            type="button"
            onClick={bastanBasla}
            className="min-h-11 rounded-full px-3 text-xs font-semibold text-teal-700 underline dark:text-teal-400"
          >
            Baştan başla
          </button>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{senaryo.baslik}</h3>
          <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100">
            <p className="break-words">{senaryo.metin}</p>
          </div>
        </div>

        <div className="space-y-2" role="group" aria-label={`${senaryo.baslik} için seçenekler`}>
          {senaryo.secenekler.map((secenek, idx) => {
            const buSecildi = seciliIndex === idx;
            let stil =
              'border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800/70';
            if (yanitlandi) {
              if (secenek.dogru) {
                stil =
                  'border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100';
              } else if (buSecildi) {
                stil =
                  'border-rose-500 bg-rose-50 text-rose-950 dark:border-rose-600 dark:bg-rose-950/50 dark:text-rose-100';
              } else {
                stil =
                  'border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400';
              }
            }
            return (
              <button
                key={idx}
                type="button"
                aria-pressed={buSecildi}
                onClick={() => secenekSec(idx)}
                className={`min-h-11 w-full rounded-2xl border px-4 py-3 text-left text-sm transition-colors ${stil}`}
              >
                {secenek.metin}
              </button>
            );
          })}
        </div>

        {secilen && (
          <div
            role="status"
            aria-live="polite"
            className={`space-y-1.5 rounded-xl border p-3.5 text-sm ${
              secilen.dogru
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100'
                : 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100'
            }`}
          >
            <p className="font-semibold">{secilen.dogru ? 'Doğru yanıt' : 'Yanlış yanıt'}</p>
            <p>{secilen.aciklama}</p>
            <p className="pt-1 text-xs font-medium opacity-90">İpucu: {senaryo.ipucu}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={sira === 0}
            onClick={() => setSira((mevcut) => Math.max(0, mevcut - 1))}
            className={ikincilDugme}
          >
            Önceki
          </button>
          {sira < toplam - 1 ? (
            <button
              type="button"
              onClick={() => setSira((mevcut) => Math.min(toplam - 1, mevcut + 1))}
              className={birincilDugme}
            >
              Sonraki
            </button>
          ) : (
            <button type="button" onClick={bastanBasla} className={birincilDugme}>
              Baştan başla
            </button>
          )}
        </div>

        {tamamlanan === toplam && (
          <p
            role="status"
            className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm font-medium text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-100"
          >
            Tüm senaryoları tamamladın. Toplam puanın: {mevcutPuan}/{toplam}.
          </p>
        )}

        <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
          <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Temel güvenlik kuralları</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-xs text-slate-600 dark:text-slate-400">
            {GUVENLIK_KURALLARI.map((kural) => (
              <li key={kural}>{kural}</li>
            ))}
          </ul>
        </div>
      </div>
    </Kutu>
  );
}
