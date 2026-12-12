// Harcama itirazı saf yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  EN_UZUN_ACIKLAMA,
  NEDENLER,
  durumEtiketi,
  durumRengi,
  itirazDenetle,
} from './itiraz.js';

// İtiraz neden listesi doğrulama testleri.
describe('NEDENLER', () => {
  it('beş nedeni kod, ad ve açıklama alanlarıyla içerir', () => {
    expect(NEDENLER).toHaveLength(5);
    expect(NEDENLER.map((n) => n.kod)).toEqual([
      'TANIMIYORUM',
      'MUKERRER',
      'URUN_GELMEDI',
      'IADE_YAPILMADI',
      'TUTAR_FARKLI',
    ]);
    for (const n of NEDENLER) {
      expect(n.ad.length).toBeGreaterThan(0);
      expect(n.aciklama.length).toBeGreaterThan(0);
    }
  });
});

// Durum etiketi ve rozet rengi testleri.
describe('durumEtiketi ve durumRengi', () => {
  it('tüm itiraz durumlarını Türkçe etikete çevirir', () => {
    expect(durumEtiketi('INCELEMEDE')).toBe('İncelemede');
    expect(durumEtiketi('KABUL')).toBe('Kabul edildi');
    expect(durumEtiketi('RED')).toBe('Reddedildi');
    expect(durumEtiketi('IPTAL')).toBe('Geri çekildi');
    expect(durumEtiketi('BILINMEYEN')).toBe('BILINMEYEN');
  });

  it('her durum için projedeki rozet renk sınıflarını döner', () => {
    expect(durumRengi('INCELEMEDE')).toContain('amber');
    expect(durumRengi('KABUL')).toContain('emerald');
    expect(durumRengi('RED')).toContain('rose');
    expect(durumRengi('IPTAL')).toContain('slate');
    expect(durumRengi('BILINMEYEN')).toContain('slate');
  });
});

// itirazDenetle doğrulama testleri.
describe('itirazDenetle', () => {
  it('geçerli neden ve açıklamada null döner', () => {
    expect(
      itirazDenetle({
        neden: 'TANIMIYORUM',
        dogruTutarMetni: '',
        islemTutarKurus: 50_000,
        aciklama: 'Kartım yanımdaydı.',
      }),
    ).toBeNull();
    expect(
      itirazDenetle({
        neden: 'TUTAR_FARKLI',
        dogruTutarMetni: '125,50',
        islemTutarKurus: 20_000,
        aciklama: '',
      }),
    ).toBeNull();
    expect(
      itirazDenetle({
        neden: 'URUN_GELMEDI',
        dogruTutarMetni: '',
        islemTutarKurus: 10_000,
        aciklama: 'a'.repeat(EN_UZUN_ACIKLAMA),
      }),
    ).toBeNull();
  });

  it('seçilmemiş veya geçersiz nedeni reddeder', () => {
    expect(itirazDenetle({ neden: '', islemTutarKurus: 10_000 })).toMatch(/neden/i);
    expect(itirazDenetle({ neden: 'GECERSIZ', islemTutarKurus: 10_000 })).toMatch(/neden/i);
  });

  it('TUTAR_FARKLI için geçersiz, eşit veya büyük tutarı reddeder', () => {
    expect(
      itirazDenetle({ neden: 'TUTAR_FARKLI', dogruTutarMetni: '', islemTutarKurus: 10_000 }),
    ).toMatch(/tutar/i);
    expect(
      itirazDenetle({ neden: 'TUTAR_FARKLI', dogruTutarMetni: '0', islemTutarKurus: 10_000 }),
    ).toMatch(/tutar/i);
    expect(
      itirazDenetle({ neden: 'TUTAR_FARKLI', dogruTutarMetni: '100', islemTutarKurus: 10_000 }),
    ).toMatch(/küçük/i);
    expect(
      itirazDenetle({ neden: 'TUTAR_FARKLI', dogruTutarMetni: '150,00', islemTutarKurus: 10_000 }),
    ).toMatch(/küçük/i);
  });

  it('280 karakterden uzun açıklamayı reddeder', () => {
    expect(
      itirazDenetle({
        neden: 'MUKERRER',
        islemTutarKurus: 10_000,
        aciklama: 'x'.repeat(EN_UZUN_ACIKLAMA + 1),
      }),
    ).toMatch(/en fazla/);
  });
});
