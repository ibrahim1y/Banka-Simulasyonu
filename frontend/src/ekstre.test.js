// Kredi kartı ekstresi ve taksit yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import { tarihBicimle } from './bicim.js';
import {
  EKSTRE_DURUMLARI,
  aylikTaksitOnizleme,
  ekstreDurumEtiketi,
  kalanOdemeTutarlari,
  kullanilanOran,
  oranYuzdeBicimle,
  sonOdemeDurumMetni,
  sonOdemeGunFarki,
  sonrakiKesimTarihi,
} from './ekstre.js';

// Durum etiketlerinin eksiksiz ve güvenli çalıştığı doğrulanır.
describe('ekstreDurumEtiketi', () => {
  it('bilinen ekstre durumlarını Türkçeye çevirir', () => {
    expect(ekstreDurumEtiketi('ACIK')).toBe('Açık');
    expect(ekstreDurumEtiketi('ASGARI_ODENDI')).toBe('Asgari ödendi');
    expect(ekstreDurumEtiketi('ODENDI')).toBe('Ödendi');
    expect(ekstreDurumEtiketi('GECIKMEDE')).toBe('Gecikmede');
    // Son ödeme tarihinden sonra kapanan ekstre.
    expect(ekstreDurumEtiketi('GEC_ODENDI')).toBe('Geç ödendi');
    expect(Object.keys(EKSTRE_DURUMLARI)).toHaveLength(5);
  });

  it('bilinmeyen kodu olduğu gibi döner', () => {
    expect(ekstreDurumEtiketi('DIGER')).toBe('DIGER');
  });
});

// İstanbul saatine göre sonraki hesap kesimi tarihi testleri.
describe('sonrakiKesimTarihi', () => {
  it('bu ayın kesim günü geçmediyse bu ayı döner', () => {
    // 2026-03-10 09:00 UTC = 10 Mart 2026 12:00 İstanbul
    const simdi = Math.floor(Date.UTC(2026, 2, 10, 9, 0, 0) / 1000);
    expect(tarihBicimle(sonrakiKesimTarihi(15, simdi))).toContain('15');
    expect(tarihBicimle(sonrakiKesimTarihi(15, simdi))).toContain('Mar');
    expect(tarihBicimle(sonrakiKesimTarihi(15, simdi))).toContain('2026');
  });

  // Kesim günün başında yapıldığından kesim günündeyken sıradaki kesim gelecek aydadır.
  it('kesim günündeyse gelecek ayı döner', () => {
    const simdi = Math.floor(Date.UTC(2026, 2, 15, 9, 0, 0) / 1000);
    const sonuc = tarihBicimle(sonrakiKesimTarihi(15, simdi));
    expect(sonuc).toContain('15');
    expect(sonuc).toContain('Nis');
  });

  // Kesim 00:10'da yapıldığından kesim gününün ilk dakikalarında sıradaki kesim hâlâ bugündür.
  it('kesim günü 00:10 öncesindeyse bu ayı döner', () => {
    // 2026-03-14 21:05 UTC = 15 Mart 2026 00:05 İstanbul
    const simdi = Math.floor(Date.UTC(2026, 2, 14, 21, 5, 0) / 1000);
    const sonuc = tarihBicimle(sonrakiKesimTarihi(15, simdi));
    expect(sonuc).toContain('15');
    expect(sonuc).toContain('Mar');
  });

  it('İstanbul saatine göre kesim günü geçtiyse gelecek ayı döner', () => {
    // 2026-03-15 21:30 UTC = 16 Mart 2026 00:30 İstanbul
    const simdi = Math.floor(Date.UTC(2026, 2, 15, 21, 30, 0) / 1000);
    const sonuc = tarihBicimle(sonrakiKesimTarihi(15, simdi));
    expect(sonuc).toContain('15');
    expect(sonuc).toContain('Nis');
  });

  it('Aralık ayında kesim günü geçtiyse sonraki yılın Ocağını döner', () => {
    const simdi = Math.floor(Date.UTC(2026, 11, 20, 9, 0, 0) / 1000);
    const sonuc = tarihBicimle(sonrakiKesimTarihi(10, simdi));
    expect(sonuc).toContain('10');
    expect(sonuc).toContain('Oca');
    expect(sonuc).toContain('2027');
  });
});

// Son ödeme tarihine kalan veya geçen gün hesaplama testleri.
describe('sonOdemeDurumMetni', () => {
  it('kalan, bugün ve geçen gün metinlerini üretir', () => {
    const simdi = Math.floor(Date.UTC(2026, 4, 10, 9, 0, 0) / 1000);
    const ucGunSonra = Math.floor(Date.UTC(2026, 4, 13, 9, 0, 0) / 1000);
    const ikiGunOnce = Math.floor(Date.UTC(2026, 4, 8, 9, 0, 0) / 1000);

    expect(sonOdemeGunFarki(ucGunSonra, simdi)).toBe(3);
    expect(sonOdemeDurumMetni(ucGunSonra, simdi)).toBe('3 gün kaldı');
    expect(sonOdemeDurumMetni(simdi, simdi)).toBe('Bugün son gün');
    expect(sonOdemeDurumMetni(ikiGunOnce, simdi)).toBe('2 gün geçti');
  });
});

// Asgari, dönem borcu ve tüm borç kalan tutar hesaplama testleri.
describe('kalanOdemeTutarlari', () => {
  it('ekstre yokken yalnızca güncel borcu döner', () => {
    expect(kalanOdemeTutarlari({ borc_kurus: 120000, ekstreler: [] })).toEqual({
      asgariKalan: 0,
      donemKalan: 0,
      tumBorc: 120000,
    });
  });

  it('ödenen tutarı asgari ve dönem borcundan düşer', () => {
    const veri = {
      borc_kurus: 500000,
      ekstreler: [{ donem_borcu_kurus: 400000, asgari_kurus: 80000, odenen_kurus: 50000 }],
    };
    expect(kalanOdemeTutarlari(veri)).toEqual({
      asgariKalan: 30000,
      donemKalan: 350000,
      tumBorc: 500000,
    });
  });

  it('asgari ve dönem borcu ödendiyse sıfır döner, borçtan fazla önermez', () => {
    const veri = {
      borc_kurus: 100000,
      ekstreler: [{ donem_borcu_kurus: 400000, asgari_kurus: 80000, odenen_kurus: 120000 }],
    };
    expect(kalanOdemeTutarlari(veri)).toEqual({
      asgariKalan: 0,
      donemKalan: 100000,
      tumBorc: 100000,
    });
  });
});

// Aylık taksit önizlemesi ve kalan kuruş dağılımı testleri.
describe('aylikTaksitOnizleme', () => {
  it('tam bölünen tutarda tüm taksitler eşittir', () => {
    expect(aylikTaksitOnizleme(120000, 3)).toEqual({
      ilkTaksit: 40000,
      digerTaksit: 40000,
      taksitSayisi: 3,
      farkliIlk: false,
    });
  });

  it('kalan kuruşları ilk taksite ekler', () => {
    expect(aylikTaksitOnizleme(100000, 3)).toEqual({
      ilkTaksit: 33334,
      digerTaksit: 33333,
      taksitSayisi: 3,
      farkliIlk: true,
    });
    expect(aylikTaksitOnizleme(100000, 6)).toEqual({
      ilkTaksit: 16670,
      digerTaksit: 16666,
      taksitSayisi: 6,
      farkliIlk: true,
    });
  });

  it('peşin durumda tek taksit olarak döner', () => {
    expect(aylikTaksitOnizleme(75000, 1)).toEqual({
      ilkTaksit: 75000,
      digerTaksit: 75000,
      taksitSayisi: 1,
      farkliIlk: false,
    });
  });
});

// Faiz/vergi oranı biçimleme ve limit kullanım yüzdesi testleri.
describe('oranYuzdeBicimle ve kullanilanOran', () => {
  it('onbinde oranları Türkçe yüzde biçimine çevirir', () => {
    expect(oranYuzdeBicimle(375)).toBe('%3,75');
    expect(oranYuzdeBicimle(405)).toBe('%4,05');
    expect(oranYuzdeBicimle(3000)).toBe('%30');
  });

  it('limit kullanım yüzdesini 0 ile 100 arasında sınırlar', () => {
    expect(kullanilanOran(25000, 100000)).toBe(25);
    expect(kullanilanOran(150000, 100000)).toBe(100);
    expect(kullanilanOran(0, 0)).toBe(0);
  });
});
