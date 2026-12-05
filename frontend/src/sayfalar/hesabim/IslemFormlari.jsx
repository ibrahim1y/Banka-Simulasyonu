import { useEffect, useState } from 'react';
// Borç ödeme formundan kart borcu ödeme sayfasına yönlendirmek için kullanılır.
import { useNavigate } from 'react-router';
import { apiAl, apiGonder } from '../../api.js';
// Kart harcama formunda sanal kart dahil kart türlerini etiketlemek için kullanılır.
// Şüpheli işlem onay kutusunda kural etiketlerini göstermek için KURALLAR eklendi.
import { KART_TURLERI, KATEGORILER, KURALLAR, etiket, kullanilabilir } from '../../bicim.js';
// Onay bekleyen işlemde iptal düğmesi için ikincilDugme eklendi.
import { birincilDugme, girdiSinifi, HataKutusu, ikincilDugme, Kutu, SonucKutusu } from '../../bilesenler/ortak.jsx';
import { gizliBicimle, useGizli } from '../../gizli.js';
import { kurusuBicimle, tutariKurusaCevir } from '../../para.js';
// Havale alıcı alanında "@takmaad" algılama ve doğrulama yardımcıları.
import { aliciTakmaAdi, takmaAdGecerliMi } from '../../takmaAd.js';
// Kartla ödeme formunda aylık taksit önizlemesi hesaplamak için kullanılır.
import { aylikTaksitOnizleme } from '../../ekstre.js';
// Kart borcu ödeme sayfası adresini oluşturmak için kullanılır.
import { kartOdemeYolu } from '../../kartOdeme.js';

// Ekstre yanıtı henüz gelmemişse kullanılacak varsayılan taksit seçenekleri ve alt sınırı.
const VARSAYILAN_TAKSIT_SECENEKLERI = [2, 3, 6, 9];
const VARSAYILAN_TAKSIT_EN_AZ = 50000;

const SEKMELER = [
  { kod: 'havale', ad: 'Para gönder' },
  { kod: 'kart', ad: 'Kartla öde' },
  { kod: 'borc', ad: 'Kart borcu öde' },
];

const BASKA_HESAP = '__baska__';

function Alan({ etiket, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-slate-600 dark:text-slate-300">{etiket}</span>
      {children}
    </label>
  );
}

// Formların ortak gönderim akışı: tutarı denetler, isteği gönderir, sonucu veya hatayı gösterir.
function useGonderim(yenile) {
  const [bekliyor, setBekliyor] = useState(false);
  const [sonuc, setSonuc] = useState(null);
  const [hata, setHata] = useState(null);

  const gonder = async (yol, govde) => {
    setBekliyor(true);
    setHata(null);
    setSonuc(null);
    try {
      setSonuc(await apiGonder(yol, govde));
      await yenile();
      return true;
    } catch (e) {
      setHata(e.message);
      return false;
    } finally {
      setBekliyor(false);
    }
  };
  // Onay bekleyen havale yanıtını onaylama/iptal sonrası güncelleyebilmek için setSonuc dışarı açıldı.
  return { bekliyor, sonuc, setSonuc, hata, setHata, gonder };
}

function TutarAlani({ deger, setDeger }) {
  return (
    <Alan etiket="Tutar (TL)">
      <input inputMode="decimal" placeholder="Örn. 250,00" value={deger} onChange={(e) => setDeger(e.target.value)} className={girdiSinifi} />
    </Alan>
  );
}

function ParaGonder({ ben, yenile, bekleyenler = [] }) {
  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const [alici, setAlici] = useState(ben.tanidiklar[0]?.hesap_no ?? BASKA_HESAP);
  const [baskaHesap, setBaskaHesap] = useState('');
  const [tutar, setTutar] = useState('');
  const [aciklama, setAciklama] = useState(ben.havale_aciklamalari[0]);
  // Onay bekleyen şüpheli havale işlemleri için setSonuc ve onay/iptal durumları eklendi.
  const { bekliyor, sonuc, setSonuc, hata, setHata, gonder } = useGonderim(yenile);
  const [onayIsleniyor, setOnayIsleniyor] = useState(false);
  const [iptalBilgisi, setIptalBilgisi] = useState(null);
  const gizli = useGizli();
  // Alıcı "@takmaad" biçiminde yazıldığında maskeli alıcı bilgisini gecikmeli olarak sorgular.
  const arananTakmaAd = alici === BASKA_HESAP ? aliciTakmaAdi(baskaHesap) : null;
  const gecerliTakmaAdArama = arananTakmaAd && takmaAdGecerliMi(arananTakmaAd) ? arananTakmaAd : null;
  const [takmaAdSonuc, setTakmaAdSonuc] = useState({ ad: null, bilgi: null, hata: null });

  useEffect(() => {
    if (!gecerliTakmaAdArama) return undefined;
    let iptal = false;
    const zamanlayici = setTimeout(() => {
      apiAl(`/api/ben/takma-ad/${encodeURIComponent(gecerliTakmaAdArama)}`)
        .then((bilgi) => {
          if (!iptal) setTakmaAdSonuc({ ad: gecerliTakmaAdArama, bilgi, hata: null });
        })
        .catch((e) => {
          if (!iptal) setTakmaAdSonuc({ ad: gecerliTakmaAdArama, bilgi: null, hata: e.message });
        });
    }, 250);
    return () => {
      iptal = true;
      clearTimeout(zamanlayici);
    };
  }, [gecerliTakmaAdArama]);

  const guncelTakmaAd = gecerliTakmaAdArama && takmaAdSonuc.ad === gecerliTakmaAdArama ? takmaAdSonuc : null;
  const takmaAdSorgulaniyor = Boolean(gecerliTakmaAdArama && takmaAdSonuc.ad !== gecerliTakmaAdArama);
  const aliciBilgi = guncelTakmaAd?.bilgi ?? null;
  const aliciHata = guncelTakmaAd?.hata ?? null;

  const gonderimiBaslat = async (e) => {
    e.preventDefault();
    // Yeni havale gönderiminde önceki iptal bilgilendirmesi temizlenir.
    setIptalBilgisi(null);
    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) return setHata('Geçerli bir tutar girin (ör. 250 veya 250,50).');
    const hesapNo = (alici === BASKA_HESAP ? baskaHesap : alici).trim();
    if (!hesapNo) return setHata('Alıcı hesap numarasını veya @takmaad bilgisini girin.');
    if (await gonder('/api/ben/havale', { gonderen_hesap_id: vadesiz.id, alici_hesap_no: hesapNo, tutar_kurus: kurus, aciklama })) {
      setTutar('');
    }
  };

  // Onay bekleyen şüpheli havale işlemini onaylayıp gerçekleştirir.
  const bekleyeniOnayla = async () => {
    if (!sonuc?.bekleyen_id) return;
    setOnayIsleniyor(true);
    setHata(null);
    setIptalBilgisi(null);
    try {
      const yanit = await apiGonder(`/api/ben/bekleyen-islemler/${sonuc.bekleyen_id}/onayla`);
      setSonuc(yanit);
      await yenile();
    } catch (err) {
      setHata(err.message);
      await yenile();
    } finally {
      setOnayIsleniyor(false);
    }
  };

  // Onay bekleyen şüpheli havale işlemini iptal eder.
  const bekleyeniIptalEt = async () => {
    if (!sonuc?.bekleyen_id) return;
    setOnayIsleniyor(true);
    setHata(null);
    try {
      await apiGonder(`/api/ben/bekleyen-islemler/${sonuc.bekleyen_id}/iptal`);
      setSonuc(null);
      setIptalBilgisi('Bekleyen havale işlemi iptal edildi.');
      await yenile();
    } catch (err) {
      setHata(err.message);
      await yenile();
    } finally {
      setOnayIsleniyor(false);
    }
  };

  const onayBekliyor = sonuc?.karar === 'ONAY_BEKLIYOR' && sonuc?.bekleyen_id != null;
  // Havale sayfadaki karttan onaylanır, iptal edilir veya süresi dolarsa formdaki kutu kapanır.
  const kayit = onayBekliyor ? bekleyenler.find((b) => b.id === sonuc.bekleyen_id) : null;
  const sonuclandi = kayit != null && kayit.durum !== 'BEKLIYOR';
  useEffect(() => {
    if (sonuclandi) setSonuc(null);
  }, [sonuclandi, setSonuc]);

  return (
    <form onSubmit={gonderimiBaslat} className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Gönderen: Vadesiz hesap · kullanılabilir <span className="font-semibold">{gizliBicimle(gizli, kurusuBicimle(kullanilabilir(vadesiz)))}</span>
      </p>
      <Alan etiket="Alıcı">
        <select value={alici} onChange={(e) => setAlici(e.target.value)} className={girdiSinifi}>
          {ben.tanidiklar.map((t) => (
            <option key={t.id} value={t.hesap_no}>
              {t.ad} {t.soyad} ({t.hesap_no})
            </option>
          ))}
          <option value={BASKA_HESAP}>Başka hesap numarası veya @takmaad…</option>
        </select>
      </Alan>
      {/* Hesap numarası veya @takmaad girişi ve takma adın maskeli alıcı önizlemesi. */}
      {alici === BASKA_HESAP && (
        <div className="space-y-1.5">
          <Alan etiket="Hesap numarası veya @takmaad">
            <input
              placeholder="SIM-1000-000123 veya @takmaad"
              value={baskaHesap}
              onChange={(e) => setBaskaHesap(e.target.value)}
              aria-invalid={Boolean(aliciHata || hata)}
              aria-describedby={aliciHata ? 'havale-alici-hata' : undefined}
              className={`${girdiSinifi} font-mono`}
            />
          </Alan>
          {takmaAdSorgulaniyor && <p className="text-xs text-slate-500 dark:text-slate-400">Alıcı sorgulanıyor…</p>}
          {aliciBilgi && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
            >
              Alıcı: <span className="font-semibold">{aliciBilgi.alici_ad}</span>{' '}
              <span className="font-mono text-xs">({aliciBilgi.hesap_no})</span>
            </p>
          )}
          {aliciHata && (
            <p id="havale-alici-hata" role="alert" className="text-sm text-rose-700 dark:text-rose-300">
              {aliciHata}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TutarAlani deger={tutar} setDeger={setTutar} />
        <Alan etiket="Açıklama">
          <select value={aciklama} onChange={(e) => setAciklama(e.target.value)} className={girdiSinifi}>
            {ben.havale_aciklamalari.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </Alan>
      </div>
      {hata && <HataKutusu mesaj={hata} />}
      {/* Güvenlik kontrolüne takılan havale için uyarı ve onay/iptal adımı gösterilir. */}
      {onayBekliyor ? (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <p className="font-semibold">Bu işlem güvenlik kontrolüne takıldı ve onayınızı bekliyor</p>
          {sonuc.kural_sonuclari?.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {sonuc.kural_sonuclari.map((k) => (
                <li key={k.kural} title={etiket(KURALLAR, k.kural)}>
                  {k.mesaj}
                </li>
              ))}
            </ul>
          )}
          <p className="rounded-lg bg-amber-100/80 p-2.5 text-xs font-medium text-amber-950 dark:bg-amber-900/50 dark:text-amber-100">
            Banka sizi arayıp para göndermenizi asla istemez. Birinin yönlendirmesiyle işlem yapıyorsanız iptal edin.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={onayIsleniyor}
              onClick={bekleyeniOnayla}
              className={birincilDugme}
            >
              {onayIsleniyor ? 'İşleniyor…' : 'Onayla ve gönder'}
            </button>
            <button
              type="button"
              disabled={onayIsleniyor}
              onClick={bekleyeniIptalEt}
              className={ikincilDugme}
            >
              İptal et
            </button>
          </div>
        </div>
      ) : (
        <SonucKutusu sonuc={sonuc} />
      )}
      {iptalBilgisi && (
        <p
          role="status"
          className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
        >
          {iptalBilgisi}
        </p>
      )}
      <button type="submit" disabled={bekliyor || onayIsleniyor} className={birincilDugme}>
        {bekliyor ? 'Gönderiliyor…' : 'Gönder'}
      </button>
    </form>
  );
}

// Kredi veya sanal kartla alt sınırın üzerindeki harcamalarda taksit seçimi desteklenir.
function KartlaOde({ ben, yenile, ekstre = null }) {
  // Silinmiş (BLOKE) sanal kartlar seçim listesinden gizlenir; aktif sanal kart seçilebilir.
  const kartlar = ben.kartlar.filter((k) => (k.durum === 'AKTIF' || k.durum === 'BLOKE') && !(k.tur === 'SANAL' && k.durum === 'BLOKE'));
  const [kartId, setKartId] = useState(kartlar[0]?.id ?? '');
  const seciliKartId = kartlar.some((k) => String(k.id) === String(kartId)) ? kartId : (kartlar[0]?.id ?? '');
  const [kategori, setKategori] = useState('MARKET');
  const [isYerleri, setIsYerleri] = useState({});
  const [isYeriId, setIsYeriId] = useState('');
  const [tutar, setTutar] = useState('');
  // Seçili taksit sayısı (1 = peşin).
  const [taksit, setTaksit] = useState(1);
  const { bekliyor, sonuc, hata, setHata, gonder } = useGonderim(yenile);

  // Seçilen kategorinin iş yerleri bir kez yüklenir ve saklanır.
  useEffect(() => {
    if (isYerleri[kategori]) return undefined;
    let iptal = false;
    apiAl(`/api/is-yerleri?kategori=${kategori}`)
      .then((liste) => {
        if (!iptal) setIsYerleri((onceki) => ({ ...onceki, [kategori]: liste }));
      })
      .catch((e) => {
        if (!iptal) setHata(e.message);
      });
    return () => {
      iptal = true;
    };
  }, [kategori, isYerleri, setHata]);

  const liste = isYerleri[kategori] ?? [];
  const seciliYer = liste.some((y) => String(y.id) === String(isYeriId)) ? isYeriId : (liste[0]?.id ?? '');
  // Kredi veya sanal kart seçili ve tutar alt sınıra ulaşıyorsa taksit seçenekleri açılır.
  const seciliKart = kartlar.find((k) => String(k.id) === String(seciliKartId));
  const taksitSecenekleri = ekstre?.taksit_secenekleri ?? VARSAYILAN_TAKSIT_SECENEKLERI;
  const taksitEnAzKurus = ekstre?.taksit_en_az_kurus ?? VARSAYILAN_TAKSIT_EN_AZ;
  const girilenKurus = tutariKurusaCevir(tutar);
  const taksitUygun = Boolean(
    seciliKart && (seciliKart.tur === 'KREDI' || seciliKart.tur === 'SANAL') && girilenKurus !== null && girilenKurus >= taksitEnAzKurus,
  );
  const seciliTaksit = taksitUygun && (taksit === 1 || taksitSecenekleri.includes(taksit)) ? taksit : 1;

  const odemeyiBaslat = async (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) return setHata('Geçerli bir tutar girin (ör. 250 veya 250,50).');
    if (!seciliYer) return setHata('Bir iş yeri seçin.');
    // Koşul sağlanıyorsa seçilen taksit sayısı, aksi halde peşin (1) gönderilir.
    if (
      await gonder('/api/ben/kart-harcama', {
        kart_id: Number(seciliKartId),
        is_yeri_id: Number(seciliYer),
        tutar_kurus: kurus,
        taksit: taksitUygun ? seciliTaksit : 1,
      })
    ) {
      setTutar('');
      setTaksit(1);
    }
  };

  return (
    <form onSubmit={odemeyiBaslat} className="space-y-3">
      <Alan etiket="Kart">
        <select value={seciliKartId} onChange={(e) => setKartId(e.target.value)} className={girdiSinifi}>
          {kartlar.map((k) => (
            <option key={k.id} value={k.id}>
              {etiket(KART_TURLERI, k.tur)} {k.numara.slice(-4)}
              {k.durum === 'BLOKE' ? ' (kapalı)' : ''}
            </option>
          ))}
        </select>
      </Alan>
      <div className="grid gap-3 sm:grid-cols-2">
        <Alan etiket="Kategori">
          <select value={kategori} onChange={(e) => setKategori(e.target.value)} className={girdiSinifi}>
            {Object.entries(KATEGORILER)
              .filter(([kod]) => kod !== 'FATURA')
              .map(([kod, ad]) => (
                <option key={kod} value={kod}>
                  {ad}
                </option>
              ))}
          </select>
        </Alan>
        <Alan etiket="İş yeri">
          <select value={seciliYer} onChange={(e) => setIsYeriId(e.target.value)} className={girdiSinifi} disabled={!liste.length}>
            {liste.map((y) => (
              <option key={y.id} value={y.id}>
                {y.ad} · {y.sehir}
              </option>
            ))}
          </select>
        </Alan>
      </div>
      <TutarAlani deger={tutar} setDeger={setTutar} />
      {/* Taksite uygun kart ve tutarda aylık tutar önizlemeli taksit seçimi gösterilir. */}
      {taksitUygun && (
        <Alan etiket="Taksit">
          <select value={seciliTaksit} onChange={(e) => setTaksit(Number(e.target.value))} className={girdiSinifi}>
            <option value={1}>Peşin ({kurusuBicimle(girilenKurus)})</option>
            {taksitSecenekleri.map((n) => {
              const onizleme = aylikTaksitOnizleme(girilenKurus, n);
              // Kalan kuruşlar ilk taksite eklendiğinde toplam doğru okunsun diye ilk taksit ayrı yazılır.
              const metin = onizleme.farkliIlk
                ? `${n} taksit (ilk ${kurusuBicimle(onizleme.ilkTaksit)}, sonra ${n - 1} × ${kurusuBicimle(onizleme.digerTaksit)})`
                : `${n} taksit (${n} × ${kurusuBicimle(onizleme.digerTaksit)})`;
              return (
                <option key={n} value={n}>
                  {metin}
                </option>
              );
            })}
          </select>
        </Alan>
      )}
      {hata && <HataKutusu mesaj={hata} />}
      <SonucKutusu sonuc={sonuc} />
      <button type="submit" disabled={bekliyor} className={birincilDugme}>
        {bekliyor ? 'Ödeniyor…' : 'Öde'}
      </button>
    </form>
  );
}

// Kredi kartı borç ödeme formu Kartlar bölümünde de doğrudan kullanılabilmesi için dışa aktarıldı.
// Form doğrudan ödeme yapmak yerine girilen tutarla kart borcu ödeme sayfasına yönlendirir.
export function BorcOde({ ben }) {
  const kredi = ben.hesaplar.find((h) => h.tur === 'KREDI_KARTI');
  const vadesiz = ben.hesaplar.find((h) => h.tur === 'VADESIZ');
  const [tutar, setTutar] = useState('');
  const [hata, setHata] = useState(null);
  const navigate = useNavigate();
  const gizli = useGizli();
  if (!kredi) return <p className="text-sm text-slate-500">Kredi kartı hesabınız yok.</p>;
  const borc = 0 - kredi.bakiye_kurus; // "-0" yazılmasın diye tekli eksi yerine çıkarma

  const odemeyiBaslat = (e) => {
    e.preventDefault();
    const kurus = tutariKurusaCevir(tutar);
    if (kurus === null) return setHata('Geçerli bir tutar girin.');
    setHata(null);
    navigate(kartOdemeYolu('diger', kurus));
  };

  return (
    <form onSubmit={odemeyiBaslat} className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Güncel borç: <span className="font-semibold">{gizliBicimle(gizli, kurusuBicimle(borc))}</span> · Vadesiz hesaptan ödenir (bakiye{' '}
        {gizliBicimle(gizli, kurusuBicimle(vadesiz.bakiye_kurus))})
      </p>
      <TutarAlani deger={tutar} setDeger={setTutar} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={borc <= 0} className={birincilDugme}>
          Borcu öde
        </button>
        <button
          type="button"
          disabled={borc <= 0}
          onClick={() => setTutar((borc / 100).toFixed(2).replace('.', ','))}
          className="text-sm font-medium text-teal-700 underline disabled:opacity-50 dark:text-teal-400"
        >
          Tamamını yaz
        </button>
      </div>
      {borc <= 0 && <p className="text-sm text-slate-500">Ödenecek borcunuz yok.</p>}
      {hata && <HataKutusu mesaj={hata} />}
    </form>
  );
}

// Müşterinin yapabileceği işlemler. Her işlem bankanın kurallarından geçer; sonucu formun altında gösterilir.
// Seçili sekmeyi sayfa tutar; üstteki hızlı işlem düğmeleri de onu değiştirir.
// Ekstre taksit ayarları KartlaOde alt bileşenine iletilir.
export default function IslemFormlari({ ben, yenile, sekme, setSekme, bekleyenler, ekstre = null }) {
  return (
    <Kutu baslik="İşlem yap">
      <div role="tablist" className="mb-5 flex flex-wrap gap-1 rounded-3xl bg-slate-100 p-1 dark:bg-slate-800">
        {SEKMELER.map((s) => (
          <button
            key={s.kod}
            type="button"
            role="tab"
            aria-selected={sekme === s.kod}
            onClick={() => setSekme(s.kod)}
            className={`min-h-11 flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
              sekme === s.kod ? 'bg-white font-semibold dark:bg-slate-950' : 'font-medium text-slate-700 dark:text-slate-300'
            }`}
          >
            {s.ad}
          </button>
        ))}
      </div>
      {sekme === 'havale' && <ParaGonder ben={ben} yenile={yenile} bekleyenler={bekleyenler} />}
      {sekme === 'kart' && <KartlaOde ben={ben} yenile={yenile} ekstre={ekstre} />}
      {sekme === 'borc' && <BorcOde ben={ben} yenile={yenile} />}
    </Kutu>
  );
}
