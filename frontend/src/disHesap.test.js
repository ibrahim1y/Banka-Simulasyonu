// Dış hesap protokolünün testleri.
import { describe, expect, it } from 'vitest';
import {
  BAGLI_DEGIL, MESAJ_TURLERI, PLATFORM_KAYNAGI, PROTOKOL_SURUMU, bagliMi, disHesap, istekMesaji, platformKokeni, yanitGecerliMi,
} from './disHesap.js';

const KOKEN = 'https://yatirim.ornek.test';
const yanit = (degisen = {}) => ({
  origin: KOKEN,
  data: { kaynak: PLATFORM_KAYNAGI, surum: PROTOKOL_SURUMU, tur: MESAJ_TURLERI.YANIT, kimlik: 'k1', basarili: true, ...degisen },
});

describe('platformKokeni', () => {
  it('adres yoksa bağlantı kapalıdır', () => {
    expect(platformKokeni('')).toBeNull();
    expect(bagliMi(null)).toBe(false);
  });

  it('yalnızca http(s) adreslerini kabul eder ve kökeni döner', () => {
    expect(platformKokeni('https://yatirim.ornek.test/yol?x=1')).toBe(KOKEN);
    expect(platformKokeni('javascript:alert(1)')).toBeNull();
    expect(platformKokeni('adres değil')).toBeNull();
  });
});

describe('istekMesaji', () => {
  it('protokol alanlarını ekler', () => {
    expect(istekMesaji(MESAJ_TURLERI.PARA_GONDER, 'k1', { tutarKurus: 5000 })).toEqual({
      kaynak: 'banka-simulasyonu', surum: 1, tur: 'PARA_GONDER', kimlik: 'k1', veri: { tutarKurus: 5000 },
    });
  });

  it('geçersiz tür ve tutarları reddeder', () => {
    expect(() => istekMesaji('KUMAR', 'k1')).toThrow();
    expect(() => istekMesaji(MESAJ_TURLERI.YANIT, 'k1')).toThrow();
    expect(() => istekMesaji(MESAJ_TURLERI.PARA_CEK, 'k1', { tutarKurus: 0 })).toThrow();
    expect(() => istekMesaji(MESAJ_TURLERI.PARA_CEK, 'k1', { tutarKurus: 10.5 })).toThrow();
  });
});

describe('yanitGecerliMi', () => {
  it('beklenen platformdan gelen doğru yanıtı kabul eder', () => {
    expect(yanitGecerliMi(yanit(), KOKEN, 'k1')).toBe(true);
  });

  it('başka siteden, başka isteğe veya bozuk biçimde gelen mesajı reddeder', () => {
    expect(yanitGecerliMi({ ...yanit(), origin: 'https://kotu.test' }, KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit({ kimlik: 'k2' }), KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit({ kaynak: 'banka-simulasyonu' }), KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit({ surum: 2 }), KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit({ basarili: 'evet' }), KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi({ origin: KOKEN, data: 'metin' }, KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit(), null, 'k1')).toBe(false);
  });
});

describe('disHesap', () => {
  it('bağlantı yokken aktarımlar geri çevrilir', async () => {
    expect(disHesap.bagliMi()).toBe(false);
    expect(await disHesap.bakiyeSor()).toEqual(BAGLI_DEGIL);
    expect(await disHesap.paraGonder(1000)).toEqual(BAGLI_DEGIL);
    expect(await disHesap.paraCek(1000)).toEqual(BAGLI_DEGIL);
    await expect(disHesap.paraGonder(-1)).rejects.toThrow();
  });
});
