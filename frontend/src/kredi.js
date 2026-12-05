// Kredi notu, ihtiyaç kredisi ön değerlendirme ve ödeme planı için saf yardımcılar.
import { MASKE } from './gizli.js';

// Onbinde oranları Türkçe yüzde metnine çevirmek için sayı biçimleyici.
const ORAN_BICIMI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

// Kredi notu etiketlerine karşılık gelen renk sınıfları.
export const NOT_RENKLERI = {
  'Çok iyi': {
    rozet: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
    metin: 'text-emerald-700 dark:text-emerald-400',
    cubuk: 'bg-emerald-600 dark:bg-emerald-500',
    yay: 'stroke-emerald-600 dark:stroke-emerald-400',
  },
  İyi: {
    rozet: 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300',
    metin: 'text-teal-700 dark:text-teal-400',
    cubuk: 'bg-teal-600 dark:bg-teal-500',
    yay: 'stroke-teal-600 dark:stroke-teal-400',
  },
  'Az riskli': {
    rozet: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
    metin: 'text-amber-700 dark:text-amber-400',
    cubuk: 'bg-amber-500 dark:bg-amber-400',
    yay: 'stroke-amber-500 dark:stroke-amber-400',
  },
  'Orta riskli': {
    rozet: 'bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-200',
    metin: 'text-orange-700 dark:text-orange-400',
    cubuk: 'bg-orange-500 dark:bg-orange-400',
    yay: 'stroke-orange-500 dark:stroke-orange-400',
  },
  'En riskli': {
    rozet: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
    metin: 'text-rose-700 dark:text-rose-400',
    cubuk: 'bg-rose-600 dark:bg-rose-500',
    yay: 'stroke-rose-600 dark:stroke-rose-400',
  },
};

const VARSAYILAN_NOT_RENGI = {
  rozet: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  metin: 'text-slate-700 dark:text-slate-300',
  cubuk: 'bg-slate-500',
  yay: 'stroke-slate-500',
};

// Kredi notu etiketine göre renk sınıfı kümesini döner.
export const notRengi = (etiket) => NOT_RENKLERI[etiket] ?? VARSAYILAN_NOT_RENGI;

// Onbinde cinsinden faiz veya vergi oranını yüzde metnine çevirir (329 -> "%3,29").
export const onbindeYuzdeBicimle = (onbinde) => {
  if (onbinde === null || onbinde === undefined || !Number.isFinite(onbinde)) return '—';
  return `%${ORAN_BICIMI.format(onbinde / 100)}`;
};

// Her kredi notu bileşeni için notu yükseltmeye yönelik kısa Türkçe ipuçları.
export const NOT_IPUCLARI = {
  GELIR: 'Son 3 ayda hesabınıza düzenli gelir girişi olması notunuzu ve kredi limitinizi artırır.',
  ODEME: 'Kart ekstrelerinizi ve kredi taksitlerinizi son ödeme gününden önce ödeyerek ödeme geçmişinizi güçlendirin.',
  LIMIT: 'Kredi kartı limit kullanımınızı düşük tutmak notunuza olumlu yansır.',
  SURE: 'Hesabınızı aktif olarak daha uzun süre kullanmanız ilişki süresi puanınızı yükseltir.',
  BORC: 'Mevcut kredi taksitlerinizin gelire oranını düşürmek veya açık kredileri kapatmak puanınızı artırır.',
};

// Doluluk oranı en düşük bileşenlerden notu yükseltmek için en fazla belirtilen sayıda ipucu üretir.
export const notYukseltmeIpuclari = (bilesenler, enFazla = 2) => {
  if (!Array.isArray(bilesenler) || bilesenler.length === 0 || enFazla <= 0) return [];
  return [...bilesenler]
    .filter((b) => b && b.en_cok > 0 && b.puan < b.en_cok && NOT_IPUCLARI[b.kod])
    .sort((a, b) => a.puan / a.en_cok - b.puan / b.en_cok)
    .slice(0, enFazla)
    .map((b) => ({
      kod: b.kod,
      ad: b.ad,
      ipucu: NOT_IPUCLARI[b.kod],
    }));
};

// Ön değerlendirme ve kesin başvuru karar etiketleri.
export const ON_DEGERLENDIRME_KARARLARI = {
  ONAY: 'Onaylanabilir',
  KARSI_TEKLIF: 'Karşı teklif',
  RET: 'Uygun değil',
};

export const BASVURU_KARARLARI = {
  ONAY: 'Onaylandı',
  KARSI_TEKLIF: 'Karşı teklif',
  RET: 'Uygun değil',
};

// Başvuru karar rozetlerinin renk sınıfları.
export const BASVURU_KARAR_RENKLERI = {
  ONAY: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  KARSI_TEKLIF: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  RET: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};

// Başvuru veya ön değerlendirme karar kodunu Türkçe etikete çevirir.
export const basvuruKararEtiketi = (karar, onDegerlendirmeMi = false) => {
  const sozluk = onDegerlendirmeMi ? ON_DEGERLENDIRME_KARARLARI : BASVURU_KARARLARI;
  return sozluk[karar] ?? karar;
};

// Ödeme planı taksit durumlarının Türkçe etiketleri ve renk sınıfları.
export const TAKSIT_DURUMLARI = {
  BEKLIYOR: 'Bekliyor',
  GECIKMEDE: 'Gecikmede',
  ODENDI: 'Ödendi',
  ERKEN_KAPANDI: 'Erken kapandı',
};

export const TAKSIT_DURUM_RENKLERI = {
  BEKLIYOR: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  GECIKMEDE: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  ODENDI: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  ERKEN_KAPANDI: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

// Taksit durum kodunu Türkçe etikete çevirir.
export const taksitDurumEtiketi = (durum) => TAKSIT_DURUMLARI[durum] ?? durum;

// Kredi durum kodlarının Türkçe etiketleri.
export const KREDI_DURUMLARI = {
  AKTIF: 'Aktif',
  KAPANDI: 'Kapandı',
};

export const krediDurumEtiketi = (durum) => KREDI_DURUMLARI[durum] ?? durum;

// Ödeme planı satırlarından toplam anapara, faiz, vergi, taksit ve durum sayılarını hesaplar.
export const planOzeti = (plan) => {
  if (!Array.isArray(plan) || plan.length === 0) {
    return {
      toplamAnaparaKurus: 0,
      toplamFaizKurus: 0,
      toplamVergiKurus: 0,
      toplamTaksitKurus: 0,
      toplamGecikmeKurus: 0,
      odenenSayisi: 0,
      gecikmedeSayisi: 0,
      toplamSayisi: 0,
    };
  }
  return plan.reduce(
    (acc, s) => {
      acc.toplamAnaparaKurus += s.anapara_kurus ?? 0;
      acc.toplamFaizKurus += s.faiz_kurus ?? 0;
      acc.toplamVergiKurus += s.vergi_kurus ?? 0;
      acc.toplamTaksitKurus += s.taksit_kurus ?? 0;
      acc.toplamGecikmeKurus += s.gecikme_faizi_kurus ?? 0;
      if (s.durum === 'ODENDI' || s.durum === 'ERKEN_KAPANDI') acc.odenenSayisi += 1;
      if (s.durum === 'GECIKMEDE') acc.gecikmedeSayisi += 1;
      acc.toplamSayisi += 1;
      return acc;
    },
    {
      toplamAnaparaKurus: 0,
      toplamFaizKurus: 0,
      toplamVergiKurus: 0,
      toplamTaksitKurus: 0,
      toplamGecikmeKurus: 0,
      odenenSayisi: 0,
      gecikmedeSayisi: 0,
      toplamSayisi: 0,
    },
  );
};

// Not aralıkları tablosu için üst ve alt sınır metnini üretir (ör. "1700 – 1900").
export const notAraligiMetni = (araliklar, indeks, enCok = 1900) => {
  if (!Array.isArray(araliklar) || !araliklar[indeks]) return '';
  const enAz = araliklar[indeks].en_az;
  const ust = indeks === 0 ? enCok : araliklar[indeks - 1].en_az - 1;
  return `${enAz} – ${ust}`;
};

// Sunucu metinlerindeki "35.000,00 TL" biçimli tutarları gizlilik açıkken maskeler.
export const tutarlariGizle = (gizliMi, metin) =>
  gizliMi && typeof metin === 'string' ? metin.replace(/-?\d{1,3}(?:\.\d{3})*,\d{2} TL/g, MASKE) : metin;
