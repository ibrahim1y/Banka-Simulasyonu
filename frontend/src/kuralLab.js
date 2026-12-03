// Kural laboratuvarı birim dönüşümü, doğrulama, gruplama ve fark hesabı için saf yardımcılar.

const BIRIM_ETIKETLERI = {
  kat: 'kat',
  kurus: 'TL',
  adet: 'adet',
  saat: 'saat',
};

// Kural alanı biriminin kullanıcıya gösterilecek etiketini döner.
export const birimEtiketi = (birim) => BIRIM_ETIKETLERI[birim] ?? birim;

// API değerini ekranda gösterilecek değere çevirir (kurus birimi TL'ye dönüştürülür).
export const gorunenDegereCevir = (deger, birim) => {
  if (!Number.isFinite(deger)) return '';
  if (birim === 'kurus') return deger / 100;
  return deger;
};

// Kullanıcının girdiği görünen değeri API'nin beklediği sayıya çevirir; geçersizse null döner.
export const apiDegerineCevir = (gorunenDeger, birim) => {
  const metin = String(gorunenDeger ?? '').trim().replace(',', '.');
  if (!metin) return null;
  const sayi = Number(metin);
  if (!Number.isFinite(sayi)) return null;
  if (birim === 'kurus') {
    const kurus = Math.round(sayi * 100);
    return Number.isSafeInteger(kurus) ? kurus : null;
  }
  // Kat, adet ve saat alanları tam sayı olmalıdır; ondalıklı değer sunucuya gönderilmez.
  return Number.isInteger(sayi) ? sayi : null;
};

// Alanın en az ve en çok sınırlarını ekranda gösterilen birime çevirir.
export const gorunenSinirlar = (alan) => ({
  enAz: gorunenDegereCevir(alan.en_az, alan.birim),
  enCok: gorunenDegereCevir(alan.en_cok, alan.birim),
});

// Alanları kural koduna göre ilk görülme sırasını koruyarak gruplar.
export const alanlariGrupla = (alanlar = []) => {
  const sirali = [];
  const harita = new Map();
  for (const alan of alanlar) {
    let grup = harita.get(alan.kural);
    if (!grup) {
      grup = { kural: alan.kural, alanlar: [] };
      harita.set(alan.kural, grup);
      sirali.push(grup);
    }
    grup.alanlar.push(alan);
  }
  return sirali;
};

// Girdi değerlerini doğrular ve varsayılandan farklı olan ayarları API biçiminde ayıklar.
export const degisenAyarlariAyikla = (varsayilanAyarlar, gorunenAyarlar, alanlar = []) => {
  const degisenler = {};
  for (const alan of alanlar) {
    const ham = gorunenAyarlar?.[alan.anahtar];
    const apiDegeri = apiDegerineCevir(ham, alan.birim);
    if (apiDegeri === null) {
      return { hata: `"${alan.ad}" için geçerli bir sayı girin.`, degisenler: null };
    }
    if (apiDegeri < alan.en_az || apiDegeri > alan.en_cok) {
      const { enAz, enCok } = gorunenSinirlar(alan);
      return {
        hata: `"${alan.ad}" değeri ${enAz} ile ${enCok} ${birimEtiketi(alan.birim)} arasında olmalıdır.`,
        degisenler: null,
      };
    }
    if (apiDegeri !== varsayilanAyarlar?.[alan.anahtar]) {
      degisenler[alan.anahtar] = apiDegeri;
    }
  }
  return { hata: null, degisenler };
};

// Mevcut ve yeni uyarı sayısı arasındaki farkı ve yönünü hesaplar.
export const farkHesapla = (mevcut, yeni) => {
  const fark = (Number.isFinite(yeni) ? yeni : 0) - (Number.isFinite(mevcut) ? mevcut : 0);
  if (fark > 0) return { fark, yon: 'artis', metin: `+${fark.toLocaleString('tr-TR')}` };
  if (fark < 0) return { fark, yon: 'azalis', metin: `−${Math.abs(fark).toLocaleString('tr-TR')}` };
  return { fark: 0, yon: 'ayni', metin: '0' };
};
