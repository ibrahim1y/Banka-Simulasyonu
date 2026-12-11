// Serbest çalışanların tek gelir kaynağına bağımlılığını ve buna göre tampon haftası hedefini gösterir.
import { Kutu } from '../../bilesenler/ortak.jsx';

const haftayiBicimle = (hafta) =>
  hafta.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export default function SerbestBagimlilik({ bagimlilik, tamponHaftaOnda = 0 }) {
  if (!bagimlilik) return null;

  const {
    degerlendirildi = false,
    tahsilat_sayisi: tahsilatSayisi = 0,
    kaynak_sayisi: kaynakSayisi = 0,
    en_buyuk_kaynak: enBuyukKaynak = null,
    pay_onbinde: payOnbinde = 0,
    tampon_hedef_hafta: hedefHafta = 6,
    esikler = [
      { pay_onbinde: 8000, hafta: 10 },
      { pay_onbinde: 6000, hafta: 8 },
    ],
    en_az_tahsilat: enAzTahsilat = 3,
  } = bagimlilik;

  const uyari = degerlendirildi && hedefHafta > 6;
  const payYuzde = Math.min(100, Math.max(0, Math.round(payOnbinde / 100)));
  const mevcutHafta = Math.max(0, Number(tamponHaftaOnda || 0)) / 10;
  const hedefeUlasildi = mevcutHafta >= hedefHafta;
  const kalanHafta = Math.max(0, hedefHafta - mevcutHafta);

  const siraliEsikler = [...esikler].sort((a, b) => a.pay_onbinde - b.pay_onbinde);

  return (
    <Kutu
      baslik="Gelir bağımlılığı"
      sag={
        <span
          className={
            uyari
              ? 'rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
              : 'rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-900/50 dark:text-teal-200'
          }
        >
          Hedef: {hedefHafta} hafta
        </span>
      }
    >
      {!degerlendirildi ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Son 6 ayda en az {enAzTahsilat} gelir kaydı olunca gelirinizin kaç kaynağa dağıldığı ölçülür. Şimdilik tampon hedefi {hedefHafta} hafta.
            </p>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
              <span>Son 6 aydaki gelir kaydı</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {tahsilatSayisi} / {enAzTahsilat} kayıt
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full rounded-full bg-teal-600 transition-all dark:bg-teal-500"
                style={{ width: `${Math.min(100, Math.round((tahsilatSayisi / Math.max(enAzTahsilat, 1)) * 100))}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-teal-50/70 px-4 py-3 text-sm dark:bg-teal-950/30">
            <span className="text-slate-600 dark:text-slate-300">Mevcut tampon</span>
            <span className="font-semibold text-teal-800 tabular-nums dark:text-teal-200">
              {haftayiBicimle(mevcutHafta)} / {hedefHafta} hafta
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              className={
                uyari
                  ? 'rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/70 dark:bg-amber-950/40'
                  : 'rounded-2xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-900/70 dark:bg-teal-950/40'
              }
            >
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Tampon hedefi</p>
              <p
                className={
                  uyari
                    ? 'mt-1 text-2xl font-bold text-amber-900 tabular-nums dark:text-amber-200'
                    : 'mt-1 text-2xl font-bold text-teal-800 tabular-nums dark:text-teal-200'
                }
              >
                {hedefHafta} hafta
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Mevcut tampon</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {haftayiBicimle(mevcutHafta)} hafta
              </p>
              <p
                className={
                  hedefeUlasildi
                    ? 'mt-1 text-xs font-medium text-teal-700 dark:text-teal-300'
                    : uyari
                      ? 'mt-1 text-xs font-medium text-amber-800 dark:text-amber-300'
                      : 'mt-1 text-xs font-medium text-slate-600 dark:text-slate-400'
                }
              >
                {hedefeUlasildi ? 'Hedefe ulaşıldı' : `Hedefe ${haftayiBicimle(kalanHafta)} hafta kaldı`}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Gelir dağılımı</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {kaynakSayisi} kaynak
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                Son 6 ayda {tahsilatSayisi} gelir kaydı
              </p>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                En büyük kaynak: <span className="font-semibold text-slate-900 dark:text-white">{enBuyukKaynak || 'Belirtilmemiş'}</span>
              </span>
              <span
                className={
                  uyari
                    ? 'shrink-0 font-bold text-amber-800 tabular-nums dark:text-amber-300'
                    : 'shrink-0 font-bold text-teal-700 tabular-nums dark:text-teal-300'
                }
              >
                %{payYuzde}
              </span>
            </div>

            <div className="relative h-4 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={
                  uyari
                    ? 'h-full rounded-full bg-amber-500 transition-all dark:bg-amber-400'
                    : 'h-full rounded-full bg-teal-600 transition-all dark:bg-teal-500'
                }
                style={{ width: `${payYuzde}%` }}
              />
              {siraliEsikler.map((esik) => {
                const esikYuzde = Math.round(esik.pay_onbinde / 100);
                return (
                  <span
                    key={esik.pay_onbinde}
                    title={`%${esikYuzde} eşiği (${esik.hafta} hafta)`}
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-slate-600/80 dark:bg-slate-300/80"
                    style={{ left: `${esikYuzde}%` }}
                  />
                );
              })}
            </div>

            <div className="relative mt-1.5 h-4 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span className="absolute left-0">%0</span>
              {siraliEsikler.map((esik) => {
                const esikYuzde = Math.round(esik.pay_onbinde / 100);
                return (
                  <span
                    key={esik.pay_onbinde}
                    className="absolute -translate-x-1/2 whitespace-nowrap font-medium text-slate-600 dark:text-slate-300"
                    style={{ left: `${esikYuzde}%` }}
                  >
                    %{esikYuzde} ({esik.hafta} hf)
                  </span>
                );
              })}
              <span className="absolute right-0">%100</span>
            </div>
          </div>
        </div>
      )}

      <p className="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Gelirin %60&apos;ından fazlası tek kaynaktan geliyorsa tampon hedefi 8, %80&apos;inden fazlasıysa 10 haftaya çıkar; o kaynak gecikirse maaşınız aksamasın diye.
      </p>
    </Kutu>
  );
}
