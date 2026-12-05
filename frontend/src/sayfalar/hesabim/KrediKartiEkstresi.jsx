// Kredi kartı ekstresi, asgari ödeme, ekstre geçmişi ve taksitler bileşeni.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { tarihBicimle } from '../../bicim.js';
import { HataKutusu, Kutu, SonucKutusu, birincilDugme, ikincilDugme } from '../../bilesenler/ortak.jsx';
import {
  EKSTRE_DURUM_RENKLERI,
  ekstreDurumEtiketi,
  kalanOdemeTutarlari,
  kullanilanOran,
  oranYuzdeBicimle,
  sonOdemeDurumMetni,
  sonrakiKesimTarihi,
} from '../../ekstre.js';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

// Ekstre durumunu renkli rozet olarak gösterir.
function EkstreDurumRozeti({ durum }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        EKSTRE_DURUM_RENKLERI[durum] ?? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {ekstreDurumEtiketi(durum)}
    </span>
  );
}

// Kredi kartı limit özeti, son ekstre, hızlı ödeme düğmeleri, ekstre geçmişi ve taksit listesi.
export default function KrediKartiEkstresi({ ekstre, simdi, yenile }) {
  // Hangi ödeme düğmesinin çalıştığı tutulur ('asgari' | 'donem' | 'tum'); "Ödeniyor…" yalnız onda yazar.
  const [bekleyen, setBekleyen] = useState(null);
  const bekliyor = bekleyen !== null;
  const [sonuc, setSonuc] = useState(null);
  const [hata, setHata] = useState(null);
  const gizli = useGizli();

  if (!ekstre) return null;

  const sonEkstre = ekstre.ekstreler?.[0] ?? null;
  const sonrakiKesim = sonrakiKesimTarihi(ekstre.kesim_gunu, simdi);
  const { asgariKalan, donemKalan, tumBorc } = kalanOdemeTutarlari(ekstre);
  const yuzde = kullanilanOran(ekstre.borc_kurus, ekstre.limit_kurus);
  const cubukRengi = yuzde >= 90 ? 'bg-rose-600' : yuzde >= 70 ? 'bg-amber-500' : 'bg-teal-700 dark:bg-teal-500';
  const oranlar = ekstre.oranlar ?? { akdi_onbinde: 375, gecikme_onbinde: 405, vergi_onbinde: 3000 };
  const taksitler = ekstre.taksitler ?? [];
  const ekstreler = ekstre.ekstreler ?? [];

  // Seçilen ödeme seçeneği için kullanıcıdan onay alıp kredi kartı borç ödemesini gönderir.
  // Gizlilik modu açıkken onay metninde de tutar gizlenir.
  const odemeYap = async (kod, etiketMetni, tutarKurus) => {
    if (tutarKurus <= 0) return;
    const onayMetni = `${etiketMetni} için vadesiz hesabınızdan ${gizliBicimle(gizli, kurusuBicimle(tutarKurus))} ödenecek. Devam edilsin mi?`;
    if (!window.confirm(onayMetni)) return;
    setBekleyen(kod);
    setHata(null);
    setSonuc(null);
    try {
      const yanit = await apiGonder('/api/ben/kredi-karti-odeme', { tutar_kurus: tutarKurus });
      setSonuc(yanit);
      await yenile();
    } catch (e) {
      setHata(e.message);
    } finally {
      setBekleyen(null);
    }
  };

  return (
    <Kutu
      baslik="Kredi kartı ekstresi"
      sag={
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Sonraki kesim: <span className="font-semibold text-slate-700 dark:text-slate-200">{tarihBicimle(sonrakiKesim)}</span>
        </span>
      }
    >
      <div className="space-y-6">
        {/* Limit, güncel borç, kullanılabilir limit ilerleme çubuğu ve dönem özeti. */}
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <p className="text-xs text-slate-600 dark:text-slate-400">Kart limiti</p>
              <p className="mt-1 font-baslik text-lg font-semibold tabular-nums">
                {gizliBicimle(gizli, kurusuBicimle(ekstre.limit_kurus))}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <p className="text-xs text-slate-600 dark:text-slate-400">Güncel borç</p>
              <p className="mt-1 font-baslik text-lg font-semibold tabular-nums">
                {gizliBicimle(gizli, kurusuBicimle(ekstre.borc_kurus))}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <p className="text-xs text-slate-600 dark:text-slate-400">Kullanılabilir limit</p>
              <p className="mt-1 font-baslik text-lg font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {gizliBicimle(gizli, kurusuBicimle(ekstre.kullanilabilir_kurus))}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <p className="text-xs text-slate-600 dark:text-slate-400">Bu dönem harcamaları</p>
              <p className="mt-1 font-baslik text-lg font-semibold tabular-nums">
                {gizliBicimle(gizli, kurusuBicimle(ekstre.bu_donem_harcama_kurus))}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              {/* Gizlilik modunda kullanım oranı da gizlenir. */}
              <span>Limit kullanımı {gizliBicimle(gizli, `%${yuzde}`)}</span>
              <span>
                Hesap kesimi her ayın {ekstre.kesim_gunu}. günü
                {ekstre.gelecek_taksit_kurus > 0 && (
                  <>
                    {' · '}Gelecek taksitler:{' '}
                    <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {gizliBicimle(gizli, kurusuBicimle(ekstre.gelecek_taksit_kurus))}
                    </span>
                  </>
                )}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Kredi kartı limit kullanımı"
              aria-valuenow={gizli ? undefined : yuzde}
              aria-valuetext={gizli ? 'Gizli' : undefined}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
            >
              <div className={`h-full rounded-full transition-all ${cubukRengi}`} style={{ width: `${gizli ? 0 : yuzde}%` }} />
            </div>
          </div>
        </div>

        {/* Son ekstre ayrıntıları veya ilk hesap kesimi öncesi boş durum kartı. */}
        {sonEkstre ? (
          <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Son ekstre</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kesim: {tarihBicimle(sonEkstre.kesim)} · Son ödeme: {tarihBicimle(sonEkstre.son_odeme)}
                  {sonEkstre.durum !== 'ODENDI' && ` (${sonOdemeDurumMetni(sonEkstre.son_odeme, simdi)})`}
                </p>
              </div>
              <EkstreDurumRozeti durum={sonEkstre.durum} />
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Dönem borcu</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(sonEkstre.donem_borcu_kurus))}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Asgari ödeme</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(sonEkstre.asgari_kurus))}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Ödenen</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {gizliBicimle(gizli, kurusuBicimle(sonEkstre.odenen_kurus))}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Kalan dönem borcu</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{gizliBicimle(gizli, kurusuBicimle(donemKalan))}</dd>
              </div>
            </dl>

            {(sonEkstre.faiz_kurus > 0 || sonEkstre.vergi_kurus > 0) && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
                Bu ekstreye {gizliBicimle(gizli, kurusuBicimle(sonEkstre.faiz_kurus))} faiz ve{' '}
                {gizliBicimle(gizli, kurusuBicimle(sonEkstre.vergi_kurus))} vergi eklendi.
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
            İlk hesap kesimi <span className="font-semibold text-slate-900 dark:text-slate-100">{tarihBicimle(sonrakiKesim)}</span> tarihinde
            yapılacak.
          </div>
        )}

        {/* Asgari, dönem borcu ve tüm borç için hızlı ödeme düğmeleri. */}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={bekliyor || asgariKalan <= 0}
              onClick={() => odemeYap('asgari', 'Asgari ödeme', asgariKalan)}
              className={ikincilDugme}
            >
              {bekleyen === 'asgari' ? 'Ödeniyor…' : 'Asgariyi öde'}
              {bekleyen !== 'asgari' && asgariKalan > 0 && ` (${gizliBicimle(gizli, kurusuBicimle(asgariKalan))})`}
            </button>
            <button
              type="button"
              disabled={bekliyor || donemKalan <= 0}
              onClick={() => odemeYap('donem', 'Dönem borcu ödemesi', donemKalan)}
              className={ikincilDugme}
            >
              {bekleyen === 'donem' ? 'Ödeniyor…' : 'Dönem borcunu öde'}
              {bekleyen !== 'donem' && donemKalan > 0 && ` (${gizliBicimle(gizli, kurusuBicimle(donemKalan))})`}
            </button>
            <button
              type="button"
              disabled={bekliyor || tumBorc <= 0}
              onClick={() => odemeYap('tum', 'Tüm borç ödemesi', tumBorc)}
              className={birincilDugme}
            >
              {bekleyen === 'tum' ? 'Ödeniyor…' : 'Tüm borcu öde'}
              {bekleyen !== 'tum' && tumBorc > 0 && ` (${gizliBicimle(gizli, kurusuBicimle(tumBorc))})`}
            </button>
          </div>
          {hata && <HataKutusu mesaj={hata} />}
          <SonucKutusu sonuc={sonuc} />
        </div>

        {/* Devam eden taksitli kart harcamaları listesi. */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold">Taksitler</h3>
          {taksitler.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Devam eden taksitli harcamanız yok.</p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {taksitler.map((t) => (
                <li key={t.islem_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{t.aciklama}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tarihBicimle(t.zaman)} · {t.faturalanan}/{t.taksit_sayisi} taksit
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-right tabular-nums">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Toplam</p>
                      <p className="font-medium">{gizliBicimle(gizli, kurusuBicimle(t.tutar_kurus))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Sıradaki taksit</p>
                      <p className="font-semibold">{gizliBicimle(gizli, kurusuBicimle(t.aylik_kurus))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Kalan</p>
                      <p className="font-semibold text-teal-700 dark:text-teal-400">{gizliBicimle(gizli, kurusuBicimle(t.kalan_kurus))}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Yatay kaydırılabilir ekstre geçmişi tablosu. */}
        {ekstreler.length > 0 && (
          <div className="space-y-3">
            <h3 id="ekstre-gecmisi-baslik" className="text-base font-semibold">Ekstre geçmişi</h3>
            {/* Dar ekranda tablo klavyeyle de kaydırılabilsin diye kapsayıcı odaklanabilir. */}
            <div
              role="region"
              aria-labelledby="ekstre-gecmisi-baslik"
              tabIndex={0}
              className="overflow-x-auto rounded-2xl border border-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:border-slate-800"
            >
              <table aria-labelledby="ekstre-gecmisi-baslik" className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Kesim</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Son ödeme</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Dönem borcu</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Asgari</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Ödenen</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Faiz + vergi</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Durum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {ekstreler.map((satir) => {
                    const faizVergi = (satir.faiz_kurus ?? 0) + (satir.vergi_kurus ?? 0);
                    return (
                      <tr key={satir.id}>
                        <td className="whitespace-nowrap px-3 py-2.5">{tarihBicimle(satir.kesim)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">{tarihBicimle(satir.son_odeme)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                          {gizliBicimle(gizli, kurusuBicimle(satir.donem_borcu_kurus))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                          {gizliBicimle(gizli, kurusuBicimle(satir.asgari_kurus))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                          {gizliBicimle(gizli, kurusuBicimle(satir.odenen_kurus))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                          {faizVergi > 0 ? gizliBicimle(gizli, kurusuBicimle(faizVergi)) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <EkstreDurumRozeti durum={satir.durum} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Akdi faiz, gecikme faizi ve vergi kurallarını açıklayan bilgi kutusu. */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
          {/* Faiz kuralı arka uçtaki hesapla aynı anlatılır. */}
          Son ödeme tarihine kadar ödenmeyen borca aylık {oranYuzdeBicimle(oranlar.akdi_onbinde)} akdi faiz işler. Asgari ödemenin
          ödenmeyen kısmına bunun yerine {oranYuzdeBicimle(oranlar.gecikme_onbinde)} gecikme faizi uygulanır. Son ödeme tarihinden sonra
          yaptığınız ödemeler faizi ödeme gününden itibaren azaltır. Faize {oranYuzdeBicimle(oranlar.vergi_onbinde)} vergi eklenir.
          Oranlar kurgusaldır.
        </div>
      </div>
    </Kutu>
  );
}
