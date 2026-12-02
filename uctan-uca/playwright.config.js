import { defineConfig, devices } from '@playwright/test';

// Uçtan uca testler gerçek sunucuyu küçük bir dünyayla başlatır ve sayfaları gerçek bir tarayıcıda kullanır.
// Arayüzün önceden derlenmiş olması gerekir (frontend/dist).
const PORT = 8123;

export default defineConfig({
  testDir: './testler',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'retain-on-failure',
  },
  // TARAYICI=msedge veya chrome verilirse bilgisayarda kurulu tarayıcı kullanılır; verilmezse Playwright'ın Chromium'u.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.TARAYICI || undefined } }],
  webServer: {
    command: `python sunucu.py ${PORT}`,
    // Sunucu hemen yanıt verir; testler simülasyonun yetişmesini ayrıca bekler.
    url: `http://127.0.0.1:${PORT}/api/saglik`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
