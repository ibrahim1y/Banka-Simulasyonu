// Müşterinin harcama itirazlarını listeleyen ve geri çekme işlemini yöneten kart.
import { useCallback, useEffect, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import { tarihBicimle } from '../../bicim.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import { HataKutusu, ikincilDugme, Kutu, Yukleniyor } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { durumEtiketi, durumRengi } from '../../itiraz.js';
import { kurusuBicimle } from '../../para.js';

export default function ItirazlarKarti({ yenile }) {
  const gizli = useGizli();
  const [itirazlar, setItirazlar] = useState([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);

  const [geriCekilecek, setGeriCekilecek] = useState(null);
  const [geriCekiliyor, setGeriCekiliyor] = useState(false);
  const [onayHatasi, setOnayHatasi] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/itirazlar')
      .then((yanit) => {
        if (iptal) return;
        setItirazlar(yanit?.itirazlar ?? []);
        setHata(null);
      })
      .catch((err) => {
        if (iptal) return;
        setHata(err?.message || 'Harcama itirazları alınamadı.');
      })
      .finally(() => {
        if (!iptal) setYukleniyor(false);
      });
    return () => {
      iptal = true;
    };
  }, []);

  const listeyiYenile = useCallback(async ({ sessiz = false } = {}) => {
    if (!sessiz) setYukleniyor(true);
    setHata(null);
    try {
      const yanit = await apiAl('/api/ben/itirazlar');
      setItirazlar(yanit?.itirazlar ?? []);
    } catch (err) {
      setHata(err?.message || 'Harcama itirazları alınamadı.');
    } finally {
      if (!sessiz) setYukleniyor(false);
    }
  }, []);

  const geriCekOnayla = async () => {
    if (!geriCekilecek) return;
    setGeriCekiliyor(true);
    setOnayHatasi(null);
    try {
      await apiGonder(`/api/ben/itirazlar/${geriCekilecek.id}/iptal`);
      setGeriCekilecek(null);
      await listeyiYenile({ sessiz: true });
      yenile?.();
    } catch (err) {
      setOnayHatasi(err?.message || 'İtiraz geri çekilemedi.');
    } finally {
      setGeriCekiliyor(false);
    }
  };

  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus ?? 0));

  return (
    <>
      <Kutu baslik="Harcama itirazları">
        {yukleniyor ? (
          <Yukleniyor metin="Harcama itirazları yükleniyor…" />
        ) : hata ? (
          <HataKutusu mesaj={hata} tekrarDene={() => listeyiYenile()} />
        ) : itirazlar.length === 0 ? (
          <div className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
            <p>
              Son 120 gün içinde kendi kartınızla yaptığınız harcamalara yetkisiz işlem, mükerrer
              çekim, teslim edilmeyen ürün veya tutar farkı nedeniyle itiraz edebilirsiniz.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hareketlerde bir kart harcamasının yanındaki İtiraz et&apos;e dokunun.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {itirazlar.map((itiraz) => (
              <li
                key={itiraz.id}
                className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {itiraz.is_yeri_adi}
                    </p>
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${durumRengi(itiraz.durum)}`}
                    >
                      {durumEtiketi(itiraz.durum)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {itiraz.neden_adi}
                    {itiraz.kart_son_4 ? ` · •••• ${itiraz.kart_son_4}` : ''}
                    {itiraz.islem_zamani ? ` · İşlem: ${tarihBicimle(itiraz.islem_zamani)}` : ''}
                  </p>
                  {itiraz.durum === 'INCELEMEDE' ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tahmini karar tarihi: {tarihBicimle(itiraz.karar_zamani)}
                    </p>
                  ) : (
                    itiraz.sonuc_aciklama && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {itiraz.sonuc_aciklama}
                        {itiraz.sonuc_zamani ? ` (${tarihBicimle(itiraz.sonuc_zamani)})` : ''}
                      </p>
                    )
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <div className="text-left sm:text-right">
                    <p className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {tutar(itiraz.iade_kurus)}
                    </p>
                    {itiraz.iade_kurus !== itiraz.islem_tutar_kurus && (
                      <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        İşlem: {tutar(itiraz.islem_tutar_kurus)}
                      </p>
                    )}
                  </div>
                  {itiraz.durum === 'INCELEMEDE' && (
                    <button
                      type="button"
                      onClick={() => {
                        setOnayHatasi(null);
                        setGeriCekilecek(itiraz);
                      }}
                      className={`${ikincilDugme} min-h-9 px-3.5 text-xs text-rose-700 dark:text-rose-300`}
                    >
                      Geri çek
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Kutu>

      <OnayPenceresi
        acik={Boolean(geriCekilecek)}
        baslik="İtirazı geri çek"
        aciklama="İtirazınız iptal edilecek ve inceleme sonlandırılacak. Gerekirse aynı harcama için yeniden itiraz açabilirsiniz."
        ayrintilar={
          geriCekilecek
            ? [
                { etiket: 'İş yeri', deger: geriCekilecek.is_yeri_adi },
                { etiket: 'İade talebi', deger: tutar(geriCekilecek.iade_kurus) },
                { etiket: 'Neden', deger: geriCekilecek.neden_adi },
              ]
            : null
        }
        onaylaMetni="İtirazı geri çek"
        tehlikeli
        bekliyor={geriCekiliyor}
        hata={onayHatasi}
        onayla={geriCekOnayla}
        kapat={() => {
          if (!geriCekiliyor) {
            setGeriCekilecek(null);
            setOnayHatasi(null);
          }
        }}
      />
    </>
  );
}
