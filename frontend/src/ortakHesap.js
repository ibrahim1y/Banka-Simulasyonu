// Ortak hesaplar için saf yardımcı ve doğrulama fonksiyonları.

export const EN_UZUN_ORTAK_AD = 30;
const DAVET_KODU_DESENI = /^ORT-[A-Z0-9]{6}$/;

// Üyenin aylık harcama limitinden kalan tutarı kuruş cinsinden hesaplar; limit yoksa null döner.
export const kalanLimit = (uye) => {
  if (!uye || uye.aylik_limit_kurus == null) return null;
  const harcanan = Number(uye.bu_ay_harcadi_kurus ?? 0);
  return Math.max(0, uye.aylik_limit_kurus - harcanan);
};

// Ortak hesap hareketini okunabilir Türkçe özete çevirir.
export const hareketMetni = (h) => {
  const kim = h?.kim || 'Üye';
  if (h?.tur === 'KOYMA') return `${kim} para koydu`;
  if (h?.tur === 'CEKME') return `${kim} çekti`;
  if (h?.tur === 'HAVALE') {
    return h.karsi_taraf ? `${kim} → ${h.karsi_taraf} havale` : `${kim} havale yaptı`;
  }
  return `${kim} işlem yaptı`;
};

// Girilen davet kodunun boşluklarını temizler, büyük harfe çevirir ve ORT-XXXXXX biçimini denetler.
export const davetKoduDenetle = (metin) => {
  const kod = String(metin ?? '').replace(/\s+/g, '').toUpperCase();
  if (!kod) return { hata: 'Davet kodu boş olamaz.' };
  if (!DAVET_KODU_DESENI.test(kod)) {
    return { hata: 'Davet kodu ORT-XXXXXX biçiminde olmalıdır.' };
  }
  return { kod };
};

// Ortak hesap adındaki fazla boşlukları sadeleştirir ve 1–30 karakter sınırını denetler.
export const adDenetle = (metin) => {
  const ad = String(metin ?? '').split(/\s+/).filter(Boolean).join(' ');
  if (!ad) return { hata: 'Hesap adı boş olamaz.' };
  if (ad.length > EN_UZUN_ORTAK_AD) {
    return { hata: `Hesap adı en fazla ${EN_UZUN_ORTAK_AD} karakter olabilir.` };
  }
  return { ad };
};

// Her üyenin bu ay koyduğu tutarın toplam koyulana oranını tam sayı yüzde olarak hesaplar.
export const payYuzdesi = (uyeler) => {
  if (!Array.isArray(uyeler) || uyeler.length === 0) return [];
  const tutarlar = uyeler.map((u) => Math.max(0, Number(u?.bu_ay_koydu_kurus ?? 0)));
  const toplam = tutarlar.reduce((birikim, t) => birikim + t, 0);
  if (toplam <= 0) return tutarlar.map(() => 0);
  return tutarlar.map((t) => Math.round((t / toplam) * 100));
};
