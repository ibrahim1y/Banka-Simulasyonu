import { useSyncExternalStore } from 'react';

// Grafik renkleri. Açık ve koyu tema için ayrı seçilmiş adımlar; SVG özniteliklerine doğrudan verilir.
// Tek seri büyüklük gösterir (tek ton), uyarı ve ret durum renkleridir ve her zaman bir etiketle birlikte kullanılır.
const RENKLER = {
  acik: { seri: '#2a78d6', uyari: '#fab219', ret: '#d03b3b', izgara: '#e5e4e0', eksen: '#52514e', imlec: 'rgba(42,120,214,0.08)' },
  koyu: { seri: '#3987e5', uyari: '#fab219', ret: '#d03b3b', izgara: '#2e2e2c', eksen: '#c3c2b7', imlec: 'rgba(57,135,229,0.12)' },
};

const sorgu = () => window.matchMedia?.('(prefers-color-scheme: dark)');

const abone = (geriCagir) => {
  const m = sorgu();
  m?.addEventListener('change', geriCagir);
  return () => m?.removeEventListener('change', geriCagir);
};

// Sistem teması değişince grafikler de yeni renklerle yeniden çizilir.
export const useGrafikRenkleri = () => {
  const koyu = useSyncExternalStore(abone, () => Boolean(sorgu()?.matches), () => false);
  return koyu ? RENKLER.koyu : RENKLER.acik;
};
