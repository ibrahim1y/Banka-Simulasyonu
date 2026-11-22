// Tutarlar her yerde tam sayı kuruş olarak tutulur, ondalık yuvarlama hatası oluşmaz.
// Ekranda gösterirken ve kullanıcıdan tutar alırken yalnızca bu iki fonksiyon kullanılır.

const BICIM = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

// 150000 kuruş -> "₺1.500,00"
export const kurusuBicimle = (kurus) => BICIM.format(kurus / 100);

// Kullanıcının yazdığı tutarı kuruşa çevirir. "1.500,50", "1500,5" ve "1500.50" kabul edilir.
// Sıfır, eksi, ikiden fazla ondalık hane veya geçersiz yazımda null döner.
export const tutariKurusaCevir = (metin) => {
  const temiz = String(metin).trim().replace(/\s/g, '');
  const eslesme = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{1,2}))?$/.exec(temiz);
  if (!eslesme) return null;
  const lira = Number(eslesme[1].replace(/\./g, ''));
  const kurus = Number((eslesme[2] ?? '').padEnd(2, '0'));
  const toplam = lira * 100 + kurus;
  return Number.isSafeInteger(toplam) && toplam > 0 ? toplam : null;
};
