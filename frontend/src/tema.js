import { useSyncExternalStore } from 'react';

// Açık ve koyu tema. Varsayılan açıktır; kullanıcının seçimi bu tarayıcıda hatırlanır. Seçili tema kök öğenin
// data-tema özniteliğindedir, Tailwind'in dark: sınıfları buna bakar (bkz. index.css).
const ANAHTAR = 'banka_tema';
const dinleyiciler = new Set();

const kayitli = () => {
  try {
    return localStorage.getItem(ANAHTAR) === 'koyu' ? 'koyu' : 'acik';
  } catch {
    return 'acik';
  }
};
let tema = kayitli();
const uygula = () => {
  document.documentElement.dataset.tema = tema;
};
uygula();

export const temaDegistir = () => {
  tema = tema === 'koyu' ? 'acik' : 'koyu';
  uygula();
  try {
    localStorage.setItem(ANAHTAR, tema);
  } catch {
    // depolama kapalıysa seçim yalnızca bu sayfa açıkken geçerlidir
  }
  dinleyiciler.forEach((d) => d());
};

const abone = (d) => {
  dinleyiciler.add(d);
  return () => dinleyiciler.delete(d);
};
// 'acik' veya 'koyu'
export const useTema = () => useSyncExternalStore(abone, () => tema);
