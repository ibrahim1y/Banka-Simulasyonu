import { useTema } from './tema.js';

// Grafik renkleri. Açık ve koyu tema için ayrı seçilmiş adımlar; SVG özniteliklerine doğrudan verilir.
// Tek seri büyüklük gösterir (tek ton), uyarı ve ret durum renkleridir ve her zaman bir etiketle birlikte kullanılır.
const RENKLER = {
  acik: { seri: '#14735d', uyari: '#fab219', ret: '#d03b3b', izgara: '#e5e4e0', eksen: '#52514e', imlec: 'rgba(20,115,93,0.08)', seriAcik: '#9fcfbd' },
  koyu: { seri: '#3fa482', uyari: '#fab219', ret: '#d03b3b', izgara: '#2e2e2c', eksen: '#c3c2b7', imlec: 'rgba(63,164,130,0.14)', seriAcik: '#2b5e4d' },
};

// seriAcik, aynı tonun açığıdır; iki seriyi (gelir ve gider) yan yana gösterirken ikincisi içindir.
// Tema değişince grafikler de yeni renklerle yeniden çizilir.
export const useGrafikRenkleri = () => (useTema() === 'koyu' ? RENKLER.koyu : RENKLER.acik);
