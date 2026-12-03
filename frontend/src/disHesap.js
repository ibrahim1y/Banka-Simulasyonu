// Banka ile ayrı çalışan bir yatırım platformu arasındaki konuşmanın kuralları ve çerçeve bağlantısı.
//
// Yatırım platformu bu sitenin parçası değildir; kendi adresinde çalışan bağımsız bir uygulamadır. Banka onu Yatırım
// sayfasında bir çerçeve içinde gösterir, iki taraf postMessage ile konuşur ve yalnızca diğerinin adresinden gelen mesajı kabul eder.
//
// Platformun adresi derleme sırasında VITE_YATIRIM_PLATFORMU_ADRESI ile verilir. Verilmezse bağlantı "bağlı değil"
// durumunda kalır. Bankadaki bakiyeyi değiştiren her aktarım bankanın işlem motorundan geçer.

export const PROTOKOL_SURUMU = 1;
export const BANKA_KAYNAGI = 'banka-simulasyonu';
export const PLATFORM_KAYNAGI = 'yatirim-platformu';

export const MESAJ_TURLERI = Object.freeze({
  // Platforma hangi yatırım hesabının açılacağını bildirir.
  HESAP_AC: 'HESAP_AC',
  // Bankanın seçili teması; platform aynı temada görünür. Yanıt beklenmez.
  TEMA: 'TEMA',
  BAKIYE_SOR: 'BAKIYE_SOR',
  PARA_GONDER: 'PARA_GONDER', // bankadan yatırım hesabına
  PARA_CEK: 'PARA_CEK', // yatırım hesabından bankaya
  AKTARIM_SOR: 'AKTARIM_SOR', // "bu aktarımı işledin mi?"
  HAZIR: 'HAZIR', // platform açıldı ve mesaj bekliyor
  YANIT: 'YANIT',
  // Yatırım platformundan bankaya gelen fiyat alarmı bildirimi ve otomatik para talebi mesaj türleri.
  BILDIRIM: 'BILDIRIM',
  PARA_TALEBI: 'PARA_TALEBI',
});

// Platformun bir aktarım için verebileceği durumlar.
export const PLATFORM_DURUMLARI = Object.freeze({ ISLENDI: 'ISLENDI', ISLENMEDI: 'ISLENMEDI', BEKLIYOR: 'BEKLIYOR' });

const PARA_MESAJLARI = [MESAJ_TURLERI.PARA_GONDER, MESAJ_TURLERI.PARA_CEK];
const ISTEKLER = [...PARA_MESAJLARI, MESAJ_TURLERI.BAKIYE_SOR, MESAJ_TURLERI.AKTARIM_SOR, MESAJ_TURLERI.HESAP_AC, MESAJ_TURLERI.TEMA];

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
  const aktarimsiz = [MESAJ_TURLERI.BAKIYE_SOR, MESAJ_TURLERI.HESAP_AC, MESAJ_TURLERI.TEMA].includes(tur);
  if (!aktarimsiz && !veri.aktarimKimligi) throw new Error('Aktarım kimliği gerekli');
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

// Yatırım platformundan gelen fiyat alarmı ve otomatik para talebi mesajlarının doğrulama sınırları ve yardımcıları.
const SEMBOL_DESENI = /^[A-Z0-9.]{1,12}$/;
const OTOMATIK_EN_COK_KURUS = 10_000_000;
const ACIKLAMA_EN_COK = 60;
const gecerliKimlikMi = (kimlik) => typeof kimlik === 'string' && kimlik.trim().length > 0;
const pozitifSayiMi = (deger) => typeof deger === 'number' && Number.isFinite(deger) && deger > 0;

// Yatırım platformundan gelen fiyat alarmı bildirimi mesajının köken, protokol ve alan doğruluğunu denetler.
export const bildirimMesajiMi = (olay, beklenenKoken) => {
  if (!platformdanMi(olay, beklenenKoken) || olay.data.tur !== MESAJ_TURLERI.BILDIRIM || !gecerliKimlikMi(olay.data.kimlik)) {
    return false;
  }
  const v = olay.data.veri;
  return (
    v !== null &&
    typeof v === 'object' &&
    v.tur === 'FIYAT_ALARMI' &&
    typeof v.sembol === 'string' &&
    SEMBOL_DESENI.test(v.sembol) &&
    pozitifSayiMi(v.hedef) &&
    pozitifSayiMi(v.fiyat) &&
    (v.yon === 'UST' || v.yon === 'ALT')
  );
};

// Yatırım platformundan gelen otomatik para talebi mesajının köken, tutar ve açıklama sınırlarını denetler.
export const paraTalebiMesajiMi = (olay, beklenenKoken) => {
  if (!platformdanMi(olay, beklenenKoken) || olay.data.tur !== MESAJ_TURLERI.PARA_TALEBI || !gecerliKimlikMi(olay.data.kimlik)) {
    return false;
  }
  const v = olay.data.veri;
  return (
    v !== null &&
    typeof v === 'object' &&
    Number.isSafeInteger(v.tutarKurus) &&
    v.tutarKurus > 0 &&
    v.tutarKurus <= OTOMATIK_EN_COK_KURUS &&
    (v.aciklama === undefined || (typeof v.aciklama === 'string' && v.aciklama.length <= ACIKLAMA_EN_COK)) &&
    (v.talimatId === undefined || typeof v.talimatId === 'string')
  );
};

// Bankadan yatırım platformuna gönderilecek yanıt mesajını protokol biçiminde oluşturur.
export const yanitMesaji = (kimlik, basarili, veri = {}, hata) => {
  const mesaj = { kaynak: BANKA_KAYNAGI, surum: PROTOKOL_SURUMU, tur: MESAJ_TURLERI.YANIT, kimlik, basarili, veri };
  if (hata !== undefined) mesaj.hata = hata;
  return mesaj;
};

// Bağlantının kurulamadığı veya yanıt alınamadığı durumlar. Aktarımın platformda işlenip işlenmediği bilinmez;
// bu yüzden hiçbir para hareketi yapılmaz, aktarım bekler ve sonra sürdürülür.
export class BaglantiHatasi extends Error {}

// Platforma verilen yatırım anahtarı, müşterinin banka anahtarından tek yönlü türetilir. Platform bu anahtardan
// banka anahtarını bulamaz; aynı müşteri her zaman aynı yatırım hesabını açar.
export const yatirimAnahtari = async (bankaAnahtari, kripto = globalThis.crypto) => {
  const ozet = await kripto.subtle.digest('SHA-256', new TextEncoder().encode(`yatirim-hesabi:${bankaAnahtari}`));
  return [...new Uint8Array(ozet)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

// Platformun sunucusu uykudaysa açılması bir dakikayı bulabilir.
const HAZIR_SURESI_MS = 120_000;
const HESAP_SURESI_MS = 45_000;
const YANIT_SURESI_MS = 30_000;
// Çekimi kullanıcı platformda onaylar; düşünmesi için süre tanınır.
const ONAY_SURESI_MS = 180_000;
const DENETIM_MS = 500;

// Platformun çerçevesiyle konuşan bağlantı. Çerçeve sayfadan kalkarsa süren istekler BaglantiHatasi ile biter.
export const platformBaglantisi = (koken = platformKokeni(), ortam = globalThis) => {
  let cerceve = null;
  let acik = false;
  // Platform hazır olmadan mesaj gönderilmez; seçili tema hatırlanır ve hazır olunca bildirilir.
  let hazir = false;
  let tema = null;

  const temaGonder = () => {
    if (hazir && cerceve && tema) cerceve.contentWindow.postMessage(istekMesaji(MESAJ_TURLERI.TEMA, ortam.crypto.randomUUID(), { tema }), koken);
  };

  const sor = (tur, veri, sureMs) =>
    new Promise((coz, reddet) => {
      const eleman = cerceve;
      const kimlik = ortam.crypto.randomUUID();
      const mesaj = istekMesaji(tur, kimlik, veri);
      const bitir = (islev, deger) => {
        ortam.removeEventListener('message', dinle);
        ortam.clearTimeout(sure);
        ortam.clearInterval(denetim);
        islev(deger);
      };
      const dinle = (olay) => {
        if (olay.source === eleman.contentWindow && yanitGecerliMi(olay, koken, kimlik)) bitir(coz, olay.data);
      };
      const sure = ortam.setTimeout(() => bitir(reddet, new BaglantiHatasi('Yatırım platformu yanıt vermedi.')), sureMs);
      const denetim = ortam.setInterval(() => {
        if (cerceve !== eleman) bitir(reddet, new BaglantiHatasi('Yatırım sayfası kapatıldı.'));
      }, DENETIM_MS);
      ortam.addEventListener('message', dinle);
      eleman.contentWindow.postMessage(mesaj, koken);
    });

  return {
    // Çerçeveyi bağlar ve bağlantıyı kesen fonksiyonu döner. durumBildir(durum, hata): BEKLENIYOR, ACILIYOR, ACIK, HATA.
    // Çerçeve yeniden yüklenirse platform yeniden HAZIR der ve hesap yeniden açılır.
    // Platformdan gelen bildirim ve para talebi olayları da aynı çerçeve dinleyicisi üzerinden iletilir.
    bagla: (eleman, hesap, durumBildir, secenekler = {}) => {
      cerceve = eleman;
      acik = false;
      hazir = false;
      let sonAcilis = 0;
      const hesabiAc = async () => {
        sonAcilis += 1;
        const buAcilis = sonAcilis;
        const bildir = (...durum) => buAcilis === sonAcilis && cerceve === eleman && durumBildir(...durum);
        acik = false;
        bildir('ACILIYOR');
        try {
          const yanit = await sor(MESAJ_TURLERI.HESAP_AC, hesap, HESAP_SURESI_MS);
          if (!yanit.basarili) throw new BaglantiHatasi(yanit.hata ?? 'Yatırım hesabı açılamadı.');
          if (buAcilis !== sonAcilis || cerceve !== eleman) return;
          acik = true;
          bildir('ACIK');
        } catch (e) {
          bildir('HATA', e.message);
        }
      };
      const dinle = (olay) => {
        if (olay.source !== eleman.contentWindow) return;
        if (hazirMesajiMi(olay, koken)) {
          ortam.clearTimeout(sure);
          hazir = true;
          temaGonder();
          hesabiAc();
          return;
        }
        // Hesap açıkken gelen doğrulanmış bildirim ve para talebi mesajları üst katmana aktarılır.
        if (acik && bildirimMesajiMi(olay, koken)) {
          secenekler.bildirimGelince?.(olay.data);
          return;
        }
        if (acik && paraTalebiMesajiMi(olay, koken)) {
          secenekler.paraTalebiGelince?.(olay.data);
        }
      };
      const sure = ortam.setTimeout(() => durumBildir('HATA', 'Yatırım platformu açılmadı.'), HAZIR_SURESI_MS);
      ortam.addEventListener('message', dinle);
      durumBildir('BEKLENIYOR');
      return () => {
        ortam.removeEventListener('message', dinle);
        ortam.clearTimeout(sure);
        sonAcilis += 1;
        if (cerceve === eleman) {
          cerceve = null;
          acik = false;
          hazir = false;
        }
      };
    },
    temaBildir: (yeni) => {
      tema = yeni;
      temaGonder();
    },
    // Hesap açık değilse hata verir; aktarım başlamadan önce denetlenir.
    ac: async () => {
      if (!acik) throw new BaglantiHatasi('Yatırım hesabı henüz açılmadı.');
    },
    istek: async (tur, veri = {}) => {
      if (!acik) throw new BaglantiHatasi('Yatırım hesabı henüz açılmadı.');
      return sor(tur, veri, tur === MESAJ_TURLERI.PARA_CEK ? ONAY_SURESI_MS : YANIT_SURESI_MS);
    },
    // Platformun gönderdiği para talebine bankanın sonucunu yalnızca platformun kökenine iletir.
    yanitGonder: (kimlik, basarili, veri = {}, hata) => {
      if (cerceve && koken) cerceve.contentWindow.postMessage(yanitMesaji(kimlik, basarili, veri, hata), koken);
    },
  };
};
