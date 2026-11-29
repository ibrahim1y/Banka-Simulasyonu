// Banka ile ayrı çalışan bir yatırım platformu arasındaki para aktarımının tek giriş noktası.
//
// Yatırım platformu bu sitenin parçası değildir; kendi adresinde çalışan bağımsız bir uygulamadır. İki site tarayıcıda
// açılır pencere ve postMessage ile konuşur. Bu dosya o konuşmanın kurallarını (mesaj biçimi, adres denetimi) tanımlar.
//
// Platformun adresi derleme sırasında VITE_YATIRIM_PLATFORMU_ADRESI ile verilir. Verilmezse bağlantı "bağlı değil"
// durumunda kalır ve aktarım istekleri hiçbir yere gönderilmeden geri çevrilir. Bankadaki bakiyeyi değiştiren her aktarım,
// bağlantı kurulduğunda yine bankanın işlem motorundan geçecektir.

export const PROTOKOL_SURUMU = 1;
export const BANKA_KAYNAGI = 'banka-simulasyonu';
export const PLATFORM_KAYNAGI = 'yatirim-platformu';

export const MESAJ_TURLERI = Object.freeze({
  BAKIYE_SOR: 'BAKIYE_SOR',
  PARA_GONDER: 'PARA_GONDER', // bankadan yatırım hesabına
  PARA_CEK: 'PARA_CEK', // yatırım hesabından bankaya
  YANIT: 'YANIT',
});

export const BAGLI_DEGIL = Object.freeze({ bagli: false, mesaj: 'Yatırım hesabı henüz bağlı değil.' });

// Adres yalnızca http(s) olabilir; geçersiz bir değer bağlantıyı açmaz.
export const platformKokeni = (adres = import.meta.env?.VITE_YATIRIM_PLATFORMU_ADRESI) => {
  if (!adres) return null;
  try {
    const url = new URL(adres);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
};

export const bagliMi = (koken = platformKokeni()) => koken !== null;

export const istekMesaji = (tur, kimlik, veri = {}) => {
  if (!Object.values(MESAJ_TURLERI).includes(tur) || tur === MESAJ_TURLERI.YANIT) {
    throw new Error(`Geçersiz istek türü: ${tur}`);
  }
  if ((tur === MESAJ_TURLERI.PARA_GONDER || tur === MESAJ_TURLERI.PARA_CEK) && !(Number.isSafeInteger(veri.tutarKurus) && veri.tutarKurus > 0)) {
    throw new Error('Tutar sıfırdan büyük bir tam sayı (kuruş) olmalı');
  }
  return { kaynak: BANKA_KAYNAGI, surum: PROTOKOL_SURUMU, tur, kimlik, veri };
};

// Gelen bir postMessage olayının, beklenen platformdan ve beklenen isteğe verilmiş bir yanıt olup olmadığını denetler.
// Başka bir siteden veya biçimi bozuk gelen mesajlar yok sayılır.
export const yanitGecerliMi = (olay, beklenenKoken, kimlik) => {
  if (!beklenenKoken || olay?.origin !== beklenenKoken) return false;
  const m = olay.data;
  return (
    m !== null &&
    typeof m === 'object' &&
    m.kaynak === PLATFORM_KAYNAGI &&
    m.surum === PROTOKOL_SURUMU &&
    m.tur === MESAJ_TURLERI.YANIT &&
    m.kimlik === kimlik &&
    typeof m.basarili === 'boolean'
  );
};

// Arayüzün kullandığı işlemler. Bağlantı kurulana kadar hepsi "bağlı değil" yanıtı verir.
export const disHesap = {
  bagliMi: () => bagliMi(),
  bakiyeSor: async () => BAGLI_DEGIL,
  paraGonder: async (tutarKurus) => {
    istekMesaji(MESAJ_TURLERI.PARA_GONDER, 'denetim', { tutarKurus });
    return BAGLI_DEGIL;
  },
  paraCek: async (tutarKurus) => {
    istekMesaji(MESAJ_TURLERI.PARA_CEK, 'denetim', { tutarKurus });
    return BAGLI_DEGIL;
  },
};
