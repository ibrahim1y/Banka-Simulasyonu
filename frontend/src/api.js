// Sunucuyla konuşan tek yer. Ziyaretçi anahtarı tarayıcıda saklanır ve her istekte başlıkla gönderilir.

const ANAHTAR = 'banka_ziyaretci_anahtari';

// Gizli pencere veya kapalı site verisi gibi durumlarda tarayıcı depolaması hata verebilir; uygulama yine çalışmalı.
export const anahtariOku = () => {
  try {
    return localStorage.getItem(ANAHTAR);
  } catch {
    return null;
  }
};

export const anahtariYaz = (anahtar) => {
  try {
    if (anahtar) localStorage.setItem(ANAHTAR, anahtar);
    else localStorage.removeItem(ANAHTAR);
  } catch {
    // depolama kullanılamıyorsa anahtar yalnızca bu sayfa açıkken geçerli olur
  }
};

export class ApiHatasi extends Error {
  constructor(durum, mesaj) {
    super(mesaj);
    this.durum = durum;
  }
}

// FastAPI doğrulama hatalarında detail bir liste olarak gelir; ilk mesaj gösterilir.
export const hataMesaji = (govde, durum) => {
  const detay = govde?.detail;
  if (typeof detay === 'string') return detay;
  if (Array.isArray(detay) && detay[0]?.msg) return detay[0].msg;
  if (durum === 429) return 'Çok fazla istek gönderildi, biraz sonra tekrar deneyin.';
  if (durum >= 500) return 'Sunucuya ulaşılamadı. Site uykudan uyanıyor olabilir, biraz sonra tekrar deneyin.';
  return 'Beklenmeyen bir hata oluştu.';
};

const istek = async (yol, secenekler = {}) => {
  const basliklar = { ...secenekler.headers };
  const anahtar = anahtariOku();
  if (anahtar) basliklar['X-Ziyaretci-Anahtar'] = anahtar;
  if (secenekler.body !== undefined) basliklar['Content-Type'] = 'application/json';
  let yanit;
  try {
    yanit = await fetch(yol, { ...secenekler, headers: basliklar });
  } catch {
    throw new ApiHatasi(0, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.');
  }
  if (yanit.status === 204) return null;
  const govde = await yanit.json().catch(() => null);
  if (!yanit.ok) throw new ApiHatasi(yanit.status, hataMesaji(govde, yanit.status));
  return govde;
};

export const apiAl = (yol) => istek(yol);
export const apiGonder = (yol, govde) => istek(yol, { method: 'POST', body: govde === undefined ? undefined : JSON.stringify(govde) });
