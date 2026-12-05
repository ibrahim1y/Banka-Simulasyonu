// Kredi kartı borcu ödeme sayfası için saf yardımcı fonksiyonlar.
import { tutariKurusaCevir } from './para.js';

// Desteklenen kart borcu ödeme seçenek kodları.
export const ODEME_SECENEKLERI = ['asgari', 'donem', 'tum', 'diger'];

// Seçenek ve isteğe bağlı kuruş tutarıyla ödeme sayfası adresini üretir.
export const kartOdemeYolu = (secenek, tutarKurus = null) => {
  const parametreler = new URLSearchParams();
  if (ODEME_SECENEKLERI.includes(secenek)) {
    parametreler.set('secenek', secenek);
  }
  if (Number.isSafeInteger(tutarKurus) && tutarKurus > 0) {
    parametreler.set('tutar', String(tutarKurus));
  }
  const sorgu = parametreler.toString();
  return sorgu ? `/kartlar/borc-ode?${sorgu}` : '/kartlar/borc-ode';
};

// Tam sayı kuruş değerini TL giriş alanının virgüllü metnine çevirir.
export const kurusuGirdiMetnineCevir = (kurus) => {
  if (!Number.isSafeInteger(kurus) || kurus <= 0) return '';
  return (kurus / 100).toFixed(2).replace('.', ',');
};

// Verilen seçenek kodunun kalan tutarına göre seçilebilir olup olmadığını döner.
export const secenekEtkinMi = (secenek, tutarlar) => {
  if (secenek === 'asgari') return (tutarlar?.asgariKalan ?? 0) > 0;
  if (secenek === 'donem') return (tutarlar?.donemKalan ?? 0) > 0;
  if (secenek === 'tum') return (tutarlar?.tumBorc ?? 0) > 0;
  return secenek === 'diger';
};

// Adres sorgusundan başlangıç ödeme seçeneğini ve özel tutar metnini ayrıştırır.
export const odemeSorgusunuAyristir = (aramaParametreleri, tutarlar) => {
  const parametreler =
    aramaParametreleri instanceof URLSearchParams
      ? aramaParametreleri
      : new URLSearchParams(aramaParametreleri ?? '');
  const hamSecenek = parametreler.get('secenek');
  const hamTutar = parametreler.get('tutar');
  const kurusDegeri = hamTutar && /^\d+$/.test(hamTutar.trim()) ? Number(hamTutar.trim()) : null;
  const digerMetin =
    kurusDegeri !== null && Number.isSafeInteger(kurusDegeri) && kurusDegeri > 0
      ? kurusuGirdiMetnineCevir(kurusDegeri)
      : '';

  if (ODEME_SECENEKLERI.includes(hamSecenek) && secenekEtkinMi(hamSecenek, tutarlar)) {
    return { secenek: hamSecenek, digerMetin: hamSecenek === 'diger' ? digerMetin : '' };
  }
  if (digerMetin) {
    return { secenek: 'diger', digerMetin };
  }
  if ((tutarlar?.tumBorc ?? 0) > 0) {
    return { secenek: 'tum', digerMetin: '' };
  }
  return { secenek: 'diger', digerMetin: '' };
};

// Seçili ödeme seçeneğine göre ödenecek tutarı kuruş cinsinden hesaplar.
export const secenekTutariniHesapla = (secenek, tutarlar, digerMetin = '') => {
  if (secenek === 'asgari') return tutarlar?.asgariKalan ?? 0;
  if (secenek === 'donem') return tutarlar?.donemKalan ?? 0;
  if (secenek === 'tum') return tutarlar?.tumBorc ?? 0;
  if (secenek === 'diger') return tutariKurusaCevir(digerMetin);
  return null;
};

// Ödeme sonrasında kalacak kart borcunu sıfırın altına düşmeden hesaplar.
export const kalanBorcHesapla = (tumBorc, odenecekKurus) => {
  const borc = Math.max(0, tumBorc ?? 0);
  if (!Number.isSafeInteger(odenecekKurus) || odenecekKurus <= 0) return borc;
  return Math.max(0, borc - odenecekKurus);
};

// Ödenecek tutarı borç ve vadesiz hesap bakiyesine göre doğrular.
export const odemeDogrula = ({ secenek, digerMetin = '', odenecekKurus, tumBorc, vadesizBakiye }) => {
  if ((tumBorc ?? 0) <= 0) {
    return { gecerli: false, uyari: null };
  }
  if (secenek === 'diger' && !String(digerMetin ?? '').trim()) {
    return { gecerli: false, uyari: null };
  }
  if (!Number.isSafeInteger(odenecekKurus) || odenecekKurus <= 0) {
    return { gecerli: false, uyari: 'Geçerli bir tutar girin (ör. 250 veya 250,50).' };
  }
  if (odenecekKurus > (vadesizBakiye ?? 0)) {
    return { gecerli: false, uyari: 'Ödenecek tutar vadesiz hesap bakiyesini aşıyor.' };
  }
  if (odenecekKurus > tumBorc) {
    return { gecerli: false, uyari: 'Ödenecek tutar toplam borçtan büyük olamaz.' };
  }
  return { gecerli: true, uyari: null };
};

// Ödeme sonucunda gösterilecek işlem anı (unix saniye).
export const simdiSaniye = () => Math.floor(Date.now() / 1000);
