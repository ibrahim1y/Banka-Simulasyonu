import { useSyncExternalStore } from 'react';

// Bakiye gizleme. Açıkken bakiye, borç ve harcama tutarları yerine nokta gösterilir; kalabalık bir ortamda
// ekranı paylaşırken işe yarar. Seçim bu tarayıcıda hatırlanır.
const ANAHTAR = 'banka_bakiye_gizli';
const dinleyiciler = new Set();

const kayitli = () => {
  try {
    return localStorage.getItem(ANAHTAR) === '1';
  } catch {
    return false;
  }
};
let gizli = kayitli();

export const gizliDegistir = () => {
  gizli = !gizli;
  try {
    localStorage.setItem(ANAHTAR, gizli ? '1' : '0');
  } catch {
    // depolama kapalıysa seçim yalnızca bu sayfa açıkken geçerlidir
  }
  dinleyiciler.forEach((d) => d());
};

const abone = (d) => {
  dinleyiciler.add(d);
  return () => dinleyiciler.delete(d);
};
export const useGizli = () => useSyncExternalStore(abone, () => gizli);

export const MASKE = '••••••';
// Tutar gizliyse maske, değilse biçimlenmiş metin döner.
export const gizliBicimle = (gizliMi, metin) => (gizliMi ? MASKE : metin);
