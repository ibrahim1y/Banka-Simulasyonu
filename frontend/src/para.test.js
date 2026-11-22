// Kuruş biçimleme ve tutar okuma testleri.
import { describe, expect, it } from 'vitest';
import { kurusuBicimle, tutariKurusaCevir } from './para.js';

// Intl bazı ortamlarda boşluk yerine bölünmez boşluk kullanır, karşılaştırmada boşluklar atılır.
const sade = (metin) => metin.replace(/\s/g, '');

describe('kurusuBicimle', () => {
  it('kuruşu Türk lirası biçiminde gösterir', () => {
    expect(sade(kurusuBicimle(150000))).toBe('₺1.500,00');
    expect(sade(kurusuBicimle(5))).toBe('₺0,05');
  });

  it('eksi tutarı gösterir', () => {
    expect(sade(kurusuBicimle(-2550))).toBe('-₺25,50');
  });
});

describe('tutariKurusaCevir', () => {
  it('farklı yazımları kabul eder', () => {
    expect(tutariKurusaCevir('1500')).toBe(150000);
    expect(tutariKurusaCevir('1.500,50')).toBe(150050);
    expect(tutariKurusaCevir('1500,5')).toBe(150050);
    expect(tutariKurusaCevir('1500.50')).toBe(150050);
    expect(tutariKurusaCevir(' 12,05 ')).toBe(1205);
  });

  it('geçersiz tutarları reddeder', () => {
    for (const metin of ['', '0', '0,00', '-5', 'abc', '1,234', '12,', '1.50.0', '1e5']) {
      expect(tutariKurusaCevir(metin)).toBeNull();
    }
  });
});
