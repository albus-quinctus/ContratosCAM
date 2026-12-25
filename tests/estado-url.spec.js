/**
 * tests/estado-url.spec.js
 *
 * El estado de la portada y del ranking en la URL (años, filtros y ficha
 * abierta), el enlace «Avisar de un error» y el aviso sobre TED de «Sobre».
 * Los contratos y los textos salen de los datos publicados y de las
 * traducciones.
 *
 * Uso: npm run test:web
 */

/* global document, URL */

import fs from 'fs';
import { test, expect } from '@playwright/test';

const RUTA_INDICE = '/data/web/indice.json';
const RUTA_DATOS = '/data/web/';
const ARCHIVOS_CHART = '**/js/vendor/chart.js-4.4.0/**';
// El servidor local quita «.html» con una redirección que pierde la consulta
const RUTA_RANKING = '/ranking';
const RECUENTO = '#results-count .results-count-num';
const FILA = '#tabla-body tr[data-idx]';
const DIALOGO = '#modal-detalle';
const CONTENIDO_DIALOGO = '#modal-content';
const BUSCADOR = '#input-busqueda';
const ENLACE_AVISAR = `${CONTENIDO_DIALOGO} a[href*="/issues/new"]`;
const HOST_AVISOS = 'github.com';
const PLANTILLA_AVISOS = 'error-en-datos.md';
const VALOR_INEXISTENTE = 'no-existe-zzqxjwv';
const ORDEN_RANKING = 'contratos';
const PAGINAS_SOBRE = [
  { ruta: '/sobre.html', idioma: 'es' },
  { ruta: '/en/sobre.html', idioma: 'en' },
];

function leerTraducciones(idioma) {
  return JSON.parse(fs.readFileSync(`src/web/locales/${idioma}.json`, 'utf8'));
}

const textos = leerTraducciones('es');

async function pedirJson(request, ruta) {
  return (await request.get(ruta)).json();
}

/** Contratos de los años que carga la web por defecto. */
async function listadosPorDefecto(request) {
  const indice = await pedirJson(request, RUTA_INDICE);
  const listados = await Promise.all(indice.porDefecto.map(archivo => pedirJson(request, RUTA_DATOS + archivo)));
  return listados.flat();
}

/** Primer contrato de un año que no se carga por defecto. */
async function contratoDeOtroAnio(request) {
  const indice = await pedirJson(request, RUTA_INDICE);
  const entrada = indice.archivos.find(a => a.anio && !indice.porDefecto.includes(a.archivo));
  const [contrato] = await pedirJson(request, RUTA_DATOS + entrada.archivo);
  return { contrato, anio: entrada.anio };
}

/** Abre una página, sin gráficas, y espera a que la tabla tenga sus datos. */
async function abrir(page, ruta) {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
  await expect(page.locator(RECUENTO)).toBeVisible();
}

const parametro = (page, nombre) => new URL(page.url()).searchParams.get(nombre);

test('sin filtros la URL va limpia y lo que se busca se conserva al recargar', async ({ page, request }) => {
  const [contrato] = await listadosPorDefecto(request);
  await abrir(page, '/');
  expect(new URL(page.url()).search).toBe('');

  await page.locator(BUSCADOR).fill(contrato.expediente);
  await expect.poll(() => parametro(page, 'q')).toBe(contrato.expediente);
  const recuento = await page.locator(RECUENTO).textContent();
  await page.reload();
  await expect(page.locator(BUSCADOR)).toHaveValue(contrato.expediente);
  await expect(page.locator(RECUENTO)).toHaveText(recuento);
});

test('un enlace con filtros restaura los controles y el recuento', async ({ page, request }) => {
  const contratos = await listadosPorDefecto(request);
  const { tipo } = contratos.find(c => c.tipo);
  const total = contratos.filter(c => c.tipo === tipo).length;
  await abrir(page, `/?tipo=${encodeURIComponent(tipo)}`);
  await expect(page.locator('#filtro-tipo')).toHaveValue(tipo);
  await expect(page.locator(RECUENTO)).toContainText(total.toLocaleString('es-ES', { useGrouping: 'always' }));
});

test('un filtro que ya no existe se avisa y sale de la URL', async ({ page }) => {
  await abrir(page, `/?tipo=${VALOR_INEXISTENTE}`);
  await expect(page.locator('#aviso-filtros')).toContainText(VALOR_INEXISTENTE);
  expect(parametro(page, 'tipo')).toBeNull();
});

test('el enlace a un contrato de otro año abre su ficha, y cerrarla limpia la URL', async ({ page, request }) => {
  const { contrato, anio } = await contratoDeOtroAnio(request);
  await abrir(page, `/?contrato=${encodeURIComponent(contrato.id)}&anio=${anio}`);
  await expect(page.locator(DIALOGO)).toBeVisible();
  await expect(page.locator(CONTENIDO_DIALOGO)).toContainText(contrato.expediente);
  await page.locator('#modal-close').click();
  await expect.poll(() => parametro(page, 'contrato')).toBeNull();
  expect(parametro(page, 'anio')).toBeNull();
});

test('abrir una ficha la anota en la URL y «Atrás» la cierra', async ({ page }) => {
  await abrir(page, '/');
  await page.locator(FILA).first().click();
  await expect.poll(() => parametro(page, 'contrato')).not.toBeNull();
  await page.goBack();
  await expect(page.locator(DIALOGO)).toBeHidden();
  expect(parametro(page, 'contrato')).toBeNull();
});

test('cerrar una ficha vuelve a la URL anterior, con sus filtros', async ({ page, request }) => {
  const [contrato] = await listadosPorDefecto(request);
  await abrir(page, '/');
  await page.locator(BUSCADOR).fill(contrato.expediente);
  await expect.poll(() => parametro(page, 'q')).toBe(contrato.expediente);
  await page.locator(FILA).first().click();
  await expect.poll(() => parametro(page, 'contrato')).not.toBeNull();
  await page.locator('#modal-close').click();
  await expect.poll(() => parametro(page, 'contrato')).toBeNull();
  expect(parametro(page, 'q')).toBe(contrato.expediente);
});

test('un enlace a un contrato que no existe lo dice', async ({ page }) => {
  await abrir(page, `/?contrato=${VALOR_INEXISTENTE}`);
  await expect(page.locator(CONTENIDO_DIALOGO)).toContainText(textos.comun.enlaceNoEncontrado);
});

test('el ranking guarda la empresa abierta y la vuelve a abrir al recargar', async ({ page }) => {
  await abrir(page, RUTA_RANKING);
  await page.locator(FILA).first().click();
  await expect.poll(() => parametro(page, 'empresa')).not.toBeNull();
  const empresa = await page.locator('#modal-heading').textContent();
  await page.reload();
  await expect(page.locator(DIALOGO)).toBeVisible();
  await expect(page.locator('#modal-heading')).toHaveText(empresa);
});

test('el ranking restaura la búsqueda y el orden', async ({ page, request }) => {
  const { adjudicatario } = (await listadosPorDefecto(request)).find(c => c.adjudicatario);
  await abrir(page, `${RUTA_RANKING}?q=${encodeURIComponent(adjudicatario)}&orden=${ORDEN_RANKING}`);
  await expect(page.locator(BUSCADOR)).toHaveValue(adjudicatario);
  await expect(page.locator('#ordenar-por')).toHaveValue(ORDEN_RANKING);
});

test('cambiar de idioma conserva los filtros', async ({ page, request }) => {
  const [contrato] = await listadosPorDefecto(request);
  await abrir(page, '/');
  await page.locator(BUSCADOR).fill(contrato.expediente);
  await expect.poll(() => parametro(page, 'q')).toBe(contrato.expediente);
  await page.locator('a[data-idioma="en"]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator(BUSCADOR)).toHaveValue(contrato.expediente);
});

test('la ficha enlaza a la plantilla para avisar de un error', async ({ page }) => {
  await abrir(page, '/');
  await page.locator(FILA).first().click();
  const enlace = page.locator(ENLACE_AVISAR);
  await expect(enlace).toHaveText(textos.indice.detalle.avisarError);
  const url = new URL(await enlace.getAttribute('href'));
  expect(url.host).toBe(HOST_AVISOS);
  expect(url.searchParams.get('template')).toBe(PLANTILLA_AVISOS);
  const idFicha = parametro(page, 'contrato');
  const titulo = url.searchParams.get('title');
  expect(new URL(titulo.slice(titulo.indexOf('http'))).searchParams.get('contrato')).toBe(idFicha);
});

for (const { ruta, idioma } of PAGINAS_SOBRE) {
  test(`${ruta} explica qué cubren los datos de TED`, async ({ page }) => {
    await page.goto(ruta);
    const texto = leerTraducciones(idioma).sobre.tedHistoricoTexto;
    await expect(page.locator('[data-i18n-html="sobre.tedHistoricoTexto"]').first()).toHaveText(texto);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(idioma);
  });
}
