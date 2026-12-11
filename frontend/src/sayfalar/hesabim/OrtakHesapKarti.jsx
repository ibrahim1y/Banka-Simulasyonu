// Ortak hesap açma, davet koduyla katılma, üye/limit yönetimi ve ortak işlem kartı.
import { useCallback, useEffect, useId, useState } from 'react';
import { apiAl, apiGonder } from '../../api.js';
import OnayPenceresi from '../../bilesenler/OnayPenceresi.jsx';
import {
  birincilDugme,
  girdiSinifi,
  HataKutusu,
  ikincilDugme,
  Kutu,
  Yukleniyor,
} from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import {
  adDenetle,
  davetKoduDenetle,
  EN_UZUN_ORTAK_AD,
  hareketMetni,
  kalanLimit,
  payYuzdesi,
} from '../../ortakHesap.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';

const ROL_ADLARI = {
  SAHIP: 'Sahip',
  UYE: 'Üye',
};

const SEKMELER = [
  { anahtar: 'KOYMA', etiket: 'Para koy' },
  { anahtar: 'CEKME', etiket: 'Çek' },
  { anahtar: 'HAVALE', etiket: 'Havale' },
];

const KARAR_MESAJLARI = {
  ONAY: 'İşlem onaylandı.',
  UYARI: 'İşlem gerçekleşti, ancak olağandışı bulunarak işaretlendi.',
  RET: 'İşlem reddedildi.',
};

const KARAR_STILLERI = {
  ONAY: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  UYARI: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200',
  RET: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200',
};

// Unix saniye veya milisaniye zaman damgasını tr-TR tarih/saat metnine çevirir.
const zamanBicimle = (zaman) => {
  const ms = typeof zaman === 'number' && zaman < 1e12 ? zaman * 1000 : zaman;
  return new Date(ms).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

// Kuruş cinsinden limiti girdi kutusunda gösterilecek TL metnine çevirir.
const kurustanGirdiMetni = (kurus) => {
  if (kurus == null) return '';
  if (kurus % 100 === 0) return String(kurus / 100);
  return (kurus / 100).toFixed(2).replace('.', ',');
};

// Yeni ortak hesap açma ve davet koduyla katılma formlarını birlikte sunar.
function AcVeKatilFormlari({ acmaIzni, onBasarili }) {
  const adId = useId();
  const kodId = useId();
  const [adMetni, setAdMetni] = useState('');
  const [aciliyor, setAciliyor] = useState(false);
  const [acHatasi, setAcHatasi] = useState(null);

  const [kodMetni, setKodMetni] = useState('');
  const [katiliyor, setKatiliyor] = useState(false);
  const [katilHatasi, setKatilHatasi] = useState(null);

  const hesapAc = async (e) => {
    e.preventDefault();
    setAcHatasi(null);
    const sonuc = adDenetle(adMetni);
    if (sonuc.hata) {
      setAcHatasi(sonuc.hata);
      return;
    }
    setAciliyor(true);
    try {
      await apiGonder('/api/ben/ortak-hesaplar', { ad: sonuc.ad });
      setAdMetni('');
      await onBasarili();
    } catch (h) {
      setAcHatasi(h?.message || 'Ortak hesap açılamadı.');
    } finally {
      setAciliyor(false);
    }
  };

  const kodaKatil = async (e) => {
    e.preventDefault();
    setKatilHatasi(null);
    const sonuc = davetKoduDenetle(kodMetni);
    if (sonuc.hata) {
      setKatilHatasi(sonuc.hata);
      return;
    }
    setKatiliyor(true);
    try {
      await apiGonder('/api/ben/ortak-hesaplar/katil', { davet_kodu: sonuc.kod });
      setKodMetni('');
      await onBasarili();
    } catch (h) {
      setKatilHatasi(h?.message || 'Ortak hesaba katılınamadı.');
    } finally {
      setKatiliyor(false);
    }
  };

  return (
    <div className="space-y-4">
      {acmaIzni && (
        <form
          onSubmit={hesapAc}
          className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ortak hesap aç
          </h3>
          <div>
            <label
              htmlFor={adId}
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Hesap adı
            </label>
            <input
              id={adId}
              type="text"
              value={adMetni}
              maxLength={EN_UZUN_ORTAK_AD}
              onChange={(e) => {
                setAdMetni(e.target.value);
                setAcHatasi(null);
              }}
              placeholder="Örn. Ev giderleri"
              className={girdiSinifi}
            />
          </div>
          {acHatasi && <HataKutusu mesaj={acHatasi} />}
          <button type="submit" disabled={aciliyor} className={birincilDugme}>
            {aciliyor ? 'Açılıyor…' : 'Ortak hesap aç'}
          </button>
        </form>
      )}

      <form
        onSubmit={kodaKatil}
        className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
      >
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Davet koduyla katıl
        </h3>
        <div>
          <label
            htmlFor={kodId}
            className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Davet kodu
          </label>
          <input
            id={kodId}
            type="text"
            value={kodMetni}
            onChange={(e) => {
              setKodMetni(e.target.value);
              setKatilHatasi(null);
            }}
            placeholder="ORT-XXXXXX"
            className={`${girdiSinifi} font-mono uppercase`}
          />
        </div>
        {katilHatasi && <HataKutusu mesaj={katilHatasi} />}
        <button type="submit" disabled={katiliyor} className={ikincilDugme}>
          {katiliyor ? 'Katılınıyor…' : 'Katıl'}
        </button>
      </form>
    </div>
  );
}

// Ortak hesaptaki tek bir üyenin özetini ve sahip için limit/çıkarma denetimlerini gösterir.
function UyeSatiri({ hesapId, uye, pay, sahipMi, kendiMi, gizli, onBasarili, onCikarIstegi }) {
  const limitId = useId();
  const [duzenlenenLimit, setDuzenlenenLimit] = useState(null);
  const [kaydediyor, setKaydediyor] = useState(false);
  const [limitHatasi, setLimitHatasi] = useState(null);
  const [limitMesaji, setLimitMesaji] = useState(null);

  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus ?? 0));
  const limitGirdi = duzenlenenLimit ?? kurustanGirdiMetni(uye.aylik_limit_kurus);
  const kalan = kalanLimit(uye);
  const yonetilebilir = sahipMi && uye.rol !== 'SAHIP';

  const limitiKaydet = async (e) => {
    e.preventDefault();
    setLimitHatasi(null);
    setLimitMesaji(null);

    const temiz = limitGirdi.trim();
    let aylikLimitKurus = null;
    if (temiz !== '') {
      const cevrilen = tutariKurusaCevir(temiz);
      if (cevrilen == null) {
        setLimitHatasi('Geçerli bir tutar girin veya limiti kaldırmak için boş bırakın.');
        return;
      }
      aylikLimitKurus = cevrilen;
    }

    setKaydediyor(true);
    try {
      await apiGonder(`/api/ben/ortak-hesaplar/${hesapId}/limit`, {
        musteri_id: uye.musteri_id,
        aylik_limit_kurus: aylikLimitKurus,
      });
      setDuzenlenenLimit(null);
      setLimitMesaji(aylikLimitKurus == null ? 'Limit kaldırıldı.' : 'Limit kaydedildi.');
      await onBasarili();
    } catch (h) {
      setLimitHatasi(h?.message || 'Limit güncellenemedi.');
    } finally {
      setKaydediyor(false);
    }
  };

  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {uye.ad}
            {kendiMi ? ' (Sen)' : ''}
          </span>
          <span
            className={
              uye.rol === 'SAHIP'
                ? 'rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
                : 'rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }
          >
            {ROL_ADLARI[uye.rol] ?? uye.rol}
          </span>
        </div>
        {pay > 0 && (
          <span className="text-xs font-medium tabular-nums text-teal-700 dark:text-teal-400">
            Katkı payı %{pay}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        <span>
          Koydu:{' '}
          <strong className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
            {tutar(uye.bu_ay_koydu_kurus)}
          </strong>
        </span>
        <span>
          Harcadı:{' '}
          <strong className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
            {tutar(uye.bu_ay_harcadi_kurus)}
          </strong>
        </span>
        {uye.aylik_limit_kurus != null ? (
          <span>
            Limit:{' '}
            <strong className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {tutar(uye.aylik_limit_kurus)}
            </strong>{' '}
            (Kalan:{' '}
            <strong className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {tutar(kalan)}
            </strong>
            )
          </span>
        ) : (
          <span>Limitsiz</span>
        )}
      </div>

      {yonetilebilir && (
        <form onSubmit={limitiKaydet} className="space-y-2 pt-1">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[140px] flex-1">
              <label
                htmlFor={limitId}
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Aylık limit (TL, boş = limitsiz)
              </label>
              <input
                id={limitId}
                type="text"
                inputMode="decimal"
                value={limitGirdi}
                onChange={(e) => {
                  setDuzenlenenLimit(e.target.value);
                  setLimitHatasi(null);
                  setLimitMesaji(null);
                }}
                placeholder="Limitsiz"
                className={`${girdiSinifi} min-h-10 py-1.5 text-sm`}
              />
            </div>
            <button
              type="submit"
              disabled={kaydediyor}
              className={`${ikincilDugme} min-h-10 px-4 text-xs text-slate-800 dark:text-slate-100`}
            >
              {kaydediyor ? 'Kaydediliyor…' : 'Kaydet'}
            </button>
            <button
              type="button"
              onClick={() => onCikarIstegi(uye)}
              className={`${ikincilDugme} min-h-10 px-4 text-xs text-rose-700 dark:text-rose-300`}
            >
              Çıkar
            </button>
          </div>
          {limitHatasi && <HataKutusu mesaj={limitHatasi} />}
          {limitMesaji && (
            <p
              role="status"
              className="text-xs font-medium text-teal-700 dark:text-teal-400"
            >
              {limitMesaji}
            </p>
          )}
        </form>
      )}
    </li>
  );
}

// Tek bir ortak hesabın özetini, davet kodunu, üyelerini, işlemlerini ve son hareketlerini gösterir.
function OrtakHesapOgesi({
  hesap,
  enFazlaUye,
  havaleAciklamalari,
  gizli,
  onBasarili,
  onOnayAc,
}) {
  const tutarId = useId();
  const aliciId = useId();
  const aciklamaId = useId();

  const [sekme, setSekme] = useState('KOYMA');
  const [tutarMetni, setTutarMetni] = useState('');
  const [aliciHesapNo, setAliciHesapNo] = useState('');
  const [seciliAciklama, setSeciliAciklama] = useState('');
  const [islemSuruyor, setIslemSuruyor] = useState(false);
  const [islemHatasi, setIslemHatasi] = useState(null);
  const [islemSonucu, setIslemSonucu] = useState(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  const sahipMi = hesap.rol === 'SAHIP';
  const tutar = (kurus) => gizliBicimle(gizli, kurusuBicimle(kurus ?? 0));
  const paylar = payYuzdesi(hesap.uyeler ?? []);
  const aciklamaDegeri = seciliAciklama || havaleAciklamalari[0] || '';

  const koduKopyala = async () => {
    if (!hesap.davet_kodu) return;
    try {
      await navigator.clipboard?.writeText(hesap.davet_kodu);
      setKopyalandi(true);
    } catch {
      // Pano erişimi engellenirse sessiz kalınır.
    }
  };

  const islemiGonder = async (e) => {
    e.preventDefault();
    setIslemHatasi(null);
    setIslemSonucu(null);

    const tutarKurus = tutariKurusaCevir(tutarMetni);
    if (tutarKurus == null) {
      setIslemHatasi('Geçerli bir tutar girin.');
      return;
    }

    if (sekme === 'HAVALE' && !aliciHesapNo.trim()) {
      setIslemHatasi('Alıcı hesap numarasını girin.');
      return;
    }

    setIslemSuruyor(true);
    try {
      let yanit;
      if (sekme === 'KOYMA') {
        yanit = await apiGonder(`/api/ben/ortak-hesaplar/${hesap.hesap_id}/para-koy`, {
          tutar_kurus: tutarKurus,
        });
      } else if (sekme === 'CEKME') {
        yanit = await apiGonder(`/api/ben/ortak-hesaplar/${hesap.hesap_id}/cek`, {
          tutar_kurus: tutarKurus,
        });
      } else {
        yanit = await apiGonder(`/api/ben/ortak-hesaplar/${hesap.hesap_id}/havale`, {
          alici_hesap_no: aliciHesapNo.trim(),
          tutar_kurus: tutarKurus,
          aciklama: aciklamaDegeri,
        });
      }
      setIslemSonucu(yanit);
      setTutarMetni('');
      if (sekme === 'HAVALE') setAliciHesapNo('');
      await onBasarili();
    } catch (h) {
      setIslemHatasi(h?.message || 'İşlem tamamlanamadı.');
    } finally {
      setIslemSuruyor(false);
    }
  };

  const uyeCikarOnayiAc = (uye) => {
    onOnayAc({
      yol: `/api/ben/ortak-hesaplar/${hesap.hesap_id}/uye-cikar`,
      govde: { musteri_id: uye.musteri_id },
      baslik: `${uye.ad} hesaptan çıkarılsın mı?`,
      aciklama: 'Çıkarılan üye bu ortak hesaptan artık işlem yapamaz ve hareketleri göremez.',
      ayrintilar: [
        { etiket: 'Ortak hesap', deger: hesap.ad },
        { etiket: 'Üye', deger: uye.ad },
      ],
      onaylaMetni: 'Üyeyi çıkar',
      tehlikeli: true,
    });
  };

  const kapatOnayiAc = () => {
    onOnayAc({
      yol: `/api/ben/ortak-hesaplar/${hesap.hesap_id}/kapat`,
      govde: undefined,
      baslik: `${hesap.ad} kapatılsın mı?`,
      aciklama:
        'Ortak hesap kalıcı olarak kapatılır. Kalan bakiye vadesiz hesabınıza aktarılır.',
      ayrintilar: [
        { etiket: 'Hesap numarası', deger: hesap.numara },
        { etiket: 'Kalan bakiye', deger: tutar(hesap.bakiye_kurus) },
      ],
      onaylaMetni: 'Hesabı kapat',
      tehlikeli: true,
    });
  };

  const ayrilOnayiAc = () => {
    onOnayAc({
      yol: `/api/ben/ortak-hesaplar/${hesap.hesap_id}/ayril`,
      govde: undefined,
      baslik: `${hesap.ad} hesabından ayrılınsın mı?`,
      aciklama: 'Ayrıldığınızda bu ortak hesaba erişiminiz sona erer.',
      ayrintilar: [
        { etiket: 'Ortak hesap', deger: hesap.ad },
        { etiket: 'Hesap numarası', deger: hesap.numara },
      ],
      onaylaMetni: 'Hesaptan ayrıl',
      tehlikeli: true,
    });
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {hesap.ad}
            </h3>
            <span
              className={
                sahipMi
                  ? 'rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
                  : 'rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }
            >
              {ROL_ADLARI[hesap.rol] ?? hesap.rol}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
            {hesap.numara}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">Bakiye</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {tutar(hesap.bakiye_kurus)}
          </p>
        </div>
      </div>

      {sahipMi && hesap.davet_kodu && (
        <div className="rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-800/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Davet kodu</p>
              <p className="font-mono text-sm font-semibold tracking-wider text-slate-900 dark:text-slate-100">
                {hesap.davet_kodu}
              </p>
            </div>
            <button
              type="button"
              onClick={koduKopyala}
              className={`${ikincilDugme} min-h-9 px-3.5 text-xs text-slate-800 dark:text-slate-100`}
            >
              {kopyalandi ? 'Kopyalandı' : 'Kopyala'}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
            Bu kodu paylaşın; katılmak isteyen kişiler kodla ortak hesaba dahil olabilir (en fazla{' '}
            {enFazlaUye} kişi).
          </p>
        </div>
      )}

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Üyeler ({hesap.uyeler?.length ?? 0}/{enFazlaUye})
        </h4>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {(hesap.uyeler ?? []).map((uye, indeks) => (
            <UyeSatiri
              key={uye.musteri_id}
              hesapId={hesap.hesap_id}
              uye={uye}
              pay={paylar[indeks] ?? 0}
              sahipMi={sahipMi}
              kendiMi={uye.musteri_id === hesap.ben_musteri_id}
              gizli={gizli}
              onBasarili={onBasarili}
              onCikarIstegi={uyeCikarOnayiAc}
            />
          ))}
        </ul>
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div role="tablist" aria-label="Ortak hesap işlemleri" className="flex flex-wrap gap-2">
          {SEKMELER.map((s) => {
            const aktif = sekme === s.anahtar;
            return (
              <button
                key={s.anahtar}
                type="button"
                role="tab"
                aria-selected={aktif}
                onClick={() => {
                  setSekme(s.anahtar);
                  setIslemHatasi(null);
                  setIslemSonucu(null);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  aktif
                    ? 'bg-teal-700 text-white dark:bg-teal-600 dark:text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {s.etiket}
              </button>
            );
          })}
        </div>

        <form onSubmit={islemiGonder} className="space-y-3">
          <div>
            <label
              htmlFor={tutarId}
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Tutar (TL)
            </label>
            <input
              id={tutarId}
              type="text"
              inputMode="decimal"
              value={tutarMetni}
              onChange={(e) => {
                setTutarMetni(e.target.value);
                setIslemHatasi(null);
              }}
              placeholder="Örn. 500"
              className={girdiSinifi}
            />
          </div>

          {sekme === 'HAVALE' && (
            <>
              <div>
                <label
                  htmlFor={aliciId}
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Alıcı hesap numarası
                </label>
                <input
                  id={aliciId}
                  type="text"
                  value={aliciHesapNo}
                  onChange={(e) => {
                    setAliciHesapNo(e.target.value);
                    setIslemHatasi(null);
                  }}
                  placeholder="Örn. TR..."
                  className={`${girdiSinifi} font-mono`}
                />
              </div>

              <div>
                <label
                  htmlFor={aciklamaId}
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Açıklama
                </label>
                <select
                  id={aciklamaId}
                  value={aciklamaDegeri}
                  onChange={(e) => setSeciliAciklama(e.target.value)}
                  className={girdiSinifi}
                >
                  {havaleAciklamalari.map((secenek) => (
                    <option key={secenek} value={secenek}>
                      {secenek}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {islemHatasi && <HataKutusu mesaj={islemHatasi} />}
          {islemSonucu && (
            <div
              role="status"
              className={`rounded-xl border p-3 text-sm ${
                KARAR_STILLERI[islemSonucu.karar] ?? KARAR_STILLERI.ONAY
              }`}
            >
              {KARAR_MESAJLARI[islemSonucu.karar] ?? 'İşlem tamamlandı.'}
            </div>
          )}

          <button type="submit" disabled={islemSuruyor} className={birincilDugme}>
            {islemSuruyor
              ? 'İşleniyor…'
              : sekme === 'KOYMA'
                ? 'Para koy'
                : sekme === 'CEKME'
                  ? 'Para çek'
                  : 'Havale gönder'}
          </button>
        </form>
      </div>

      <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Son hareketler
        </h4>
        {hesap.hareketler?.length > 0 ? (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/40">
            {hesap.hareketler.map((h) => {
              const retMi = h.karar === 'RET';
              const isaret = h.tur === 'KOYMA' ? '+' : '-';
              return (
                <li
                  key={h.islem_id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p
                      className={`font-medium ${
                        retMi
                          ? 'text-slate-500 line-through dark:text-slate-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {hareketMetni(h)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {zamanBicimle(h.zaman)}
                      {h.aciklama ? ` · ${h.aciklama}` : ''}
                      {retMi ? ' · Reddedildi' : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      retMi
                        ? 'text-rose-700 line-through dark:text-rose-400'
                        : h.tur === 'KOYMA'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {isaret}
                    {tutar(h.tutar_kurus)}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">Henüz hareket yok.</p>
        )}
      </div>

      <div className="flex justify-end border-t border-slate-200 pt-3 dark:border-slate-800">
        {sahipMi ? (
          <button
            type="button"
            onClick={kapatOnayiAc}
            className={`${ikincilDugme} text-rose-700 dark:text-rose-300`}
          >
            Hesabı kapat
          </button>
        ) : (
          <button
            type="button"
            onClick={ayrilOnayiAc}
            className={`${ikincilDugme} text-rose-700 dark:text-rose-300`}
          >
            Hesaptan ayrıl
          </button>
        )}
      </div>
    </div>
  );
}

// Müşterinin ortak hesaplarını listeleyen ve tüm ortak hesap işlemlerini yöneten ana kart.
export default function OrtakHesapKarti({ yenile }) {
  const gizli = useGizli();
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState(null);
  const [ekFormAcik, setEkFormAcik] = useState(false);

  const [onay, setOnay] = useState(null);
  const [onayBekliyor, setOnayBekliyor] = useState(false);
  const [onayHatasi, setOnayHatasi] = useState(null);

  useEffect(() => {
    let iptal = false;
    apiAl('/api/ben/ortak-hesaplar')
      .then((yanit) => {
        if (iptal) return;
        setVeri(yanit);
        setHata(null);
      })
      .catch((err) => {
        if (iptal) return;
        setHata(err?.message || 'Ortak hesaplar alınamadı.');
      })
      .finally(() => {
        if (!iptal) setYukleniyor(false);
      });
    return () => {
      iptal = true;
    };
  }, []);

  const veriyiYenile = useCallback(async ({ sessiz = false } = {}) => {
    if (!sessiz) setYukleniyor(true);
    setHata(null);
    try {
      const yanit = await apiAl('/api/ben/ortak-hesaplar');
      setVeri(yanit);
    } catch (err) {
      setHata(err?.message || 'Ortak hesaplar alınamadı.');
    } finally {
      if (!sessiz) setYukleniyor(false);
    }
  }, []);

  const islemSonrasiYenile = useCallback(async () => {
    await veriyiYenile({ sessiz: true });
    yenile?.();
  }, [veriyiYenile, yenile]);

  const onayAc = (bilgi) => {
    setOnayHatasi(null);
    setOnay(bilgi);
  };

  const onayKapat = () => {
    if (onayBekliyor) return;
    setOnay(null);
    setOnayHatasi(null);
  };

  const onayUygula = async () => {
    if (!onay || onayBekliyor) return;
    setOnayBekliyor(true);
    setOnayHatasi(null);
    try {
      await apiGonder(onay.yol, onay.govde);
      setOnay(null);
      await islemSonrasiYenile();
    } catch (err) {
      setOnayHatasi(err?.message || 'İşlem tamamlanamadı.');
    } finally {
      setOnayBekliyor(false);
    }
  };

  const hesaplar = veri?.hesaplar ?? [];
  const enFazlaUye = veri?.en_fazla_uye ?? 4;
  const enFazlaHesap = veri?.en_fazla_hesap ?? 2;
  const havaleAciklamalari = veri?.havale_aciklamalari ?? [];
  const sahipOlunanSayi = hesaplar.filter((h) => h.rol === 'SAHIP').length;
  const yeniAcabilir = sahipOlunanSayi < enFazlaHesap;

  return (
    <Kutu baslik="Ortak hesaplar">
      {yukleniyor && <Yukleniyor metin="Ortak hesaplar yükleniyor…" />}

      {!yukleniyor && hata && (
        <HataKutusu mesaj={hata} tekrarDene={() => veriyiYenile()} />
      )}

      {!yukleniyor && !hata && veri && (
        <div className="space-y-4">
          {hesaplar.length === 0 ? (
            <>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Ev, aile veya arkadaş giderlerini tek hesapta toplayın. Ortak hesap açıp davet
                kodunu paylaşabilir ya da mevcut bir hesaba kodla katılabilirsiniz (en fazla{' '}
                {enFazlaUye} kişi).
              </p>
              <AcVeKatilFormlari acmaIzni={yeniAcabilir} onBasarili={islemSonrasiYenile} />
            </>
          ) : (
            <>
              {hesaplar.map((hesap) => (
                <OrtakHesapOgesi
                  key={hesap.hesap_id}
                  hesap={hesap}
                  enFazlaUye={enFazlaUye}
                  havaleAciklamalari={havaleAciklamalari}
                  gizli={gizli}
                  onBasarili={islemSonrasiYenile}
                  onOnayAc={onayAc}
                />
              ))}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setEkFormAcik((onceki) => !onceki)}
                  className="text-xs font-semibold text-teal-700 underline hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
                >
                  {ekFormAcik
                    ? 'Formu gizle'
                    : yeniAcabilir
                      ? 'Yeni ortak hesap aç / koda katıl'
                      : 'Davet koduyla başka hesaba katıl'}
                </button>
              </div>

              {ekFormAcik && (
                <AcVeKatilFormlari
                  acmaIzni={yeniAcabilir}
                  onBasarili={async () => {
                    setEkFormAcik(false);
                    await islemSonrasiYenile();
                  }}
                />
              )}
            </>
          )}
        </div>
      )}

      <OnayPenceresi
        acik={Boolean(onay)}
        baslik={onay?.baslik ?? ''}
        aciklama={onay?.aciklama}
        ayrintilar={onay?.ayrintilar}
        onaylaMetni={onay?.onaylaMetni}
        tehlikeli={Boolean(onay?.tehlikeli)}
        bekliyor={onayBekliyor}
        hata={onayHatasi}
        onayla={onayUygula}
        kapat={onayKapat}
      />
    </Kutu>
  );
}
