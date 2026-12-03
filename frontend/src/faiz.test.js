// Vadeli mevduat, kumbara faizi ve kredi ödeme planı yardımcılarının Vitest testleri.
import { describe, expect, it } from 'vitest';
import { aylikNetFaiz, krediPlani, oranYuzdeBicimle, vadeliFaiz } from './faiz.js';

describe('oranYuzdeBicimle', () => {
  it('on binde oranları Türkçe yüzde biçimine çevirir', () => {
    expect(oranYuzdeBicimle(3800)).toBe('%38,00');
    expect(oranYuzdeBicimle(1750)).toBe('%17,50');
    expect(oranYuzdeBicimle(3000, true)).toBe('%30');
    expect(oranYuzdeBicimle(1750, true)).toBe('%17,5');
  });
});

describe('vadeliFaiz', () => {
  it('10.000 TL 32 gün %38 faiz ve %17,5 stopaj için kuruş aşağı yuvarlayarak doğru sonuç verir', () => {
    const sonuc = vadeliFaiz(1_000_000, 3800, 32, 1750);
    expect(sonuc).toEqual({
      brutFaizKurus: 33315,
      stopajKurus: 5830,
      netFaizKurus: 27485,
      vadeSonuToplamKurus: 1_027_485,
    });
  });

  it('365 gün %15 stopajlı vadeli mevduatta yıllık faizi tam hesaplar', () => {
    const sonuc = vadeliFaiz(1_000_000, 3600, 365, 1500);
    expect(sonuc).toEqual({
      brutFaizKurus: 360_000,
      stopajKurus: 54_000,
      netFaizKurus: 306_000,
      vadeSonuToplamKurus: 1_306_000,
    });
  });

  it('geçersiz anapara veya vade için null döner', () => {
    expect(vadeliFaiz(0, 3800, 32, 1750)).toBeNull();
    expect(vadeliFaiz(-1000, 3800, 32, 1750)).toBeNull();
    expect(vadeliFaiz(1_000_000, 3800, 0, 1750)).toBeNull();
    expect(vadeliFaiz(1_000_000, -100, 32, 1750)).toBeNull();
  });
});

describe('aylikNetFaiz', () => {
  it('kumbara bakiyesi için 30 günlük net faizi stopaj düşerek hesaplar', () => {
    // 10.000 TL * %30 * 30 / 365 = 24657 kuruş brüt; %17,5 stopaj = 4314 kuruş; net = 20343 kuruş.
    expect(aylikNetFaiz(1_000_000, 3000, 1750)).toBe(20343);
  });

  it('sıfır veya negatif bakiyede 0 döner', () => {
    expect(aylikNetFaiz(0, 3000, 1750)).toBe(0);
    expect(aylikNetFaiz(-5000, 3000, 1750)).toBe(0);
  });
});

describe('krediPlani', () => {
  it('KKDF ve BSMV dahil efektif oranla ödeme planı üretir ve son taksitte anaparayı sıfırlar', () => {
    const plan = krediPlani(5_000_000, 12, 3.5);
    expect(plan).not.toBeNull();
    expect(plan.efektifAylikOranYuzde).toBeCloseTo(4.55, 6);
    expect(plan.satirlar).toHaveLength(12);
    expect(plan.satirlar.at(-1).kalanAnaparaKurus).toBe(0);

    const anaparaToplami = plan.satirlar.reduce((t, s) => t + s.anaparaKurus, 0);
    expect(anaparaToplami).toBe(5_000_000);
    expect(plan.toplamOdemeKurus).toBe(5_000_000 + plan.toplamFaizVergiKurus);
    expect(plan.toplamFaizVergiKurus).toBe(plan.toplamFaizKurus + plan.toplamKkdfKurus + plan.toplamBsmvKurus);
    expect(plan.aylikTaksitKurus).toBeGreaterThan(500_000);
  });

  it('sıfır faizli kredide yalnızca anaparayı eşit böler', () => {
    const plan = krediPlani(1_200_000, 6, 0);
    expect(plan.aylikTaksitKurus).toBe(200_000);
    expect(plan.toplamOdemeKurus).toBe(1_200_000);
    expect(plan.toplamFaizVergiKurus).toBe(0);
    expect(plan.satirlar.at(-1).kalanAnaparaKurus).toBe(0);
  });

  it('geçersiz girdilerde null döner', () => {
    expect(krediPlani(0, 12, 3.5)).toBeNull();
    expect(krediPlani(1_000_000, 0, 3.5)).toBeNull();
    expect(krediPlani(1_000_000, 12, -1)).toBeNull();
  });
});
