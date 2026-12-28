/**
 * tests/idiomas-web.spec.js
 *
 * Comprueba lo que el build añade a cada página para buscadores y redes
 * sociales: los enlaces hreflang a cada idioma, og:url y og:locale. También que
 * los idiomas del build coinciden con los de src/web/js/i18n.js.
 * Se ejecuta sobre el build (_site/), igual que lo que se despliega.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';

// URL pública del sitio (se escribe aquí a propósito: el test avisa si cambia)
const URL_SITIO = 'https://albus-quinctus.github.io/ContratosCAM/';
// Idiomas publicados; el primero es el de las páginas de la raíz
const IDIOMAS = [
  { codigo: 'es', ruta: '', localeOg: 'es_ES' },
  { codigo: 'en', ruta: 'en/', localeOg: 'en_GB' },
];
const IDIOMA_ORIGEN = IDIOMAS[0];
const PAGINAS = [
  { nombre: 'portada', ruta: '' },
  { nombre: 'ranking', ruta: 'ranking.html' },
  { nombre: 'sobre el proyecto', ruta: 'sobre.html' },
  { nombre: 'ficha de organismo', ruta: 'organismo.html' },
  { nombre: 'datos', ruta: 'datos.html' },
];
const HREFLANG_DEFECTO = 'x-default';
const ENLACES_HREFLANG = 'link[rel="alternate"][hreflang]';
// Extensión que el servidor local quita de las URL (los enlaces del selector de
// idioma se construyen a partir de la URL abierta)
const EXTENSION_HTML = /\.html$/;

const urlPublica = (idioma, pagina) => URL_SITIO + idioma.ruta + pagina.ruta;

for (const idioma of IDIOMAS) {
  for (const pagina of PAGINAS) {
    test.describe(`/${idioma.ruta}${pagina.ruta} (${pagina.nombre}, ${idioma.codigo})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.goto(`/${idioma.ruta}${pagina.ruta}`);
      });

      test('enlaza con hreflang a cada idioma', async ({ page }) => {
        const alternativas = [
          ...IDIOMAS.map(alternativo => ({ hreflang: alternativo.codigo, alternativo })),
          { hreflang: HREFLANG_DEFECTO, alternativo: IDIOMA_ORIGEN },
        ];
        await expect(page.locator(ENLACES_HREFLANG)).toHaveCount(alternativas.length);
        for (const { hreflang, alternativo } of alternativas) {
          const enlace = page.locator(`link[rel="alternate"][hreflang="${hreflang}"]`);
          await expect(enlace).toHaveCount(1);
          await expect(enlace).toHaveAttribute('href', urlPublica(alternativo, pagina));
        }
      });

      test('declara su URL y su idioma en Open Graph', async ({ page }) => {
        const ogUrl = page.locator('meta[property="og:url"]');
        await expect(ogUrl).toHaveCount(1);
        await expect(ogUrl).toHaveAttribute('content', urlPublica(idioma, pagina));

        const ogLocale = page.locator('meta[property="og:locale"]');
        await expect(ogLocale).toHaveCount(1);
        await expect(ogLocale).toHaveAttribute('content', idioma.localeOg);

        const otros = IDIOMAS.filter(otro => otro !== idioma);
        const alternativos = page.locator('meta[property="og:locale:alternate"]');
        await expect(alternativos).toHaveCount(otros.length);
        for (const [i, otro] of otros.entries()) {
          await expect(alternativos.nth(i)).toHaveAttribute('content', otro.localeOg);
        }
      });

      test('coincide con los idiomas de i18n.js', async ({ page }) => {
        const locale = await page.evaluate('window.I18n.locale');
        expect(locale.replace('-', '_')).toBe(idioma.localeOg);
        for (const otro of IDIOMAS) {
          const ruta = `/${otro.ruta}${pagina.ruta}`.replace(EXTENSION_HTML, '');
          await expect.poll(() => page.locator(`a[data-idioma="${otro.codigo}"]`)
            .evaluate(enlace => enlace.pathname)
            .then(destino => destino.replace(EXTENSION_HTML, ''))).toBe(ruta);
        }
      });
    });
  }
}

for (const pagina of PAGINAS) {
  test(`los hreflang de /${pagina.ruta} apuntan a páginas que existen`, async ({ page, request }) => {
    await page.goto(`/${pagina.ruta}`);
    const destinos = await page.locator(ENLACES_HREFLANG)
      .evaluateAll(enlaces => enlaces.map(enlace => enlace.getAttribute('href')));
    expect(destinos.length).toBeGreaterThan(0);
    for (const destino of destinos) {
      expect(destino.startsWith(URL_SITIO)).toBe(true);
      const respuesta = await request.get(`/${destino.slice(URL_SITIO.length)}`);
      expect(respuesta.ok(), destino).toBe(true);
    }
  });
}
