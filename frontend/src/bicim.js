// Ekranda gösterilen etiketler ve biçimler. Sunucudan gelen kodlar (KART_HARCAMA, RET...) burada Türkçe metne çevrilir.

const ZAMAN_BICIMI = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const GUN_BICIMI = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });
// Vadeli mevduat vade sonu ve kapanış tarihlerini saatsiz gün/ay/yıl biçiminde göstermek için kullanılır.
const TARIH_BICIMI = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

// Sunucu zamanları UTC Unix saniyesi olarak gönderir; ekranda İstanbul saatiyle gösterilir.
export const zamanBicimle = (saniye) => ZAMAN_BICIMI.format(new Date(saniye * 1000));
export const gunBicimle = (saniye) => GUN_BICIMI.format(new Date(saniye * 1000));
// Unix saniyesini İstanbul saatine göre gün/ay/yıl metnine çevirir.
export const tarihBicimle = (saniye) => TARIH_BICIMI.format(new Date(saniye * 1000));

export const ISLEM_TURLERI = {
  ACILIS: 'Hesap açılışı',
  MAAS: 'Maaş / gelir',
  KART_HARCAMA: 'Kartla ödeme',
  HAVALE: 'Havale',
  FATURA: 'Fatura',
  KIRA: 'Kira',
  KREDI_KARTI_ODEME: 'Kart borcu ödemesi',
  // Yatırım platformuyla aktarımlar.
  YATIRIM_GONDER: 'Yatırıma aktarım',
  YATIRIM_CEK: 'Yatırımdan çekim',
  YATIRIM_IADE: 'Aktarım iadesi',
  // Kumbara aktarım ve para üstü hareketleri için işlem türü etiketi.
  KUMBARA: 'Kumbara',
  // Vadeli mevduat açılış/bozma, faiz ödemesi ve stopaj kesintisi için işlem türü etiketleri.
  VADELI: 'Vadeli hesap',
  FAIZ: 'Faiz',
  STOPAJ: 'Stopaj',
  // Döviz ve altın alım-satım hareketleri için işlem türü etiketleri.
  DOVIZ_ALIS: 'Döviz / altın alışı',
  DOVIZ_SATIS: 'Döviz / altın satışı',
  // İhtiyaç kredisi ve kredi kartı faiz/vergi işlem türü etiketleri.
  KREDI_KULLANDIRIM: 'Kredi kullandırımı',
  KREDI_TAKSIT: 'Kredi taksiti',
  KREDI_FAIZI: 'Kredi faizi',
  KREDI_VERGISI: 'Kredi faizi vergisi',
  KART_FAIZI: 'Kart faizi',
  KART_VERGISI: 'Kart faizi vergisi',
};

// Kart türü kodlarının ekrandaki Türkçe etiketleri.
export const KART_TURLERI = {
  BANKA: 'Banka kartı',
  KREDI: 'Kredi kartı',
  SANAL: 'Sanal kart',
};

export const KATEGORILER = {
  MARKET: 'Market',
  AKARYAKIT: 'Akaryakıt',
  RESTORAN: 'Restoran',
  GIYIM: 'Giyim',
  E_TICARET: 'E-ticaret',
  ULASIM: 'Ulaşım',
  EGLENCE: 'Eğlence',
  SAGLIK: 'Sağlık',
  FATURA: 'Fatura',
};

// Harcama analizindeki gider grupları. Kart harcamaları iş yerinin kategorisine, diğerleri türüne göre gruplanır.
export const HARCAMA_GRUPLARI = { ...KATEGORILER, KIRA: 'Kira', HAVALE: 'Giden havale', DIGER: 'Diğer' };

export const KURALLAR = {
  YETERSIZ_BAKIYE: 'Yetersiz bakiye',
  KREDI_LIMITI: 'Kredi kartı limiti',
  KART_BLOKE: 'Kapalı kart',
  KART_SURESI_DOLMUS: 'Süresi dolmuş kart',
  KART_GUNLUK_LIMIT: 'Kart günlük limiti',
  KART_INTERNET_KAPALI: 'Kart internete kapalı',
  // Sanal kartla fiziksel iş yerinde ödeme denendiğinde dönen kural etiketi.
  SANAL_KART_FIZIKSEL: 'Sanal kart fiziksel iş yerinde',
  HAVALE_GUNLUK_LIMIT: 'Havale günlük limiti',
  YATIRIM_ISLEM_LIMITI: 'Aktarım işlem limiti',
  YATIRIM_GUNLUK_LIMIT: 'Aktarım günlük limiti',
  OLAGANDISI_TUTAR: 'Olağandışı tutar',
  SIK_ISLEM: 'Sık işlem',
  GECE_YUKSEK_TUTAR: 'Gece yüksek tutar',
  TEKRARLI_HAVALE: 'Tekrarlı havale',
  // ek hesaptaki paranın yatırıma gönderilmesi engellenir.
  KMH_YATIRIM: 'Ek hesaptan yatırım',
  // gece kilidi.
  GECE_KILIDI: 'Gece kilidi',
};

// Onay bekleyen şüpheli havale kararı etiketlere eklendi.
export const KARARLAR = { ONAY: 'Onaylandı', UYARI: 'Uyarı', RET: 'Reddedildi', ONAY_BEKLIYOR: 'Onay bekliyor' };

export const PROFILLER = {
  OGRENCI: 'Öğrenci',
  BEYAZ_YAKA: 'Beyaz yaka',
  MAVI_YAKA: 'Mavi yaka',
  ESNAF: 'Esnaf',
  EMEKLI: 'Emekli',
};

export const etiket = (sozluk, kod) => sozluk[kod] ?? kod;

// Bir işlemin belirli bir müşteri açısından yönü.
// GIDEN: parası çıktı, GELEN: parası geldi, IC: kendi hesapları arasında (ör. kart borcu ödemesi), DIS: müşteriyle ilgisi yok.
export const islemYonu = (islem, musteriId) => {
  const gonderen = islem.gonderen.musteri_id === musteriId;
  const alan = islem.alan.musteri_id === musteriId;
  if (gonderen && alan) return 'IC';
  if (gonderen) return 'GIDEN';
  if (alan) return 'GELEN';
  return 'DIS';
};

// Hesabın bakiyesinden kullanılabilir tutar. Kredi kartında limitten borç düşülür.
export const kullanilabilir = (hesap) => hesap.bakiye_kurus - (hesap.alt_sinir_kurus ?? 0);

// Yenilenen listenin başına yalnızca daha önce görülmemiş (kimliği daha büyük) kayıtları ekler.
// Kullanıcının "daha eski" diyerek yüklediği kayıtlar yenilemede kaybolmaz.
export const yenileriBasaEkle = (onceki, yeni, enFazla = Infinity) => {
  if (!onceki.length) return yeni.slice(0, enFazla);
  const enBuyuk = onceki[0].id;
  const eklenecek = yeni.filter((k) => k.id > enBuyuk);
  return eklenecek.length ? [...eklenecek, ...onceki].slice(0, enFazla) : onceki;
};

// Hareket listesindeki gün başlığı (İstanbul saatine göre): Bugün, Dün veya tarih.
const gunMetni = (saniye, secenekler) => new Date(saniye * 1000).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', ...secenekler });
export const gunBasligi = (saniye, simdi = Date.now() / 1000) => {
  const gun = gunMetni(saniye);
  if (gun === gunMetni(simdi)) return 'Bugün';
  if (gun === gunMetni(simdi - 86_400)) return 'Dün';
  return gunMetni(saniye, { day: 'numeric', month: 'long', year: 'numeric' });
};
