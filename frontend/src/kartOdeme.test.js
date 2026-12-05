// Kredi kartı borcu ödeme yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  kalanBorcHesapla,
  kartOdemeYolu,
  kurusuGirdiMetnineCevir,
  odemeDogrula,
  odemeSorgusunuAyristir,
  secenekEtkinMi,
  secenekTutariniHesapla,
} from './kartOdeme.js';

// Ödeme sayfası adresi oluşturma ve kuruş biçimleme testleri.
describe('kartOdemeYolu ve kurusuGirdiMetnineCevir', () => {
  it('seçenek ve tutarla doğru sorgu adresi üretir', () => {
    expect(kartOdemeYolu('asgari')).toBe('/kartlar/borc-ode?secenek=asgari');
    expect(kartOdemeYolu('donem')).toBe('/kartlar/borc-ode?secenek=donem');
    expect(kartOdemeYolu('tum')).toBe('/kartlar/borc-ode?secenek=tum');
    expect(kartOdemeYolu('diger', 40000)).toBe('/kartlar/borc-ode?secenek=diger&tutar=40000');
    expect(kartOdemeYolu('gecersiz', -5)).toBe('/kartlar/borc-ode');
  });

  it('pozitif kuruşu virgüllü TL metnine çevirir', () => {
    expect(kurusuGirdiMetnineCevir(40000)).toBe('400,00');
    expect(kurusuGirdiMetnineCevir(125055)).toBe('1250,55');
    expect(kurusuGirdiMetnineCevir(0)).toBe('');
    expect(kurusuGirdiMetnineCevir(-100)).toBe('');
  });
});

// Sorgu ayrıştırma ve seçenek etkinlik kontrolü testleri.
describe('odemeSorgusunuAyristir', () => {
  const tutarlar = { asgariKalan: 20000, donemKalan: 80000, tumBorc: 120000 };

  it('geçerli ve etkin seçeneği doğrudan seçer', () => {
    expect(odemeSorgusunuAyristir('?secenek=asgari', tutarlar)).toEqual({ secenek: 'asgari', digerMetin: '' });
    expect(odemeSorgusunuAyristir('?secenek=donem', tutarlar)).toEqual({ secenek: 'donem', digerMetin: '' });
    expect(odemeSorgusunuAyristir('?secenek=tum', tutarlar)).toEqual({ secenek: 'tum', digerMetin: '' });
  });

  it('diger seçeneğinde tutar parametresini TL girişine dönüştürür', () => {
    expect(odemeSorgusunuAyristir('?secenek=diger&tutar=45050', tutarlar)).toEqual({
      secenek: 'diger',
      digerMetin: '450,50',
    });
  });

  it('kalanı sıfır olan seçenek istenirse tüm borca düşer', () => {
    const kismi = { asgariKalan: 0, donemKalan: 0, tumBorc: 50000 };
    expect(secenekEtkinMi('asgari', kismi)).toBe(false);
    expect(secenekEtkinMi('donem', kismi)).toBe(false);
    expect(secenekEtkinMi('tum', kismi)).toBe(true);
    expect(odemeSorgusunuAyristir('?secenek=asgari', kismi)).toEqual({ secenek: 'tum', digerMetin: '' });
  });

  it('borç yokken diger seçeneğini boş metinle döner', () => {
    const bos = { asgariKalan: 0, donemKalan: 0, tumBorc: 0 };
    expect(odemeSorgusunuAyristir('', bos)).toEqual({ secenek: 'diger', digerMetin: '' });
  });
});

// Seçenek tutarı ve kalan borç hesaplama testleri.
describe('secenekTutariniHesapla ve kalanBorcHesapla', () => {
  const tutarlar = { asgariKalan: 20000, donemKalan: 80000, tumBorc: 120000 };

  it('seçili seçeneğe göre kuruş tutarını döner', () => {
    expect(secenekTutariniHesapla('asgari', tutarlar)).toBe(20000);
    expect(secenekTutariniHesapla('donem', tutarlar)).toBe(80000);
    expect(secenekTutariniHesapla('tum', tutarlar)).toBe(120000);
    expect(secenekTutariniHesapla('diger', tutarlar, '350,25')).toBe(35025);
    expect(secenekTutariniHesapla('diger', tutarlar, 'gecersiz')).toBeNull();
  });

  it('kalan borcu sıfırın altına düşmeden hesaplar', () => {
    expect(kalanBorcHesapla(120000, 40000)).toBe(80000);
    expect(kalanBorcHesapla(120000, 120000)).toBe(0);
    expect(kalanBorcHesapla(120000, 150000)).toBe(0);
    expect(kalanBorcHesapla(120000, null)).toBe(120000);
  });
});

// Ödeme tutarı doğrulama ve uyarı mesajı testleri.
describe('odemeDogrula', () => {
  it('geçerli tutarda onay verir', () => {
    expect(
      odemeDogrula({ secenek: 'tum', odenecekKurus: 40000, tumBorc: 40000, vadesizBakiye: 2500000 }),
    ).toEqual({ gecerli: true, uyari: null });
  });

  it('vadesiz bakiyesini aşan tutarda uyarı verir', () => {
    const sonuc = odemeDogrula({
      secenek: 'diger',
      digerMetin: '30000',
      odenecekKurus: 3000000,
      tumBorc: 40000,
      vadesizBakiye: 2500000,
    });
    expect(sonuc.gecerli).toBe(false);
    expect(sonuc.uyari).toContain('vadesiz hesap bakiyesini aşıyor');
  });

  it('toplam borçtan büyük tutarda uyarı verir', () => {
    const sonuc = odemeDogrula({
      secenek: 'diger',
      digerMetin: '500',
      odenecekKurus: 50000,
      tumBorc: 40000,
      vadesizBakiye: 2500000,
    });
    expect(sonuc.gecerli).toBe(false);
    expect(sonuc.uyari).toContain('toplam borçtan büyük');
  });

  it('boş diger girişinde uyarı göstermeden geçersiz döner', () => {
    expect(
      odemeDogrula({ secenek: 'diger', digerMetin: '', odenecekKurus: null, tumBorc: 40000, vadesizBakiye: 2500000 }),
    ).toEqual({ gecerli: false, uyari: null });
  });

  it('geçersiz diger metninde uyarı verir', () => {
    const sonuc = odemeDogrula({
      secenek: 'diger',
      digerMetin: 'on lira',
      odenecekKurus: null,
      tumBorc: 40000,
      vadesizBakiye: 2500000,
    });
    expect(sonuc.gecerli).toBe(false);
    expect(sonuc.uyari).toContain('Geçerli bir tutar');
  });
});
