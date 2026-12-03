// Kurgusal dolandırıcılık senaryoları, güvenlik kuralları ve ilerleme depolama yardımcıları.

const ANAHTAR = 'banka_guvenlik_egitimi';

// Müşterilerin sosyal mühendislik yöntemlerini tanıması için kurgusal senaryolar.
export const DOLANDIRICILIK_SENARYOLARI = [
  {
    id: 'guvenli-hesap',
    baslik: 'Sözde "güvenli hesap" araması',
    kanal: 'Telefon',
    metin:
      'Merhaba, bankanızın güvenlik biriminden arıyoruz. Hesabınızda şüpheli bir giriş tespit ettik. Paranızı korumak için hemen vereceğimiz "güvenli hesaba" havale yapmanız gerekiyor, aksi hâlde hesabınız boşaltılabilir.',
    secenekler: [
      {
        metin: 'Parayı hemen söylenen güvenli hesaba aktarırım.',
        dogru: false,
        aciklama:
          'Bankalarda "güvenli hesap" diye bir uygulama yoktur. Bu yöntem, kişiyi paniğe sokarak parayı dolandırıcının hesabına göndertmek için kullanılır.',
      },
      {
        metin: 'Görüşmeyi kapatır, hiçbir yere para göndermem; gerekirse bankanın resmi kanallarından kendim ulaşırım.',
        dogru: true,
        aciklama:
          'Doğru davranış. Banka çalışanları sizi arayıp başka bir hesaba para göndermenizi asla istemez. Paniğe kapılmadan görüşmeyi sonlandırmak gerekir.',
      },
      {
        metin: 'Önce küçük bir tutar gönderip hesabın gerçekten güvenli olup olmadığını denerim.',
        dogru: false,
        aciklama:
          'Küçük tutar göndermek bile hem para kaybına yol açar hem de dolandırıcıya aktif bir hedef olduğunuzu gösterir.',
      },
    ],
    ipucu: 'Banka veya kamu görevlisi olduğunu söyleyen kimse sizden başka bir hesaba para aktarmanızı istemez.',
  },
  {
    id: 'sahte-kargo',
    baslik: 'Sahte kargo takip mesajı',
    kanal: 'SMS',
    metin:
      'Paketiniz adres eksikliği nedeniyle dağıtılamadı. Teslimatı yenilemek için 24 saat içinde ornek-kargo-takip.test/adres sayfasından adresinizi güncelleyin ve 18 TL işlem ücretini kartınızla ödeyin.',
    secenekler: [
      {
        metin: 'Bağlantıya tıklar, kart bilgilerimi girerek küçük ücreti öderim.',
        dogru: false,
        aciklama:
          'Sahte kargo siteleri küçük bir ücret bahanesiyle kart bilgilerinizi ve 3D doğrulama kodunuzu ele geçirmeyi amaçlar.',
      },
      {
        metin: 'Mesajdaki bağlantıya tıklamam; gerçekten beklediğim bir kargo varsa yalnızca satıcının kendi uygulamasından kontrol ederim.',
        dogru: true,
        aciklama:
          'Doğru davranış. Tanımadığınız veya şüpheli alan adlarına tıklamamak, kart bilgilerini bu sayfalara girmemek en güvenli yoldur.',
      },
      {
        metin: 'Mesaja yanıt vererek ev adresimi SMS ile gönderirim.',
        dogru: false,
        aciklama:
          'Bilinmeyen numaralara kişisel bilgilerinizi paylaşmak kimlik hırsızlığı riskini artırır.',
      },
    ],
    ipucu: 'SMS içindeki bağlantılara tıklamadan önce alan adını kontrol edin ve ödeme ekranlarına doğrudan bu bağlantılardan girmeyin.',
  },
  {
    id: 'sms-kodu',
    baslik: 'Kart bloke ve SMS doğrulama kodu',
    kanal: 'Telefon',
    metin:
      'İyi günler, kartınız yurt dışı bir alışveriş yüzünden geçici olarak bloke edildi. İşlemi iptal edip kartınızı açabilmem için az önce telefonunuza gelen 6 haneli doğrulama kodunu bana okur musunuz?',
    secenekler: [
      {
        metin: 'Kodu hemen okurum ki şüpheli işlem iptal edilsin.',
        dogru: false,
        aciklama:
          'Tek kullanımlık SMS kodları işlemi iptal etmek için değil, tam tersine bir işlemi veya girişi onaylamak için gönderilir.',
      },
      {
        metin: 'Kodun sadece ilk üç hanesini söylerim.',
        dogru: false,
        aciklama:
          'Doğrulama kodunun hiçbir bölümü paylaşılmamalıdır; dolandırıcı konuşmayı uzatarak kalanını da almaya çalışır.',
      },
      {
        metin: 'Kodu kesinlikle paylaşmam, telefonu kapatır ve kart hareketlerimi uygulamadan kendim kontrol ederim.',
        dogru: true,
        aciklama:
          'Doğru davranış. Banka çalışanları sizden tek kullanımlık SMS kodu, mobil şifre veya kart PIN bilgisi asla istemez.',
      },
    ],
    ipucu: 'SMS ile gelen tek kullanımlık doğrulama kodları yalnızca sizin başlattığınız işlemler içindir; kimseyle paylaşılmaz.',
  },
  {
    id: 'garantili-kazanc',
    baslik: 'Aylık %30 garantili yatırım vaadi',
    kanal: 'E-posta',
    metin:
      'Seçkin yatırımcılara özel kapalı fon açıldı! Aylık %30 garantili sabit kazanç ve sıfır risk. Kontenjan bugün doluyor; ilk katılım için ornek-yatirim-firsati.test üzerinden kayıt olup başlangıç tutarını hemen aktarın.',
    secenekler: [
      {
        metin: 'Gerçekçi olmayan "garantili yüksek kazanç" vaadini dolandırıcılık işareti sayar, e-postayı silerim.',
        dogru: true,
        aciklama:
          'Doğru davranış. Piyasada sıfır riskle aylık %30 garantili getiri mümkün değildir; acele ettiren bu tür teklifler saadet zinciri veya oltalama tuzağıdır.',
      },
      {
        metin: 'Fırsatı kaçırmamak için hemen yüksek tutarla katılırım.',
        dogru: false,
        aciklama:
          '"Kontenjan bugün doluyor" gibi yapay aciliyet ifadeleri düşünmenizi engellemek için kullanılır.',
      },
      {
        metin: 'E-postadaki bağlantıya girip kimlik ve banka bilgilerimi kaydederim.',
        dogru: false,
        aciklama:
          'Doğrulanmamış sayfalara kimlik veya hesap bilgisi girmek maddi kayba ve veri sızıntısına yol açar.',
      },
    ],
    ipucu: 'Sıfır risk ve olağanüstü yüksek garantili kazanç vaatleri en yaygın yatırım dolandırıcılığı belirtisidir.',
  },
  {
    id: 'tanidik-acil-para',
    baslik: 'Tanıdık ağzından acil para isteği',
    kanal: 'Mesaj',
    metin:
      'Selam, çok acil bir durum oldu, mobil bankam açılmıyor. Arkadaşımın hesabına hemen 4.500 TL gönderebilir misin? Akşam hesabına geri atacağım, lütfen kimseye söyleme acelem var.',
    secenekler: [
      {
        metin: 'Tanıdığım kişi olduğu için sormadan hemen parayı gönderirim.',
        dogru: false,
        aciklama:
          'Sosyal medya ve mesajlaşma hesapları ele geçirilerek kişinin listesindeki herkese aynı acil para mesajı gönderilebilir.',
      },
      {
        metin: 'Mesaja güvenmem; tanıdığımı bildiğim telefon numarasından sesli arayarak gerçekten onun isteyip istemediğini doğrularım.',
        dogru: true,
        aciklama:
          'Doğru davranış. Özellikle farklı bir kişinin hesabına acil para istendiğinde, mutlaka başka bir kanaldan sesli doğrulama yapılmalıdır.',
      },
      {
        metin: 'Mesajda verilen hesaba yarısını şimdi, yarısını sonra gönderirim.',
        dogru: false,
        aciklama:
          'Doğrulama yapmadan gönderilen her tutar dolandırıcının eline geçer ve geri alınması çok zordur.',
      },
    ],
    ipucu: 'Bir tanıdıktan gelen acil para isteğini, hele başka birinin hesabına gönderim isteniyorsa, mutlaka sesli arayarak doğrulayın.',
  },
  {
    id: 'sahte-cekilis',
    baslik: 'Sahte çekiliş ve kargo ücreti',
    kanal: 'SMS',
    metin:
      'Tebrikler! Yapılan çekilişte yeni nesil akıllı telefon kazandınız. Ödülünüzün adresinize gönderilmesi için 450 TL kargo ve sigorta bedelini 2 saat içinde vereceğimiz hesaba yatırın.',
    secenekler: [
      {
        metin: '450 TL ödülün yanında küçük kalır, hemen havale yaparım.',
        dogru: false,
        aciklama:
          'Sahte çekiliş dolandırıcıları önce kargo, ardından "vergi" veya "dosya masrafı" diyerek art arda para ister; ortada gerçek bir ödül yoktur.',
      },
      {
        metin: 'Katılmadığım bir çekilişten ödül kazanmayacağımı bilirim; hiçbir ücret ödemez ve mesajı engellerim.',
        dogru: true,
        aciklama:
          'Doğru davranış. Gerçek çekilişler ödülü teslim etmek için önceden başka bir hesaba kargo ya da sigorta ücreti istemez.',
      },
      {
        metin: 'Ödülü almak için kimlik fotoğrafımı mesajla gönderirim.',
        dogru: false,
        aciklama:
          'Kimlik fotoğrafınızı paylaşmak adınıza sahte işlemler yapılmasına zemin hazırlayabilir.',
      },
    ],
    ipucu: 'Katılmadığınız çekilişlerden ödül kazanmazsınız; ödül bahanesiyle ön ödeme isteyen mesajlara itibar etmeyin.',
  },
];

// Güvenlik kartının altında gösterilen kısa hatırlatma kuralları.
export const GUVENLIK_KURALLARI = [
  'Banka hiçbir zaman şifre, kart PIN bilgisi veya tek kullanımlık SMS doğrulama kodu istemez.',
  '"Güvenli hesap" diye bir kavram yoktur; telefonla yönlendirilerek asla para aktarmayın.',
  'SMS ve e-postalardaki bağlantılara tıklamadan önce alan adını dikkatle kontrol edin.',
  'Tanıdıklardan gelen acil para isteklerini mutlaka farklı bir kanaldan sesli arayarak doğrulayın.',
  'Sıfır risk ve olağanüstü yüksek garantili kazanç vaatlerine inanmayın.',
  'Çekiliş veya ödül bahanesiyle önceden kargo, sigorta ya da işlem ücreti isteyen mesajları dikkate almayın.',
];

const SENARYO_HARITASI = new Map(DOLANDIRICILIK_SENARYOLARI.map((s) => [s.id, s]));

// Boş eğitim ilerlemesi nesnesi döner.
export const bosIlerleme = () => ({ yanitlar: {} });

// Kullanıcının verdiği yanıtı yeni bir ilerleme nesnesi olarak işler.
export const senaryoyuYanitla = (ilerleme, senaryoId, secenekIndex) => {
  const mevcutYanitlar = ilerleme?.yanitlar && typeof ilerleme.yanitlar === 'object' ? ilerleme.yanitlar : {};
  const senaryo = SENARYO_HARITASI.get(senaryoId);
  if (!senaryo || !Number.isInteger(secenekIndex) || secenekIndex < 0 || secenekIndex >= senaryo.secenekler.length) {
    return { yanitlar: { ...mevcutYanitlar } };
  }
  return {
    yanitlar: {
      ...mevcutYanitlar,
      [senaryoId]: secenekIndex,
    },
  };
};

// Doğru yanıtlanan senaryo sayısını hesaplar.
export const puan = (ilerleme) => {
  const yanitlar = ilerleme?.yanitlar;
  if (!yanitlar || typeof yanitlar !== 'object') return 0;
  let toplam = 0;
  for (const senaryo of DOLANDIRICILIK_SENARYOLARI) {
    const secim = yanitlar[senaryo.id];
    if (Number.isInteger(secim) && senaryo.secenekler[secim]?.dogru) {
      toplam += 1;
    }
  }
  return toplam;
};

// Tarayıcı depolamasından ilerlemeyi okur; bozuk veya eksik veride boş ilerleme döner.
export const ilerlemeyiOku = (depolama) => {
  try {
    const kaynak = depolama ?? globalThis.localStorage;
    if (!kaynak) return bosIlerleme();
    const ham = kaynak.getItem(ANAHTAR);
    if (!ham) return bosIlerleme();
    const veri = JSON.parse(ham);
    if (!veri || typeof veri !== 'object' || !veri.yanitlar || typeof veri.yanitlar !== 'object' || Array.isArray(veri.yanitlar)) {
      return bosIlerleme();
    }
    const temizYanitlar = {};
    for (const [id, secim] of Object.entries(veri.yanitlar)) {
      const senaryo = SENARYO_HARITASI.get(id);
      if (senaryo && Number.isInteger(secim) && secim >= 0 && secim < senaryo.secenekler.length) {
        temizYanitlar[id] = secim;
      }
    }
    return { yanitlar: temizYanitlar };
  } catch {
    return bosIlerleme();
  }
};

// Eğitim ilerlemesini tarayıcı depolamasına kaydeder; depolama kapalıysa sessizce geçer.
export const ilerlemeyiKaydet = (ilerleme, depolama) => {
  try {
    const hedef = depolama ?? globalThis.localStorage;
    if (!hedef) return;
    hedef.setItem(ANAHTAR, JSON.stringify({ yanitlar: ilerleme?.yanitlar ?? {} }));
  } catch {
    // depolama kullanılamıyorsa ilerleme yalnızca bu oturumda tutulur
  }
};
