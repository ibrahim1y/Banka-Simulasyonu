// Serbest çalışan programı (Gelir Havuzu, aylık maaş, vergi kumbarası) için saf yardımcılar.
import { MASKE } from './gizli.js';

const ORAN_BICIMI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const AY_BICIMI = new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: 'UTC' });

// Maaş ödemesinin durumları ve renk sınıfları.
export const MAAS_DURUMLARI = {
  TAM: 'Tam ödendi',
  DUSURULDU: 'Düşük ödendi',
  ODENMEDI: 'Ödenmedi',
};
export const MAAS_DURUM_RENKLERI = {
  TAM: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  DUSURULDU: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  ODENMEDI: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};
export const maasDurumEtiketi = (durum) => MAAS_DURUMLARI[durum] ?? durum;

// Havuzdan vadesiz hesaba, vadesizden havuza ve vergi kumbarasından vadesize aktarım yönleri.
export const AKTARIM_YONLERI = {
  HAVUZA: 'Vadesizden Gelir Havuzu’na',
  HAVUZDAN: 'Gelir Havuzu’ndan vadesize',
  VERGIDEN: 'Vergi kumbarasından vadesize',
};

// Onbinde oranı yüzde metnine çevirir (ör. 1500 → "%15").
export const onbindeYuzde = (onbinde) => `%${ORAN_BICIMI.format(onbinde / 100)}`;
// Yüzde metnini (ör. "15" ya da "12,5") onbinde tam sayıya çevirir; geçersizse null.
export const yuzdeOnbindeCevir = (metin) => {
  const temiz = String(metin ?? '').trim().replace('%', '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(temiz)) return null;
  return Math.round(Number(temiz) * 100);
};

// Onda bir hafta değerini metne çevirir (ör. 63 → "6,3 hafta").
export const tamponHaftaMetni = (onda) => `${ORAN_BICIMI.format(onda / 10)} hafta`;

// Tamponun hedefe göre durumu: hedefe ulaştıysa iyi, alt sınırın altındaysa riskli, arada ise orta.
export const tamponDurumu = (onda, hedefHafta, altHafta) => {
  if (onda >= hedefHafta * 10) return 'iyi';
  if (onda < altHafta * 10) return 'riskli';
  return 'orta';
};
export const TAMPON_RENKLERI = {
  iyi: { metin: 'text-emerald-700 dark:text-emerald-400', cubuk: 'bg-emerald-600 dark:bg-emerald-500' },
  orta: { metin: 'text-amber-700 dark:text-amber-400', cubuk: 'bg-amber-500 dark:bg-amber-400' },
  riskli: { metin: 'text-rose-700 dark:text-rose-400', cubuk: 'bg-rose-600 dark:bg-rose-500' },
};
// Tampon çubuğunun doluluk yüzdesi (hedefin 1,5 katı tam dolu sayılır).
export const tamponDoluluk = (onda, hedefHafta) => Math.max(0, Math.min(100, Math.round((onda / (hedefHafta * 15)) * 100)));

// "2026-11" biçimli ay kodunu kısa ay adına çevirir (ör. "Kas").
export const ayEtiketi = (ay) => {
  const [yil, no] = ay.split('-').map(Number);
  return AY_BICIMI.format(new Date(Date.UTC(yil, no - 1, 1)));
};

// Grafik için aylık satırları TL cinsine çevirir; gizliyken tutarlar gösterilmez.
export const grafikVerisi = (aylar, gizli) =>
  (aylar ?? []).map((a) => ({
    ay: ayEtiketi(a.ay),
    gelir: gizli ? 0 : (a.gelir_kurus - a.vergi_kurus) / 100,
    maas: gizli ? 0 : a.maas_kurus / 100,
  }));

// Gizli kipte tutar yerine maske gösterir.
export const tutarVeyaMaske = (bicimli, gizli) => (gizli ? MASKE : bicimli);

// Faturanın durumu. Avans alınmış açık fatura ayrıca belirtilir.
export const faturaDurumu = (fatura) => {
  if (fatura.durum === 'ODENDI') return { etiket: 'Ödendi', renk: MAAS_DURUM_RENKLERI.TAM };
  if (fatura.durum === 'IPTAL') return { etiket: 'İptal edildi', renk: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
  if (fatura.avans_kurus > 0) return { etiket: 'Avans alındı', renk: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300' };
  return { etiket: 'Ödeme bekleniyor', renk: MAAS_DURUM_RENKLERI.DUSURULDU };
};
