// Kategori bütçesi ilerleme yüzdesi, durum değerlendirmesi ve uygun kategori listesi için saf yardımcılar.

// Fatura hariç aylık kart harcaması bütçesi tanımlanabilen kategoriler.
export const BUTCE_KATEGORILERI = [
  'MARKET',
  'AKARYAKIT',
  'RESTORAN',
  'GIYIM',
  'E_TICARET',
  'ULASIM',
  'EGLENCE',
  'SAGLIK',
];

// Harcanan tutarın bütçe limitine oranını tam sayı yüzde olarak hesaplar (aşım durumunda 100'ü geçebilir).
export const butceYuzdesi = (harcananKurus, limitKurus) => {
  if (!Number.isFinite(limitKurus) || limitKurus <= 0) return 0;
  if (!Number.isFinite(harcananKurus) || harcananKurus <= 0) return 0;
  return Math.floor((harcananKurus * 100) / limitKurus);
};

// Bütçe kullanım durumunu eşiklere göre belirler (%80'den az normal, %80-%99 uyari, %100 ve üzeri asildi).
export const butceDurumu = (harcananKurus, limitKurus) => {
  if (!Number.isFinite(limitKurus) || limitKurus <= 0) return 'normal';
  if (!Number.isFinite(harcananKurus) || harcananKurus <= 0) return 'normal';
  if (harcananKurus >= limitKurus) return 'asildi';
  if (harcananKurus * 100 >= limitKurus * 80) return 'uyari';
  return 'normal';
};

// İlerleme çubuğu ve bütçe kartı satırı için yüzde, çubuk genişliği, durum ve kalan/aşım tutarını döner.
export const butceOzeti = (harcananKurus, limitKurus) => {
  const yuzde = butceYuzdesi(harcananKurus, limitKurus);
  const cubukYuzde = Math.min(100, Math.max(0, yuzde));
  const durum = butceDurumu(harcananKurus, limitKurus);
  const gecerliLimit = Number.isFinite(limitKurus) && limitKurus > 0 ? limitKurus : 0;
  const gecerliHarcanan = Number.isFinite(harcananKurus) && harcananKurus > 0 ? harcananKurus : 0;
  return {
    yuzde,
    cubukYuzde,
    durum,
    kalanKurus: gecerliLimit - gecerliHarcanan,
  };
};

// Henüz bütçe tanımlanmamış geçerli harcama kategorilerini listeler.
export const uygunButceKategorileri = (butceler) => {
  const tanimli = new Set((butceler ?? []).map((b) => b.kategori));
  return BUTCE_KATEGORILERI.filter((kod) => !tanimli.has(kod));
};
