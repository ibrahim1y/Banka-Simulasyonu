// Serbest çalışan programı yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  ayEtiketi,
  faturaDurumu,
  grafikVerisi,
  maasDurumEtiketi,
  onbindeYuzde,
  tamponDoluluk,
  tamponDurumu,
  tamponHaftaMetni,
  yuzdeOnbindeCevir,
} from './serbest.js';

describe('oranlar', () => {
  it('onbinde ile yüzde arasında çevirir', () => {
    expect(onbindeYuzde(1500)).toBe('%15');
    expect(onbindeYuzde(1250)).toBe('%12,5');
    expect(yuzdeOnbindeCevir('20')).toBe(2000);
    expect(yuzdeOnbindeCevir('%12,5')).toBe(1250);
    expect(yuzdeOnbindeCevir('abc')).toBeNull();
    expect(yuzdeOnbindeCevir('')).toBeNull();
  });
});

describe('tampon', () => {
  it('hafta metnini ve durumu verir', () => {
    expect(tamponHaftaMetni(63)).toBe('6,3 hafta');
    expect(tamponDurumu(60, 6, 2)).toBe('iyi');
    expect(tamponDurumu(30, 6, 2)).toBe('orta');
    expect(tamponDurumu(19, 6, 2)).toBe('riskli');
  });
  it('doluluğu 0 ile 100 arasında tutar', () => {
    expect(tamponDoluluk(0, 6)).toBe(0);
    expect(tamponDoluluk(90, 6)).toBe(100);
    expect(tamponDoluluk(500, 6)).toBe(100);
    expect(tamponDoluluk(45, 6)).toBe(50);
  });
});

describe('aylık grafik', () => {
  it('net geliri ve maaşı TL olarak verir, gizliyken sıfırlar', () => {
    const aylar = [{ ay: '2026-11', gelir_kurus: 10_000_000, vergi_kurus: 2_000_000, maas_kurus: 3_000_000 }];
    expect(grafikVerisi(aylar, false)).toEqual([{ ay: ayEtiketi('2026-11'), gelir: 80_000, maas: 30_000 }]);
    expect(grafikVerisi(aylar, true)[0].gelir).toBe(0);
    expect(maasDurumEtiketi('DUSURULDU')).toBe('Düşük ödendi');
  });
});

// Fatura durumu etiketleri.
describe('faturaDurumu', () => {
  it('ödenen, iptal, avanslı ve bekleyen faturayı ayırır', () => {
    expect(faturaDurumu({ durum: 'ODENDI', avans_kurus: 0 }).etiket).toBe('Ödendi');
    expect(faturaDurumu({ durum: 'IPTAL', avans_kurus: 0 }).etiket).toBe('İptal edildi');
    expect(faturaDurumu({ durum: 'BEKLIYOR', avans_kurus: 100 }).etiket).toBe('Avans alındı');
    expect(faturaDurumu({ durum: 'BEKLIYOR', avans_kurus: 0 }).etiket).toBe('Ödeme bekleniyor');
  });
});
