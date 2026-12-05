// Kredi notu ve ihtiyaç kredisi yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import {
  BASVURU_KARARLARI,
  TAKSIT_DURUMLARI,
  basvuruKararEtiketi,
  krediDurumEtiketi,
  notAraligiMetni,
  notRengi,
  notYukseltmeIpuclari,
  onbindeYuzdeBicimle,
  planOzeti,
  tutarlariGizle,
  taksitDurumEtiketi,
} from './kredi.js';
import { MASKE } from './gizli.js';

// Not etiketlerine göre renk sınıflarının dönüşü sınanır.
describe('notRengi', () => {
  it('bilinen etiketler için uyumlu renk kümesi döner', () => {
    expect(notRengi('Çok iyi').rozet).toContain('emerald');
    expect(notRengi('İyi').rozet).toContain('teal');
    expect(notRengi('Az riskli').rozet).toContain('amber');
    expect(notRengi('Orta riskli').rozet).toContain('orange');
    expect(notRengi('En riskli').rozet).toContain('rose');
  });

  it('bilinmeyen etikette varsayılan gri renk döner', () => {
    expect(notRengi('Bilinmiyor').rozet).toContain('slate');
  });
});

// Onbinde oran biçimlemesinin Türkçe yüzde kurallarına uygunluğu sınanır.
describe('onbindeYuzdeBicimle', () => {
  it('onbinde değerleri yüzde metnine çevirir', () => {
    expect(onbindeYuzdeBicimle(329)).toBe('%3,29');
    expect(onbindeYuzdeBicimle(405)).toBe('%4,05');
    expect(onbindeYuzdeBicimle(3000)).toBe('%30');
    expect(onbindeYuzdeBicimle(0)).toBe('%0');
  });

  it('boş veya geçersiz değerde tire döner', () => {
    expect(onbindeYuzdeBicimle(null)).toBe('—');
    expect(onbindeYuzdeBicimle(undefined)).toBe('—');
  });
});

// En düşük doluluk oranına sahip bileşenlerden ipucu seçimi sınanır.
describe('notYukseltmeIpuclari', () => {
  it('doluluk oranı en düşük bileşenleri öne alır', () => {
    const bilesenler = [
      { kod: 'GELIR', ad: 'Düzenli gelir', puan: 250, en_cok: 250 },
      { kod: 'ODEME', ad: 'Ödeme geçmişi', puan: 240, en_cok: 300 },
      { kod: 'LIMIT', ad: 'Kart limiti', puan: 60, en_cok: 200 },
      { kod: 'SURE', ad: 'İlişki süresi', puan: 15, en_cok: 150 },
      { kod: 'BORC', ad: 'Mevcut borç', puan: 90, en_cok: 100 },
    ];
    const ipuclari = notYukseltmeIpuclari(bilesenler, 2);
    expect(ipuclari).toHaveLength(2);
    expect(ipuclari[0].kod).toBe('SURE');
    expect(ipuclari[1].kod).toBe('LIMIT');
  });

  it('tüm bileşenler tam puansa boş dizi döner', () => {
    const tam = [
      { kod: 'GELIR', ad: 'Düzenli gelir', puan: 250, en_cok: 250 },
      { kod: 'ODEME', ad: 'Ödeme geçmişi', puan: 300, en_cok: 300 },
    ];
    expect(notYukseltmeIpuclari(tam)).toEqual([]);
  });
});

// Başvuru kararı, taksit durumu ve kredi durumu etiketleri sınanır.
describe('karar ve durum etiketleri', () => {
  it('ön değerlendirme ve başvuru kararlarını ayırır', () => {
    expect(basvuruKararEtiketi('ONAY', true)).toBe('Onaylanabilir');
    expect(basvuruKararEtiketi('ONAY', false)).toBe('Onaylandı');
    expect(basvuruKararEtiketi('KARSI_TEKLIF', true)).toBe('Karşı teklif');
    expect(basvuruKararEtiketi('RET', true)).toBe('Uygun değil');
    expect(Object.keys(BASVURU_KARARLARI)).toHaveLength(3);
  });

  it('taksit ve kredi durumlarını çevirir', () => {
    expect(taksitDurumEtiketi('BEKLIYOR')).toBe('Bekliyor');
    expect(taksitDurumEtiketi('GECIKMEDE')).toBe('Gecikmede');
    expect(taksitDurumEtiketi('ODENDI')).toBe('Ödendi');
    expect(taksitDurumEtiketi('ERKEN_KAPANDI')).toBe('Erken kapandı');
    expect(taksitDurumEtiketi('DIGER')).toBe('DIGER');
    expect(Object.keys(TAKSIT_DURUMLARI)).toHaveLength(4);
    expect(krediDurumEtiketi('AKTIF')).toBe('Aktif');
    expect(krediDurumEtiketi('KAPANDI')).toBe('Kapandı');
  });
});

// Ödeme planı özet toplamları ve not aralığı metinleri sınanır.
describe('planOzeti ve notAraligiMetni', () => {
  it('ödeme planının toplamlarını ve durum sayılarını hesaplar', () => {
    const ozet = planOzeti([
      { anapara_kurus: 100000, faiz_kurus: 10000, vergi_kurus: 3000, taksit_kurus: 113000, gecikme_faizi_kurus: 0, durum: 'ODENDI' },
      { anapara_kurus: 105000, faiz_kurus: 6000, vergi_kurus: 1800, taksit_kurus: 112800, gecikme_faizi_kurus: 500, durum: 'GECIKMEDE' },
      { anapara_kurus: 110000, faiz_kurus: 2000, vergi_kurus: 600, taksit_kurus: 112600, gecikme_faizi_kurus: 0, durum: 'BEKLIYOR' },
    ]);
    expect(ozet).toEqual({
      toplamAnaparaKurus: 315000,
      toplamFaizKurus: 18000,
      toplamVergiKurus: 5400,
      toplamTaksitKurus: 338400,
      toplamGecikmeKurus: 500,
      odenenSayisi: 1,
      gecikmedeSayisi: 1,
      toplamSayisi: 3,
    });
    expect(planOzeti([]).toplamSayisi).toBe(0);
  });

  it('not aralıkları için alt ve üst sınır metnini oluşturur', () => {
    const araliklar = [{ en_az: 1700 }, { en_az: 1500 }, { en_az: 1100 }, { en_az: 700 }, { en_az: 1 }];
    expect(notAraligiMetni(araliklar, 0)).toBe('1700 – 1900');
    expect(notAraligiMetni(araliklar, 1)).toBe('1500 – 1699');
    expect(notAraligiMetni(araliklar, 4)).toBe('1 – 699');
  });
});

// Gizlilikte sunucu metnindeki tutarlar maskelenir, diğer metin korunur.
describe('tutarlariGizle', () => {
  it('gizlilik açıkken tutarları maskeler', () => {
    expect(tutarlariGizle(true, 'En fazla 35.000,00 TL kredi verilebilir.')).toBe(`En fazla ${MASKE} kredi verilebilir.`);
    expect(tutarlariGizle(true, 'Bakiye 950,50 TL ve -1.250,00 TL')).toBe(`Bakiye ${MASKE} ve ${MASKE}`);
  });
  it('gizlilik kapalıyken metne dokunmaz', () => {
    expect(tutarlariGizle(false, 'En fazla 35.000,00 TL')).toBe('En fazla 35.000,00 TL');
    expect(tutarlariGizle(true, null)).toBe(null);
  });
});
