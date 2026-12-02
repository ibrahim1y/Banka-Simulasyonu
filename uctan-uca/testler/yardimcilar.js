import { expect, test as temel } from '@playwright/test';

let adresSayaci = 0;

// Sunucu bir adresten saatte en fazla 3 müşteri açılmasına izin verir. Her test farklı bir ziyaretçiyi temsil ettiği
// için kendi adresinden geliyormuş gibi gösterilir.
export const test = temel.extend({
  extraHTTPHeaders: async ({ browserName }, kullan, bilgi) => {
    adresSayaci += 1;
    await kullan({ 'X-Forwarded-For': `10.${bilgi.workerIndex}.${browserName.length}.${adresSayaci}` });
  },
});

export { expect };

export const hazirOlmasiniBekle = async (request) => {
  await expect
    .poll(async () => (await (await request.get('/api/durum')).json()).hazir, { timeout: 50_000, intervals: [1000] })
    .toBe(true);
};

export const musteriOlustur = async (page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sanal müşterimi oluştur' }).click();
  await expect(page.getByRole('heading', { name: /^Merhaba, / })).toBeVisible();
};

// Başlığıyla bulunan kutu (kart) bileşeni.
export const kutu = (page, baslik) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: baslik, exact: true }) });

export const anahtar = (page) => page.evaluate(() => localStorage.getItem('banka_ziyaretci_anahtari'));
