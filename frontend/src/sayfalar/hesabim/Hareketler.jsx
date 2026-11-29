import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';

// Müşterinin hesap hareketleri, yeniden eskiye. Reddedilen işlemler de listelenir ama bakiyeyi etkilemez.
export default function Hareketler({ hareketler, musteriId, dahaFazla, sonaGelindi, yukleniyor }) {
  return (
    <Kutu baslik="Hesap hareketleri">
      {hareketler.length === 0 ? (
        <p className="text-sm text-slate-500">Henüz hareket yok.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {hareketler.map((islem) => (
            <IslemSatiri key={islem.id} islem={islem} musteriId={musteriId} />
          ))}
        </ul>
      )}
      {!sonaGelindi && hareketler.length > 0 && (
        <button type="button" onClick={dahaFazla} disabled={yukleniyor} className={`${ikincilDugme} mt-3 w-full`}>
          {yukleniyor ? 'Yükleniyor…' : 'Daha eski hareketler'}
        </button>
      )}
    </Kutu>
  );
}
