/**
 * tests/humo-web.spec.js
 *
 * Prueba de humo de la web publicada: cada página carga los datos reales,
 * pinta la tabla, tiene el idioma correcto y no da errores en la consola.
 * Se ejecuta sobre el build (_site/), igual que lo que se despliega.
 *
 * Uso: npm run test:web
 */

import fs from 'fs';
import { test, expect } from '@playwright/test';

// Páginas del sitio, el dato que solo aparece cuando han cargado los contratos
// y la sección que contiene sus gráficas
const PAGINAS = [
  { ruta: '/', idioma: 'es', estadistica: '#stat-total', graficas: '#estadisticas' },
  { ruta: '/ranking.html', idioma: 'es', estadistica: '#stat-total-adj', graficas: '.chart-section-ranking' },
  { ruta: '/en/', idioma: 'en', estadistica: '#stat-total', graficas: '#estadisticas' },
  { ruta: '/en/ranking.html', idioma: 'en', estadistica: '#stat-total-adj', graficas: '.chart-section-ranking' },
];

// Páginas de contenido estático: sin datos que cargar, solo idioma y textos
const PAGINAS_SIN_DATOS = [
  { ruta: '/sobre.html', idioma: 'es' },
  { ruta: '/en/sobre.html', idioma: 'en' },
];
// Elemento de la página cuyo texto viene de locales/<idioma>.json
const TITULO_SOBRE = '[data-i18n="proyecto.titulo"]';

// Valor de las estadísticas antes de cargar los datos (ver src/web/*.html)
const SIN_DATOS = '—';
const IDIOMA_INGLES = PAGINAS.find(p => p.idioma === 'en');
// CDN de Chart.js: la web debe seguir mostrando los datos si no carga
const CDN_GRAFICAS = '**/cdn.jsdelivr.net/**';
// Búsqueda que no coincide con ningún contrato: deja las estadísticas a cero
const BUSQUEDA_SIN_RESULTADOS = 'zzqxjwv';
const CERO_RESULTADOS = '0';
const PAGINAS_ESPANOL = PAGINAS.filter(p => p.idioma === 'es');

/** Apunta los errores de JavaScript y de consola de la página. */
function vigilarErrores(page) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', mensaje => {
    if (mensaje.type() === 'error') errores.push(mensaje.text());
  });
  return errores;
}

async function comprobarDatosCargados(page, { idioma, estadistica }) {
  await expect(page.locator('html')).toHaveAttribute('lang', idioma);
  await expect(page.locator(estadistica)).not.toHaveText(SIN_DATOS);
  await expect(page.locator(estadistica)).toHaveText(/\d/);
  await expect(page.locator('#tabla-body tr').first()).toBeVisible();
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta} carga los datos sin errores`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    expect(errores).toEqual([]);
  });
}

/** Textos de src/web/locales/<idioma>.json, la fuente de las traducciones. */
function leerTraducciones(idioma) {
  return JSON.parse(fs.readFileSync(`src/web/locales/${idioma}.json`, 'utf8'));
}

for (const pagina of PAGINAS_SIN_DATOS) {
  test(`${pagina.ruta} se muestra traducida y sin errores`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await expect(page.locator('html')).toHaveAttribute('lang', pagina.idioma);
    await expect(page.locator(TITULO_SOBRE)).toHaveText(leerTraducciones(pagina.idioma).proyecto.titulo);
    expect(errores).toEqual([]);
  });
}

test('con el navegador en inglés, la portada redirige a /en/', async ({ browser }) => {
  const contexto = await browser.newContext({ locale: 'en-US' });
  const page = await contexto.newPage();
  await page.goto(PAGINAS[0].ruta);
  await expect(page).toHaveURL(new RegExp(`${IDIOMA_INGLES.ruta}$`));
  await comprobarDatosCargados(page, IDIOMA_INGLES);
  await contexto.close();
});

for (const pagina of PAGINAS_ESPANOL) {
  test(`sin el CDN de las gráficas, ${pagina.ruta} oculta las gráficas y los filtros funcionan`, async ({ page }) => {
    const erroresJs = [];
    page.on('pageerror', error => erroresJs.push(error.message));
    await page.route(CDN_GRAFICAS, ruta => ruta.abort());
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator(pagina.graficas)).toBeHidden();
    await page.locator('#input-busqueda').fill(BUSQUEDA_SIN_RESULTADOS);
    await expect(page.locator(pagina.estadistica)).toHaveText(CERO_RESULTADOS);
    expect(erroresJs).toEqual([]);
  });
}
