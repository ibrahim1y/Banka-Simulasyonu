// Kural laboratuvarı saf yardımcı fonksiyonlarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  alanlariGrupla,
  apiDegerineCevir,
  birimEtiketi,
  degisenAyarlariAyikla,
  farkHesapla,
  gorunenDegereCevir,
  gorunenSinirlar,
} from './kuralLab.js';

const ORNEK_ALANLAR = [
  {
    anahtar: 'olagandisi_carpan',
    ad: 'Olağandışı tutar çarpanı (kategori)',
    kural: 'OLAGANDISI_TUTAR',
    birim: 'kat',
    en_az: 1,
    en_cok: 50,
  },
  {
    anahtar: 'gece_esik_kurus',
    ad: 'Gece yüksek tutar eşiği',
    kural: 'GECE_YUKSEK_TUTAR',
    birim: 'kurus',
    en_az: 100_000,
    en_cok: 10_000_000,
  },
  {
    anahtar: 'gece_bitis_saati',
    ad: 'Gece bitiş saati',
    kural: 'GECE_YUKSEK_TUTAR',
    birim: 'saat',
    en_az: 1,
    en_cok: 12,
  },
];

describe('birim dönüşümleri', () => {
  it('kurus birimini TL olarak gösterir ve TL girdisini kuruşa çevirir', () => {
    expect(birimEtiketi('kurus')).toBe('TL');
    expect(birimEtiketi('kat')).toBe('kat');
    expect(gorunenDegereCevir(500_000, 'kurus')).toBe(5000);
    expect(gorunenDegereCevir(5, 'kat')).toBe(5);
    expect(apiDegerineCevir('5000', 'kurus')).toBe(500_000);
    expect(apiDegerineCevir('250,5', 'kurus')).toBe(25_050);
    expect(apiDegerineCevir('4', 'kat')).toBe(4);
    // Kat, adet ve saat alanında ondalıklı değer kabul edilmez.
    expect(apiDegerineCevir('2,5', 'kat')).toBeNull();
    expect(apiDegerineCevir('', 'kat')).toBeNull();
    expect(apiDegerineCevir('abc', 'kurus')).toBeNull();
  });

  it('sınırları görünen birime çevirir', () => {
    expect(gorunenSinirlar(ORNEK_ALANLAR[1])).toEqual({ enAz: 1000, enCok: 100_000 });
    expect(gorunenSinirlar(ORNEK_ALANLAR[0])).toEqual({ enAz: 1, enCok: 50 });
  });
});

describe('alanlariGrupla', () => {
  it('alanları kural koduna göre sırasını koruyarak gruplar', () => {
    const gruplar = alanlariGrupla(ORNEK_ALANLAR);
    expect(gruplar).toHaveLength(2);
    expect(gruplar[0].kural).toBe('OLAGANDISI_TUTAR');
    expect(gruplar[0].alanlar).toHaveLength(1);
    expect(gruplar[1].kural).toBe('GECE_YUKSEK_TUTAR');
    expect(gruplar[1].alanlar).toHaveLength(2);
  });
});

describe('degisenAyarlariAyikla', () => {
  const varsayilan = {
    olagandisi_carpan: 5,
    gece_esik_kurus: 500_000,
    gece_bitis_saati: 6,
  };

  it('yalnızca değişen ayarları API biriminde döner', () => {
    const sonuc = degisenAyarlariAyikla(
      varsayilan,
      { olagandisi_carpan: '4', gece_esik_kurus: '3000', gece_bitis_saati: '6' },
      ORNEK_ALANLAR,
    );
    expect(sonuc.hata).toBeNull();
    expect(sonuc.degisenler).toEqual({
      olagandisi_carpan: 4,
      gece_esik_kurus: 300_000,
    });
  });

  it('hiçbir ayar değişmediyse boş nesne döner', () => {
    const sonuc = degisenAyarlariAyikla(
      varsayilan,
      { olagandisi_carpan: '5', gece_esik_kurus: '5000', gece_bitis_saati: '6' },
      ORNEK_ALANLAR,
    );
    expect(sonuc.hata).toBeNull();
    expect(sonuc.degisenler).toEqual({});
  });

  it('sınır dışı veya geçersiz değerde hata döner', () => {
    const kucuk = degisenAyarlariAyikla(
      varsayilan,
      { olagandisi_carpan: '0', gece_esik_kurus: '5000', gece_bitis_saati: '6' },
      ORNEK_ALANLAR,
    );
    expect(kucuk.hata).toBeTruthy();
    expect(kucuk.degisenler).toBeNull();

    const gecersiz = degisenAyarlariAyikla(
      varsayilan,
      { olagandisi_carpan: '5', gece_esik_kurus: '', gece_bitis_saati: '6' },
      ORNEK_ALANLAR,
    );
    expect(gecersiz.hata).toBeTruthy();
    expect(gecersiz.degisenler).toBeNull();
  });
});

describe('farkHesapla', () => {
  it('artış, azalış ve değişim olmama durumlarını doğru hesaplar', () => {
    expect(farkHesapla(120, 180)).toEqual({ fark: 60, yon: 'artis', metin: '+60' });
    expect(farkHesapla(200, 150)).toEqual({ fark: -50, yon: 'azalis', metin: '−50' });
    expect(farkHesapla(80, 80)).toEqual({ fark: 0, yon: 'ayni', metin: '0' });
  });
});
