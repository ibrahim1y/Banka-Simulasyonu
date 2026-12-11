import { useState } from 'react';
import { birincilDugme, HataKutusu, ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';
import { tanitimiKur } from '../../tanitim.js';

// Henüz sanal müşterisi olmayan ziyaretçinin ilk ekranı.
export default function HosGeldin({ olustur, bekliyor, hata, not }) {
  // Hangi düğmeye basıldığı tutulur; "Oluşturuluyor…" yalnız onda yazar.
  const [secim, setSecim] = useState(null);
  const baslat = (hazirGecmis) => {
    setSecim(hazirGecmis ? 'hazir' : 'bos');
    olustur(hazirGecmis);
  };
  // tanıtım kurulumu; hazır geçmişli müşteriyi örnek verilerle doldurup turu başlatır.
  const [tanitimBekliyor, setTanitimBekliyor] = useState(false);
  const [ilerlemeMetni, setIlerlemeMetni] = useState('');
  const [tanitimHatasi, setTanitimHatasi] = useState(null);

  const mesgul = bekliyor || tanitimBekliyor;
  const gosterilecekHata = tanitimHatasi || hata;

  const tanitimiBaslat = async () => {
    setSecim('tanitim');
    setTanitimHatasi(null);
    setTanitimBekliyor(true);
    try {
      await tanitimiKur(setIlerlemeMetni);
      window.location.assign('/');
    } catch (h) {
      setTanitimHatasi(h.message);
      setTanitimBekliyor(false);
      setIlerlemeMetni('');
    }
  };
  return (
    <Kutu className="mx-auto max-w-2xl sm:p-10!">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Kendi sanal müşterini oluştur</h1>
      <p className="mt-4 leading-relaxed text-slate-600 dark:text-slate-300">
        Sana bankada kurgusal bir müşteri açılacak: 25.000 TL bakiyeli bir vadesiz hesap, bir banka kartı ve bir kredi kartı.
        Bu müşteriyle para gönderebilir, kartla alışveriş yapabilir ve işlemlerinin bankanın kurallarından nasıl geçtiğini görebilirsin.
        Diğer sanal müşteriler de zaman zaman sana para gönderir.
      </p>
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>Ad, e-posta, telefon veya şifre istenmez. Müşterinin adı da kurgusal olarak üretilir.</li>
        <li>Müşterine erişim anahtarı yalnızca bu tarayıcıda saklanır. Tarayıcı verilerini silersen müşterine yeniden ulaşamazsın.</li>
        <li>Hiçbir işlem gerçek değildir; gerçek para, gerçek hesap veya gerçek kart yoktur.</li>
      </ul>
      {/* İkinci seçenek, geçmişi dolu bir müşteriyle başlamaktır. */}
      <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        İstersen boş bir müşteri yerine <span className="font-semibold text-slate-900 dark:text-slate-100">hazır geçmişli</span> bir
        müşteriyle başlayabilirsin: simülasyonda aylardır yaşayan bir müşteri sana devredilir. Maaşları, market ve fatura ödemeleri,
        tanıdıklarından gelen havaleler ve kredi kartı ekstreleri hazır olur; maaşı yatmaya ve harcamaları sürmeye devam eder.
      </p>
      {not && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{not}</p>}
      {tanitimBekliyor && ilerlemeMetni && (
        <p role="status" className="mt-3 animate-pulse text-sm text-teal-700 dark:text-teal-300">
          {ilerlemeMetni}
        </p>
      )}
      {gosterilecekHata && (
        <div className="mt-3">
          <HataKutusu mesaj={gosterilecekHata} />
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={() => baslat(false)} disabled={mesgul} className={birincilDugme}>
          {bekliyor && secim === 'bos' ? 'Oluşturuluyor…' : 'Sanal müşterimi oluştur'}
        </button>
        <button type="button" onClick={() => baslat(true)} disabled={mesgul} className={ikincilDugme}>
          {bekliyor && secim === 'hazir' ? 'Hazırlanıyor…' : 'Hazır geçmişli müşteriyle başla'}
        </button>
        <button type="button" onClick={tanitimiBaslat} disabled={mesgul} className={ikincilDugme}>
          {tanitimBekliyor && secim === 'tanitim' ? 'Hazırlanıyor…' : '3 dakikalık tanıtımı başlat'}
        </button>
      </div>
    </Kutu>
  );
}
