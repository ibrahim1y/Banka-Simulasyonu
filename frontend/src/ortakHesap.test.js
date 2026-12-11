// Ortak hesap saf yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  EN_UZUN_ORTAK_AD,
  adDenetle,
  davetKoduDenetle,
  hareketMetni,
  kalanLimit,
  payYuzdesi,
} from './ortakHesap.js';

// kalanLimit sınır ve null durum testleri.
describe('kalanLimit', () => {
  it('limit null veya tanımsızsa null döner', () => {
    expect(kalanLimit({ aylik_limit_kurus: null, bu_ay_harcadi_kurus: 5000 })).toBeNull();
    expect(kalanLimit({ aylik_limit_kurus: undefined, bu_ay_harcadi_kurus: 0 })).toBeNull();
    expect(kalanLimit(null)).toBeNull();
  });

  it('kalan tutarı hesaplar ve eksiye düşürmez', () => {
    expect(kalanLimit({ aylik_limit_kurus: 100000, bu_ay_harcadi_kurus: 25000 })).toBe(75000);
    expect(kalanLimit({ aylik_limit_kurus: 100000, bu_ay_harcadi_kurus: 100000 })).toBe(0);
    expect(kalanLimit({ aylik_limit_kurus: 100000, bu_ay_harcadi_kurus: 150000 })).toBe(0);
    expect(kalanLimit({ aylik_limit_kurus: 0, bu_ay_harcadi_kurus: 0 })).toBe(0);
  });
});

// hareketMetni tüm hareket türleri için metin üretim testleri.
describe('hareketMetni', () => {
  it('koyma, çekme ve havale hareketlerini doğru biçimler', () => {
    expect(hareketMetni({ tur: 'KOYMA', kim: 'Ayşe', karsi_taraf: null })).toBe('Ayşe para koydu');
    expect(hareketMetni({ tur: 'CEKME', kim: 'Mehmet', karsi_taraf: null })).toBe('Mehmet çekti');
    expect(hareketMetni({ tur: 'HAVALE', kim: 'Ayşe', karsi_taraf: 'Kemal Usta' })).toBe(
      'Ayşe → Kemal Usta havale',
    );
  });

  it('karşı tarafsız havale ve bilinmeyen türde güvenli metin döner', () => {
    expect(hareketMetni({ tur: 'HAVALE', kim: 'Zeynep', karsi_taraf: null })).toBe(
      'Zeynep havale yaptı',
    );
    expect(hareketMetni({ tur: 'DIGER', kim: 'Ali' })).toBe('Ali işlem yaptı');
  });
});

// davetKoduDenetle biçim, boşluk ve büyük harf dönüşüm testleri.
describe('davetKoduDenetle', () => {
  it('boşlukları siler ve büyük harfe çevirir', () => {
    expect(davetKoduDenetle('ORT-AB12CD')).toEqual({ kod: 'ORT-AB12CD' });
    expect(davetKoduDenetle('  ort - ab1 2cd  ')).toEqual({ kod: 'ORT-AB12CD' });
    expect(davetKoduDenetle('ort-000000')).toEqual({ kod: 'ORT-000000' });
  });

  it('boş veya hatalı biçimli kodları reddeder', () => {
    expect(davetKoduDenetle('').hata).toMatch(/boş/);
    expect(davetKoduDenetle('   ').hata).toMatch(/boş/);
    expect(davetKoduDenetle(undefined).hata).toMatch(/boş/);
    expect(davetKoduDenetle('ORT-12345').hata).toMatch(/ORT-XXXXXX/);
    expect(davetKoduDenetle('ORT-1234567').hata).toMatch(/ORT-XXXXXX/);
    expect(davetKoduDenetle('ABC-123456').hata).toMatch(/ORT-XXXXXX/);
    expect(davetKoduDenetle('ORT-12_456').hata).toMatch(/ORT-XXXXXX/);
    expect(davetKoduDenetle('ORT-ĞÜŞİÖÇ').hata).toMatch(/ORT-XXXXXX/);
  });
});

// adDenetle boşluk sadeleştirme ve uzunluk sınırı testleri.
describe('adDenetle', () => {
  it('boşlukları sadeleştirir ve sınır içi adları kabul eder', () => {
    expect(adDenetle('  Ev   giderleri  ')).toEqual({ ad: 'Ev giderleri' });
    expect(adDenetle('A')).toEqual({ ad: 'A' });
    expect(adDenetle('x'.repeat(EN_UZUN_ORTAK_AD))).toEqual({ ad: 'x'.repeat(EN_UZUN_ORTAK_AD) });
  });

  it('boş veya 30 karakterden uzun adları reddeder', () => {
    expect(adDenetle('').hata).toMatch(/boş/);
    expect(adDenetle('   ').hata).toMatch(/boş/);
    expect(adDenetle(null).hata).toMatch(/boş/);
    expect(adDenetle('x'.repeat(EN_UZUN_ORTAK_AD + 1)).hata).toMatch(/en fazla/);
  });
});

// payYuzdesi oran, sıfır toplam ve boş liste testleri.
describe('payYuzdesi', () => {
  it('boş listede boş dizi, toplam 0 ise hepsi 0 döner', () => {
    expect(payYuzdesi([])).toEqual([]);
    expect(payYuzdesi([{ bu_ay_koydu_kurus: 0 }, { bu_ay_koydu_kurus: 0 }])).toEqual([0, 0]);
  });

  it('üye katkı yüzdelerini tam sayıya yuvarlar', () => {
    expect(payYuzdesi([{ bu_ay_koydu_kurus: 50000 }])).toEqual([100]);
    expect(
      payYuzdesi([{ bu_ay_koydu_kurus: 25000 }, { bu_ay_koydu_kurus: 75000 }]),
    ).toEqual([25, 75]);
    expect(
      payYuzdesi([
        { bu_ay_koydu_kurus: 10000 },
        { bu_ay_koydu_kurus: 10000 },
        { bu_ay_koydu_kurus: 10000 },
      ]),
    ).toEqual([33, 33, 33]);
  });

  it('eksik veya negatif değerleri 0 olarak değerlendirir', () => {
    expect(
      payYuzdesi([{ bu_ay_koydu_kurus: -100 }, { bu_ay_koydu_kurus: 40000 }, {}]),
    ).toEqual([0, 100, 0]);
  });
});
