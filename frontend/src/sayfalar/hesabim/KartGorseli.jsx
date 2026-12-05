// Projenin kendi temasıyla özgün banka, kredi ve sanal kart görseli bileşeni.
import { kartGorselBilgisi } from '../../kartlar.js';

export default function KartGorseli({ kart, kompakt = false }) {
  const gorsel = kartGorselBilgisi(kart);

  return (
    <div
      className={`relative overflow-hidden rounded-3xl text-white shadow-sm ${gorsel.arkaPlanSinifi} ${
        kompakt ? 'p-5' : 'p-5 sm:p-6'
      } ${gorsel.pasifGorunum ? 'opacity-75' : ''}`}
    >
      {/* Arka planda özgün geometrik ışık vurguları. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 size-36 rounded-full bg-white/10 blur-xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 -left-10 size-32 rounded-full bg-teal-300/10 blur-xl"
      />

      <div className="relative flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex flex-wrap items-center gap-1.5 font-semibold tracking-wide">
          <span>{gorsel.turEtiketi}</span>
          {gorsel.sanalMi && (
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">Yalnızca internet</span>
          )}
        </span>
        <span className="flex items-center gap-1.5">
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${gorsel.durum.rozetSinifi}`}>
            {gorsel.durum.etiket}
          </span>
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px]">Kurgusal</span>
        </span>
      </div>

      {/* Özgün çip simgesi ve maskeli kart numarası. */}
      <div className={kompakt ? 'mt-5' : 'mt-6 sm:mt-7'}>
        <div className="flex items-center justify-between gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-10 items-center justify-center rounded-lg border border-white/30 bg-white/15"
          >
            <span className="h-3.5 w-5 rounded-xs border border-white/40" />
          </span>
          <span className="text-[11px] tracking-widest uppercase text-white/70">Simülasyon</span>
        </div>
        <p className="mt-4 font-baslik text-lg tracking-wider tabular-nums sm:text-xl">{gorsel.maskeliNumara}</p>
      </div>

      <div className="relative mt-4 flex items-end justify-between gap-3 text-xs">
        <div>
          <p className="text-[11px] text-white/70">Son kullanma</p>
          <p className="font-mono font-semibold">{gorsel.sonKullanmaMetni}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-white/70">Son 4 hane</p>
          <p className="font-mono font-semibold">{gorsel.sonDort}</p>
        </div>
      </div>
    </div>
  );
}
