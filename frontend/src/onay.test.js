// Onay penceresi yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import { MASKE } from './gizli.js';
import { ilkOdakHedefi, krediBasvuruAyrintilari, odakSirasiHesapla, pencereRolu } from './onay.js';

// Rol ve ilk odak seçiminin tehlike durumuna göre doğruluğu sınanır.
describe('pencereRolu ve ilkOdakHedefi', () => {
  it('tehlikeli işlemde alertdialog ve vazgec döner', () => {
    expect(pencereRolu(true)).toBe('alertdialog');
    expect(ilkOdakHedefi(true)).toBe('vazgec');
  });

  it('normal onayda dialog ve onayla döner', () => {
    expect(pencereRolu(false)).toBe('dialog');
    expect(ilkOdakHedefi(false)).toBe('onayla');
  });
});

// Klavye odak döngüsü indeks hesaplaması sınanır.
describe('odakSirasiHesapla', () => {
  it('ileri yönde sonda başa döner', () => {
    expect(odakSirasiHesapla(0, 2, false)).toBe(1);
    expect(odakSirasiHesapla(1, 2, false)).toBe(0);
    expect(odakSirasiHesapla(-1, 2, false)).toBe(0);
  });

  it('geri yönde başta sona döner', () => {
    expect(odakSirasiHesapla(1, 2, true)).toBe(0);
    expect(odakSirasiHesapla(0, 2, true)).toBe(1);
    expect(odakSirasiHesapla(-1, 2, true)).toBe(1);
  });

  it('odaklanabilir öğe yoksa -1 döner', () => {
    expect(odakSirasiHesapla(0, 0, false)).toBe(-1);
    expect(odakSirasiHesapla(0, -1, true)).toBe(-1);
  });
});

// Kredi başvuru onay ayrıntılarının ön değerlendirme ve gizlilik durumuna göre üretimi sınanır.
describe('krediBasvuruAyrintilari', () => {
  it('ön değerlendirme varsa tutar, vade, aylık taksit ve toplam geri ödemeyi döner', () => {
    const satirlar = krediBasvuruAyrintilari({
      tutarKurus: 1_000_000,
      vadeAy: 12,
      onSonuc: {
        karar: 'ONAY',
        taksit_kurus: 105_000,
        toplam_geri_odeme_kurus: 1_260_000,
      },
      gizli: false,
    });
    expect(satirlar).toEqual([
      { etiket: 'Kredi tutarı', deger: '₺10.000,00' },
      { etiket: 'Vade', deger: '12 ay' },
      { etiket: 'Aylık taksit', deger: '₺1.050,00' },
      { etiket: 'Toplam geri ödeme', deger: '₺12.600,00' },
    ]);
  });

  it('gizlilik açıkken tutarları maskeler, vadeyi korur', () => {
    const satirlar = krediBasvuruAyrintilari({
      tutarKurus: 1_000_000,
      vadeAy: 12,
      onSonuc: {
        karar: 'ONAY',
        taksit_kurus: 105_000,
        toplam_geri_odeme_kurus: 1_260_000,
      },
      gizli: true,
    });
    expect(satirlar).toEqual([
      { etiket: 'Kredi tutarı', deger: MASKE },
      { etiket: 'Vade', deger: '12 ay' },
      { etiket: 'Aylık taksit', deger: MASKE },
      { etiket: 'Toplam geri ödeme', deger: MASKE },
    ]);
  });

  it('ön değerlendirme yoksa veya RET ise yalnızca tutar ve vadeyi döner', () => {
    expect(krediBasvuruAyrintilari({ tutarKurus: 500_000, vadeAy: 6, onSonuc: null, gizli: false })).toEqual([
      { etiket: 'Kredi tutarı', deger: '₺5.000,00' },
      { etiket: 'Vade', deger: '6 ay' },
    ]);
    expect(
      krediBasvuruAyrintilari({
        tutarKurus: 500_000,
        vadeAy: 6,
        onSonuc: { karar: 'RET', taksit_kurus: 0, toplam_geri_odeme_kurus: 0 },
        gizli: false,
      }),
    ).toEqual([
      { etiket: 'Kredi tutarı', deger: '₺5.000,00' },
      { etiket: 'Vade', deger: '6 ay' },
    ]);
  });
});
