// Kategori bütçesi saf hesap fonksiyonlarının birim testleri.
import { describe, expect, it } from 'vitest';
import { BUTCE_KATEGORILERI, butceDurumu, butceOzeti, butceYuzdesi, uygunButceKategorileri } from './butce.js';

describe('butceYuzdesi', () => {
  it('harcanan ve limite göre tam sayı yüzde döner', () => {
    expect(butceYuzdesi(0, 100_000)).toBe(0);
    expect(butceYuzdesi(50_000, 100_000)).toBe(50);
    expect(butceYuzdesi(79_999, 100_000)).toBe(79);
    expect(butceYuzdesi(80_000, 100_000)).toBe(80);
    expect(butceYuzdesi(100_000, 100_000)).toBe(100);
    expect(butceYuzdesi(135_000, 100_000)).toBe(135);
  });

  it('geçersiz veya sıfır değerlerde 0 döner', () => {
    expect(butceYuzdesi(50_000, 0)).toBe(0);
    expect(butceYuzdesi(50_000, -100)).toBe(0);
    expect(butceYuzdesi(-500, 100_000)).toBe(0);
    expect(butceYuzdesi(50_000, null)).toBe(0);
  });
});

describe('butceDurumu', () => {
  it('eşiklere göre normal, uyari ve asildi durumlarını ayırır', () => {
    expect(butceDurumu(0, 100_000)).toBe('normal');
    expect(butceDurumu(79_999, 100_000)).toBe('normal');
    expect(butceDurumu(80_000, 100_000)).toBe('uyari');
    expect(butceDurumu(99_999, 100_000)).toBe('uyari');
    expect(butceDurumu(100_000, 100_000)).toBe('asildi');
    expect(butceDurumu(150_000, 100_000)).toBe('asildi');
  });

  it('geçersiz limitte normal döner', () => {
    expect(butceDurumu(50_000, 0)).toBe('normal');
    expect(butceDurumu(50_000, undefined)).toBe('normal');
  });
});

describe('butceOzeti', () => {
  it('aşım durumunda çubuk yüzdesini 100 ile sınırlar ve negatif kalan döner', () => {
    expect(butceOzeti(120_000, 100_000)).toEqual({
      yuzde: 120,
      cubukYuzde: 100,
      durum: 'asildi',
      kalanKurus: -20_000,
    });
  });

  it('normal kullanımda kalan tutarı doğru hesaplar', () => {
    expect(butceOzeti(40_000, 100_000)).toEqual({
      yuzde: 40,
      cubukYuzde: 40,
      durum: 'normal',
      kalanKurus: 60_000,
    });
  });
});

describe('uygunButceKategorileri', () => {
  it('FATURA kategorisini içermez ve tanımlı bütçeleri eler', () => {
    expect(BUTCE_KATEGORILERI).not.toContain('FATURA');
    expect(BUTCE_KATEGORILERI).toHaveLength(8);
    const kalan = uygunButceKategorileri([
      { kategori: 'MARKET', limit_kurus: 200_000, harcanan_kurus: 50_000 },
      { kategori: 'RESTORAN', limit_kurus: 100_000, harcanan_kurus: 90_000 },
    ]);
    expect(kalan).not.toContain('MARKET');
    expect(kalan).not.toContain('RESTORAN');
    expect(kalan).toHaveLength(6);
  });
});
