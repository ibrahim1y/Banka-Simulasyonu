// Banka ile ayrı çalışan bir yatırım platformu arasındaki konuşmanın kuralları ve pencere bağlantısı.
//
// Yatırım platformu bu sitenin parçası değildir; kendi adresinde çalışan bağımsız bir uygulamadır. Banka onu yeni bir pencerede
// açar, iki pencere postMessage ile konuşur. İki taraf da yalnızca diğerinin adresinden gelen mesajı kabul eder.
//
// Platformun adresi derleme sırasında VITE_YATIRIM_PLATFORMU_ADRESI ile verilir. Verilmezse bağlantı "bağlı değil"
// durumunda kalır. Bankadaki bakiyeyi değiştiren her aktarım bankanın işlem motorundan geçer.

export const PROTOKOL_SURUMU = 1;
export const BANKA_KAYNAGI = 'banka-simulasyonu';
export const PLATFORM_KAYNAGI = 'yatirim-platformu';

export const MESAJ_TURLERI = Object.freeze({
  BAKIYE_SOR: 'BAKIYE_SOR',
  PARA_GONDER: 'PARA_GONDER', // bankadan yatırım hesabına
  PARA_CEK: 'PARA_CEK', // yatırım hesabından bankaya
  AKTARIM_SOR: 'AKTARIM_SOR', // "bu aktarımı işledin mi?"
  HAZIR: 'HAZIR', // platform penceresi açıldı ve mesaj bekliyor
  YANIT: 'YANIT',
});

// Platformun bir aktarım için verebileceği durumlar.
export const PLATFORM_DURUMLARI = Object.freeze({ ISLENDI: 'ISLENDI', ISLENMEDI: 'ISLENMEDI', BEKLIYOR: 'BEKLIYOR' });

const PARA_MESAJLARI = [MESAJ_TURLERI.PARA_GONDER, MESAJ_TURLERI.PARA_CEK];
const ISTEKLER = [...PARA_MESAJLARI, MESAJ_TURLERI.BAKIYE_SOR, MESAJ_TURLERI.AKTARIM_SOR];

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
  if (!ISTEKLER.includes(tur)) throw new Error(`Geçersiz istek türü: ${tur}`);
  if (PARA_MESAJLARI.includes(tur) && !(Number.isSafeInteger(veri.tutarKurus) && veri.tutarKurus > 0)) {
    throw new Error('Tutar sıfırdan büyük bir tam sayı (kuruş) olmalı');
  }
  if (tur !== MESAJ_TURLERI.BAKIYE_SOR && !veri.aktarimKimligi) throw new Error('Aktarım kimliği gerekli');
  return { kaynak: BANKA_KAYNAGI, surum: PROTOKOL_SURUMU, tur, kimlik, veri };
};

// Mesajın beklenen adresten ve bu protokolden geldiğini denetler.
const platformdanMi = (olay, beklenenKoken) => {
  if (!beklenenKoken || olay?.origin !== beklenenKoken) return false;
  const m = olay.data;
  return m !== null && typeof m === 'object' && m.kaynak === PLATFORM_KAYNAGI && m.surum === PROTOKOL_SURUMU;
};

// Gelen bir postMessage olayının, beklenen platformdan ve beklenen isteğe verilmiş bir yanıt olup olmadığını denetler.
// Başka bir siteden veya biçimi bozuk gelen mesajlar yok sayılır.
export const yanitGecerliMi = (olay, beklenenKoken, kimlik) =>
  platformdanMi(olay, beklenenKoken) &&
  olay.data.tur === MESAJ_TURLERI.YANIT &&
  olay.data.kimlik === kimlik &&
  typeof olay.data.basarili === 'boolean';

export const hazirMesajiMi = (olay, beklenenKoken) => platformdanMi(olay, beklenenKoken) && olay.data.tur === MESAJ_TURLERI.HAZIR;

// Bağlantının kurulamadığı veya yanıt alınamadığı durumlar. Aktarımın platformda işlenip işlenmediği bilinmez;
// bu yüzden hiçbir para hareketi yapılmaz, aktarım bekler ve sonra sürdürülür.
export class BaglantiHatasi extends Error {}

// Platformun sunucusu uykudaysa penceresinin açılması bir dakikayı bulabilir.
const HAZIR_SURESI_MS = 120_000;
const YANIT_SURESI_MS = 20_000;
// Çekimi kullanıcı platform penceresinde onaylar; düşünmesi için süre tanınır.
const ONAY_SURESI_MS = 180_000;
const PENCERE_DENETIM_MS = 500;

export const platformBaglantisi = (koken = platformKokeni(), ortam = globalThis) => {
  let pencere = null;
  let hazir = false;

  // Kullanıcının pencereyi kapattığı veya yanıtın gelmediği durumda beklemeyi bırakır.
  const bekle = (uygunMu, sureMs, gonder) =>
    new Promise((coz, reddet) => {
      const bitir = (islev, deger) => {
        ortam.removeEventListener('message', dinle);
        ortam.clearTimeout(sure);
        ortam.clearInterval(denetim);
        islev(deger);
      };
      const dinle = (olay) => {
        if (olay.source === pencere && uygunMu(olay)) bitir(coz, olay.data);
      };
      const sure = ortam.setTimeout(() => bitir(reddet, new BaglantiHatasi('Yatırım platformu yanıt vermedi.')), sureMs);
      const denetim = ortam.setInterval(() => {
        if (pencere?.closed) {
          hazir = false;
          bitir(reddet, new BaglantiHatasi('Yatırım platformu penceresi kapatıldı.'));
        }
      }, PENCERE_DENETIM_MS);
      ortam.addEventListener('message', dinle);
      gonder?.();
    });

  return {
    // Tarayıcı yeni pencereye ancak tıklamanın hemen ardından izin verir; bu yüzden başka hiçbir şey beklenmeden çağrılmalı.
    ac: async () => {
      if (pencere && !pencere.closed && hazir) {
        pencere.focus?.();
        return;
      }
      hazir = false;
      pencere = ortam.open(`${koken}/?banka=1`, 'yatirim-platformu');
      if (!pencere) throw new BaglantiHatasi('Tarayıcı pencereyi engelledi. Bu site için açılır pencerelere izin verin.');
      await bekle((olay) => hazirMesajiMi(olay, koken), HAZIR_SURESI_MS);
      hazir = true;
    },
    istek: async (tur, veri = {}) => {
      if (!pencere || pencere.closed || !hazir) throw new BaglantiHatasi('Yatırım platformu penceresi açık değil.');
      const kimlik = ortam.crypto.randomUUID();
      const mesaj = istekMesaji(tur, kimlik, veri);
      const sureMs = tur === MESAJ_TURLERI.PARA_CEK ? ONAY_SURESI_MS : YANIT_SURESI_MS;
      return bekle((olay) => yanitGecerliMi(olay, koken, kimlik), sureMs, () => pencere.postMessage(mesaj, koken));
    },
  };
};
