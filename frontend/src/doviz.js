// Döviz ve altın miktarlarını ayrıştırma, biçimleme ve TL karşılığı hesaplama yardımcıları.

export const DOVIZ_EN_AZ_TL_KURUS = 100;
export const DOVIZ_EN_COK_TL_KURUS = 10_000_000;

export const DOVIZ_ISLEM_YONLERI = {
  ALIS: 'Alış',
  SATIS: 'Satış',
};

const MIKTAR_BICIMI = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Kullanıcının girdiği ondalık miktarı birimin yüzde birine çevirir (ör. "1,5" -> 150).
export const miktariYuzdebireCevir = (metin) => {
  const temiz = String(metin ?? '').trim().replace(/\s/g, '');
  const eslesme = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{1,2}))?$/.exec(temiz);
  if (!eslesme) return null;
  const tam = Number(eslesme[1].replace(/\./g, ''));
  const yuzdebir = Number((eslesme[2] ?? '').padEnd(2, '0'));
  const toplam = tam * 100 + yuzdebir;
  return Number.isSafeInteger(toplam) && toplam > 0 ? toplam : null;
};

// Yüzdebir tam sayı miktarını ekranda okunabilir biçime çevirir (ör. 150 -> "1,50 dolar").
export const miktariBicimle = (miktar, birimAdi) => {
  const deger = Number.isFinite(miktar) ? miktar / 100 : 0;
  const metin = MIKTAR_BICIMI.format(deger);
  return birimAdi ? `${metin} ${birimAdi}` : metin;
};

// Döviz/altın miktarı ile kurdan TL kuruş karşılığını hesaplar (alışta yukarı, satışta aşağı yuvarlar).
export const tlKarsiligiHesapla = (miktar, kurKurus, yon) => {
  if (!Number.isSafeInteger(miktar) || miktar <= 0) return null;
  if (!Number.isSafeInteger(kurKurus) || kurKurus <= 0) return null;
  const carpim = miktar * kurKurus;
  if (!Number.isSafeInteger(carpim)) return null;
  if (yon === 'ALIS') return Math.floor((carpim + 99) / 100);
  if (yon === 'SATIS') return Math.floor(carpim / 100);
  return null;
};

// Mevcut bir döviz veya altın varlığının güncel alış kuruyla TL kuruş değerini döner.
export const varlikTlDegeri = (miktar, alisKurus) => {
  if (!Number.isSafeInteger(miktar) || miktar <= 0) return 0;
  return tlKarsiligiHesapla(miktar, alisKurus, 'SATIS') ?? 0;
};
