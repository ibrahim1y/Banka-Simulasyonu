// Kartlar bölümü saf yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  hareketleriGuneGoreGrupla,
  kartDurumBilgisi,
  kartGorselBilgisi,
  kartNumarasiMaskele,
  kartSonDortHane,
  kartSuresiDolmusMu,
  kartlariAyir,
  limitHizliSecenekleri,
  limitKararBilgisi,
  limitTalebiDogrula,
  sonKullanmaBicimle,
} from './kartlar.js';

// Kart numarası maskeleme, son dört hane ve son kullanma biçimleme testleri.
describe('kartNumarasiMaskele ve sonKullanmaBicimle', () => {
  it('kart numarasını son dört hanesi görünecek biçimde maskeler', () => {
    expect(kartSonDortHane('9123 4567 8901 2345')).toBe('2345');
    expect(kartNumarasiMaskele('9123456789012345')).toBe('•••• •••• •••• 2345');
    expect(kartNumarasiMaskele('•••• •••• •••• 9876')).toBe('•••• •••• •••• 9876');
    expect(kartNumarasiMaskele('')).toBe('•••• •••• •••• ••••');
  });

  it('son kullanma tarihini AA/YY biçimine çevirir', () => {
    expect(sonKullanmaBicimle('2028-05')).toBe('05/28');
    expect(sonKullanmaBicimle('2030-12')).toBe('12/30');
    expect(sonKullanmaBicimle('')).toBe('—');
  });
});

// Kart durumu ve görsel bilgisi üretimi testleri.
describe('kartDurumBilgisi ve kartGorselBilgisi', () => {
  it('aktif, kapalı ve süresi dolmuş kart durumlarını doğru belirler', () => {
    expect(kartSuresiDolmusMu({ son_kullanma: '2025-10' }, '2026-12')).toBe(true);
    expect(kartSuresiDolmusMu({ son_kullanma: '2026-12' }, '2026-12')).toBe(false);
    expect(kartDurumBilgisi({ durum: 'AKTIF', son_kullanma: '2028-01' }, '2026-12').etiket).toBe('Aktif');
    expect(kartDurumBilgisi({ durum: 'BLOKE', son_kullanma: '2028-01' }, '2026-12').etiket).toBe('Kullanıma kapalı');
    expect(kartDurumBilgisi({ durum: 'AKTIF', son_kullanma: '2025-01' }, '2026-12').etiket).toBe('Süresi dolmuş');
  });

  it('kart türüne göre görsel bilgilerini üretir', () => {
    const kredi = kartGorselBilgisi({ tur: 'KREDI', numara: '9000111122223333', son_kullanma: '2029-04', durum: 'AKTIF' }, '2026-12');
    expect(kredi.turEtiketi).toBe('Kredi kartı');
    expect(kredi.maskeliNumara).toBe('•••• •••• •••• 3333');
    expect(kredi.sonKullanmaMetni).toBe('04/29');
    expect(kredi.sanalMi).toBe(false);
    expect(kredi.pasifGorunum).toBe(false);

    const sanal = kartGorselBilgisi({ tur: 'SANAL', numara: '9000111122224444', son_kullanma: '2028-08', durum: 'BLOKE' }, '2026-12');
    expect(sanal.turEtiketi).toBe('Sanal kart');
    expect(sanal.sanalMi).toBe(true);
    expect(sanal.pasifGorunum).toBe(true);
  });
});

// Kartları türüne göre ayırma ve silinmiş sanal kartları gizleme testleri.
describe('kartlariAyir', () => {
  it('kredi, banka ve aktif sanal kartları ayırır; silinmiş sanal kartı gizler', () => {
    const sonuc = kartlariAyir([
      { id: 1, tur: 'BANKA', durum: 'AKTIF' },
      { id: 2, tur: 'KREDI', durum: 'AKTIF' },
      { id: 3, tur: 'SANAL', durum: 'AKTIF' },
      { id: 4, tur: 'SANAL', durum: 'BLOKE' },
    ]);
    expect(sonuc.bankaKartlari.map((k) => k.id)).toEqual([1]);
    expect(sonuc.krediKartlari.map((k) => k.id)).toEqual([2]);
    expect(sonuc.sanalKartlar.map((k) => k.id)).toEqual([3]);
  });

  // Süresi dolmuş kart, yenilenen kartın arkasına alınır.
  it('süresi dolmuş kartı aktif kartın arkasında listeler', () => {
    const sonuc = kartlariAyir(
      [
        { id: 1, tur: 'KREDI', durum: 'AKTIF', son_kullanma: '2026-07' },
        { id: 2, tur: 'KREDI', durum: 'AKTIF', son_kullanma: '2030-07' },
      ],
      '2026-12',
    );
    expect(sonuc.krediKartlari.map((k) => k.id)).toEqual([2, 1]);
  });
});

// Hareketleri güne göre gruplama testleri.
describe('hareketleriGuneGoreGrupla', () => {
  it('aynı gündeki hareketleri tek başlık altında toplar', () => {
    const simdi = Math.floor(Date.UTC(2026, 11, 5, 12, 0, 0) / 1000);
    const dun = simdi - 86_400;
    const gruplar = hareketleriGuneGoreGrupla(
      [
        { id: 10, zaman: simdi - 60 },
        { id: 9, zaman: simdi - 3600 },
        { id: 8, zaman: dun },
      ],
      simdi,
    );
    expect(gruplar).toHaveLength(2);
    expect(gruplar[0].baslik).toBe('Bugün');
    expect(gruplar[0].liste.map((h) => h.id)).toEqual([10, 9]);
    expect(gruplar[1].baslik).toBe('Dün');
    expect(gruplar[1].liste.map((h) => h.id)).toEqual([8]);
  });

  it('boş listede boş dizi döner', () => {
    expect(hareketleriGuneGoreGrupla([])).toEqual([]);
  });
});

// Limit hızlı seçenekleri, doğrulama ve karar rozeti testleri.
describe('limit yardımcıları', () => {
  it('hızlı limit seçeneklerini üretir ve üst sınırı aşmaz', () => {
    const secenekler = limitHizliSecenekleri(2_000_000, 6_000_000, 25_000_000);
    expect(secenekler.map((s) => [s.etiket, s.yeniLimitKurus, s.pasif])).toEqual([
      ['+5.000 TL', 2_500_000, false],
      ['+10.000 TL', 3_000_000, false],
      ['En yüksek', 6_000_000, false],
    ]);

    const tavan = limitHizliSecenekleri(6_000_000, 6_000_000, 25_000_000);
    expect(tavan.find((s) => s.kod === 'enYuksek').pasif).toBe(true);
  });

  it('limit talebi doğrulama kurallarını denetler', () => {
    const secenekler = { en_az_kurus: 100_000, en_cok_kurus: 25_000_000, adim_kurus: 10_000 };

    expect(
      limitTalebiDogrula({ yeniLimitKurus: 2_500_000, mevcutLimitKurus: 2_000_000, borcKurus: 300_000, secenekler }),
    ).toEqual({ gecerli: true, hata: null, tur: 'ARTIS' });

    expect(
      limitTalebiDogrula({ yeniLimitKurus: 1_500_000, mevcutLimitKurus: 2_000_000, borcKurus: 300_000, secenekler }),
    ).toEqual({ gecerli: true, hata: null, tur: 'AZALTMA' });

    expect(
      limitTalebiDogrula({ yeniLimitKurus: 2_000_000, mevcutLimitKurus: 2_000_000, borcKurus: 0, secenekler }).gecerli,
    ).toBe(false);

    expect(
      limitTalebiDogrula({ yeniLimitKurus: 2_005_000, mevcutLimitKurus: 2_000_000, borcKurus: 0, secenekler }).hata,
    ).toContain('katı olmalıdır');

    expect(
      limitTalebiDogrula({ yeniLimitKurus: 200_000, mevcutLimitKurus: 2_000_000, borcKurus: 500_000, secenekler }).hata,
    ).toContain('güncel borcun');
  });

  it('ön değerlendirme ve kesin karar etiketlerini döner', () => {
    expect(limitKararBilgisi('ONAY', 'ARTIS', true).etiket).toBe('Artış onaylanabilir');
    expect(limitKararBilgisi('ONAY', 'AZALTMA', true).etiket).toBe('Limit azaltma');
    expect(limitKararBilgisi('KARSI_TEKLIF', 'ARTIS', true).etiket).toBe('Karşı teklif');
    expect(limitKararBilgisi('RET', 'ARTIS', true).etiket).toBe('Uygun değil');
    expect(limitKararBilgisi('ONAY', 'ARTIS', false).etiket).toBe('Onaylandı');
  });
});
