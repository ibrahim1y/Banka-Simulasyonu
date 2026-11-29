import { birincilDugme, HataKutusu, Kutu } from '../../bilesenler/ortak.jsx';

// Henüz sanal müşterisi olmayan ziyaretçinin ilk ekranı.
export default function HosGeldin({ olustur, bekliyor, hata, not }) {
  return (
    <Kutu className="mx-auto max-w-xl">
      <h1 className="text-2xl font-bold">Kendi sanal müşterini oluştur</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        Sana bankada kurgusal bir müşteri açılacak: 25.000 TL bakiyeli bir vadesiz hesap, bir banka kartı ve bir kredi kartı.
        Bu müşteriyle para gönderebilir, kartla alışveriş yapabilir ve işlemlerinin bankanın kurallarından nasıl geçtiğini görebilirsin.
        Diğer sanal müşteriler de zaman zaman sana para gönderir.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>Ad, e-posta, telefon veya şifre istenmez. Müşterinin adı da kurgusal olarak üretilir.</li>
        <li>Müşterine erişim anahtarı yalnızca bu tarayıcıda saklanır. Tarayıcı verilerini silersen müşterine yeniden ulaşamazsın.</li>
        <li>Hiçbir işlem gerçek değildir; gerçek para, gerçek hesap veya gerçek kart yoktur.</li>
      </ul>
      {not && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">{not}</p>}
      {hata && (
        <div className="mt-3">
          <HataKutusu mesaj={hata} />
        </div>
      )}
      <button type="button" onClick={olustur} disabled={bekliyor} className={`${birincilDugme} mt-4`}>
        {bekliyor ? 'Oluşturuluyor…' : 'Sanal müşterimi oluştur'}
      </button>
    </Kutu>
  );
}
