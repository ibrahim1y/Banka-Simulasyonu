import { gunBasligi } from '../../bicim.js';
import IslemSatiri from '../../bilesenler/IslemSatiri.jsx';
import { ikincilDugme, Kutu } from '../../bilesenler/ortak.jsx';

// Hareketler güne göre başlıklanır.
const gunlereBol = (hareketler) => {
  const gunler = [];
  for (const h of hareketler) {
    const baslik = gunBasligi(h.zaman);
    if (gunler.at(-1)?.baslik !== baslik) gunler.push({ baslik, liste: [] });
    gunler.at(-1).liste.push(h);
  }
  return gunler;
};

// Müşterinin hesap hareketleri, yeniden eskiye. Reddedilen işlemler de listelenir ama bakiyeyi etkilemez.
// etiketDegisti ve etiketAdlari gider etiketleme için satırlara iletilir.
export default function Hareketler({ hareketler, musteriId, dahaFazla, sonaGelindi, yukleniyor, etiketDegisti, etiketAdlari }) {
  return (
    <Kutu baslik="Hesap hareketleri">
      {hareketler.length === 0 ? (
        <p className="text-sm text-slate-500">Henüz hareket yok.</p>
      ) : (
        gunlereBol(hareketler).map((gun) => (
          <div key={gun.liste[0].id} className="mb-4 last:mb-0">
            <h3 className="text-sm font-semibold text-slate-600 dark:text-slate-400">{gun.baslik}</h3>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {gun.liste.map((islem) => (
                <IslemSatiri key={islem.id} islem={islem} musteriId={musteriId} etiketDegisti={etiketDegisti} etiketAdlari={etiketAdlari} />
              ))}
            </ul>
          </div>
        ))
      )}
      {!sonaGelindi && hareketler.length > 0 && (
        <button type="button" onClick={dahaFazla} disabled={yukleniyor} className={`${ikincilDugme} mt-3 w-full`}>
          {yukleniyor ? 'Yükleniyor…' : 'Daha eski hareketler'}
        </button>
      )}
    </Kutu>
  );
}
