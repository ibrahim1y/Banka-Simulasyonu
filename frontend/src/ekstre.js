// Kredi kartı ekstresi, ödeme tutarları ve taksit önizlemesi için saf yardımcılar.

// Ekstre durum kodlarının Türkçe etiketleri.
export const EKSTRE_DURUMLARI = {
  ACIK: 'Açık',
  ASGARI_ODENDI: 'Asgari ödendi',
  ODENDI: 'Ödendi',
  // Dönem borcu son ödeme tarihinden sonra kapatılan ekstre.
  GEC_ODENDI: 'Geç ödendi',
  GECIKMEDE: 'Gecikmede',
};

// Ekstre durum rozetlerinin renk sınıfları.
export const EKSTRE_DURUM_RENKLERI = {
  ACIK: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  ASGARI_ODENDI: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  ODENDI: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  GEC_ODENDI: 'bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-200',
  GECIKMEDE: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};

// Bilinmeyen durum kodları için güvenli etiket dönüşü.
export const ekstreDurumEtiketi = (durum) => EKSTRE_DURUMLARI[durum] ?? durum;

// İstanbul saatine göre yıl, ay ve gün parçalarını okuyan biçimleyici.
const ISTANBUL_PARCALAR = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// Yüzde oranlarını Türkçe ondalık biçiminde göstermek için sayı biçimleyici.
const ORAN_BICIMI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

// Unix saniyesini İstanbul saatine göre { yil, ay, gun } nesnesine çevirir.
export const istanbulTarihParcalari = (saniye) => {
  const parcalar = ISTANBUL_PARCALAR.formatToParts(new Date(saniye * 1000));
  const bul = (tur) => Number(parcalar.find((p) => p.type === tur).value);
  return { yil: bul('year'), ay: bul('month'), gun: bul('day') };
};

// İstanbul saatine göre sonraki hesap kesimi tarihini Unix saniyesi olarak hesaplar.
// Kesim, kesim gününün İstanbul saatiyle 00:10'unda yapılır; o an geçtiyse sıradaki kesim gelecek aydadır.
// İstanbul yıl boyu UTC+3'tür.
const kesimAni = (yil, ay, kesimGunu) => Math.floor(Date.UTC(yil, ay - 1, kesimGunu, 0, 10, 0) / 1000) - 3 * 3600;

export const sonrakiKesimTarihi = (kesimGunu, simdiSaniye = Math.floor(Date.now() / 1000)) => {
  const { yil, ay } = istanbulTarihParcalari(simdiSaniye);
  const buAy = kesimAni(yil, ay, kesimGunu);
  if (simdiSaniye < buAy) return buAy;
  return ay === 12 ? kesimAni(yil + 1, 1, kesimGunu) : kesimAni(yil, ay + 1, kesimGunu);
};

// Son ödeme tarihine kalan (veya geçen) gün sayısını İstanbul takvim gününe göre hesaplar.
export const sonOdemeGunFarki = (sonOdemeSaniye, simdiSaniye = Math.floor(Date.now() / 1000)) => {
  const gunNo = (saniye) => {
    const { yil, ay, gun } = istanbulTarihParcalari(saniye);
    return Math.floor(Date.UTC(yil, ay - 1, gun) / 86_400_000);
  };
  return gunNo(sonOdemeSaniye) - gunNo(simdiSaniye);
};

// Son ödeme tarihine kalan veya geçen gün bilgisini okunur Türkçe metne çevirir.
export const sonOdemeDurumMetni = (sonOdemeSaniye, simdiSaniye = Math.floor(Date.now() / 1000)) => {
  const fark = sonOdemeGunFarki(sonOdemeSaniye, simdiSaniye);
  if (fark > 0) return `${fark} gün kaldı`;
  if (fark === 0) return 'Bugün son gün';
  return `${Math.abs(fark)} gün geçti`;
};

// Ödenmiş kısmı düşerek asgari, dönem borcu ve tüm borç için kalan ödeme tutarlarını hesaplar.
export const kalanOdemeTutarlari = (ekstre) => {
  const tumBorc = Math.max(0, ekstre?.borc_kurus ?? 0);
  const sonEkstre = ekstre?.ekstreler?.[0] ?? null;
  if (!sonEkstre) {
    return { asgariKalan: 0, donemKalan: 0, tumBorc };
  }
  const odenen = sonEkstre.odenen_kurus ?? 0;
  const asgariKalan = Math.min(tumBorc, Math.max(0, sonEkstre.asgari_kurus - odenen));
  const donemKalan = Math.min(tumBorc, Math.max(0, sonEkstre.donem_borcu_kurus - odenen));
  return { asgariKalan, donemKalan, tumBorc };
};

// Taksitli harcamada aylık tutar önizlemesini hesaplar; kalan kuruşlar ilk taksite eklenir.
export const aylikTaksitOnizleme = (tutarKurus, taksitSayisi) => {
  if (!Number.isInteger(taksitSayisi) || taksitSayisi <= 1) {
    return { ilkTaksit: tutarKurus, digerTaksit: tutarKurus, taksitSayisi: 1, farkliIlk: false };
  }
  const taban = Math.floor(tutarKurus / taksitSayisi);
  const kalan = tutarKurus % taksitSayisi;
  return {
    ilkTaksit: taban + kalan,
    digerTaksit: taban,
    taksitSayisi,
    farkliIlk: kalan > 0,
  };
};

// Onbinde cinsinden gelen faiz veya vergi oranını yüzde metnine çevirir (375 -> "%3,75").
export const oranYuzdeBicimle = (onbinde) => `%${ORAN_BICIMI.format(onbinde / 100)}`;

// Limit kullanım oranını 0 ile 100 arasında tam sayı yüzde olarak hesaplar.
export const kullanilanOran = (borcKurus, limitKurus) => {
  if (!limitKurus || limitKurus <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((borcKurus / limitKurus) * 100)));
};
