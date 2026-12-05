// Kredi kartları ve banka kartları için ayrı liste ekranları; sanal kartlar kredi kartları ekranında yer alır.
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { apiGonder } from '../../api.js';
import { kullanilabilir, tarihBicimle } from '../../bicim.js';
import { HataKutusu, Kutu, birincilDugme } from '../../bilesenler/ortak.jsx';
import { sonOdemeDurumMetni, sonrakiKesimTarihi } from '../../ekstre.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kartlariAyir } from '../../kartlar.js';
import { kurusuBicimle } from '../../para.js';
import BolumBasligi from './BolumBasligi.jsx';
import KartGorseli from './KartGorseli.jsx';

export default function KartListesi({ tur }) {
  const { ben, ekstre, yenile } = useOutletContext();
  const gizli = useGizli();
  const [olusturuluyor, setOlusturuluyor] = useState(false);
  const [hata, setHata] = useState(null);

  const krediEkrani = tur === 'kredi';
  const { krediKartlari, bankaKartlari, sanalKartlar } = kartlariAyir(ben.kartlar);
  const krediHesabi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const vadesizHesap = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const sonEkstre = ekstre?.ekstreler?.[0] ?? null;
  const guncelBorc = krediHesabi ? Math.max(0, 0 - krediHesabi.bakiye_kurus) : 0;
  const krediLimiti = krediHesabi ? Math.max(0, 0 - (krediHesabi.alt_sinir_kurus ?? 0)) : 0;
  const kullanilabilirKredi = krediHesabi ? kullanilabilir(krediHesabi) : 0;
  const vadesizBakiye = vadesizHesap ? kullanilabilir(vadesizHesap) : 0;
  const sonrakiKesim = ekstre ? sonrakiKesimTarihi(ekstre.kesim_gunu, ben.simdi) : null;

  // Kredi kartına bağlı yeni sanal kart oluşturur.
  const sanalKartOlustur = async () => {
    setOlusturuluyor(true);
    setHata(null);
    try {
      await apiGonder('/api/ben/sanal-kart');
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setOlusturuluyor(false);
    }
  };

  return (
    <div className="space-y-6">
      <BolumBasligi
        baslik="Kartlar"
        aciklama="Kartınızı seçerek hareketlerini, ekstresini, limit işlemlerini ve ayarlarını yönetin."
        okunmamis={ben.okunmamis_bildirim}
        yenile={yenile}
      />

      {/* Kredi kartları ve banka kartları arasında geçiş yapan bağlantı grubu. */}
      <nav
        aria-label="Kart türleri"
        className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800"
      >
        <Link
          to="/kartlar/kredi"
          aria-current={krediEkrani ? 'page' : undefined}
          className={`min-h-10 rounded-full px-4 py-2 text-sm transition-colors ${
            krediEkrani
              ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
              : 'font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          Kredi kartları
        </Link>
        <Link
          to="/kartlar/banka"
          aria-current={!krediEkrani ? 'page' : undefined}
          className={`min-h-10 rounded-full px-4 py-2 text-sm transition-colors ${
            !krediEkrani
              ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
              : 'font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          Banka kartları
        </Link>
      </nav>

      {krediEkrani ? (
        <div className="space-y-6">
          {/* Kredi kartları ekranında üst özet şeridi ve hızlı borç ödeme bağlantısı. */}
          {krediHesabi && (
            <Kutu className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Toplam borç</p>
                    <p className="font-baslik text-lg font-semibold tabular-nums">
                      {gizliBicimle(gizli, kurusuBicimle(guncelBorc))}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {sonEkstre ? 'Son ödeme tarihi' : 'Sonraki hesap kesimi'}
                    </p>
                    <p className="font-semibold">
                      {sonEkstre ? (
                        <>
                          {tarihBicimle(sonEkstre.son_odeme)}
                          {sonEkstre.durum !== 'ODENDI' && (
                            <span className="ml-1 text-xs font-normal text-slate-500 dark:text-slate-400">
                              ({sonOdemeDurumMetni(sonEkstre.son_odeme, ben.simdi)})
                            </span>
                          )}
                        </>
                      ) : sonrakiKesim ? (
                        tarihBicimle(sonrakiKesim)
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>
                </div>
                <Link
                  to="/kartlar/borc-ode"
                  className={`${birincilDugme} inline-flex items-center justify-center`}
                >
                  Borç öde
                </Link>
              </div>
            </Kutu>
          )}

          {/* Kredi kartları listesi; kartın tamamı ayrıntı sayfasına giden bağlantıdır. */}
          <Kutu baslik="Kredi kartları">
            {krediKartlari.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Kayıtlı kredi kartınız bulunmuyor.</p>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2">
                {krediKartlari.map((kart) => (
                  <Link
                    key={kart.id}
                    to={`/kartlar/${kart.id}`}
                    className="group block min-w-0 rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  >
                    <div className="transition-transform group-hover:-translate-y-0.5">
                      <KartGorseli kart={kart} kompakt />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1 text-sm">
                      <span className="text-slate-600 dark:text-slate-400">Kullanılabilir / Limit</span>
                      <span className="min-w-0 break-words font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {gizliBicimle(gizli, kurusuBicimle(kullanilabilirKredi))}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          / {gizliBicimle(gizli, kurusuBicimle(krediLimiti))}
                        </span>
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Kutu>

          {/* Kredi kartına bağlı sanal kartlar alt bölümü ve oluşturma düğmesi. */}
          {krediHesabi && (
            <Kutu baslik="Sanal kartlar">
              {hata && (
                <div className="mb-4">
                  <HataKutusu mesaj={hata} />
                </div>
              )}
              {sanalKartlar.length > 0 ? (
                <div className="grid gap-5 sm:grid-cols-2">
                  {sanalKartlar.map((kart) => (
                    <Link
                      key={kart.id}
                      to={`/kartlar/${kart.id}`}
                      className="group block min-w-0 rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                    >
                      <div className="transition-transform group-hover:-translate-y-0.5">
                        <KartGorseli kart={kart} kompakt />
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 px-1 text-sm">
                        <span className="text-slate-600 dark:text-slate-400">Günlük harcama limiti</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {gizliBicimle(gizli, kurusuBicimle(kart.gunluk_limit_kurus))}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50">
                  <p className="text-slate-600 dark:text-slate-300">
                    İnternet alışverişi için ayrı numaralı sanal kart; kredi kartı limitini kullanır, istediğin an silip yenisini alabilirsin.
                  </p>
                  <button
                    type="button"
                    onClick={sanalKartOlustur}
                    disabled={olusturuluyor}
                    className={birincilDugme}
                  >
                    {olusturuluyor ? 'Oluşturuluyor…' : 'Sanal kart oluştur'}
                  </button>
                </div>
              )}
            </Kutu>
          )}
        </div>
      ) : (
        /* Banka kartları listesi (kredi kartlarıyla ayrı ekranda gösterilir). */
        <Kutu baslik="Banka kartları">
          {bankaKartlari.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Kayıtlı banka kartınız bulunmuyor.</p>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              {bankaKartlari.map((kart) => (
                <Link
                  key={kart.id}
                  to={`/kartlar/${kart.id}`}
                  className="group block min-w-0 rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                >
                  <div className="transition-transform group-hover:-translate-y-0.5">
                    <KartGorseli kart={kart} kompakt />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 px-1 text-sm">
                    <span className="text-slate-600 dark:text-slate-400">Bağlı vadesiz bakiye</span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {gizliBicimle(gizli, kurusuBicimle(vadesizBakiye))}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Kutu>
      )}
    </div>
  );
}
