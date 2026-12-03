// Kolay adres (takma ad) doğrulama ve "@takmaad" alıcı çözümleme yardımcıları.

const TAKMA_AD_DESENI = /^[a-z][a-z0-9._]{2,19}$/;

// Kullanıcının girdiği takma adı baştaki "@" ve boşluklardan temizleyip küçük harfe çevirir.
export const takmaAdTemizle = (metin) => String(metin ?? '').trim().replace(/^@/, '').toLowerCase();

// Temizlenmiş takma adın sunucu kurallarına uyup uymadığını denetler.
export const takmaAdGecerliMi = (metin) => TAKMA_AD_DESENI.test(takmaAdTemizle(metin));

// Geçersiz takma ad için kullanıcıya gösterilecek Türkçe hata mesajını döner; geçerliyse null.
export const takmaAdHatasi = (metin) => {
  const temiz = takmaAdTemizle(metin);
  if (!temiz) return 'Bir takma ad girin.';
  if (temiz.length < 3 || temiz.length > 20) return 'Takma ad 3 ile 20 karakter arasında olmalı.';
  if (!/^[a-z]/.test(temiz)) return 'Takma ad küçük harfle (a-z) başlamalı.';
  if (!TAKMA_AD_DESENI.test(temiz)) return 'Yalnızca a-z, 0-9, nokta (.) ve alt çizgi (_) kullanılabilir.';
  return null;
};

// Alıcı alanına "@takmaad" biçiminde giriş yapılıp yapılmadığını belirler.
export const aliciTakmaAdMi = (metin) => String(metin ?? '').trim().startsWith('@');

// "@takmaad" biçimindeki alıcıdan küçük harfli takma adı çıkarır; değilse null döner.
export const aliciTakmaAdi = (metin) => {
  const temiz = String(metin ?? '').trim();
  if (!temiz.startsWith('@')) return null;
  return temiz.slice(1).toLowerCase();
};
