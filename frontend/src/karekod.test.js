// Karekod saf yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import { kategoriAdi, kodBicimiGecerli, kodTemizle } from './karekod.js';

// kodTemizle boşluk temizleme ve büyük harf dönüşümü testleri.
describe('kodTemizle', () => {
  it('boşlukları atar ve büyük harfe çevirir', () => {
    expect(kodTemizle('  krk1-12-0-a1b2c3  ')).toBe('KRK1-12-0-A1B2C3');
    expect(kodTemizle('krk1 - 5 - 12550 - dead01')).toBe('KRK1-5-12550-DEAD01');
    expect(kodTemizle('KRK1-1-0-000000')).toBe('KRK1-1-0-000000');
  });

  it('boş veya tanımsız girdide boş metin döner', () => {
    expect(kodTemizle('')).toBe('');
    expect(kodTemizle('   ')).toBe('');
    expect(kodTemizle(null)).toBe('');
    expect(kodTemizle(undefined)).toBe('');
  });
});

// kodBicimiGecerli statik, dinamik ve hatalı biçim testleri.
describe('kodBicimiGecerli', () => {
  it('geçerli statik ve dinamik karekod biçimlerini kabul eder', () => {
    expect(kodBicimiGecerli('KRK1-1-0-A1B2C3')).toBe(true);
    expect(kodBicimiGecerli('  krk1-42-12550-00ff99  ')).toBe(true);
    expect(kodBicimiGecerli('KRK1-999-1-ABCDEF')).toBe(true);
  });

  it('hatalı biçimli, sıfır iş yerli veya eksik kontrol haneli kodları reddeder', () => {
    expect(kodBicimiGecerli('')).toBe(false);
    expect(kodBicimiGecerli(null)).toBe(false);
    expect(kodBicimiGecerli('KRK2-1-0-A1B2C3')).toBe(false);
    expect(kodBicimiGecerli('ORT-A1B2C3')).toBe(false);
    expect(kodBicimiGecerli('KRK1-0-0-A1B2C3')).toBe(false);
    expect(kodBicimiGecerli('KRK1-1--A1B2C3')).toBe(false);
    expect(kodBicimiGecerli('KRK1-1-100-A1B2C')).toBe(false);
    expect(kodBicimiGecerli('KRK1-1-100-A1B2C34')).toBe(false);
    expect(kodBicimiGecerli('KRK1-1-100-A1B2G3')).toBe(false);
    expect(kodBicimiGecerli('KRK1-abc-100-A1B2C3')).toBe(false);
  });
});

// kategoriAdi Türkçe etiket ve bilinmeyen kod testleri.
describe('kategoriAdi', () => {
  it('bilinen kategori kodlarını Türkçe adına çevirir', () => {
    expect(kategoriAdi('MARKET')).toBe('Market');
    expect(kategoriAdi('E_TICARET')).toBe('E-ticaret');
    expect(kategoriAdi('RESTORAN')).toBe('Restoran');
    expect(kategoriAdi('AKARYAKIT')).toBe('Akaryakıt');
  });

  it('bilinmeyen kodda kodu, boş değerde boş metin döner', () => {
    expect(kategoriAdi('OZEL_KATEGORI')).toBe('OZEL_KATEGORI');
    expect(kategoriAdi('')).toBe('');
    expect(kategoriAdi(null)).toBe('');
  });
});
