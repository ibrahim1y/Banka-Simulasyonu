// Dış hesap protokolünün ve pencere bağlantısının testleri.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BaglantiHatasi, MESAJ_TURLERI, PLATFORM_KAYNAGI, PROTOKOL_SURUMU, bagliMi, hazirMesajiMi, istekMesaji, platformBaglantisi, platformKokeni,
  yanitGecerliMi,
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
    expect(istekMesaji(MESAJ_TURLERI.PARA_GONDER, 'k1', { aktarimKimligi: 'a1', tutarKurus: 5000 })).toEqual({
      kaynak: 'banka-simulasyonu', surum: 1, tur: 'PARA_GONDER', kimlik: 'k1', veri: { aktarimKimligi: 'a1', tutarKurus: 5000 },
    });
  });

  it('geçersiz tür, tutar ve kimliksiz aktarımı reddeder', () => {
    for (const tur of ['KUMAR', MESAJ_TURLERI.YANIT, MESAJ_TURLERI.HAZIR]) expect(() => istekMesaji(tur, 'k1')).toThrow();
    for (const tutarKurus of [0, -1, 10.5, undefined]) {
      expect(() => istekMesaji(MESAJ_TURLERI.PARA_CEK, 'k1', { aktarimKimligi: 'a1', tutarKurus })).toThrow();
    }
    expect(() => istekMesaji(MESAJ_TURLERI.PARA_CEK, 'k1', { tutarKurus: 100 })).toThrow();
    expect(() => istekMesaji(MESAJ_TURLERI.AKTARIM_SOR, 'k1')).toThrow();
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
    expect(yanitGecerliMi({ origin: KOKEN, data: null }, KOKEN, 'k1')).toBe(false);
    expect(yanitGecerliMi(yanit(), null, 'k1')).toBe(false);
  });

  it('hazır mesajını yanıttan ayırır', () => {
    expect(hazirMesajiMi(yanit({ tur: MESAJ_TURLERI.HAZIR }), KOKEN)).toBe(true);
    expect(hazirMesajiMi(yanit(), KOKEN)).toBe(false);
  });
});

// Tarayıcı yerine geçen sahte ortam.
describe('platformBaglantisi', () => {
  let dinleyiciler, pencere, ortam, baglanti;
  const yay = (data, degisen = {}) => {
    for (const d of [...dinleyiciler]) {
      d({ origin: KOKEN, source: pencere, data: { kaynak: PLATFORM_KAYNAGI, surum: PROTOKOL_SURUMU, ...data }, ...degisen });
    }
  };
  const hazirYay = (degisen) => yay({ tur: MESAJ_TURLERI.HAZIR }, degisen);

  beforeEach(() => {
    vi.useFakeTimers();
    dinleyiciler = new Set();
    pencere = { closed: false, focus: vi.fn(), postMessage: vi.fn() };
    ortam = {
      open: vi.fn(() => pencere),
      addEventListener: (_, d) => dinleyiciler.add(d),
      removeEventListener: (_, d) => dinleyiciler.delete(d),
      setTimeout, clearTimeout, setInterval, clearInterval,
      crypto: { randomUUID: () => 'istek-1' },
    };
    baglanti = platformBaglantisi(KOKEN, ortam);
  });
  afterEach(() => vi.useRealTimers());

  const ac = async () => {
    const sonuc = baglanti.ac();
    hazirYay();
    await sonuc;
  };

  it('pencere hazır olunca açılır, ikinci kez aynı pencereyi kullanır', async () => {
    await ac();
    await baglanti.ac();
    expect(ortam.open).toHaveBeenCalledTimes(1);
    expect(pencere.focus).toHaveBeenCalled();
    expect(dinleyiciler.size).toBe(0);
  });

  it('başka pencereden veya adresten gelen hazır mesajı yok sayılır', async () => {
    const sonuc = baglanti.ac().catch((e) => e);
    hazirYay({ source: {} });
    hazirYay({ origin: 'https://kotu.test' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await sonuc).toBeInstanceOf(BaglantiHatasi);
  });

  it('engellenen pencere anlaşılır hata verir', async () => {
    ortam.open = () => null;
    await expect(baglanti.ac()).rejects.toThrow(/izin verin/);
  });

  it('istek yalnızca platformun adresine gönderilir ve yanıtı döner', async () => {
    await ac();
    const sonuc = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR);
    expect(pencere.postMessage).toHaveBeenCalledWith(expect.objectContaining({ tur: 'BAKIYE_SOR', kimlik: 'istek-1' }), KOKEN);
    yay({ tur: 'YANIT', kimlik: 'baska', basarili: true });
    yay({ tur: 'YANIT', kimlik: 'istek-1', basarili: true, veri: { nakitKurus: 5 } });
    expect((await sonuc).veri).toEqual({ nakitKurus: 5 });
  });

  it('pencere kapatılırsa veya yanıt gelmezse beklemeyi bırakır', async () => {
    await ac();
    const suresiDolan = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR).catch((e) => e);
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await suresiDolan).message).toMatch(/yanıt vermedi/);
    const kapanan = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR).catch((e) => e);
    pencere.closed = true;
    await vi.advanceTimersByTimeAsync(500);
    expect((await kapanan).message).toMatch(/kapatıldı/);
    await expect(baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR)).rejects.toThrow(/açık değil/);
    expect(dinleyiciler.size).toBe(0);
  });
});
