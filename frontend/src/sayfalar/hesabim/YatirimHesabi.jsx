import { useCallback, useEffect, useState } from 'react';
import { aktarimHizmeti } from '../../aktarim.js';
import { apiAl, apiGonder } from '../../api.js';
import { zamanBicimle } from '../../bicim.js';
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { bagliMi, platformBaglantisi } from '../../disHesap.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

// Pencere bağlantısı sayfa boyunca tektir; bileşen yeniden çizilse de açık pencere kaybolmaz.
const hizmet = aktarimHizmeti({
  baglanti: platformBaglantisi(),
  api: {
    gonder: (kimlik, tutar) => apiGonder('/api/ben/yatirim/gonder', { kimlik, tutar_kurus: tutar }),
    cek: (kimlik, tutar) => apiGonder('/api/ben/yatirim/cek', { kimlik, tutar_kurus: tutar }),
    tamamla: (kimlik) => apiGonder(`/api/ben/yatirim/${kimlik}/tamamla`),
    vazgec: (kimlik) => apiGonder(`/api/ben/yatirim/${kimlik}/vazgec`),
  },
});

const bilgi = ({ tur, mesaj }) =>
  ({
    TAMAM: 'Aktarım tamamlandı.',
    VAZGECILDI: `Aktarım yapılmadı, paran yerinde.${mesaj ? ` ${mesaj}` : ''}`,
    BEKLIYOR: `${mesaj ? `${mesaj} ` : ''}Aktarımın sonucu bilinmiyor; aşağıdaki listeden sürdürebilirsin.`,
  })[tur];

// Ayrı bir yatırım platformundaki hesapla para aktarımı. Platform bağlanana kadar yalnızca durumu gösterir.
export default function YatirimHesabi({ yenile }) {
  const bagli = bagliMi();
  const [tutar, setTutar] = useState('');
  const [bekleyenler, setBekleyenler] = useState([]);
  const [bakiye, setBakiye] = useState(null);
  const [calisan, setCalisan] = useState(null);
  const [sonuc, setSonuc] = useState(null);
  const [hata, setHata] = useState(null);

  const bekleyenleriAl = useCallback(
    () => apiAl('/api/ben/yatirim').then((l) => setBekleyenler(l.filter((a) => a.durum === 'BEKLIYOR')), () => {}),
    [],
  );

  useEffect(() => {
    if (bagli) bekleyenleriAl();
  }, [bagli, bekleyenleriAl]);

  const calistir = async (ad, islem) => {
    setCalisan(ad);
    setHata(null);
    setSonuc(null);
    try {
      setSonuc(await islem());
      setBakiye(null);
      setTutar('');
    } catch (e) {
      setHata(e.message);
    } finally {
      await Promise.all([bekleyenleriAl(), yenile()]);
      setCalisan(null);
    }
  };

  const aktar = (ad, islem) => {
    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) return setHata('Geçerli bir tutar girin (ör. 250 veya 250,50).');
    return calistir(ad, () => islem(kurus));
  };

  const bakiyeyiGoster = async () => {
    setCalisan('bakiye');
    setHata(null);
    try {
      setBakiye(await hizmet.bakiyeSor());
    } catch (e) {
      setHata(e.message);
    } finally {
      setCalisan(null);
    }
  };

  return (
    <Kutu
      baslik="Yatırım hesabı"
      sag={
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {bagli ? 'Bağlı' : 'Bağlı değil'}
        </span>
      }
    >
      {!bagli ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Bir yatırım platformu bağlandığında vadesiz hesabından yatırım hesabına para gönderebilecek ve oradaki nakdi bankaya geri
          çekebileceksin.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            İşlemler yatırım platformunu yeni pencerede açar. Çekimi o pencerede onaylarsın. Tek seferde ve günde en fazla 300.000 TL.
          </p>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Aktarılacak tutar (TL)</span>
            <input inputMode="decimal" placeholder="Örn. 1.000,00" value={tutar} onChange={(e) => setTutar(e.target.value)} className={girdiSinifi} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={calisan !== null} onClick={() => aktar('gonder', hizmet.gonder)} className={birincilDugme}>
              {calisan === 'gonder' ? 'Gönderiliyor…' : 'Yatırım hesabına gönder'}
            </button>
            <button type="button" disabled={calisan !== null} onClick={() => aktar('cek', hizmet.cek)} className={ikincilDugme}>
              {calisan === 'cek' ? 'Onay bekleniyor…' : 'Bankaya çek'}
            </button>
            <button type="button" disabled={calisan !== null} onClick={bakiyeyiGoster} className={ikincilDugme}>
              {calisan === 'bakiye' ? 'Soruluyor…' : 'Bakiyeyi göster'}
            </button>
          </div>
          {calisan && (
            <p className="text-xs text-slate-500 dark:text-slate-400">Platform uykudaysa açılması bir dakikayı bulabilir; pencereyi kapatma.</p>
          )}
          {bakiye && (
            <dl className="grid grid-cols-2 gap-1 text-sm">
              {/* Platform hisselerin değerini bildiriyorsa toplam da gösterilir. */}
              {Number.isSafeInteger(bakiye.portfoyDegeriKurus) && (
                <>
                  <dt className="text-slate-500 dark:text-slate-400">Toplam</dt>
                  <dd className="text-right font-semibold tabular-nums">{kurusuBicimle(bakiye.nakitKurus + bakiye.portfoyDegeriKurus)}</dd>
                  <dt className="text-slate-500 dark:text-slate-400">Hisseler (son fiyat)</dt>
                  <dd className="text-right tabular-nums">{kurusuBicimle(bakiye.portfoyDegeriKurus)}</dd>
                </>
              )}
              <dt className="text-slate-500 dark:text-slate-400">Nakit</dt>
              <dd className="text-right tabular-nums">{kurusuBicimle(bakiye.nakitKurus)}</dd>
              <dt className="text-slate-500 dark:text-slate-400">Çekilebilir (T+2)</dt>
              <dd className="text-right tabular-nums">{kurusuBicimle(bakiye.cekilebilirKurus)}</dd>
            </dl>
          )}
          {hata && <HataKutusu mesaj={hata} />}
          {sonuc?.tur === 'RET' && <SonucKutusu sonuc={sonuc.sonuc} />}
          {sonuc && sonuc.tur !== 'RET' && (
            <p role="status" className="text-sm">
              {bilgi(sonuc)}
            </p>
          )}
          {bekleyenler.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold">Bekleyen aktarımlar</h3>
              <ul className="mt-1 space-y-2">
                {bekleyenler.map((a) => (
                  <li key={a.kimlik} className="text-sm">
                    <p>
                      {a.yon === 'GONDER' ? 'Yatırıma gönderim' : 'Bankaya çekim'} ·{' '}
                      <span className="tabular-nums">{kurusuBicimle(a.tutar_kurus)}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{zamanBicimle(a.olusturma)}</p>
                    <div className="mt-1 flex gap-2">
                      <button type="button" disabled={calisan !== null} onClick={() => calistir(a.kimlik, () => hizmet.surdur(a))} className={ikincilDugme}>
                        Sürdür
                      </button>
                      {a.yon === 'GONDER' && (
                        <button type="button" disabled={calisan !== null} onClick={() => calistir(a.kimlik, () => hizmet.geriAl(a))} className={ikincilDugme}>
                          Geri al
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Kutu>
  );
}
