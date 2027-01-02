/**
 * playwright.config.js
 *
 * Configuración de la prueba de humo de la web (npm run test:web): construye
 * el sitio con npm run build:web, lo sirve en local y lo abre en Chromium.
 */

import { defineConfig, devices } from '@playwright/test';

const PUERTO = 3000;

export default defineConfig({
  testDir: 'tests',
  // Ningún test comparte estado con otro: se reparten entre los workers uno a uno
  fullyParallel: true,
  // Un worker por núcleo: por defecto Playwright usa la mitad y la prueba tarda casi el doble
  workers: '100%',
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    // Idioma por defecto del sitio: sin esto el navegador redirigiría a /en/
    locale: 'es-ES',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    // Sin compresión: serve comprime cada JSON en cada petición y en un solo hilo, y los
    // workers esperan en esa cola. La web publicada sigue comprimida (lo hace GitHub Pages)
    command: `npm run build:web && npx serve _site --listen ${PUERTO} --no-clipboard --no-compression`,
    url: `http://localhost:${PUERTO}`,
    reuseExistingServer: !process.env.CI,
  },
});
