// Uygulama tanıtım turunun adımları, oturum durumu yardımcıları ve otomatik kurulum akışı.
import { anahtariYaz, apiAl, apiGonder } from './api.js';

export const TANITIM_ANAHTARI = 'banka_tanitim_adimi';

export const TANITIM_ADIMLARI = [
  {
    yol: '/',
    hedef: 'net-varlik',
    baslik: 'Tüm mali durumunuz tek bakışta',
    metin:
      'Vadesiz hesaplarınız, döviz bakiyeleriniz, yatırımlarınız ve borçlarınız tek bir net varlık kartında toplanır. Paranızı parça parça aramak zorunda kalmazsınız.',
  },
  {
    yol: '/serbest',
    hedef: 'serbest-ozet',
    baslik: 'Düzensiz gelir, düzenli maaşa döner',
    metin:
      'Tahsilatlarınız önce Gelir Havuzu’nda birikir; vergi payı otomatik ayrılır ve her ay belirlediğiniz gün kendinize düzenli maaş ödersiniz.',
  },
  {
    yol: '/serbest',
    hedef: 'serbest-bagimlilik',
    baslik: 'Tek müşteriye bağımlılık uyarısı',
    metin:
      'Gelirinizin %80’i tek bir müşteriden geldiği için risk yükseldi ve güvenlik tamponu hedefi otomatik olarak 10 haftaya çıkarıldı.',
  },
  // 4. tanıtım adımına dövizli fatura ve kur takibi açıklaması eklendi.
  {
    yol: '/serbest',
    hedef: 'serbest-fatura',
    baslik: 'Faturaya avans, dövizde kur takibi',
    metin:
      'Kesilen faturanın bir kısmı ödeme gelmeden Gelir Havuzu’na geçer. Dolar ve avro faturalarda kur farkı anlık izlenir.',
  },
  {
    yol: '/serbest',
    hedef: 'serbest-yatirim',
    baslik: 'Tampon fazlası otomatik yatırımda',
    metin:
      'Güvenlik tamponunuz dolduğunda biriken fazlanın seçtiğiniz oranı ayda bir kendiliğinden yatırım hesabına aktarılır.',
  },
  {
    yol: '/serbest',
    hedef: 'serbest-izin',
    baslik: 'Tatildeyken de aksamayan maaş',
    metin:
      'Her ay maaşınızla birlikte küçük bir pay izin fonunda birikir. İzne çıktığınız sabah biriken tutar havuza döner ve geliriniz kesilmez.',
  },
  {
    yol: '/krediler',
    hedef: 'kredi-notu',
    baslik: 'Nakit akışına dayalı kredi notu',
    metin:
      'Kredi notunuz yalnızca kart borçlarına değil, düzenli nakit akışınıza ve ödeme alışkanlığınıza göre anlık hesaplanır.',
  },
  {
    yol: '/hesaplar',
    hedef: 'kmh',
    baslik: 'Korumalı ek hesap (KMH)',
    metin:
      'Sıkıştığınızda devreye giren ek hesabınız eksiden yatırım yapılmasını engeller; Gelir Havuzu’nda paranız varken sizi önceden uyarır.',
  },
  {
    yol: '/guvenlik',
    hedef: 'gece-kilidi',
    baslik: 'Gece kilidiyle ek koruma',
    metin:
      'Belirlediğiniz gece saatlerinde eşik tutarının üstündeki havaleler ve internet alışverişleri otomatik reddedilir.',
  },
  {
    yol: '/panel',
    hedef: 'aml',
    baslik: 'Banka gözünden risk ve para akışı',
    metin:
      'Son olarak perde arkasına geçelim: bankanın kara para örüntülerini nasıl yakaladığını ve hesaplar arası para akış ağını buradan izleyebilirsiniz.',
  },
];

const degisiklikYayinla = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('tanitim-degisti'));
  }
};

export const tanitimAdimi = () => {
  try {
    const d = sessionStorage.getItem(TANITIM_ANAHTARI);
    return d === null ? null : Number(d);
  } catch {
    return null;
  }
};

export const tanitimAdiminiYaz = (n) => {
  try {
    sessionStorage.setItem(TANITIM_ANAHTARI, String(n));
  } catch {
    // depolama kapalıysa sessizce geç
  }
  degisiklikYayinla();
};

export const tanitimiBitir = () => {
  try {
    sessionStorage.removeItem(TANITIM_ANAHTARI);
  } catch {
    // depolama kapalıysa sessizce geç
  }
  degisiklikYayinla();
};

export async function tanitimiKur(ilerleme = () => {}) {
  ilerleme('Hazır geçmişli müşteri açılıyor…');
  const { anahtar } = await apiGonder('/api/ziyaretci', { hazir_gecmis: true });
  anahtariYaz(anahtar);

  ilerleme('Serbest çalışan programı ayarlanıyor…');
  await apiGonder('/api/ben/serbest/ayar', {
    tur: 'SERBEST_MESLEK',
    vergi_orani_onbinde: 2000,
    maas_kurus: 3000000,
    maas_gunu: 28,
    beklenen_gelir_kurus: 0,
  });

  ilerleme('Örnek tahsilatlar işleniyor…');
  await apiGonder('/api/ben/serbest/tahsilat', { kaynak_adi: 'Mavi Ajans', tutar_kurus: 24000000 });
  await apiGonder('/api/ben/serbest/tahsilat', { kaynak_adi: 'Mavi Ajans', tutar_kurus: 8000000 });
  await apiGonder('/api/ben/serbest/tahsilat', { kaynak_adi: 'Kuzey Yazılım', tutar_kurus: 8000000 });

  ilerleme('Örnek fatura ve avans oluşturuluyor…');
  try {
    const { fatura_id } = await apiGonder('/api/ben/serbest/faturalar', {
      karsi_taraf: 'Mavi Ajans',
      tutar_kurus: 5000000,
      vade_gun: 30,
    });
    if (fatura_id) {
      await apiGonder(`/api/ben/serbest/faturalar/${fatura_id}/avans`);
    }
  } catch {
    // Fatura veya avans adımı başarısız olsa da tanıtım kurulumu sürer.
  }

  // Tanıtım için örnek USD fatura oluşturur.
  try {
    await apiGonder('/api/ben/serbest/faturalar', {
      karsi_taraf: 'Kuzey Yazılım',
      birim: 'USD',
      doviz_tutar_sent: 150000,
      vade_gun: 45,
    });
  } catch {
    // Dövizli fatura adımı başarısız olsa da tanıtım kurulumu sürer.
  }

  ilerleme('Otomatik yatırım kuralı açılıyor…');
  await apiGonder('/api/ben/serbest/yatirim-ayar', { aktif: true, oran_onbinde: 5000 });

  ilerleme('İzin fonu açılıyor…');
  await apiGonder('/api/ben/serbest/izin-ayar', { aktif: true, hedef_hafta: 2 });

  ilerleme('Gece kilidi etkinleştiriliyor…');
  await apiGonder('/api/ben/gece-kilidi', {
    aktif: true,
    baslangic_saat: 0,
    bitis_saat: 7,
    esik_kurus: 100000,
  });

  ilerleme('Ek hesap uygunluğu denetleniyor…');
  try {
    const k = await apiAl('/api/ben/kmh');
    if (k?.uygun && !k.acik) {
      await apiGonder('/api/ben/kmh', { limit_kurus: k.en_yuksek_limit_kurus });
    }
  } catch {
    // Ek hesap adımı başarısız olsa da tanıtım kurulumu sürer.
  }

  ilerleme('Tanıtım başlatılıyor…');
  tanitimAdiminiYaz(0);
}
