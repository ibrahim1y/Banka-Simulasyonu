// Gider etiketleri için saf yardımcılar. Sınırlar sunucudakiyle aynıdır.
export const EN_UZUN_ETIKET = 24;

// Girilen etiketi boşlukları sadeleştirerek döner; boşsa etiket kaldırılır ({ etiket: null }).
export const etiketMetniDenetle = (metin) => {
  const temiz = String(metin ?? '').split(/\s+/).filter(Boolean).join(' ');
  if (!temiz) return { etiket: null };
  if (temiz.length > EN_UZUN_ETIKET) return { hata: `Etiket en fazla ${EN_UZUN_ETIKET} karakter olabilir.` };
  return { etiket: temiz };
};

// Yüklü hareketlerin etiket alanlarını sunucudan yeni gelen listeyle günceller; listede olmayanlar aynen kalır.
export const etiketleriBirlestir = (onceki, yeni) => {
  const harita = new Map(yeni.map((k) => [k.id, k]));
  let degisti = false;
  const sonuc = onceki.map((k) => {
    const g = harita.get(k.id);
    if (!g || (g.etiket === k.etiket && g.etiket_kuraldan === k.etiket_kuraldan && g.etiketlenebilir === k.etiketlenebilir)) return k;
    degisti = true;
    return { ...k, etiket: g.etiket, etiket_kuraldan: g.etiket_kuraldan, etiketlenebilir: g.etiketlenebilir };
  });
  return degisti ? sonuc : onceki;
};

// Etiket özetindeki satırların çubuk genişliği için en büyük tutara göre yüzde.
export const etiketPayi = (tutar, enBuyuk) => (enBuyuk > 0 && tutar > 0 ? Math.max(2, Math.round((tutar / enBuyuk) * 100)) : 0);
