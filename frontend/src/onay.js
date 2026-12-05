// Onay penceresi için saf erişilebilirlik, odak döngüsü ve ayrıntı hazırlama yardımcıları.
import { gizliBicimle } from './gizli.js';
import { kurusuBicimle } from './para.js';

// İşlem yıkıcıysa alertdialog, değilse dialog rolü döner.
export const pencereRolu = (tehlikeli) => (tehlikeli ? 'alertdialog' : 'dialog');

// Yıkıcı işlemlerde başlangıç odağı Vazgeç, normal onaylarda Onayla düğmesine verilir.
export const ilkOdakHedefi = (tehlikeli) => (tehlikeli ? 'vazgec' : 'onayla');

// Tab ve Shift+Tab ile pencere içinde dönen bir sonraki odak indeksini hesaplar.
export const odakSirasiHesapla = (aktifIndeks, toplam, geriMi = false) => {
  if (!Number.isInteger(toplam) || toplam <= 0) return -1;
  if (geriMi) {
    if (aktifIndeks <= 0 || aktifIndeks >= toplam) return toplam - 1;
    return aktifIndeks - 1;
  }
  if (aktifIndeks < 0 || aktifIndeks >= toplam - 1) return 0;
  return aktifIndeks + 1;
};

// İhtiyaç kredisi başvuru onay penceresindeki özet satırlarını gizlilik ayarına göre hazırlar.
export const krediBasvuruAyrintilari = ({ tutarKurus, vadeAy, onSonuc = null, gizli = false }) => {
  const satirlar = [
    { etiket: 'Kredi tutarı', deger: gizliBicimle(gizli, kurusuBicimle(tutarKurus)) },
    { etiket: 'Vade', deger: `${vadeAy} ay` },
  ];
  if (onSonuc && onSonuc.karar !== 'RET') {
    if (onSonuc.taksit_kurus > 0) {
      satirlar.push({ etiket: 'Aylık taksit', deger: gizliBicimle(gizli, kurusuBicimle(onSonuc.taksit_kurus)) });
    }
    if (onSonuc.toplam_geri_odeme_kurus > 0) {
      satirlar.push({
        etiket: 'Toplam geri ödeme',
        deger: gizliBicimle(gizli, kurusuBicimle(onSonuc.toplam_geri_odeme_kurus)),
      });
    }
  }
  return satirlar;
};
