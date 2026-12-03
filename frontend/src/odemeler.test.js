// Kumbara, para bölüştürme ve düzenli ödeme yardımcılarının Vitest testleri.
import { describe, expect, it } from 'vitest';
import { bolusmePayi, hedefKalanKurus, hedefYuzdesi, hesapNoTemizle, istekleriSirala, odemeGunuGecerliMi } from './odemeler.js';

describe('hedefYuzdesi ve hedefKalanKurus', () => {
  it('hedef yoksa null döner', () => {
    expect(hedefYuzdesi(500_00, null)).toBeNull();
    expect(hedefYuzdesi(500_00, 0)).toBeNull();
    expect(hedefKalanKurus(500_00, null)).toBeNull();
  });

  it('ilerleme yüzdesini 0 ile 100 arasında hesaplar', () => {
    expect(hedefYuzdesi(0, 1000_00)).toBe(0);
    expect(hedefYuzdesi(250_00, 1000_00)).toBe(25);
    expect(hedefYuzdesi(999_99, 1000_00)).toBe(99);
    expect(hedefYuzdesi(1000_00, 1000_00)).toBe(100);
    expect(hedefYuzdesi(1500_00, 1000_00)).toBe(100);
  });

  it('kalan tutarı sıfırın altına düşürmez', () => {
    expect(hedefKalanKurus(300_00, 1000_00)).toBe(700_00);
    expect(hedefKalanKurus(1200_00, 1000_00)).toBe(0);
  });
});

describe('bolusmePayi', () => {
  it('geçersiz tutar veya kişi sayısında null döner', () => {
    expect(bolusmePayi(0, 2, false)).toBeNull();
    expect(bolusmePayi(100_00, 0, false)).toBeNull();
    expect(bolusmePayi(-100, 2, true)).toBeNull();
  });

  it('kendisi dahil değilken kalan kuruşu ilk kişiye ekler', () => {
    const sonuc = bolusmePayi(100_00, 3, false);
    expect(sonuc).toEqual({
      toplamKisi: 3,
      payKurus: 33_33,
      ilkKisiPayiKurus: 33_34,
      kendiPayiKurus: 0,
      kalanKurus: 1,
    });
  });

  it('kendisi dahilken isteyen de sayılarak eşit böler ve kalan kuruşu isteyende bırakır', () => {
    const sonuc = bolusmePayi(100_00, 2, true);
    expect(sonuc).toEqual({
      toplamKisi: 3,
      payKurus: 33_33,
      ilkKisiPayiKurus: 33_33,
      kendiPayiKurus: 33_34,
      kalanKurus: 1,
    });
  });

  it('tam bölünen tutarda kalan kuruş sıfır olur', () => {
    const sonuc = bolusmePayi(400_00, 3, true);
    expect(sonuc).toEqual({
      toplamKisi: 4,
      payKurus: 100_00,
      ilkKisiPayiKurus: 100_00,
      kendiPayiKurus: 100_00,
      kalanKurus: 0,
    });
  });
});

describe('hesapNoTemizle ve istekleriSirala', () => {
  it('hesap numarasını temizleyip büyütür', () => {
    expect(hesapNoTemizle('  sim-1000-000123  ')).toBe('SIM-1000-000123');
  });

  it('bekleyen istekleri üstte ve yeniden eskiye sıralar', () => {
    const sirali = istekleriSirala([
      { id: 10, durum: 'ODENDI' },
      { id: 5, durum: 'BEKLIYOR' },
      { id: 12, durum: 'BEKLIYOR' },
      { id: 15, durum: 'REDDEDILDI' },
    ]);
    expect(sirali.map((i) => i.id)).toEqual([12, 5, 15, 10]);
  });
});

describe('odemeGunuGecerliMi', () => {
  it('1 ile 28 arasındaki tam sayıları kabul eder', () => {
    expect(odemeGunuGecerliMi(1)).toBe(true);
    expect(odemeGunuGecerliMi(28)).toBe(true);
    expect(odemeGunuGecerliMi(0)).toBe(false);
    expect(odemeGunuGecerliMi(29)).toBe(false);
    expect(odemeGunuGecerliMi(15.5)).toBe(false);
  });
});
