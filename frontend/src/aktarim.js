// Banka ile yatırım platformu arasında para aktarımının adımları.
//
// Kural: para ancak karşı tarafın ne yaptığı kesin bilindiğinde son haline getirilir.
// - Platform "işledim" derse aktarım tamamlanır.
// - Platform "işlemedim" derse gönderim iade edilir, çekim iptal edilir.
// - Yanıt gelmezse (sayfa kapandı, süre doldu) aktarım bekler; sonra "sürdür" ile platforma sorulur.
// Aynı aktarım kimliği iki tarafta da yalnızca bir kez işlendiği için adımların tekrarlanması güvenlidir.
import { BaglantiHatasi, MESAJ_TURLERI, PLATFORM_DURUMLARI } from './disHesap.js';

const { ISLENDI, ISLENMEDI } = PLATFORM_DURUMLARI;

// Sonuç türleri: TAMAM, RET (bankanın kuralı), VAZGECILDI (platform işlemedi), BEKLIYOR (sonuç bilinmiyor).
export const aktarimHizmeti = ({ api, baglanti, kimlikUret = () => crypto.randomUUID() }) => {
  const kapat = async (kimlik, yanit) => {
    const durum = yanit.veri?.durum;
    if (yanit.basarili && durum === ISLENDI) {
      await api.tamamla(kimlik);
      return { tur: 'TAMAM', kimlik };
    }
    if (durum === ISLENMEDI) {
      await api.vazgec(kimlik);
      return { tur: 'VAZGECILDI', kimlik, mesaj: yanit.hata ?? null };
    }
    return { tur: 'BEKLIYOR', kimlik };
  };

  const platformaIlet = async (tur, kimlik, tutarKurus) => {
    try {
      return await kapat(kimlik, await baglanti.istek(tur, { aktarimKimligi: kimlik, tutarKurus }));
    } catch (e) {
      // Para bankada zaten kayıt altında; hata ne olursa olsun aktarım kaybolmaz, bekler.
      return { tur: 'BEKLIYOR', kimlik, mesaj: e instanceof BaglantiHatasi ? e.message : 'Bankaya ulaşılamadı.' };
    }
  };

  const yeni = (mesajTuru, bankadaBaslat) => async (tutarKurus, secenekler) => {
    // Bağlantı, bankada para hareket etmeden önce denetlenir: hesap açık değilse hiçbir şey olmamıştır.
    await baglanti.ac();
    const kimlik = kimlikUret();
    // Otomatik gönderim gibi ek seçenekler banka başlatma çağrısına iletilir.
    const sonuc = await bankadaBaslat(kimlik, tutarKurus, secenekler);
    if (sonuc.karar === 'RET') return { tur: 'RET', kimlik, sonuc };
    return { ...(await platformaIlet(mesajTuru, kimlik, tutarKurus)), sonuc };
  };

  return {
    // Gönderim isteği isteğe bağlı seçeneklerle (ör. otomatik izin) çağrılabilir.
    gonder: yeni(MESAJ_TURLERI.PARA_GONDER, (kimlik, tutar, secenekler) => api.gonder(kimlik, tutar, secenekler)),
    cek: yeni(MESAJ_TURLERI.PARA_CEK, (kimlik, tutar) => api.cek(kimlik, tutar)),

    // Yarım kalan aktarım: platforma sorulur. Hiç işlenmemiş gönderim yeniden iletilir, hiç işlenmemiş çekim iptal edilir.
    surdur: async ({ kimlik, yon, tutar_kurus: tutarKurus }) => {
      await baglanti.ac();
      // Çekim işlenmediyse iptal edilecektir; platform da kapatır ki geciken mesajla sonradan işlemesin.
      const yanit = await baglanti.istek(MESAJ_TURLERI.AKTARIM_SOR, { aktarimKimligi: kimlik, kapat: yon === 'CEK' });
      if (yon === 'GONDER' && yanit.veri?.durum === ISLENMEDI) {
        return platformaIlet(MESAJ_TURLERI.PARA_GONDER, kimlik, tutarKurus);
      }
      return kapat(kimlik, yanit);
    },

    // Kullanıcı bekleyen gönderimi geri almak isterse; platform işlediyse geri alınmaz, tamamlanır.
    geriAl: async ({ kimlik }) => {
      await baglanti.ac();
      // İade edilecek gönderim platformda da kapatılır; yoksa geciken mesajla para iki yerde birden olurdu.
      return kapat(kimlik, await baglanti.istek(MESAJ_TURLERI.AKTARIM_SOR, { aktarimKimligi: kimlik, kapat: true }));
    },

    bakiyeSor: async () => {
      await baglanti.ac();
      const yanit = await baglanti.istek(MESAJ_TURLERI.BAKIYE_SOR);
      if (!yanit.basarili) throw new BaglantiHatasi('Yatırım hesabının bakiyesi alınamadı.');
      return yanit.veri;
    },
  };
};
