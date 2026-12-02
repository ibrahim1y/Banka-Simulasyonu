// Dış hesap protokolünün ve çerçeve bağlantısının testleri.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BaglantiHatasi, MESAJ_TURLERI, PLATFORM_KAYNAGI, PROTOKOL_SURUMU, bagliMi, hazirMesajiMi, istekMesaji, platformBaglantisi, platformKokeni,
  yanitGecerliMi, yatirimAnahtari,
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

// Yatırım anahtarı ve çerçeve bağlantısı.
describe('yatirimAnahtari', () => {
  it('aynı müşteri için hep aynı, farklı müşteri için farklıdır ve banka anahtarını içermez', async () => {
    const [bir, yine, iki] = await Promise.all([yatirimAnahtari('anahtar-1'), yatirimAnahtari('anahtar-1'), yatirimAnahtari('anahtar-2')]);
    expect(bir).toMatch(/^[0-9a-f]{64}$/);
    expect(bir).toBe(yine);
    expect(bir).not.toBe(iki);
    expect(bir).not.toContain('anahtar');
  });
});

// Tarayıcı yerine geçen sahte ortam.
describe('platformBaglantisi', () => {
  const HESAP = { yatirimAnahtari: 'a'.repeat(64), ad: 'Deneme' };
  let dinleyiciler, pencere, cerceve, baglanti, durumlar, kes, sayac;
  const yay = (data, degisen = {}) => {
    for (const d of [...dinleyiciler]) {
      d({ origin: KOKEN, source: pencere, data: { kaynak: PLATFORM_KAYNAGI, surum: PROTOKOL_SURUMU, ...data }, ...degisen });
    }
  };
  const hazirYay = (degisen) => yay({ tur: MESAJ_TURLERI.HAZIR }, degisen);
  const bekle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    dinleyiciler = new Set();
    durumlar = [];
    sayac = 0;
    pencere = { postMessage: vi.fn() };
    cerceve = { contentWindow: pencere };
    baglanti = platformBaglantisi(KOKEN, {
      addEventListener: (_, d) => dinleyiciler.add(d),
      removeEventListener: (_, d) => dinleyiciler.delete(d),
      setTimeout, clearTimeout, setInterval, clearInterval,
      crypto: { randomUUID: () => `istek-${++sayac}` },
    });
    kes = baglanti.bagla(cerceve, HESAP, (...d) => durumlar.push(d));
  });
  afterEach(() => vi.useRealTimers());

  const ac = async () => {
    hazirYay();
    yay({ tur: 'YANIT', kimlik: `istek-${sayac}`, basarili: true, veri: {} });
    await bekle();
  };

  it('platform hazır olunca hesabı açar; anahtar yalnızca platformun adresine gider', async () => {
    await expect(baglanti.ac()).rejects.toThrow(/henüz açılmadı/);
    await ac();
    expect(pencere.postMessage.mock.calls).toEqual([[expect.objectContaining({ tur: 'HESAP_AC', veri: HESAP }), KOKEN]]);
    expect(durumlar).toEqual([['BEKLENIYOR'], ['ACILIYOR'], ['ACIK']]);
    await baglanti.ac();
  });

  // Tema.
  it('tema platform hazır olunca ve her değişince yalnızca platformun adresine bildirilir', async () => {
    baglanti.temaBildir('koyu');
    expect(pencere.postMessage).not.toHaveBeenCalled();
    hazirYay();
    expect(pencere.postMessage.mock.calls[0]).toEqual([expect.objectContaining({ tur: 'TEMA', veri: { tema: 'koyu' } }), KOKEN]);
    baglanti.temaBildir('acik');
    expect(pencere.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ tur: 'TEMA', veri: { tema: 'acik' } }), KOKEN);
    kes();
    const adet = pencere.postMessage.mock.calls.length;
    baglanti.temaBildir('koyu');
    expect(pencere.postMessage).toHaveBeenCalledTimes(adet);
  });

  it('başka pencereden veya adresten gelen hazır mesajı yok sayılır', async () => {
    hazirYay({ source: {} });
    hazirYay({ origin: 'https://kotu.test' });
    expect(pencere.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(durumlar.at(-1)).toEqual(['HATA', 'Yatırım platformu açılmadı.']);
  });

  it('hesap açılamazsa platformun nedeni gösterilir ve istek gönderilmez', async () => {
    hazirYay();
    yay({ tur: 'YANIT', kimlik: 'istek-1', basarili: false, hata: 'Kişisel hesaplar kapalı' });
    await bekle();
    expect(durumlar.at(-1)).toEqual(['HATA', 'Kişisel hesaplar kapalı']);
    await expect(baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR)).rejects.toThrow(BaglantiHatasi);
  });

  it('çerçeve yeniden yüklenirse hesap yeniden açılır, eski açılışın geç yanıtı sayılmaz', async () => {
    hazirYay();
    hazirYay();
    yay({ tur: 'YANIT', kimlik: 'istek-1', basarili: true });
    await bekle();
    await expect(baglanti.ac()).rejects.toThrow();
    yay({ tur: 'YANIT', kimlik: 'istek-2', basarili: true });
    await bekle();
    expect(durumlar.at(-1)).toEqual(['ACIK']);
  });

  it('istek yalnızca platformun adresine gönderilir ve yanıtı döner', async () => {
    await ac();
    const sonuc = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR);
    expect(pencere.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ tur: 'BAKIYE_SOR', kimlik: 'istek-2' }), KOKEN);
    yay({ tur: 'YANIT', kimlik: 'baska', basarili: true });
    yay({ tur: 'YANIT', kimlik: 'istek-2', basarili: true, veri: { nakitKurus: 5 } });
    expect((await sonuc).veri).toEqual({ nakitKurus: 5 });
  });

  it('sayfadan çıkılırsa veya yanıt gelmezse beklemeyi bırakır', async () => {
    await ac();
    const suresiDolan = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR).catch((e) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await suresiDolan).message).toMatch(/yanıt vermedi/);
    const kapanan = baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR).catch((e) => e);
    kes();
    await vi.advanceTimersByTimeAsync(500);
    expect((await kapanan).message).toMatch(/kapatıldı/);
    await expect(baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR)).rejects.toThrow(/henüz açılmadı/);
    expect(dinleyiciler.size).toBe(0);
  });
});
