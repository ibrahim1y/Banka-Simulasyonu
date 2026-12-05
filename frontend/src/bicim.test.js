// Biçim ve etiket yardımcılarının testleri.
import { describe, expect, it } from 'vitest';
import { hataMesaji } from './api.js';
import { ISLEM_TURLERI, etiket, gunBicimle, islemYonu, kullanilabilir, yenileriBasaEkle, zamanBicimle } from './bicim.js';

const islem = (gonderen, alan) => ({ gonderen: { musteri_id: gonderen }, alan: { musteri_id: alan } });

describe('zaman biçimi', () => {
  it('UTC saniyesini İstanbul saatiyle gösterir', () => {
    // 2026-03-10 09:00 UTC = 12:00 İstanbul
    expect(zamanBicimle(1_773_133_200)).toContain('12:00');
    expect(zamanBicimle(1_773_133_200)).toContain('2026');
  });

  it('gece yarısından hemen sonrası yeni güne aittir', () => {
    // 2026-03-10 21:30 UTC = 11 Mart 00:30 İstanbul
    expect(gunBicimle(1_773_178_200)).toMatch(/^11 /);
  });
});

describe('islemYonu', () => {
  it('müşteri açısından yönü bulur', () => {
    expect(islemYonu(islem(5, 9), 5)).toBe('GIDEN');
    expect(islemYonu(islem(9, 5), 5)).toBe('GELEN');
    expect(islemYonu(islem(5, 5), 5)).toBe('IC');
    expect(islemYonu(islem(1, 2), 5)).toBe('DIS');
    expect(islemYonu(islem(null, 5), 5)).toBe('GELEN');
  });
});

describe('kullanilabilir', () => {
  it('vadesiz hesapta bakiyenin kendisidir', () => {
    expect(kullanilabilir({ bakiye_kurus: 1500, alt_sinir_kurus: 0 })).toBe(1500);
  });

  it('kredi kartında limitten borç düşülür', () => {
    expect(kullanilabilir({ bakiye_kurus: -30000, alt_sinir_kurus: -100000 })).toBe(70000);
  });
});

describe('etiket', () => {
  it('bilinen kodu çevirir, bilinmeyeni olduğu gibi bırakır', () => {
    expect(etiket(ISLEM_TURLERI, 'HAVALE')).toBe('Havale');
    expect(etiket(ISLEM_TURLERI, 'YENI_TUR')).toBe('YENI_TUR');
  });

  // Kredi ve kart faiz/vergi işlem türlerinin Türkçe etiketleri doğrulanır.
  it('kredi ve kart faiz/vergi işlem türlerini Türkçeye çevirir', () => {
    expect(etiket(ISLEM_TURLERI, 'KREDI_KULLANDIRIM')).toBe('Kredi kullandırımı');
    expect(etiket(ISLEM_TURLERI, 'KREDI_TAKSIT')).toBe('Kredi taksiti');
    expect(etiket(ISLEM_TURLERI, 'KREDI_FAIZI')).toBe('Kredi faizi');
    expect(etiket(ISLEM_TURLERI, 'KREDI_VERGISI')).toBe('Kredi faizi vergisi');
    expect(etiket(ISLEM_TURLERI, 'KART_FAIZI')).toBe('Kart faizi');
    expect(etiket(ISLEM_TURLERI, 'KART_VERGISI')).toBe('Kart faizi vergisi');
  });
});

describe('hataMesaji', () => {
  it('sunucunun mesajını kullanır', () => {
    expect(hataMesaji({ detail: 'Alıcı hesap bulunamadı' }, 422)).toBe('Alıcı hesap bulunamadı');
    expect(hataMesaji({ detail: [{ msg: 'Input should be greater than 0' }] }, 422)).toBe('Input should be greater than 0');
  });

  it('mesaj yoksa duruma göre açıklama verir', () => {
    expect(hataMesaji(null, 429)).toMatch(/Çok fazla/);
    expect(hataMesaji(null, 503)).toMatch(/Sunucuya ulaşılamadı/);
  });
});

describe('yenileriBasaEkle', () => {
  const kayit = (id) => ({ id });
  it('yalnızca yeni kayıtları başa ekler', () => {
    const onceki = [kayit(5), kayit(4), kayit(3)];
    expect(yenileriBasaEkle(onceki, [kayit(7), kayit(6), kayit(5), kayit(4)]).map((k) => k.id)).toEqual([7, 6, 5, 4, 3]);
  });

  it('yeni kayıt yoksa aynı diziyi döner', () => {
    const onceki = [kayit(5)];
    expect(yenileriBasaEkle(onceki, [kayit(5)])).toBe(onceki);
  });

  it('boş listeye ilk sayfayı koyar ve üst sınırı uygular', () => {
    expect(yenileriBasaEkle([], [kayit(3), kayit(2), kayit(1)], 2).map((k) => k.id)).toEqual([3, 2]);
  });
});
