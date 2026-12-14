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
const HOST_CDN = 'cdn.jsdelivr.net';
const CDN_GRAFICAS = `**/${HOST_CDN}/**`;
// Detalle de los contratos: se pide al abrir una ficha (ver src/web/js/datos.js)
const DETALLE_CONTRATOS = '**/data/web/detalle/**';
// Enlace al anuncio original dentro de una ficha
const ENLACE_ANUNCIO = '#modal-content a[href^="http"]';
// Celda del enlace al anuncio de cada contrato del modal del ranking
const CELDA_ENLACE_RANKING = 'td.modal-contrato-link';
// Columnas del CSV exportado, tal como se publican (se escriben aquí a propósito:
// el test avisa si cambian)
const CABECERA_CSV = 'expediente;objeto;tipo;procedimiento;organismo;importe;importe_iva;adjudicatario;nif_adjudicatario;fecha_publicacion;fecha_adjudicacion;url_origen';
// Una fila del CSV con la URL del anuncio al final (campo url_origen)
const FILA_CSV_CON_URL = /;https?:\/\/[^;\r\n]+\r?$/m;
const BOM = '\uFEFF';
// Búsqueda que no coincide con ningún contrato: deja las estadísticas a cero
const BUSQUEDA_SIN_RESULTADOS = 'zzqxjwv';
const CERO_RESULTADOS = '0';
const PAGINAS_ESPANOL = PAGINAS.filter(p => p.idioma === 'es');
// Índice de los datos de la web y su carpeta (ver scripts/lib/datos-web.js)
const RUTA_INDICE = '/data/web/indice.json';
const RUTA_DATOS = '/data/web/';
// Marcador del número en los textos de las traducciones
const MARCADOR_NUMERO = '{{count, number}}';
// Texto con el que la web da formato a los importes (ver formatearImporte)
const FORMATO_IMPORTE = { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 };

/**
 * Apunta los errores de JavaScript y de consola de la página.
 * @param {import('@playwright/test').Page} page
 * @param {string} [urlIgnorada] - No apunta los errores de consola de recursos cuya URL la contenga
 */
function vigilarErrores(page, urlIgnorada) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', mensaje => {
    if (mensaje.type() !== 'error') return;
    if (urlIgnorada && mensaje.location().url.includes(urlIgnorada)) return;
    errores.push(mensaje.text());
  });
  return errores;
}

/** Abre una página con el CDN de las gráficas cortado, apuntando sus errores. */
async function abrirSinCdn(page, ruta) {
  const errores = vigilarErrores(page, HOST_CDN);
  await page.route(CDN_GRAFICAS, cortar => cortar.abort());
  await page.goto(ruta);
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

const PAGINAS_RANKING = PAGINAS.filter(p => p.estadistica === '#stat-total-adj');
const PAGINAS_INDICE = PAGINAS.filter(p => p.estadistica === '#stat-total');

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: la ficha de un contrato carga su detalle y enlaza al anuncio`, async ({ page }) => {
    const errores = await abrirSinCdn(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#tabla-body tr').first().click();
    await expect(page.locator(ENLACE_ANUNCIO)).toHaveText(leerTraducciones(pagina.idioma).indice.detalle.verAnuncio);
    expect(errores).toEqual([]);
  });
}

/** Respuestas con las que falla el detalle: sin conexión o sin el contrato pedido */
const FALLOS_DETALLE = [
  { nombre: 'sin conexión', responder: ruta => ruta.abort() },
  { nombre: 'sin el contrato en su trozo', responder: ruta => ruta.fulfill({ json: {} }) },
];

for (const { nombre, responder } of FALLOS_DETALLE) {
  test(`si falla el detalle (${nombre}), la ficha lo avisa y no muestra enlaces`, async ({ page }) => {
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    await page.route(DETALLE_CONTRATOS, responder);
    await page.route(CDN_GRAFICAS, cortar => cortar.abort());
    await page.goto(PAGINAS[0].ruta);
    await comprobarDatosCargados(page, PAGINAS[0]);
    await page.locator('#tabla-body tr').first().click();
    await expect(page.locator('#modal-content')).toContainText(leerTraducciones(PAGINAS[0].idioma).comun.errorCargaDetalle);
    await expect(page.locator(ENLACE_ANUNCIO)).toHaveCount(0);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_RANKING) {
  test(`${pagina.ruta}: el modal de una empresa carga los enlaces a sus anuncios`, async ({ page }) => {
    const errores = await abrirSinCdn(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#tabla-body tr').first().click();
    await expect(page.locator(`${CELDA_ENLACE_RANKING} a[href^="http"]`).first()).toBeVisible();
    expect(errores).toEqual([]);
  });
}

test('si falla el detalle, el modal del ranking lo avisa y no muestra enlaces', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route(DETALLE_CONTRATOS, ruta => ruta.abort());
  await page.route(CDN_GRAFICAS, cortar => cortar.abort());
  const pagina = PAGINAS_RANKING[0];
  await page.goto(pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('#tabla-body tr').first().click();
  await expect(page.locator('#modal-content')).toContainText(leerTraducciones(pagina.idioma).comun.errorCargaDetalle);
  await expect(page.locator(`${CELDA_ENLACE_RANKING} a`)).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('el CSV exportado incluye las columnas del detalle', async ({ page }) => {
  const errores = await abrirSinCdn(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  const [descarga] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btn-exportar').click(),
  ]);
  const csv = fs.readFileSync(await descarga.path(), 'utf8').replace(BOM, '');
  expect(csv.split(/\r?\n/)[0]).toBe(CABECERA_CSV);
  expect(csv).toMatch(FILA_CSV_CON_URL);
  await expect(page.locator('#btn-exportar')).toBeEnabled();
  await expect(page.locator('#btn-exportar')).toHaveText(leerTraducciones(PAGINAS_INDICE[0].idioma).comun.exportarCsv);
  expect(errores).toEqual([]);
});

test('si falla el detalle, el botón del CSV lo indica', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route(DETALLE_CONTRATOS, ruta => ruta.abort());
  await page.route(CDN_GRAFICAS, cortar => cortar.abort());
  await page.goto(PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await page.locator('#btn-exportar').click();
  await expect(page.locator('#btn-exportar')).toHaveText(leerTraducciones(PAGINAS_INDICE[0].idioma).comun.errorCsv);
  await expect(page.locator('#btn-exportar')).toBeEnabled();
  expect(errores).toEqual([]);
});

/**
 * Contrato con reparto de lotes que carga la web por defecto (el año más
 * reciente): el de mayor importe de su empresa que tiene otros adjudicatarios
 * con NIF. Se elige a partir de los datos publicados, no de un contrato fijo.
 * @param {import('@playwright/test').APIRequestContext} request
 */
async function contratoConReparto(request) {
  const indice = await (await request.get(RUTA_INDICE)).json();
  const archivo = indice.archivos.find(a => a.anio).archivo;
  const listado = await (await request.get(RUTA_DATOS + archivo)).json();
  const candidatos = listado
    .filter(c => c.reparto_lotes && c.reparto_lotes.otros.some(e => e.nif_adjudicatario))
    .sort((a, b) => (b.reparto_lotes.importe_propio || 0) - (a.reparto_lotes.importe_propio || 0));
  expect(candidatos.length).toBeGreaterThan(0);
  const [caso] = candidatos;
  return { caso, otroNif: caso.reparto_lotes.otros.find(e => e.nif_adjudicatario).nif_adjudicatario };
}

test('la portada encuentra un contrato por el NIF de otro adjudicatario y avisa de los demás', async ({ page, request }) => {
  const { caso, otroNif } = await contratoConReparto(request);
  const errores = await abrirSinCdn(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await page.locator('#input-busqueda').fill(`${otroNif} ${caso.expediente}`);
  const fila = page.locator('#tabla-body tr').first();
  await expect(fila.locator('.cell-adjudicatario')).toContainText(caso.adjudicatario);
  const otros = caso.reparto_lotes.otros;
  await expect(fila.locator('.adjudicatarios-mas')).toHaveText(
    leerTraducciones(PAGINAS_INDICE[0].idioma).indice.adjudicatariosMas.replace(MARCADOR_NUMERO, String(otros.length)));
  expect(errores).toEqual([]);
});

test('el modal del ranking muestra a cada empresa solo el importe de sus lotes', async ({ page, request }) => {
  const { caso } = await contratoConReparto(request);
  const pagina = PAGINAS_RANKING[0];
  const errores = await abrirSinCdn(page, pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('#input-busqueda').fill(caso.nif_adjudicatario);
  await page.locator('#tabla-body tr').first().click();
  const importe = page.locator('#modal-content tr', { hasText: caso.objeto }).locator('.modal-contrato-importe');
  await expect(importe).toHaveText(caso.reparto_lotes.importe_propio.toLocaleString('es-ES', FORMATO_IMPORTE));
  await expect(importe).not.toHaveText(caso.importe.toLocaleString('es-ES', FORMATO_IMPORTE));
  expect(errores).toEqual([]);
});
