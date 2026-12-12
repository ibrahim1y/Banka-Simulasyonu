// Karekod ile ödeme için saf biçimlendirme ve doğrulama yardımcıları.
import { KATEGORILER, etiket } from './bicim.js';

const KOD_DESENI = /^KRK1-(\d+)-(\d+)-[0-9A-F]{6}$/;

// Girilen karekod metnindeki boşlukları temizler ve büyük harfe çevirir.
export const kodTemizle = (metin) => String(metin ?? '').replace(/\s+/g, '').toUpperCase();

// Karekodun yalnızca metin biçimini denetler; kontrol hanesi sunucuda doğrulanır.
export const kodBicimiGecerli = (metin) => {
  const temiz = kodTemizle(metin);
  const eslesme = KOD_DESENI.exec(temiz);
  if (!eslesme) return false;
  const isYeriId = Number(eslesme[1]);
  const tutarKurus = Number(eslesme[2]);
  return Number.isSafeInteger(isYeriId) && isYeriId > 0 && Number.isSafeInteger(tutarKurus) && tutarKurus >= 0;
};

// İş yeri kategori kodunu Türkçe ekrandaki adına çevirir.
export const kategoriAdi = (kategori) => (kategori ? etiket(KATEGORILER, kategori) : '');
