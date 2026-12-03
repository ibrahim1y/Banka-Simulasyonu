// Takma ad doğrulama ve alıcı ayrıştırma yardımcılarının Vitest testleri.
import { describe, expect, it } from 'vitest';
import { aliciTakmaAdMi, aliciTakmaAdi, takmaAdGecerliMi, takmaAdHatasi, takmaAdTemizle } from './takmaAd.js';

describe('takmaAdTemizle', () => {
  it('boşlukları ve baştaki @ işaretini kaldırıp küçük harfe çevirir', () => {
    expect(takmaAdTemizle('  @Deniz.Kaya_1  ')).toBe('deniz.kaya_1');
    expect(takmaAdTemizle('Ali_99')).toBe('ali_99');
  });
});

describe('takmaAdGecerliMi ve takmaAdHatasi', () => {
  it('geçerli takma adları kabul eder', () => {
    for (const ad of ['abc', 'deniz.kaya', 'ali_123', 'a1234567890123456789']) {
      expect(takmaAdGecerliMi(ad)).toBe(true);
      expect(takmaAdHatasi(ad)).toBeNull();
    }
  });

  it('geçersiz takma adları reddeder ve Türkçe hata döner', () => {
    for (const ad of ['', 'ab', 'a'.repeat(21), '1abc', '_abc', '.abc', 'ali-veli', 'ali veli', 'şeker']) {
      expect(takmaAdGecerliMi(ad)).toBe(false);
      expect(takmaAdHatasi(ad)).toBeTruthy();
    }
  });
});

describe('aliciTakmaAdMi ve aliciTakmaAdi', () => {
  it('@ ile başlayan alıcıyı tanır ve küçük harfli adı döner', () => {
    expect(aliciTakmaAdMi(' @Deniz_1 ')).toBe(true);
    expect(aliciTakmaAdi(' @Deniz_1 ')).toBe('deniz_1');
  });

  it('hesap numarası için false ve null döner', () => {
    expect(aliciTakmaAdMi('SIM-1000-000123')).toBe(false);
    expect(aliciTakmaAdi('SIM-1000-000123')).toBeNull();
  });
});
