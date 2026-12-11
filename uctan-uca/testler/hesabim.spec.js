// Ziyaretçinin kendi müşterisiyle yaptığı işlemler.
import { anahtar, expect, hazirOlmasiniBekle, kutu, musteriOlustur, test } from './yardimcilar.js';

test.beforeEach(({ request }) => hazirOlmasiniBekle(request));

// Hesabım alt bölümleri arasında sol menüden geçiş yapan yardımcı.
const bolumeGit = (page, ad) =>
  page.getByRole('navigation', { name: 'Hesabım bölümleri' }).getByRole('link', { name: ad, exact: true }).click();

const havale = async (page, tutar) => {
  // İşlem formları Ödemeler bölümüne taşındığı için önce o bölüme geçilir.
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByLabel('Tutar (TL)').fill(tutar);
  await form.getByRole('button', { name: 'Gönder', exact: true }).click();
  return form.getByRole('status');
};

test('müşteri açılır, sayfa yenilenince aynı müşteri geri gelir', async ({ page }) => {
  await musteriOlustur(page);
  await expect(page.getByText('₺25.000,00').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Bildirimler/ })).toContainText('1');
  const isim = await page.getByRole('heading', { level: 1 }).textContent();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(isim);
});

test('havale onaylanır, bakiye düşer ve panelde görünür', async ({ page }) => {
  await musteriOlustur(page);
  const isim = (await page.getByRole('heading', { level: 1 }).textContent()).replace('Merhaba, ', '').trim();
  await expect(await havale(page, '1.234,56')).toContainText('İşlem onaylandı.');
  await expect(page.getByText('₺23.765,44').first()).toBeVisible();
  // Tüm hesap hareketleri Hesaplar bölümünde listelenir.
  await bolumeGit(page, 'Hesaplar');
  // Hareket listesi kapalı başlar.
  await kutu(page, 'Hesap hareketleri').getByRole('button', { name: 'Göster' }).click();
  await expect(kutu(page, 'Hesap hareketleri')).toContainText('₺1.234,56');

  await page.getByRole('link', { name: 'Banka Paneli' }).click();
  await expect(kutu(page, 'Canlı işlem akışı')).toContainText('₺1.234,56');
  await page.getByLabel('Müşteri ara').fill(isim);
  const satir = kutu(page, 'Müşteriler').getByRole('button').filter({ hasText: 'ziyaretçi' });
  await expect(satir.first()).toContainText(isim);
});

test('bakiyeyi aşan havale reddedilir ve para hareket etmez', async ({ page }) => {
  await musteriOlustur(page);
  const sonuc = await havale(page, '30.000');
  await expect(sonuc).toContainText('İşlem reddedildi.');
  await expect(sonuc).toContainText('Yetersiz bakiye');
  await expect(page.getByText('₺25.000,00').first()).toBeVisible();
  // Reddedilen işlem kaydı Hesaplar bölümündeki hareket listesinde doğrulanır.
  await bolumeGit(page, 'Hesaplar');
  // Hareket listesi kapalı başlar.
  await kutu(page, 'Hesap hareketleri').getByRole('button', { name: 'Göster' }).click();
  await expect(kutu(page, 'Hesap hareketleri')).toContainText('Reddedildi');
});

test('geçersiz tutar sunucuya gönderilmeden uyarılır', async ({ page }) => {
  await musteriOlustur(page);
  // İşlem yap kartı Ödemeler bölümündedir.
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  let gonderildi = false;
  page.on('request', (istek) => {
    gonderildi ||= istek.url().endsWith('/api/ben/havale');
  });
  await form.getByLabel('Tutar (TL)').fill('on lira');
  await form.getByRole('button', { name: 'Gönder', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Geçerli bir tutar girin');
  expect(gonderildi).toBe(false);
});

test('kapatılan kartla ödeme reddedilir, açılınca onaylanır', async ({ page }) => {
  await musteriOlustur(page);
  // Kart kapatma/açma Kartlar bölümünde, kartla ödeme Ödemeler bölümünde yapılır.
  // Yeni kartlar akışında banka kartı seçilip Kart ayarları alt ekranından onay penceresiyle kapatılır.
  await bolumeGit(page, 'Kartlar');
  await page.getByRole('navigation', { name: 'Kart türleri' }).getByRole('link', { name: 'Banka kartları', exact: true }).click();
  await kutu(page, 'Banka kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Kart ayarları/ }).click();
  await page.getByRole('button', { name: 'Kartı kapat', exact: true }).click();
  const kapatPenceresi = page.getByRole('alertdialog', { name: 'Kartı kullanıma kapat' });
  await expect(kapatPenceresi).toBeVisible();
  await kapatPenceresi.getByRole('button', { name: 'Kartı kapat', exact: true }).click();
  await expect(kapatPenceresi).toHaveCount(0);
  await expect(page.getByText('Kullanıma kapalı').first()).toBeVisible();

  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  await form.getByLabel('Tutar (TL)').fill('50');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('Kart kullanıma kapalı');

  await bolumeGit(page, 'Kartlar');
  await page.getByRole('navigation', { name: 'Kart türleri' }).getByRole('link', { name: 'Banka kartları', exact: true }).click();
  await kutu(page, 'Banka kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Kart ayarları/ }).click();
  await page.getByRole('button', { name: 'Kartı aç', exact: true }).click();
  await expect(page.getByText('Kullanıma kapalı')).toHaveCount(0);

  await bolumeGit(page, 'Ödemeler');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  await form.getByLabel('Tutar (TL)').fill('50');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('İşlem onaylandı.');

  await bolumeGit(page, 'Özet');
  await expect(page.getByText('₺24.950,00').first()).toBeVisible();
});

test('kredi kartı borcu oluşur ve ödenir', async ({ page }) => {
  await musteriOlustur(page);
  // Kart harcaması ve kredi kartı borç ödemesi Ödemeler bölümünde yapılır.
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  const kart = form.getByRole('combobox').first();
  await kart.selectOption({ value: await kart.locator('option', { hasText: 'Kredi kartı' }).getAttribute('value') });
  await form.getByLabel('Tutar (TL)').fill('400');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('İşlem onaylandı.');

  await form.getByRole('tab', { name: 'Kart borcu öde' }).click();
  await expect(form).toContainText('Güncel borç: ₺400,00');
  await form.getByRole('button', { name: 'Tamamını yaz' }).click();
  // Kart borcu ödemesi artık ayrı ödeme sayfasında özetlenip onaylanır.
  await form.getByRole('button', { name: 'Borcu öde' }).click();
  await expect(page).toHaveURL(/\/kartlar\/borc-ode/);
  await expect(page.getByRole('heading', { name: 'Kart borcu ödeme', level: 1 })).toBeVisible();
  const ozet = kutu(page, 'Ödeme özeti');
  await expect(ozet).toContainText('Toplam borç');
  await expect(ozet).toContainText('Ödenecek tutar');
  await expect(ozet).toContainText('Ödeme sonrası kalan borç');
  await expect(ozet).toContainText('Ödemenin yapılacağı hesap');
  await expect(ozet).toContainText('₺400,00');
  await expect(ozet).toContainText('₺0,00');

  await page.getByRole('button', { name: 'Onayla', exact: true }).click();
  const sonuc = page.getByRole('status');
  await expect(sonuc).toContainText('Ödeme tamamlandı');
  await expect(sonuc).toContainText('₺400,00');
  await expect(sonuc).toContainText('₺0,00');

  await page.getByRole('link', { name: 'Kartlara dön', exact: true }).first().click();
  // Ödeme sonrası Kartlara dön bağlantısı /kartlar/kredi ekranına gider.
  await expect(page).toHaveURL(/\/kartlar\/kredi$/);
  await expect(page.getByText('₺0,00').first()).toBeVisible();
  await bolumeGit(page, 'Özet');
  await expect(page.getByText('₺24.600,00').first()).toBeVisible();
});

// Bakiyeyi aşan başka tutar girilince uygulama içi uyarı gösterildiği ve Onayla düğmesinin pasif olduğu sınanır.
test('kart borcu ödemede bakiyeyi aşan tutar uyarılır ve Onayla pasif kalır', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  const kart = form.getByRole('combobox').first();
  await kart.selectOption({ value: await kart.locator('option', { hasText: 'Kredi kartı' }).getAttribute('value') });
  await form.getByLabel('Tutar (TL)').fill('400');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('İşlem onaylandı.');

  // Kredi kartı ayrıntısından Ekstre ve taksitler alt ekranına geçilir.
  await bolumeGit(page, 'Kartlar');
  await kutu(page, 'Kredi kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Ekstre ve taksitler/ }).click();
  await kutu(page, 'Kredi kartı ekstresi').getByRole('button', { name: /Tüm borcu öde/ }).click();
  await expect(page).toHaveURL(/\/kartlar\/borc-ode/);
  await expect(page.getByRole('heading', { name: 'Kart borcu ödeme', level: 1 })).toBeVisible();

  await page.getByRole('radio', { name: /Başka tutar/ }).check();
  await page.getByLabel('Tutar (TL)').fill('30.000');
  await expect(page.getByRole('alert')).toContainText('vadesiz hesap bakiyesini aşıyor');
  await expect(page.getByRole('button', { name: 'Onayla', exact: true })).toBeDisabled();
});

test('bildirimler açılınca okundu sayılır', async ({ page }) => {
  await musteriOlustur(page);
  const zil = page.getByRole('button', { name: /Bildirimler/ });
  await zil.click();
  await expect(page.getByText(/hoş geldiniz/)).toBeVisible();
  await expect(zil).toHaveText('Bildirimler');
});

test('sunucu hizmet veremezken anahtar silinmez, düzelince müşteri geri gelir', async ({ page }) => {
  await musteriOlustur(page);
  const once = await anahtar(page);
  const kapali = (yol) => yol.fulfill({ status: 503, json: { detail: 'Simülasyon güncelleniyor' } });
  await page.route('**/api/ben**', kapali);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Simülasyon güncelleniyor');
  expect(await anahtar(page)).toBe(once);
  await page.unroute('**/api/ben**', kapali);
  await page.getByRole('button', { name: 'Tekrar dene' }).click();
  await expect(page.getByRole('heading', { name: /^Merhaba, / })).toBeVisible();
});

// Hesabım alt bölümleri arası gezinme, giriş geçmişi ve döviz alışı uçtan uca sınanır.
test('bölümler arasında gezinilir, giriş geçmişi ve döviz alışı çalışır', async ({ page }) => {
  await musteriOlustur(page);

  await bolumeGit(page, 'Hesaplar');
  await expect(page.getByRole('heading', { name: 'Hesaplar ve hareketler', level: 1 })).toBeVisible();
  await bolumeGit(page, 'Birikim');
  await expect(page.getByRole('heading', { name: 'Birikim', level: 1 })).toBeVisible();
  await bolumeGit(page, 'Güvenlik');
  await expect(page.getByRole('heading', { name: 'Güvenlik', level: 1 })).toBeVisible();
  await expect(kutu(page, 'Son girişler').getByText('Bu oturum')).toBeVisible();

  await bolumeGit(page, 'Döviz ve Altın');
  await expect(page.getByRole('heading', { name: 'Döviz ve Altın', level: 1 })).toBeVisible();
  const islemKarti = kutu(page, 'Döviz ve altın al / sat');
  await islemKarti.getByLabel(/Miktar/).fill('10');
  await islemKarti.getByRole('button', { name: /Amerikan Doları al/ }).click();
  await expect(islemKarti.getByRole('status').filter({ hasText: 'İşlem onaylandı.' })).toBeVisible();
  await expect(kutu(page, 'Varlıklarım')).toContainText('10,00 dolar');
  await expect(kutu(page, 'Son döviz işlemleri')).toContainText('10,00 dolar');
});

// Kredi kartıyla taksitli harcama yapılıp Kartlar bölümünde ekstre boş durumu ve taksit listesi doğrulanır.
test('kredi kartıyla taksitli harcama yapılır ve Kartlar bölümünde görünür', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  const kart = form.getByLabel('Kart');
  await kart.selectOption({ value: await kart.locator('option', { hasText: 'Kredi kartı' }).getAttribute('value') });
  await form.getByLabel('Tutar (TL)').fill('1200');
  await expect(form.getByLabel('Taksit')).toBeVisible();
  await form.getByLabel('Taksit').selectOption('3');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('İşlem onaylandı.');

  // Kredi kartı ayrıntısından Ekstre ve taksitler alt ekranı açılır.
  await bolumeGit(page, 'Kartlar');
  await kutu(page, 'Kredi kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Ekstre ve taksitler/ }).click();
  const ekstreKutu = kutu(page, 'Kredi kartı ekstresi');
  await expect(ekstreKutu).toContainText('İlk hesap kesimi');
  await expect(ekstreKutu).toContainText(/\/3 taksit/);
  await expect(ekstreKutu).toContainText('₺1.200,00');
  await expect(ekstreKutu).toContainText('₺400,00');
});

// Hazır geçmişli müşteriyle başlanınca simülasyonda oluşmuş hareketler hemen görünür.
test('hazır geçmişli müşteri geçmiş hareketleriyle açılır', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Hazır geçmişli müşteriyle başla' }).click();
  await expect(page.getByRole('heading', { name: /^Merhaba, / })).toBeVisible();
  await bolumeGit(page, 'Hesaplar');
  // Hareket listesi kapalı başlar.
  await kutu(page, 'Hesap hareketleri').getByRole('button', { name: 'Göster' }).click();
  await expect(kutu(page, 'Hesap hareketleri').getByRole('listitem').nth(4)).toBeVisible();
  await page.getByRole('button', { name: /Bildirimler/ }).click();
  await expect(page.getByText(/geçmişindeki maaşlar, harcamalar/)).toBeVisible();
});

// Hazır geçmişli müşteride kredi notu, ön değerlendirme, başvuru ve başvuru geçmişi sınanır.
test('hazır geçmişli müşteride kredi ön değerlendirmesi ve başvurusu çalışır', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Hazır geçmişli müşteriyle başla' }).click();
  await expect(page.getByRole('heading', { name: /^Merhaba, / })).toBeVisible();

  await bolumeGit(page, 'Krediler');
  await expect(page.getByRole('heading', { name: 'Krediler', level: 1 })).toBeVisible();
  const notKutu = kutu(page, 'Kredi notu');
  await expect(notKutu).toBeVisible();
  await expect(notKutu).toContainText(/Çok iyi|İyi|Az riskli|Orta riskli|En riskli/);

  const basvuruKutu = kutu(page, 'İhtiyaç kredisi başvurusu');
  await basvuruKutu.getByLabel('Kredi tutarı (TL)').fill('10.000');
  await basvuruKutu.getByRole('button', { name: '12 ay', exact: true }).click();
  await expect(basvuruKutu.getByText('Ön değerlendirme sonucu')).toBeVisible();
  await expect(basvuruKutu).toContainText(/Onaylanabilir|Karşı teklif|Uygun değil/);

  // Başvuru onayı tarayıcı kutusu yerine uygulama içi dialog penceresinden verilir.
  await basvuruKutu.getByRole('button', { name: 'Başvur', exact: true }).click();
  const onayPenceresi = page.getByRole('dialog', { name: 'Kredi başvurusunu onayla' });
  await expect(onayPenceresi).toBeVisible();
  await expect(onayPenceresi).toContainText('₺10.000,00');
  await expect(onayPenceresi).toContainText('12 ay');
  await onayPenceresi.getByRole('button', { name: 'Onayla', exact: true }).click();
  await expect(onayPenceresi).toHaveCount(0);
  await expect(basvuruKutu.getByRole('status')).toContainText(/onaylandı|karşı teklif|uygun görülmedi/i);

  const gecmisKutu = kutu(page, 'Başvuru geçmişi');
  await expect(gecmisKutu).toContainText('₺10.000,00');
  await expect(gecmisKutu).toContainText('12 ay');
});

// Geliri olmayan yeni müşteride ön değerlendirmenin uygun değil ve gelir nedeni gösterdiği sınanır.
test('geliri olmayan boş müşteride kredi ön değerlendirmesi uygun değil döner', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Krediler');
  const basvuruKutu = kutu(page, 'İhtiyaç kredisi başvurusu');
  await basvuruKutu.getByLabel('Kredi tutarı (TL)').fill('10.000');
  await basvuruKutu.getByRole('button', { name: '12 ay', exact: true }).click();
  await expect(basvuruKutu.getByText('Ön değerlendirme sonucu')).toBeVisible();
  await expect(basvuruKutu).toContainText('Uygun değil');
  await expect(basvuruKutu).toContainText(/gelir/i);
});

// Sanal kart silme onay penceresinde Vazgeç ve Escape ile işlemin iptal edildiği sınanır.
// Sanal kart oluşturma Kredi kartları ekranında, silme işlemi sanal kartın Kart ayarları alt ekranındadır.
test('sanal kart silme onay penceresi Vazgeç ve Escape ile kapanır, kart silinmez', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Kartlar');
  const sanalKutu = kutu(page, 'Sanal kartlar');
  await sanalKutu.getByRole('button', { name: 'Sanal kart oluştur', exact: true }).click();
  await expect(sanalKutu.getByText('Yalnızca internet')).toBeVisible();

  await sanalKutu.getByRole('link').first().click();
  await page.getByRole('link', { name: /Kart ayarları/ }).click();

  let silIstegi = false;
  page.on('request', (istek) => {
    if (istek.url().includes('/sanal-kart/') && istek.url().endsWith('/sil')) silIstegi = true;
  });

  const silDugmesi = page.getByRole('button', { name: 'Kartı sil', exact: true });
  await silDugmesi.click();
  const pencere = page.getByRole('alertdialog', { name: 'Sanal kartı sil' });
  await expect(pencere).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Vazgeç', exact: true })).toBeFocused();
  await pencere.getByRole('button', { name: 'Vazgeç', exact: true }).click();
  await expect(pencere).toHaveCount(0);
  await expect(silDugmesi).toBeFocused();

  await silDugmesi.click();
  await expect(pencere).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pencere).toHaveCount(0);
  await expect(silDugmesi).toBeFocused();
  expect(silIstegi).toBe(false);
});

// Banka ve kredi kartlarının ayrı ekranlarda listelendiği sınanır.
test('banka ve kredi kartları ayrı ekranlarda listelenir', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Kartlar');
  await expect(page).toHaveURL(/\/kartlar\/kredi$/);
  await expect(kutu(page, 'Kredi kartları')).toBeVisible();
  await expect(kutu(page, 'Banka kartları')).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Kart türleri' }).getByRole('link', { name: 'Banka kartları', exact: true }).click();
  await expect(page).toHaveURL(/\/kartlar\/banka$/);
  await expect(kutu(page, 'Banka kartları')).toBeVisible();
  await expect(kutu(page, 'Kredi kartları')).toHaveCount(0);
});

// Kart ayrıntısında işlem menüsü, hareketler alt ekranı ve kart ayarları (internet izni, günlük limit) sınanır.
test('kart ayrıntısında menü görünür, hareketler ve ayarlar alt ekranları açılır', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Kartlar');
  await kutu(page, 'Kredi kartları').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/kartlar\/\d+$/);

  const menu = page.getByRole('navigation', { name: 'Kart işlemleri' });
  await expect(menu.getByRole('link', { name: /Kart hareketleri/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Ekstre ve taksitler/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Borç öde/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Limit işlemleri/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Kart ayarları/ })).toBeVisible();

  await menu.getByRole('link', { name: /Kart hareketleri/ }).click();
  await expect(page).toHaveURL(/\/kartlar\/\d+\/hareketler$/);
  await expect(page.getByRole('heading', { name: 'Kart hareketleri', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /Karta dön/ }).click();

  await page.getByRole('link', { name: /Kart ayarları/ }).click();
  await expect(page).toHaveURL(/\/kartlar\/\d+\/ayarlar$/);
  const internetAnahtari = page.getByRole('switch', { name: 'İnternet alışverişi' });
  const ilkDurum = await internetAnahtari.getAttribute('aria-checked');
  await internetAnahtari.click();
  await expect(internetAnahtari).toHaveAttribute('aria-checked', ilkDurum === 'true' ? 'false' : 'true');

  await page.getByRole('button', { name: 'Değiştir', exact: true }).click();
  await page.getByLabel('Yeni günlük limit (TL)').fill('2500');
  await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(page.getByText('₺2.500,00')).toBeVisible();
});

// Boş müşteride limit azaltma talebinin onaylandığı, artış talebinin gelir olmadığı için uygun değil döndüğü sınanır.
test('boş müşteride limit azaltma onaylanır, artış talebi uygun değil döner', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Kartlar');
  await kutu(page, 'Kredi kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Limit işlemleri/ }).click();
  await expect(page).toHaveURL(/\/kartlar\/\d+\/limit$/);
  await expect(page.getByRole('heading', { name: 'Limit işlemleri', level: 1 })).toBeVisible();

  const talepKutusu = kutu(page, 'Limit değişikliği talebi');
  await talepKutusu.getByLabel('Yeni limit (TL)').fill('1000');
  await expect(talepKutusu.getByText('Limit azaltma', { exact: true })).toBeVisible();
  await talepKutusu.getByRole('button', { name: 'Talep gönder', exact: true }).click();

  const onayPenceresi = page.getByRole('dialog', { name: 'Limit talebini onayla' });
  await expect(onayPenceresi).toBeVisible();
  await onayPenceresi.getByRole('button', { name: 'Onayla', exact: true }).click();
  await expect(onayPenceresi).toHaveCount(0);
  await expect(kutu(page, 'Limit özeti')).toContainText('₺1.000,00');
  await expect(kutu(page, 'Talep geçmişi')).toContainText('Onaylandı');

  await talepKutusu.getByLabel('Yeni limit (TL)').fill('15000');
  await expect(talepKutusu.getByText('Uygun değil', { exact: true })).toBeVisible();
  await expect(talepKutusu).toContainText(/gelir/i);
});

// Ekstre ekranında Ekstre geçmişi tablosunun olmadığı ve son kart hareketlerinin gösterildiği sınanır.
test('ekstre ekranında Ekstre geçmişi yok, son kart hareketleri var', async ({ page }) => {
  await musteriOlustur(page);
  await bolumeGit(page, 'Ödemeler');
  const form = kutu(page, 'İşlem yap');
  await form.getByRole('tab', { name: 'Kartla öde' }).click();
  await expect(form.getByLabel('İş yeri')).toBeEnabled();
  const kart = form.getByLabel('Kart');
  await kart.selectOption({ value: await kart.locator('option', { hasText: 'Kredi kartı' }).getAttribute('value') });
  await form.getByLabel('Tutar (TL)').fill('120');
  await form.getByRole('button', { name: 'Öde', exact: true }).click();
  await expect(form.getByRole('status')).toContainText('İşlem onaylandı.');

  await bolumeGit(page, 'Kartlar');
  await kutu(page, 'Kredi kartları').getByRole('link').first().click();
  await page.getByRole('link', { name: /Ekstre ve taksitler/ }).click();
  const ekstreKutu = kutu(page, 'Kredi kartı ekstresi');
  await expect(ekstreKutu.getByText('Ekstre geçmişi')).toHaveCount(0);
  await expect(ekstreKutu.getByText('Son kart hareketleri')).toBeVisible();
  await expect(ekstreKutu.getByRole('link', { name: 'Tüm kart hareketleri' })).toBeVisible();
  await expect(ekstreKutu).toContainText('₺120,00');
});
