// Gider etiketi yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import { EN_UZUN_ETIKET, etiketMetniDenetle, etiketPayi, etiketleriBirlestir } from './etiketler.js';

describe('etiketMetniDenetle', () => {
  it('boşlukları sadeleştirir, boş metni kaldırma sayar', () => {
    expect(etiketMetniDenetle('  Ev   alışverişi ')).toEqual({ etiket: 'Ev alışverişi' });
    expect(etiketMetniDenetle('   ')).toEqual({ etiket: null });
    expect(etiketMetniDenetle(undefined)).toEqual({ etiket: null });
  });
  it('uzun etiketi reddeder', () => {
    expect(etiketMetniDenetle('x'.repeat(EN_UZUN_ETIKET))).toEqual({ etiket: 'x'.repeat(EN_UZUN_ETIKET) });
    expect(etiketMetniDenetle('x'.repeat(EN_UZUN_ETIKET + 1)).hata).toMatch(/en fazla/);
  });
});

describe('etiketleriBirlestir', () => {
  const a = { id: 1, etiket: null, etiket_kuraldan: false, etiketlenebilir: true, tutar_kurus: 5 };
  const b = { id: 2, etiket: 'Kira', etiket_kuraldan: false, etiketlenebilir: true };
  it('yalnız değişen etiket alanlarını günceller', () => {
    const sonuc = etiketleriBirlestir([a, b], [{ ...a, etiket: 'Market', etiket_kuraldan: true }]);
    expect(sonuc[0]).toEqual({ ...a, etiket: 'Market', etiket_kuraldan: true });
    expect(sonuc[1]).toBe(b);
  });
  it('değişiklik yoksa aynı diziyi döner', () => {
    const liste = [a, b];
    expect(etiketleriBirlestir(liste, [{ ...a }])).toBe(liste);
  });
});

describe('etiketPayi', () => {
  it('en büyüğe göre yüzde, küçük tutarlar en az 2', () => {
    expect(etiketPayi(50, 100)).toBe(50);
    expect(etiketPayi(1, 1000)).toBe(2);
    expect(etiketPayi(0, 100)).toBe(0);
    expect(etiketPayi(10, 0)).toBe(0);
  });
});
