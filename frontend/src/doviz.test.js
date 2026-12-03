// Döviz ve altın miktar ayrıştırma, biçimleme ve TL karşılığı hesaplama testleri.
import { describe, expect, it } from 'vitest';
import { miktariBicimle, miktariYuzdebireCevir, tlKarsiligiHesapla, varlikTlDegeri } from './doviz.js';

describe('miktariYuzdebireCevir', () => {
  it('tam sayı, virgüllü, noktalı ve binlik ayırıcılı miktarları yüzde bire çevirir', () => {
    expect(miktariYuzdebireCevir('1,5')).toBe(150);
    expect(miktariYuzdebireCevir('2.50')).toBe(250);
    expect(miktariYuzdebireCevir('10')).toBe(1000);
    expect(miktariYuzdebireCevir('1.250,75')).toBe(125_075);
    expect(miktariYuzdebireCevir(' 0,05 ')).toBe(5);
  });

  it('sıfır, eksi, fazla ondalıklı veya geçersiz yazımlarda null döner', () => {
    for (const gecersiz of ['', '0', '0,00', '-5', '1,234', 'abc', null, undefined]) {
      expect(miktariYuzdebireCevir(gecersiz)).toBeNull();
    }
  });
});

describe('miktariBicimle', () => {
  it('yüzdebir tam sayıyı Türkçe ondalık ve isteğe bağlı birim adıyla biçimler', () => {
    expect(miktariBicimle(150, 'dolar')).toBe('1,50 dolar');
    expect(miktariBicimle(250, 'gram')).toBe('2,50 gram');
    expect(miktariBicimle(100_000)).toBe('1.000,00');
  });
});

describe('tlKarsiligiHesapla', () => {
  it('alışta yukarı, satışta aşağı yuvarlar', () => {
    // 1,50 * 35,33 TL = 52,995 TL -> alışta 53,00 TL (5300), satışta 52,99 TL (5299)
    expect(tlKarsiligiHesapla(150, 3533, 'ALIS')).toBe(5300);
    expect(tlKarsiligiHesapla(150, 3533, 'SATIS')).toBe(5299);
    // Tam bölünen değerde ikisi de aynıdır
    expect(tlKarsiligiHesapla(200, 3500, 'ALIS')).toBe(7000);
    expect(tlKarsiligiHesapla(200, 3500, 'SATIS')).toBe(7000);
  });

  it('geçersiz miktar, kur veya yönde null döner', () => {
    expect(tlKarsiligiHesapla(0, 3500, 'ALIS')).toBeNull();
    expect(tlKarsiligiHesapla(100, -1, 'ALIS')).toBeNull();
    expect(tlKarsiligiHesapla(100, 3500, 'BASKA')).toBeNull();
  });
});

describe('varlikTlDegeri', () => {
  it('sıfır veya boş varlıkta 0, pozitif varlıkta alış kuruyla TL karşılığını döner', () => {
    expect(varlikTlDegeri(0, 3500)).toBe(0);
    expect(varlikTlDegeri(undefined, 3500)).toBe(0);
    expect(varlikTlDegeri(150, 3533)).toBe(5299);
  });
});
