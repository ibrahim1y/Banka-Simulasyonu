// Kumbara hedef ilerlemesi, para bölüştürme ve düzenli ödeme saf hesap yardımcıları.

// Kumbaranın hedefe ulaşma yüzdesini (0-100) hesaplar; hedef yoksa null döner.
export const hedefYuzdesi = (bakiyeKurus, hedefKurus) => {
  if (hedefKurus == null || hedefKurus <= 0) return null;
  if (bakiyeKurus <= 0) return 0;
  if (bakiyeKurus >= hedefKurus) return 100;
  return Math.min(99, Math.floor((bakiyeKurus * 100) / hedefKurus));
};

// Hedefe ulaşmak için kalan tutarı kuruş olarak döner; hedef yoksa null döner.
export const hedefKalanKurus = (bakiyeKurus, hedefKurus) => {
  if (hedefKurus == null || hedefKurus <= 0) return null;
  return Math.max(0, hedefKurus - Math.max(0, bakiyeKurus));
};

// Toplam tutarı seçilen kişi sayısına (isteğe bağlı olarak isteyen dahil) eşit böler.
// Bölünmeyen kuruşlar isteyen dahilse onda kalır, değilse ilk kişiye eklenir.
export const bolusmePayi = (toplamKurus, kisiSayisi, kendisiDahil = false) => {
  if (!Number.isInteger(toplamKurus) || toplamKurus <= 0) return null;
  if (!Number.isInteger(kisiSayisi) || kisiSayisi <= 0) return null;
  const toplamKisi = kisiSayisi + (kendisiDahil ? 1 : 0);
  const payKurus = Math.floor(toplamKurus / toplamKisi);
  const kalanKurus = toplamKurus - payKurus * toplamKisi;
  return {
    toplamKisi,
    payKurus,
    ilkKisiPayiKurus: kendisiDahil ? payKurus : payKurus + kalanKurus,
    kendiPayiKurus: kendisiDahil ? payKurus + kalanKurus : 0,
    kalanKurus,
  };
};

// Hesap numarasını boşluklardan arındırıp büyük harfe çevirir.
export const hesapNoTemizle = (metin) => String(metin ?? '').trim().toUpperCase();

// Para isteklerini bekleyenler üstte, kendi içinde yeniden eskiye sıralar.
export const istekleriSirala = (liste) =>
  [...(liste ?? [])].sort((a, b) => {
    const aBekliyor = a.durum === 'BEKLIYOR' ? 0 : 1;
    const bBekliyor = b.durum === 'BEKLIYOR' ? 0 : 1;
    if (aBekliyor !== bBekliyor) return aBekliyor - bBekliyor;
    return b.id - a.id;
  });

// Düzenli ödeme gününün 1 ile 28 arasında tam sayı olup olmadığını denetler.
export const odemeGunuGecerliMi = (gun) => Number.isInteger(gun) && gun >= 1 && gun <= 28;
