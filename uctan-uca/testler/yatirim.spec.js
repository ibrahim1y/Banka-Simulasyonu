// Yatırım sayfası ve çerçevedeki platformla aktarım. Platformun yerine, aynı protokolü konuşan küçük bir
// sahte sayfa kullanılır. Arayüz VITE_YATIRIM_PLATFORMU_ADRESI=http://yatirim.test ile derlenmiş olmalıdır.
import { expect, hazirOlmasiniBekle, kutu, musteriOlustur, test } from './yardimcilar.js';

const PLATFORM = 'http://yatirim.test';

// Sahte platform hesapları sunucuda saklıyormuş gibi davranır: kayıtlar testteki nesnede, yatırım anahtarına göre tutulur.
const sayfa = (banka) => `<!doctype html><meta charset="utf-8"><h1>Sahte platform</h1><p id="ad"></p><script>
  const BANKA = ${JSON.stringify(banka)};
  let anahtar = null;
  const gonder = (m) => parent.postMessage({ kaynak: 'yatirim-platformu', surum: 1, ...m }, BANKA);
  addEventListener('message', async (o) => {
    if (o.origin !== BANKA || o.source !== parent) return;
    const { tur, kimlik, veri } = o.data;
    if (tur === 'TEMA') { document.title = veri.tema; return; }
    if (tur === 'HESAP_AC') { anahtar = veri.yatirimAnahtari; document.getElementById('ad').textContent = veri.ad; }
    const y = await (await fetch('/api/istek', { method: 'POST', body: JSON.stringify({ tur, veri, anahtar }) })).json();
    if (!y.sessiz) gonder({ tur: 'YANIT', kimlik, ...y });
  });
  gonder({ tur: 'HAZIR' });
</script>`;

const platformYaniti = (p, { tur, veri, anahtar }) => {
  p.anahtarlar.add(anahtar);
  const h = (p.hesaplar[anahtar] ??= { nakit: 0, islenen: [] });
  if (tur === 'HESAP_AC') return p.kapali ? { basarili: false, hata: 'Kişisel hesaplar şu an kapalı' } : { basarili: true, veri: {} };
  if (tur === 'BAKIYE_SOR') return { basarili: true, veri: { nakitKurus: h.nakit, cekilebilirKurus: h.nakit, portfoyDegeriKurus: 123400 } };
  const k = veri.aktarimKimligi;
  const islendi = h.islenen.includes(k);
  if (tur === 'AKTARIM_SOR') return { basarili: true, veri: { durum: islendi ? 'ISLENDI' : 'ISLENMEDI' } };
  if (tur === 'PARA_CEK' && !islendi && h.nakit < veri.tutarKurus) return { basarili: false, veri: { durum: 'ISLENMEDI' }, hata: 'Çekim onaylanmadı.' };
  if (!islendi && !p.cevapsiz) {
    h.islenen.push(k);
    h.nakit += tur === 'PARA_CEK' ? -veri.tutarKurus : veri.tutarKurus;
  }
  return p.sessiz || p.cevapsiz ? { sessiz: true } : { basarili: true, veri: { durum: 'ISLENDI' } };
};

let platform;
const tekHesap = () => Object.values(platform.hesaplar)[0] ?? { nakit: 0, islenen: [] };
// Özet bölümündeki hızlı işlem bağlantısıyla karışmasın diye üst menüdeki bağlantı kullanılır.
const yatirimiAc = (page) => page.getByRole('banner').getByRole('link', { name: 'Yatırım', exact: true }).click();
const bagli = (page) => expect(kutu(page, 'Yatırım hesabı').getByText('Bağlı', { exact: true })).toBeVisible();

test.beforeEach(async ({ request, context, page, baseURL }) => {
  platform = { hesaplar: {}, anahtarlar: new Set(), sessiz: false, cevapsiz: false, kapali: false };
  await hazirOlmasiniBekle(request);
  await context.route(`${PLATFORM}/**`, (yol) =>
    yol.request().url().endsWith('/api/istek')
      ? yol.fulfill({ json: platformYaniti(platform, yol.request().postDataJSON()) })
      : yol.fulfill({ contentType: 'text/html', body: sayfa(baseURL) }));
  await musteriOlustur(page);
  await yatirimiAc(page);
  const kapali = page.getByText('Yatırım platformu bağlı değil.');
  await expect(kapali.or(page.locator('iframe'))).toBeVisible();
  const baglantisiz = await kapali.isVisible();
  test.skip(baglantisiz && !process.env.CI, 'Arayüz platform adresi olmadan derlenmiş');
  expect(baglantisiz, 'Arayüz VITE_YATIRIM_PLATFORMU_ADRESI ile derlenmeli').toBe(false);
  await bagli(page);
});

const aktar = async (page, tutar, dugme) => {
  const kart = kutu(page, 'Yatırım hesabı');
  await kart.getByLabel('Aktarılacak tutar (TL)').fill(tutar);
  await kart.getByRole('button', { name: dugme }).click();
  return kart;
};

test('platform çerçevede açılır, gönderim ve çekim iki tarafta da işlenir', async ({ page, context }) => {
  const kart = await aktar(page, '5.000', 'Yatırım hesabına gönder');
  await expect(kart.getByRole('status')).toHaveText('Aktarım tamamlandı.');
  await expect(page.getByText('₺20.000,00').first()).toBeVisible();
  await kart.getByRole('button', { name: 'Bakiyeyi göster' }).click();
  await expect(kart).toContainText('₺5.000,00');
  // özet, nakit ve hisselerin toplamını gösterir
  await expect(kart).toContainText('₺6.234,00');

  await aktar(page, '1.500', 'Bankaya çek');
  await expect(kart.getByRole('status')).toHaveText('Aktarım tamamlandı.');
  await expect(page.getByText('₺21.500,00').first()).toBeVisible();
  // yeni sekme açılmaz
  expect(context.pages()).toHaveLength(1);
});

test('her müşteri kendi yatırım hesabını açar ve banka anahtarı platforma verilmez', async ({ page, browser, baseURL, context }) => {
  const bankaAnahtari = await page.evaluate(() => localStorage.getItem('banka_ziyaretci_anahtari'));
  const ilk = [...platform.anahtarlar];
  expect(ilk).toHaveLength(1);
  expect(ilk[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(ilk[0]).not.toBe(bankaAnahtari);

  // aynı müşteri yeniden açınca aynı hesap
  await page.reload();
  await bagli(page);
  expect([...platform.anahtarlar]).toEqual(ilk);

  // başka bir ziyaretçi başka hesap
  await aktar(page, '1.000', 'Yatırım hesabına gönder');
  await expect(kutu(page, 'Yatırım hesabı').getByRole('status')).toHaveText('Aktarım tamamlandı.');
  const digerBaglam = await browser.newContext({ baseURL, extraHTTPHeaders: { 'X-Forwarded-For': '10.200.0.1' } });
  await digerBaglam.route(`${PLATFORM}/**`, (yol) =>
    yol.request().url().endsWith('/api/istek')
      ? yol.fulfill({ json: platformYaniti(platform, yol.request().postDataJSON()) })
      : yol.fulfill({ contentType: 'text/html', body: sayfa(baseURL) }));
  const diger = await digerBaglam.newPage();
  await musteriOlustur(diger);
  await yatirimiAc(diger);
  await bagli(diger);
  await kutu(diger, 'Yatırım hesabı').getByRole('button', { name: 'Bakiyeyi göster' }).click();
  await expect(kutu(diger, 'Yatırım hesabı')).toContainText('₺1.234,00');
  expect(platform.anahtarlar.size).toBe(2);
  await digerBaglam.close();
  expect(context.pages()).toHaveLength(1);
});

// Tema düğmesi bankayı ve çerçevedeki platformu birlikte değiştirir, seçim hatırlanır.
test('koyu tema seçilir, platforma bildirilir ve hatırlanır', async ({ page }) => {
  const platformTemasi = () => page.frames().find((f) => f.url().startsWith(PLATFORM)).title();
  await expect.poll(platformTemasi).toBe('acik');
  await page.getByRole('button', { name: 'Koyu temaya geç' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'koyu');
  await expect.poll(platformTemasi).toBe('koyu');
  await page.reload();
  await bagli(page);
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'koyu');
  await expect.poll(platformTemasi).toBe('koyu');
  await page.getByRole('button', { name: 'Açık temaya geç' }).click();
  await expect.poll(platformTemasi).toBe('acik');
});

test('bankanın limiti aşılırsa platforma hiçbir şey gitmez', async ({ page }) => {
  const kart = await aktar(page, '300.000,01', 'Bankaya çek');
  await expect(kart.getByRole('status')).toContainText('Tek seferde en fazla');
  expect(tekHesap().islenen).toHaveLength(0);
});

test('platformda reddedilen çekim parayı oynatmaz', async ({ page }) => {
  const kart = await aktar(page, '100', 'Bankaya çek');
  await expect(kart.getByRole('status')).toContainText('Aktarım yapılmadı');
  await expect(page.getByText('₺25.000,00').first()).toBeVisible();
  await expect(kart.getByText('Bekleyen aktarımlar')).toHaveCount(0);
});

test('aktarım sürerken sayfadan çıkılırsa bekler, dönünce sürdürülür', async ({ page }) => {
  platform.sessiz = true;
  await aktar(page, '2.000', 'Yatırım hesabına gönder');
  await expect.poll(() => tekHesap().islenen.length).toBe(1);
  await page.getByRole('link', { name: 'Hesabım', exact: true }).click();
  await expect(page.getByText('₺23.000,00').first()).toBeVisible();

  platform.sessiz = false;
  await yatirimiAc(page);
  await bagli(page);
  const kart = kutu(page, 'Yatırım hesabı');
  await kart.getByRole('button', { name: 'Sürdür' }).click();
  await expect(kart.getByRole('status')).toHaveText('Aktarım tamamlandı.');
  await expect(kart.getByText('Bekleyen aktarımlar')).toHaveCount(0);
  expect(tekHesap().nakit).toBe(200_000);
  await expect(page.getByText('₺23.000,00').first()).toBeVisible();
});

test('hesap açılamazsa nedeni görünür, aktarım yapılamaz ve yeniden denenebilir', async ({ page }) => {
  platform.kapali = true;
  await page.reload();
  await expect(page.getByText('Kişisel hesaplar şu an kapalı')).toBeVisible();
  await expect(kutu(page, 'Yatırım hesabı').getByRole('button', { name: 'Bankaya çek' })).toBeDisabled();
  platform.kapali = false;
  await page.getByRole('button', { name: 'Yeniden dene' }).click();
  await bagli(page);
});

test('başka bir adresten gelen sahte onay kabul edilmez', async ({ page }) => {
  let kimlik;
  page.on('request', (i) => {
    if (i.url().endsWith('/yatirim/cek')) kimlik = i.postDataJSON().kimlik;
  });
  await aktar(page, '1.000', 'Yatırım hesabına gönder');
  const kart = kutu(page, 'Yatırım hesabı');
  await expect(kart.getByRole('status')).toHaveText('Aktarım tamamlandı.');
  platform.cevapsiz = true;
  await aktar(page, '50', 'Bankaya çek');
  await expect.poll(() => kimlik).toBeTruthy();
  await page.evaluate((k) => window.postMessage({ kaynak: 'yatirim-platformu', surum: 1, tur: 'YANIT', kimlik: k, basarili: true, veri: { durum: 'ISLENDI' } }, '*'), kimlik);
  await page.waitForTimeout(1000);
  await expect(page.getByText('₺24.000,00').first()).toBeVisible();
  await expect(kart.getByRole('button', { name: 'Onay bekleniyor…' })).toBeVisible();
});
