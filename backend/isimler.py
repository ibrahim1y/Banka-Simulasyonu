# Sentetik veri üretiminde kullanılan ad, soyad, şehir ve iş yeri listeleri.
# Bütün kişiler bu listelerden rastgele birleştirilerek üretilir ve kurgusaldır.
# İş yeri adları genel kelimelerden türetilir; gerçek bir marka adı kullanılmaz.

ERKEK_ADLARI = (
    "Ahmet", "Mehmet", "Mustafa", "Ali", "Hüseyin", "Hasan", "İbrahim", "İsmail", "Osman", "Yusuf",
    "Murat", "Ömer", "Ramazan", "Halil", "Süleyman", "Abdullah", "Mahmut", "Recep", "Emre", "Burak",
    "Can", "Cem", "Deniz", "Efe", "Emir", "Eren", "Furkan", "Gökhan", "Hakan", "Kaan",
    "Kerem", "Mert", "Onur", "Oğuz", "Serkan", "Sinan", "Tolga", "Uğur", "Volkan", "Yasin",
    "Barış", "Berk", "Batuhan", "Erkan", "Fatih", "Koray", "Levent", "Orhan", "Selim", "Tuncay",
)

KADIN_ADLARI = (
    "Fatma", "Ayşe", "Emine", "Hatice", "Zeynep", "Elif", "Meryem", "Şerife", "Sultan", "Zehra",
    "Hanife", "Merve", "Özlem", "Esra", "Büşra", "Derya", "Ebru", "Ece", "Gamze", "Gizem",
    "Gül", "İrem", "Kübra", "Melek", "Nur", "Pınar", "Selin", "Sevgi", "Seda", "Tuğba",
    "Yasemin", "Yeliz", "Aslı", "Buse", "Ceren", "Damla", "Defne", "Dilek", "Duygu", "Ezgi",
    "Filiz", "Hande", "Işıl", "Leyla", "Nazlı", "Nihan", "Sibel", "Sinem", "Tülay", "Zerrin",
)

SOYADLARI = (
    "Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Yıldırım", "Öztürk", "Aydın", "Özdemir",
    "Arslan", "Doğan", "Kılıç", "Aslan", "Çetin", "Kara", "Koç", "Kurt", "Özkan", "Şimşek",
    "Polat", "Özcan", "Korkmaz", "Çakır", "Erdoğan", "Yavuz", "Can", "Acar", "Şen", "Aktaş",
    "Güler", "Yalçın", "Güneş", "Bozkurt", "Bulut", "Keskin", "Ünal", "Turan", "Gül", "Özer",
    "Işık", "Kaplan", "Avcı", "Sarı", "Tekin", "Taş", "Köse", "Yüksel", "Ateş", "Aksoy",
    "Erdem", "Karataş", "Uçar", "Tunç", "Akın", "Coşkun", "Altun", "Duman", "Kalkan", "Ekinci",
)

# Şehir ve yaklaşık ağırlığı (müşterilerin bu oranlarla dağılması için).
SEHIRLER = (
    ("İstanbul", 30), ("Ankara", 10), ("İzmir", 8), ("Bursa", 5), ("Antalya", 5), ("Kocaeli", 4),
    ("Konya", 4), ("Adana", 4), ("Gaziantep", 3), ("Kayseri", 3), ("Eskişehir", 3), ("Trabzon", 3),
    ("Samsun", 3), ("Mersin", 3), ("Diyarbakır", 3), ("Erzurum", 2), ("Denizli", 2), ("Malatya", 2),
    ("Sakarya", 2), ("Van", 2),
)

IS_YERI_ONEKLERI = (
    "Yıldız", "Çınar", "Defne", "Lale", "Pınar", "Ada", "Kuzey", "Mavi", "Güneş", "Ilgaz",
    "Akasya", "Meltem", "Toprak", "Bereket", "Huzur", "Kardelen", "Nar", "Zeytin", "Badem", "Fırat",
    "Martı", "Ladin", "Sedir", "Papatya", "Kekik", "Ekin", "Gökkuşağı", "Yaprak", "Dere", "Bahar",
)

# Her kategori için iş yeri adının sonuna eklenen kelimeler.
IS_YERI_SONEKLERI = {
    "MARKET": ("Market", "Gıda", "Bakkal", "Şarküteri", "Manav"),
    "AKARYAKIT": ("Petrol", "Akaryakıt İstasyonu"),
    "RESTORAN": ("Lokanta", "Kebap Salonu", "Kafe", "Pide Salonu", "Ev Yemekleri", "Balık Evi"),
    "GIYIM": ("Giyim", "Butik", "Moda Evi", "Ayakkabı"),
    "E_TICARET": ("Online Mağaza", "İnternet Çarşısı", "Dijital Pazar"),
    "ULASIM": ("Taksi Durağı", "Turizm Otobüs Firması", "Ulaşım Kartı Dolum Noktası"),
    "EGLENCE": ("Sinema", "Bowling", "Oyun Salonu", "Konser Salonu"),
    "SAGLIK": ("Eczanesi", "Optik", "Diş Kliniği", "Tıp Merkezi"),
}

# Faturaların ödendiği kurgusal kurumlar. Adlarındaki "Örnek" kelimesi gerçek bir kurumla karışmamaları içindir.
FATURA_KURUMLARI = (
    ("ELEKTRIK", "Örnek Elektrik Dağıtım"),
    ("SU", "Örnek Su İdaresi"),
    ("DOGALGAZ", "Örnek Doğalgaz Dağıtım"),
    ("INTERNET", "Örnek İnternet Hizmetleri"),
    ("TELEFON", "Örnek Mobil Hat"),
)

# Maaş ödeyen işverenler. Belirli bir şirket değil, sektör adıyla temsil edilir.
ISVERENLER = (
    "Yazılım Sektörü İşvereni", "Sağlık Sektörü İşvereni", "Eğitim Sektörü İşvereni", "Üretim Sektörü İşvereni",
    "İnşaat Sektörü İşvereni", "Lojistik Sektörü İşvereni", "Perakende Sektörü İşvereni", "Kamu Kurumu İşvereni",
)

HAVALE_ACIKLAMALARI = ("Borç", "Hediye", "Yemek hesabı", "Kira payı", "Harçlık", "Ortak alışveriş", "Doğum günü", "Diğer")
