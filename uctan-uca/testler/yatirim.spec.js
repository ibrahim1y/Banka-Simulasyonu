// Yatırım platformuyla aktarım, gerçek iki pencere arasında. Platformun yerine, aynı protokolü konuşan küçük bir
// sahte sayfa kullanılır. Arayüz VITE_YATIRIM_PLATFORMU_ADRESI=http://yatirim.test ile derlenmiş olmalıdır.
import { expect, hazirOlmasiniBekle, kutu, musteriOlustur, test } from './yardimcilar.js';

const PLATFORM = 'http://yatirim.test';

const sayfa = (banka) => `<!doctype html><meta charset="utf-8"><title>Sahte platform</title><h1>Sahte platform</h1><script>
  const BANKA = ${JSON.stringify(banka)};
  const oku = () => JSON.parse(localStorage.getItem('durum') || '{"nakit":0,"islenen":[],"sessiz":false,"reddet":false}');
  const yaz = (d) => localStorage.setItem('durum', JSON.stringify(d));
  const gonder = (m) => window.opener.postMessage({ kaynak: 'yatirim-platformu', surum: 1, ...m }, BANKA);
  addEventListener('message', (o) => {
    if (o.origin !== BANKA || o.source !== window.opener) return;
    const { tur, kimlik, veri } = o.data, d = oku();
    const yanit = (basarili, veri, hata) => { if (!d.sessiz) gonder({ tur: 'YANIT', kimlik, basarili, veri, hata }); };
    const k = veri.aktarimKimligi, var_ = d.islenen.includes(k);
    if (tur === 'BAKIYE_SOR') return yanit(true, { nakitKurus: d.nakit, cekilebilirKurus: d.nakit, portfoyDegeriKurus: 123400 });
    if (tur === 'AKTARIM_SOR') return yanit(true, { durum: var_ ? 'ISLENDI' : 'ISLENMEDI' });
    if (tur === 'PARA_CEK' && !var_ && (d.reddet || d.nakit < veri.tutarKurus)) return yanit(false, { durum: 'ISLENMEDI' }, 'Çekim onaylanmadı.');
    if (!var_) { d.islenen.push(k); d.nakit += tur === 'PARA_CEK' ? -veri.tutarKurus : veri.tutarKurus; yaz(d); }
    yanit(true, { durum: 'ISLENDI' });
  });
  gonder({ tur: 'HAZIR' });
</script>`;

test.beforeEach(async ({ request, context, page, baseURL }) => {
  await hazirOlmasiniBekle(request);
  await context.route(`${PLATFORM}/**`, (yol) => yol.fulfill({ contentType: 'text/html', body: sayfa(baseURL) }));
  await musteriOlustur(page);
  const bagli = await kutu(page, 'Yatırım hesabı').getByText('Bağlı', { exact: true }).isVisible();
  test.skip(!bagli && !process.env.CI, 'Arayüz platform adresi olmadan derlenmiş');
  expect(bagli, 'Arayüz VITE_YATIRIM_PLATFORMU_ADRESI ile derlenmeli').toBe(true);
});

const aktar = async (page, tutar, dugme) => {
  const kart = kutu(page, 'Yatırım hesabı');
  await kart.getByLabel('Aktarılacak tutar (TL)').fill(tutar);
  await kart.getByRole('button', { name: dugme }).click();
  return kart;
};
const platformPenceresi = (context) => context.pages().find((s) => s.url().startsWith(PLATFORM));
const platformAyari = (context, ayar) =>
  platformPenceresi(context).evaluate((a) => localStorage.setItem('durum', JSON.stringify({ ...oku(), ...a })), ayar);

test('gönderim ve çekim iki tarafta da işlenir', async ({ page, context }) => {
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
  expect(context.pages().filter((s) => s.url().startsWith(PLATFORM))).toHaveLength(1);
});

test('bankanın limiti aşılırsa platforma hiçbir şey gitmez', async ({ page, context }) => {
  const kart = await aktar(page, '300.000,01', 'Bankaya çek');
  await expect(kart.getByRole('status')).toContainText('Tek seferde en fazla');
  expect(await platformPenceresi(context).evaluate(() => oku().islenen.length)).toBe(0);
});

test('platformda reddedilen çekim parayı oynatmaz', async ({ page }) => {
  const kart = await aktar(page, '100', 'Bankaya çek');
  await expect(kart.getByRole('status')).toContainText('Aktarım yapılmadı');
  await expect(page.getByText('₺25.000,00').first()).toBeVisible();
  await expect(kart.getByText('Bekleyen aktarımlar')).toHaveCount(0);
});

test('pencere ortada kapanırsa aktarım bekler, sayfa yenilense de sürdürülür', async ({ page, context }) => {
  const kart = kutu(page, 'Yatırım hesabı');
  await kart.getByRole('button', { name: 'Bakiyeyi göster' }).click();
  await expect(kart).toContainText('Nakit');
  await platformAyari(context, { sessiz: true });
  await aktar(page, '2.000', 'Yatırım hesabına gönder');
  await expect.poll(() => platformPenceresi(context).evaluate(() => oku().islenen.length)).toBe(1);
  await platformAyari(context, { sessiz: false });
  await platformPenceresi(context).close();
  await expect(kart.getByRole('status')).toContainText('sonucu bilinmiyor');
  await expect(page.getByText('₺23.000,00').first()).toBeVisible();

  await page.reload();
  await kart.getByRole('button', { name: 'Sürdür' }).click();
  await expect(kart.getByRole('status')).toHaveText('Aktarım tamamlandı.');
  await expect(kart.getByText('Bekleyen aktarımlar')).toHaveCount(0);
  expect(await platformPenceresi(context).evaluate(() => oku().nakit)).toBe(200_000);
  await expect(page.getByText('₺23.000,00').first()).toBeVisible();
});

test('başka bir adresten gelen sahte onay kabul edilmez', async ({ page, context }) => {
  const kart = kutu(page, 'Yatırım hesabı');
  await kart.getByRole('button', { name: 'Bakiyeyi göster' }).click();
  await expect(kart).toContainText('Nakit');
  await platformAyari(context, { sessiz: true });
  let kimlik;
  page.on('request', (i) => {
    if (i.url().endsWith('/yatirim/cek')) kimlik = i.postDataJSON().kimlik;
  });
  await aktar(page, '50', 'Bankaya çek');
  await expect.poll(() => kimlik).toBeTruthy();
  await page.evaluate((k) => window.postMessage({ kaynak: 'yatirim-platformu', surum: 1, tur: 'YANIT', kimlik: k, basarili: true, veri: { durum: 'ISLENDI' } }, '*'), kimlik);
  await page.waitForTimeout(1000);
  await expect(page.getByText('₺25.000,00').first()).toBeVisible();
  await expect(kart.getByRole('button', { name: 'Onay bekleniyor…' })).toBeVisible();
});
