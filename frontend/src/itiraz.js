// Harcama itirazı için saf yardımcı ve doğrulama fonksiyonları.
import { tutariKurusaCevir } from './para.js';

export const EN_UZUN_ACIKLAMA = 280;

// Müşterinin seçebileceği harcama itirazı nedenleri.
export const NEDENLER = [
  {
    kod: 'TANIMIYORUM',
    ad: 'Bu harcamayı ben yapmadım',
    aciklama: 'Kart bilgim dışında yapılan yetkisiz bir harcama.',
  },
  {
    kod: 'MUKERRER',
    ad: 'İki kez çekildi',
    aciklama: 'Aynı iş yerinde aynı tutar birden fazla kez çekildi.',
  },
  {
    kod: 'URUN_GELMEDI',
    ad: 'Ürün veya hizmet gelmedi',
    aciklama: 'Satın aldığım ürün teslim edilmedi ya da hizmet verilmedi.',
  },
  {
    kod: 'IADE_YAPILMADI',
    ad: 'İptal ettim ama iade gelmedi',
    aciklama: 'İşlemi iptal ettim ancak tutar kartıma iade edilmedi.',
  },
  {
    kod: 'TUTAR_FARKLI',
    ad: 'Tutar farklı çekildi',
    aciklama: 'Onayladığım tutardan daha yüksek bir tutar çekildi.',
  },
];

const DURUM_ETIKETLERI = {
  INCELEMEDE: 'İncelemede',
  KABUL: 'Kabul edildi',
  RED: 'Reddedildi',
  IPTAL: 'Geri çekildi',
};

const DURUM_RENKLERI = {
  INCELEMEDE: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
  KABUL: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  RED: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  IPTAL: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

// İtiraz durum kodunu Türkçe etikete çevirir.
export const durumEtiketi = (durum) => DURUM_ETIKETLERI[durum] ?? durum ?? '';

// İtiraz durumuna uygun rozet renk sınıflarını döner.
export const durumRengi = (durum) => DURUM_RENKLERI[durum] ?? DURUM_RENKLERI.IPTAL;

// İtiraz formundaki alanları doğrular; geçerliyse null, değilse Türkçe hata metni döner.
export const itirazDenetle = ({ neden, dogruTutarMetni, islemTutarKurus, aciklama }) => {
  if (!neden || !NEDENLER.some((n) => n.kod === neden)) {
    return 'Lütfen bir itiraz nedeni seçin.';
  }
  if (neden === 'TUTAR_FARKLI') {
    const dogruKurus = tutariKurusaCevir(dogruTutarMetni ?? '');
    if (dogruKurus == null) {
      return 'Geçerli bir doğru tutar girin.';
    }
    if (typeof islemTutarKurus === 'number' && dogruKurus >= islemTutarKurus) {
      return 'Doğru tutar işlem tutarından küçük olmalıdır.';
    }
  }
  if (aciklama != null && String(aciklama).trim().length > EN_UZUN_ACIKLAMA) {
    return `Açıklama en fazla ${EN_UZUN_ACIKLAMA} karakter olabilir.`;
  }
  return null;
};
