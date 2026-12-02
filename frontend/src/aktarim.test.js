// Aktarım adımlarının testleri. Sahte banka ve platform gerçek kuralları uygular (aynı kimlik bir kez işlenir);
// her senaryonun sonunda toplam paranın değişmediği denetlenir.
import { beforeEach, describe, expect, it } from 'vitest';
import { aktarimHizmeti } from './aktarim.js';
import { BaglantiHatasi } from './disHesap.js';

const TOPLAM = 1000;
let banka, platform, kopma, hizmet, olaylar, karar, cekimOnayi;

const sahteBanka = () => {
  const kayitlar = new Map();
  return {
    bakiye: 600,
    kayitlar,
    gonder: async (k, t) => {
      olaylar.push('banka.gonder');
      if (karar === 'RET') return { karar: 'RET', kural_sonuclari: [] };
      kayitlar.set(k, { kimlik: k, yon: 'GONDER', tutar_kurus: t, durum: 'BEKLIYOR' });
      banka.bakiye -= t;
      return { karar: 'ONAY', kural_sonuclari: [] };
    },
    cek: async (k, t) => {
      olaylar.push('banka.cek');
      if (karar === 'RET') return { karar: 'RET', kural_sonuclari: [] };
      kayitlar.set(k, { kimlik: k, yon: 'CEK', tutar_kurus: t, durum: 'BEKLIYOR' });
      return { karar: 'ONAY', kural_sonuclari: [] };
    },
    tamamla: async (k) => {
      if (kopma === 'tamamla') throw new Error('ağ');
      const a = kayitlar.get(k);
      if (a.durum === 'TAMAM') return;
      if (a.durum !== 'BEKLIYOR') throw new Error('kapatılmış');
      if (a.yon === 'CEK') banka.bakiye += a.tutar_kurus;
      a.durum = 'TAMAM';
    },
    vazgec: async (k) => {
      const a = kayitlar.get(k);
      if (a.durum === 'TAMAM') throw new Error('tamamlanmış');
      if (a.durum === 'BEKLIYOR' && a.yon === 'GONDER') banka.bakiye += a.tutar_kurus;
      a.durum = a.yon === 'GONDER' ? 'IADE' : 'IPTAL';
    },
  };
};

const sahtePlatform = () => {
  const islenen = new Set();
  const kapatilan = new Set();
  return {
    nakit: 400,
    islenen,
    ac: async () => {
      olaylar.push('ac');
      if (kopma === 'ac') throw new BaglantiHatasi('açılamadı');
    },
    istek: async (tur, { aktarimKimligi: k, tutarKurus: t, kapat } = {}) => {
      if (kopma === 'iletilemedi') throw new BaglantiHatasi('kapatıldı');
      if (kapat && !islenen.has(k)) kapatilan.add(k);
      if (tur !== 'AKTARIM_SOR' && kapatilan.has(k)) return { basarili: false, veri: { durum: 'ISLENMEDI' }, hata: 'Aktarım iptal edilmiş.' };
      if (tur === 'PARA_GONDER' && !islenen.has(k)) {
        islenen.add(k);
        platform.nakit += t;
      }
      if (tur === 'PARA_CEK' && !islenen.has(k)) {
        if (!cekimOnayi) return { basarili: false, veri: { durum: 'ISLENMEDI' }, hata: 'Çekim onaylanmadı.' };
        islenen.add(k);
        platform.nakit -= t;
      }
      if (kopma === 'yanit') throw new BaglantiHatasi('yanıt gelmedi');
      if (tur === 'BAKIYE_SOR') return { basarili: true, veri: { nakitKurus: platform.nakit, cekilebilirKurus: 0 } };
      return { basarili: true, veri: { durum: islenen.has(k) ? 'ISLENDI' : 'ISLENMEDI' } };
    },
  };
};

const bekleyen = () => [...banka.kayitlar.values()].find((a) => a.durum === 'BEKLIYOR');
const paraKorundu = () => expect(banka.bakiye + platform.nakit).toBe(TOPLAM);

beforeEach(() => {
  olaylar = [];
  kopma = null;
  karar = 'ONAY';
  cekimOnayi = true;
  banka = sahteBanka();
  platform = sahtePlatform();
  let sayac = 0;
  hizmet = aktarimHizmeti({ api: banka, baglanti: platform, kimlikUret: () => `a${++sayac}` });
});

describe('gönderim', () => {
  it('iki tarafta da işlenir', async () => {
    expect((await hizmet.gonder(100)).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([500, 500]);
  });

  it('yatırım hesabı açık değilse bankada hiçbir şey olmaz', async () => {
    kopma = 'ac';
    await expect(hizmet.gonder(100)).rejects.toThrow('açılamadı');
    expect(olaylar).toEqual(['ac']);
    paraKorundu();
  });

  it('banka reddederse platforma iletilmez', async () => {
    karar = 'RET';
    expect((await hizmet.gonder(100)).tur).toBe('RET');
    expect(platform.islenen.size).toBe(0);
  });

  it('platforma ulaşmadan koparsa bekler, sürdürülünce tamamlanır', async () => {
    kopma = 'iletilemedi';
    expect((await hizmet.gonder(100)).tur).toBe('BEKLIYOR');
    kopma = null;
    expect((await hizmet.surdur(bekleyen())).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([500, 500]);
  });

  it('platform işledikten sonra koparsa sürdürmek parayı ikinci kez eklemez', async () => {
    kopma = 'yanit';
    expect((await hizmet.gonder(100)).tur).toBe('BEKLIYOR');
    kopma = null;
    expect((await hizmet.surdur(bekleyen())).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([500, 500]);
  });

  it('platform işledi ama bankaya bildirilemediyse bekler ve sonra tamamlanır', async () => {
    kopma = 'tamamla';
    expect((await hizmet.gonder(100)).tur).toBe('BEKLIYOR');
    kopma = null;
    expect((await hizmet.surdur(bekleyen())).tur).toBe('TAMAM');
    paraKorundu();
  });

  it('geri al: işlenmemişse iade edilir', async () => {
    kopma = 'iletilemedi';
    await hizmet.gonder(100);
    kopma = null;
    expect((await hizmet.geriAl(bekleyen())).tur).toBe('VAZGECILDI');
    expect([banka.bakiye, platform.nakit]).toEqual([600, 400]);
  });

  // Geri alınan gönderimin geciken mesajı sonradan ulaşırsa işlenmez.
  it('geri al: geciken gönderim sonradan ulaşsa da para iki yerde birden olmaz', async () => {
    kopma = 'iletilemedi';
    await hizmet.gonder(100);
    kopma = null;
    const { kimlik } = bekleyen();
    await hizmet.geriAl(bekleyen());
    await platform.istek('PARA_GONDER', { aktarimKimligi: kimlik, tutarKurus: 100 });
    expect([banka.bakiye, platform.nakit]).toEqual([600, 400]);
  });

  it('geri al: platform işlediyse iade edilmez, tamamlanır', async () => {
    kopma = 'yanit';
    await hizmet.gonder(100);
    kopma = null;
    expect((await hizmet.geriAl(bekleyen())).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([500, 500]);
  });

  it('platforma ulaşılamazken sürdürmek ve geri almak parayı oynatmaz', async () => {
    kopma = 'iletilemedi';
    await hizmet.gonder(100);
    await expect(hizmet.surdur(bekleyen())).rejects.toThrow(BaglantiHatasi);
    await expect(hizmet.geriAl(bekleyen())).rejects.toThrow(BaglantiHatasi);
    expect([banka.bakiye, bekleyen().durum]).toEqual([500, 'BEKLIYOR']);
  });
});

describe('çekim', () => {
  it('onaylanınca iki tarafta da işlenir', async () => {
    expect((await hizmet.cek(100)).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([700, 300]);
  });

  it('platformda reddedilirse iptal olur', async () => {
    cekimOnayi = false;
    const sonuc = await hizmet.cek(100);
    expect([sonuc.tur, sonuc.mesaj]).toEqual(['VAZGECILDI', 'Çekim onaylanmadı.']);
    expect([banka.bakiye, platform.nakit]).toEqual([600, 400]);
  });

  it('onaydan sonra koparsa sürdürülünce bir kez yazılır', async () => {
    kopma = 'yanit';
    expect((await hizmet.cek(100)).tur).toBe('BEKLIYOR');
    expect(banka.bakiye).toBe(600);
    kopma = null;
    expect((await hizmet.surdur(bekleyen())).tur).toBe('TAMAM');
    expect([banka.bakiye, platform.nakit]).toEqual([700, 300]);
  });

  it('platforma hiç ulaşmadıysa sürdürmek iptal eder', async () => {
    kopma = 'iletilemedi';
    await hizmet.cek(100);
    kopma = null;
    expect((await hizmet.surdur(bekleyen())).tur).toBe('VAZGECILDI');
    paraKorundu();
  });

  // İptal edilen çekimin geciken onayı parayı kaybettirmez.
  it('iptal edilen çekimin geciken mesajı platformdan para düşmez', async () => {
    kopma = 'iletilemedi';
    await hizmet.cek(100);
    kopma = null;
    const { kimlik } = bekleyen();
    await hizmet.surdur(bekleyen());
    await platform.istek('PARA_CEK', { aktarimKimligi: kimlik, tutarKurus: 100 });
    expect([banka.bakiye, platform.nakit]).toEqual([600, 400]);
  });

  it('platform onay beklediğini söylerse hiçbir şey kapatılmaz', async () => {
    kopma = 'iletilemedi';
    await hizmet.cek(100);
    platform.istek = async () => ({ basarili: true, veri: { durum: 'BEKLIYOR' } });
    expect((await hizmet.surdur(bekleyen())).tur).toBe('BEKLIYOR');
    expect(bekleyen().durum).toBe('BEKLIYOR');
  });
});

it('bakiye sorulur', async () => {
  expect(await hizmet.bakiyeSor()).toEqual({ nakitKurus: 400, cekilebilirKurus: 0 });
});
