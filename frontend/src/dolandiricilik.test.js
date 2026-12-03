// Dolandırıcılık senaryoları, puanlama ve depolama yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  DOLANDIRICILIK_SENARYOLARI,
  bosIlerleme,
  ilerlemeyiKaydet,
  ilerlemeyiOku,
  puan,
  senaryoyuYanitla,
} from './dolandiricilik.js';

const GECERLI_KANALLAR = new Set(['SMS', 'Telefon', 'E-posta', 'Mesaj']);

// Testler için bellek içi sahte localStorage uygulaması.
function sahteDepolama(baslangic = {}) {
  const veri = { ...baslangic };
  return {
    getItem: (k) => (k in veri ? veri[k] : null),
    setItem: (k, v) => {
      veri[k] = String(v);
    },
  };
}

describe('DOLANDIRICILIK_SENARYOLARI', () => {
  it('en az 6 senaryo içerir ve her birinde tam bir doğru seçenek bulunur', () => {
    expect(DOLANDIRICILIK_SENARYOLARI.length).toBeGreaterThanOrEqual(6);
    const idSeti = new Set();
    for (const s of DOLANDIRICILIK_SENARYOLARI) {
      expect(idSeti.has(s.id)).toBe(false);
      idSeti.add(s.id);
      expect(GECERLI_KANALLAR.has(s.kanal)).toBe(true);
      expect(s.baslik.length).toBeGreaterThan(0);
      expect(s.metin.length).toBeGreaterThan(0);
      expect(s.ipucu.length).toBeGreaterThan(0);
      expect(s.secenekler).toHaveLength(3);
      const dogruSayisi = s.secenekler.filter((sec) => sec.dogru === true).length;
      expect(dogruSayisi).toBe(1);
    }
  });

  it('senaryo metinlerinde http bağlantısı geçmez', () => {
    for (const s of DOLANDIRICILIK_SENARYOLARI) {
      expect(s.metin.toLowerCase()).not.toContain('http');
      expect(s.ipucu.toLowerCase()).not.toContain('http');
      for (const sec of s.secenekler) {
        expect(sec.metin.toLowerCase()).not.toContain('http');
        expect(sec.aciklama.toLowerCase()).not.toContain('http');
      }
    }
  });
});

describe('senaryoyuYanitla ve puan', () => {
  it('yanıtları değiştirmez biçimde işler ve doğru sayısını hesaplar', () => {
    const baslangic = bosIlerleme();
    expect(puan(baslangic)).toBe(0);

    const ilk = DOLANDIRICILIK_SENARYOLARI[0];
    const dogruIdx = ilk.secenekler.findIndex((s) => s.dogru);
    const yanlisIdx = ilk.secenekler.findIndex((s) => !s.dogru);

    const sonraki1 = senaryoyuYanitla(baslangic, ilk.id, dogruIdx);
    expect(baslangic.yanitlar).toEqual({});
    expect(puan(sonraki1)).toBe(1);

    const sonraki2 = senaryoyuYanitla(sonraki1, ilk.id, yanlisIdx);
    expect(puan(sonraki2)).toBe(0);

    const gecersiz = senaryoyuYanitla(sonraki1, 'bilinmeyen', 0);
    expect(puan(gecersiz)).toBe(1);
  });
});

describe('ilerlemeyiOku ve ilerlemeyiKaydet', () => {
  it('ilerlemeyi kaydeder ve geri okur', () => {
    const depolama = sahteDepolama();
    const ilk = DOLANDIRICILIK_SENARYOLARI[0];
    const dogruIdx = ilk.secenekler.findIndex((s) => s.dogru);
    const ilerleme = senaryoyuYanitla(bosIlerleme(), ilk.id, dogruIdx);

    ilerlemeyiKaydet(ilerleme, depolama);
    const okunan = ilerlemeyiOku(depolama);
    expect(okunan).toEqual(ilerleme);
    expect(puan(okunan)).toBe(1);
  });

  it('bozuk JSON veya hatalı depolamada boş ilerleme döner', () => {
    const bozukJson = sahteDepolama({ banka_guvenlik_egitimi: '{bozuk' });
    expect(ilerlemeyiOku(bozukJson)).toEqual(bosIlerleme());

    const yanlisTip = sahteDepolama({ banka_guvenlik_egitimi: JSON.stringify({ yanitlar: [1, 2] }) });
    expect(ilerlemeyiOku(yanlisTip)).toEqual(bosIlerleme());

    const sinirDisi = sahteDepolama({
      banka_guvenlik_egitimi: JSON.stringify({ yanitlar: { 'guvenli-hesap': 99, 'yok-id': 1 } }),
    });
    expect(ilerlemeyiOku(sinirDisi)).toEqual(bosIlerleme());

    const hataliDepolama = {
      getItem: () => {
        throw new Error('Depolama kapalı');
      },
      setItem: () => {
        throw new Error('Depolama kapalı');
      },
    };
    expect(ilerlemeyiOku(hataliDepolama)).toEqual(bosIlerleme());
    expect(() => ilerlemeyiKaydet(bosIlerleme(), hataliDepolama)).not.toThrow();
  });
});
