// Şüpheli işlem güvenlik kontrolüne takılıp onay bekleyen havalelerin listesi ve onay/iptal kartı.
import { useState } from 'react';
import { apiGonder } from '../../api.js';
import { KURALLAR, etiket, zamanBicimle } from '../../bicim.js';
import { birincilDugme, HataKutusu, ikincilDugme, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle } from '../../para.js';

// Bekleyen işlem geçmişi için durum etiketleri ve tema uyumlu rozet renkleri.
const DURUM_ETIKETLERI = {
  ONAYLANDI: 'Onaylandı',
  IPTAL: 'İptal edildi',
  SURESI_DOLDU: 'Süresi doldu',
  // Onaylandığı anda bakiye yetmediği için reddedilen havale.
  REDDEDILDI: 'Reddedildi',
};

const DURUM_RENKLERI = {
  ONAYLANDI: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  IPTAL: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  SURESI_DOLDU: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  REDDEDILDI: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
};

// Simülasyon saatine göre kalan onay süresini dakika olarak biçimler.
function kalanSureMetni(sonGecerlilik, simdi) {
  if (!Number.isFinite(sonGecerlilik) || !Number.isFinite(simdi)) return null;
  const kalanSaniye = sonGecerlilik - simdi;
  if (kalanSaniye <= 0) return 'Süresi dolmak üzere';
  const dakika = Math.max(1, Math.ceil(kalanSaniye / 60));
  return `${dakika} dk kaldı`;
}

// Onay bekleyen ve son sonuçlanan şüpheli işlemleri gösteren Hesabım kartı.
export default function BekleyenIslemler({ bekleyenler = [], simdi, yenile }) {
  const gizli = useGizli();
  const [islenenId, setIslenenId] = useState(null);
  const [hata, setHata] = useState(null);
  const [sonuc, setSonuc] = useState(null);
  const [iptalBilgisi, setIptalBilgisi] = useState(null);

  if (!bekleyenler.length) return null;

  const aktifler = bekleyenler.filter((k) => k.durum === 'BEKLIYOR');
  const gecmis = bekleyenler.filter((k) => k.durum !== 'BEKLIYOR');

  // Seçilen bekleyen işlemi onaylayıp normal havale sonucunu ekrana yansıtır.
  const onayla = async (id) => {
    setIslenenId(id);
    setHata(null);
    setSonuc(null);
    setIptalBilgisi(null);
    try {
      const yanit = await apiGonder(`/api/ben/bekleyen-islemler/${id}/onayla`);
      setSonuc(yanit);
      await yenile();
    } catch (err) {
      setHata(err.message);
      await yenile();
    } finally {
      setIslenenId(null);
    }
  };

  // Seçilen bekleyen işlemi iptal eder ve listeyi yeniler.
  const iptalEt = async (id) => {
    setIslenenId(id);
    setHata(null);
    setSonuc(null);
    setIptalBilgisi(null);
    try {
      await apiGonder(`/api/ben/bekleyen-islemler/${id}/iptal`);
      setIptalBilgisi('Bekleyen havale işlemi iptal edildi.');
      await yenile();
    } catch (err) {
      setHata(err.message);
      await yenile();
    } finally {
      setIslenenId(null);
    }
  };

  const vurguluKart = aktifler.length > 0;

  return (
    <Kutu
      baslik={vurguluKart ? 'Onay bekleyen işlemler' : 'Son güvenlik onayları'}
      className={vurguluKart ? 'border-2 border-amber-400 dark:border-amber-600' : ''}
      sag={
        vurguluKart && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
            {aktifler.length} onay bekliyor
          </span>
        )
      }
    >
      <div className="space-y-4">
        {hata && <HataKutusu mesaj={hata} />}
        <SonucKutusu sonuc={sonuc} />
        {iptalBilgisi && (
          <p
            role="status"
            className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
          >
            {iptalBilgisi}
          </p>
        )}

        {aktifler.length > 0 && (
          <div className="space-y-3">
            <p className="rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-950 dark:bg-amber-950/50 dark:text-amber-100">
              Banka sizi arayıp para göndermenizi asla istemez. Birinin yönlendirmesiyle işlem yapıyorsanız iptal edin.
            </p>
            <ul className="space-y-3">
              {aktifler.map((k) => {
                const kalan = kalanSureMetni(k.son_gecerlilik, simdi);
                const isleniyor = islenenId === k.id;
                return (
                  <li
                    key={k.id}
                    className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/30"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-base font-bold tabular-nums">
                          {gizliBicimle(gizli, kurusuBicimle(k.tutar_kurus))}
                        </p>
                        <p className="break-words text-sm font-medium text-slate-800 dark:text-slate-100">
                          {k.alici_ad}{' '}
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            ({k.alici_hesap_no})
                          </span>
                        </p>
                        {k.aciklama && (
                          <p className="text-xs text-slate-600 dark:text-slate-300">Açıklama: {k.aciklama}</p>
                        )}
                      </div>
                      <div className="shrink-0 text-right text-xs">
                        {kalan && (
                          <span className="inline-block rounded-full bg-amber-200/80 px-2.5 py-0.5 font-semibold text-amber-950 dark:bg-amber-900/70 dark:text-amber-100">
                            {kalan}
                          </span>
                        )}
                        <p className="mt-1 text-slate-600 dark:text-slate-400">
                          Son onay: {zamanBicimle(k.son_gecerlilik)}
                        </p>
                      </div>
                    </div>

                    {k.uyarilar?.length > 0 && (
                      <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-950 dark:text-amber-200">
                        {k.uyarilar.map((u, idx) => (
                          <li key={`${u.kural}-${idx}`} title={etiket(KURALLAR, u.kural)}>
                            {u.mesaj}
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={islenenId !== null}
                        onClick={() => onayla(k.id)}
                        aria-label={`${k.alici_ad} alıcısına ${kurusuBicimle(k.tutar_kurus)} tutarındaki işlemi onayla ve gönder`}
                        className={birincilDugme}
                      >
                        {isleniyor ? 'İşleniyor…' : 'Onayla ve gönder'}
                      </button>
                      <button
                        type="button"
                        disabled={islenenId !== null}
                        onClick={() => iptalEt(k.id)}
                        aria-label={`${k.alici_ad} alıcısına ${kurusuBicimle(k.tutar_kurus)} tutarındaki işlemi iptal et`}
                        className={ikincilDugme}
                      >
                        İptal et
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {gecmis.length > 0 && (
          <div className={aktifler.length > 0 ? 'border-t border-slate-200 pt-4 dark:border-slate-800' : ''}>
            {aktifler.length > 0 && (
              <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Önceki onay kayıtları</h3>
            )}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {gecmis.map((k) => (
                <li
                  key={k.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tabular-nums">
                        {gizliBicimle(gizli, kurusuBicimle(k.tutar_kurus))}
                      </span>
                      <span className="truncate text-slate-700 dark:text-slate-200">{k.alici_ad}</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {k.aciklama ? `${k.aciklama} · ` : ''}
                      {zamanBicimle(k.son_gecerlilik)}
                    </p>
                  </div>
                  <span
                    className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${DURUM_RENKLERI[k.durum] ?? ''}`}
                  >
                    {DURUM_ETIKETLERI[k.durum] ?? k.durum}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Kutu>
  );
}
