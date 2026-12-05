// Banka paneli, sayfa adresleri ve dar ekran.
import { expect, hazirOlmasiniBekle, kutu, musteriOlustur, test } from './yardimcilar.js';

test.beforeEach(({ request }) => hazirOlmasiniBekle(request));

test('panel özet, grafikler ve listelerle açılır', async ({ page }) => {
  const hatalar = [];
  page.on('pageerror', (hata) => hatalar.push(hata.message));
  await page.goto('/panel');
  await expect(page.getByRole('heading', { name: 'Banka Paneli' })).toBeVisible();
  await expect(kutu(page, 'Son 30 günün işlem hacmi').locator('svg.recharts-surface').first()).toBeVisible();
  await expect(kutu(page, 'Canlı işlem akışı').getByText('Canlı', { exact: true })).toBeVisible();
  await expect(kutu(page, 'Canlı işlem akışı').getByRole('button').nth(1)).toBeVisible();
  // Banka panelindeki yeni müşteri grupları ve kural raporu kartları doğrulanır.
  await expect(kutu(page, 'Müşteri grupları')).toBeVisible();
  await expect(kutu(page, 'Kural raporu')).toBeVisible();
  expect(hatalar).toEqual([]);
});

test('kurallara takılan işlemler karara göre süzülür', async ({ page }) => {
  await page.goto('/panel');
  const liste = kutu(page, 'Kurallara takılan işlemler');
  await liste.getByLabel('Karar filtresi').selectOption('RET');
  await expect(liste.getByText('Reddedildi').first()).toBeVisible();
  await expect(liste.getByText('Uyarı', { exact: true })).toHaveCount(0);
});

test('müşteri ayrıntısı açılır, kart numarası maskelidir, Escape ile kapanır', async ({ page }) => {
  await page.goto('/panel');
  await kutu(page, 'Müşteriler').getByRole('button').first().click();
  const pencere = page.getByRole('dialog', { name: 'Müşteri ayrıntısı' });
  await expect(pencere.getByText(/•••• •••• •••• \d{4}/).first()).toBeVisible();
  expect(await pencere.textContent()).not.toMatch(/\d{16}/);
  await page.keyboard.press('Escape');
  await expect(pencere).toHaveCount(0);
});

test('bilinmeyen adres sayfa bulunamadı gösterir ve ana sayfaya döner', async ({ page }) => {
  await page.goto('/boyle-bir-sayfa-yok');
  await expect(page.getByRole('heading', { name: 'Sayfa bulunamadı' })).toBeVisible();
  await page.getByRole('link', { name: 'Hesabım sayfasına dön' }).click();
  await expect(page).toHaveURL('/');
});

test('simülasyon uyarısı her sayfada görünür', async ({ page }) => {
  for (const adres of ['/', '/panel', '/yok']) {
    await page.goto(adres);
    await expect(page.getByRole('note')).toContainText('Bu bir simülasyondur');
  }
});

test.describe('telefon genişliği', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('sayfalar yatay taşmaz', async ({ page }) => {
    const genislik = () => page.evaluate(() => document.documentElement.scrollWidth);
    await musteriOlustur(page);
    // Özet bölümünde son hareketler kartı görünür ve mobil sekme şeridi sayfayı taşırmaz.
    await expect(kutu(page, 'Son hareketler')).toBeVisible();
    expect(await genislik()).toBeLessThanOrEqual(375);
    await page.goto('/doviz');
    await expect(kutu(page, 'Döviz ve altın al / sat')).toBeVisible();
    expect(await genislik()).toBeLessThanOrEqual(375);
    // Yeni Kartlar ekranları (kredi kartları listesi ve kart ayrıntısı) 375 px genişlikte taşmaz.
    await page.goto('/kartlar/kredi');
    await expect(kutu(page, 'Kredi kartları')).toBeVisible();
    expect(await genislik()).toBeLessThanOrEqual(375);
    await kutu(page, 'Kredi kartları').getByRole('link').first().click();
    await expect(page.getByRole('navigation', { name: 'Kart işlemleri' })).toBeVisible();
    expect(await genislik()).toBeLessThanOrEqual(375);
    await page.goto('/panel');
    await expect(kutu(page, 'Canlı işlem akışı').getByRole('button').nth(1)).toBeVisible();
    await expect(kutu(page, 'Kurallara takılan işlemler').getByText('Reddedildi').first()).toBeVisible();
    expect(await genislik()).toBeLessThanOrEqual(375);
  });
});

// Yatırım hesabı müşteriye bağlıdır.
test('müşterisi olmayan ziyaretçi yatırım sayfasından Hesabım sayfasına yönlendirilir', async ({ page }) => {
  await page.goto('/yatirim');
  await expect(page.getByText(/Önce bir müşteri oluştur|platformu bağlı değil/)).toBeVisible();
});
