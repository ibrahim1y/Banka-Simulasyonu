// Kartlar bölümü için saf yardımcılar (görsel, maskeleme, durum, hareket gruplama ve limit doğrulama).
import { KART_TURLERI, etiket, gunBasligi } from './bicim.js';
import { kurusuBicimle } from './para.js';

// Geçerli ayı YYYY-AA biçiminde döner.
export const guncelAyMetni = (tarih = new Date()) =>
  `${tarih.getFullYear()}-${String(tarih.getMonth() + 1).padStart(2, '0')}`;

// Kart numarasının son dört hanesini çıkarır.
export const kartSonDortHane = (numara) => {
  const rakamlar = String(numara ?? '').replace(/\D/g, '');
  if (rakamlar.length >= 4) return rakamlar.slice(-4);
  return String(numara ?? '').slice(-4);
};

// Kart numarasını son dört hanesi görünecek biçimde maskeler.
export const kartNumarasiMaskele = (numara) => {
  const sonDort = kartSonDortHane(numara);
  return sonDort ? `•••• •••• •••• ${sonDort}` : '•••• •••• •••• ••••';
};

// YYYY-AA biçimli son kullanma bilgisini AA/YY metnine çevirir.
export const sonKullanmaBicimle = (sonKullanma) => {
  const parcalar = String(sonKullanma ?? '').split('-');
  if (parcalar.length !== 2 || !parcalar[0] || !parcalar[1]) return '—';
  return `${parcalar[1]}/${parcalar[0].slice(-2)}`;
};

// Kartın son kullanma ayının geçip geçmediğini kontrol eder.
export const kartSuresiDolmusMu = (kart, simdiAy = guncelAyMetni()) =>
  Boolean(kart?.son_kullanma && kart.son_kullanma < simdiAy);

// Kart durumu için kod, Türkçe etiket ve rozet renk sınıflarını döner.
export const kartDurumBilgisi = (kart, simdiAy = guncelAyMetni()) => {
  if (kartSuresiDolmusMu(kart, simdiAy)) {
    return {
      kod: 'SURESI_DOLMUS',
      etiket: 'Süresi dolmuş',
      rozetSinifi: 'bg-amber-200/90 text-amber-950',
      acikRozetSinifi: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
    };
  }
  if (kart?.durum === 'BLOKE') {
    return {
      kod: 'BLOKE',
      etiket: 'Kullanıma kapalı',
      rozetSinifi: 'bg-rose-200/90 text-rose-950',
      acikRozetSinifi: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
    };
  }
  return {
    kod: 'AKTIF',
    etiket: 'Aktif',
    rozetSinifi: 'bg-emerald-200/90 text-emerald-950',
    acikRozetSinifi: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  };
};

// Kart türüne göre özgün tema görsel özelliklerini hazırlar.
export const kartGorselBilgisi = (kart, simdiAy = guncelAyMetni()) => {
  const durum = kartDurumBilgisi(kart, simdiAy);
  const sanalMi = kart?.tur === 'SANAL';
  const arkaPlanSinifi =
    kart?.tur === 'SANAL'
      ? 'bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 dark:from-indigo-800 dark:via-indigo-900 dark:to-slate-950'
      : kart?.tur === 'KREDI'
        ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-teal-950 dark:from-slate-800 dark:via-slate-900 dark:to-teal-950'
        : 'bg-gradient-to-br from-teal-700 via-teal-800 to-emerald-950 dark:from-teal-800 dark:via-teal-900 dark:to-slate-950';

  return {
    turEtiketi: etiket(KART_TURLERI, kart?.tur),
    maskeliNumara: kartNumarasiMaskele(kart?.numara),
    sonDort: kartSonDortHane(kart?.numara),
    sonKullanmaMetni: sonKullanmaBicimle(kart?.son_kullanma),
    durum,
    sanalMi,
    arkaPlanSinifi,
    pasifGorunum: durum.kod !== 'AKTIF',
  };
};

// Kartları kredi, banka ve aktif sanal kartlar olarak ayırır (silinmiş sanal kartları gizler).
export const kartlariAyir = (kartlar, simdiAy = guncelAyMetni()) => {
  const liste = Array.isArray(kartlar) ? kartlar : [];
  // Süresi dolmuş kartlar, yerine çıkarılan yeni kartın arkasında listelenir.
  const gorunen = liste
    .filter((k) => !(k.tur === 'SANAL' && k.durum === 'BLOKE'))
    .sort((a, b) => Number(kartSuresiDolmusMu(a, simdiAy)) - Number(kartSuresiDolmusMu(b, simdiAy)));
  return {
    krediKartlari: gorunen.filter((k) => k.tur === 'KREDI'),
    bankaKartlari: gorunen.filter((k) => k.tur === 'BANKA'),
    sanalKartlar: gorunen.filter((k) => k.tur === 'SANAL'),
  };
};

// Hareket listesini İstanbul saatine göre gün başlıklarıyla gruplar.
export const hareketleriGuneGoreGrupla = (hareketler, simdi = Date.now() / 1000) => {
  if (!Array.isArray(hareketler) || hareketler.length === 0) return [];
  const gunler = [];
  for (const h of hareketler) {
    const baslik = gunBasligi(h.zaman, simdi);
    if (gunler.at(-1)?.baslik !== baslik) {
      gunler.push({ anahtar: `${baslik}-${h.id}`, baslik, liste: [] });
    }
    gunler.at(-1).liste.push(h);
  }
  return gunler;
};

// Limit işlemleri ekranındaki hızlı seçim düğmelerini mevcut ve en yüksek limite göre hesaplar.
export const limitHizliSecenekleri = (mevcutLimitKurus, enYuksekLimitKurus, enCokSinirKurus = 25_000_000) => {
  const mevcut = Number.isFinite(mevcutLimitKurus) ? mevcutLimitKurus : 0;
  const ustSinir = Math.min(enCokSinirKurus, Number.isFinite(enYuksekLimitKurus) ? enYuksekLimitKurus : enCokSinirKurus);
  const arti5 = Math.min(enCokSinirKurus, mevcut + 500_000);
  const arti10 = Math.min(enCokSinirKurus, mevcut + 1_000_000);

  return [
    {
      kod: 'arti5',
      etiket: '+5.000 TL',
      yeniLimitKurus: arti5,
      pasif: arti5 <= mevcut,
    },
    {
      kod: 'arti10',
      etiket: '+10.000 TL',
      yeniLimitKurus: arti10,
      pasif: arti10 <= mevcut,
    },
    {
      kod: 'enYuksek',
      etiket: 'En yüksek',
      yeniLimitKurus: ustSinir,
      pasif: ustSinir <= mevcut,
    },
  ];
};

// Yeni kredi kartı limiti girişini sınırlar, 100 TL katı ve güncel borca göre doğrular.
export const limitTalebiDogrula = ({ yeniLimitKurus, mevcutLimitKurus, borcKurus = 0, secenekler = null }) => {
  const enAz = secenekler?.en_az_kurus ?? 100_000;
  const enCok = secenekler?.en_cok_kurus ?? 25_000_000;
  const adim = secenekler?.adim_kurus ?? 10_000;

  if (!Number.isSafeInteger(yeniLimitKurus) || yeniLimitKurus <= 0) {
    return { gecerli: false, hata: 'Geçerli bir limit tutarı girin (ör. 25.000).', tur: null };
  }
  if (yeniLimitKurus < enAz || yeniLimitKurus > enCok) {
    return {
      gecerli: false,
      hata: `Kart limiti ${kurusuBicimle(enAz)} ile ${kurusuBicimle(enCok)} arasında olmalıdır.`,
      tur: null,
    };
  }
  if (adim > 0 && yeniLimitKurus % adim !== 0) {
    return {
      gecerli: false,
      hata: `Yeni limit ${kurusuBicimle(adim)} katı olmalıdır.`,
      tur: null,
    };
  }
  if (yeniLimitKurus === mevcutLimitKurus) {
    return { gecerli: false, hata: 'Yeni limit mevcut limitle aynı olamaz.', tur: null };
  }
  const tur = yeniLimitKurus > mevcutLimitKurus ? 'ARTIS' : 'AZALTMA';
  if (tur === 'AZALTMA' && yeniLimitKurus < borcKurus) {
    return {
      gecerli: false,
      hata: `Yeni limit güncel borcun (${kurusuBicimle(borcKurus)}) altına inemez.`,
      tur,
    };
  }
  return { gecerli: true, hata: null, tur };
};

// Limit ön değerlendirme veya kesin talep kararı için etiket ve rozet rengini döner.
export const limitKararBilgisi = (karar, tur = 'ARTIS', onDegerlendirmeMi = false) => {
  if (onDegerlendirmeMi) {
    if (karar === 'ONAY' && tur === 'AZALTMA') {
      return {
        etiket: 'Limit azaltma',
        rozetSinifi: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
      };
    }
    if (karar === 'ONAY') {
      return {
        etiket: 'Artış onaylanabilir',
        rozetSinifi: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
      };
    }
    if (karar === 'KARSI_TEKLIF') {
      return {
        etiket: 'Karşı teklif',
        rozetSinifi: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
      };
    }
    return {
      etiket: 'Uygun değil',
      rozetSinifi: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
    };
  }

  if (karar === 'ONAY') {
    return {
      etiket: 'Onaylandı',
      rozetSinifi: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
    };
  }
  if (karar === 'KARSI_TEKLIF') {
    return {
      etiket: 'Karşı teklif',
      rozetSinifi: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
    };
  }
  return {
    etiket: 'Uygun değil',
    rozetSinifi: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  };
};
