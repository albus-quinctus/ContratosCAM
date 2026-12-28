/**
 * tests/fichas-web.spec.js
 *
 * Fichas de organismo (organismo.html) y de empresa (modal del ranking): sus
 * cifras, cómo se llega a ellas y que las personas físicas no tienen ficha
 * propia. Los casos salen de los datos publicados.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { CalculosCAM, RankingCAM, Comun } from '../scripts/lib/calculos-web.js';
import { listadosPorDefecto, RUTA_DATOS } from './listados.js';
import { ARCHIVOS_CHART, leerTraducciones } from './utilidades.js';

const IDIOMAS = [
  { codigo: 'es', ruta: '/' },
  { codigo: 'en', ruta: '/en/' },
];
const [ESPANOL] = IDIOMAS;
// El servidor local quita «.html» con una redirección que pierde la consulta:
// se abren las páginas sin la extensión
const RUTA_ORGANISMO = 'organismo';
const RUTA_RANKING = '/ranking';
const EXTENSION_ANTES_DE_CONSULTA = '.html?';
const ORGANISMO_INEXISTENTE = 'Organismo que no existe';
const CLAVE_DESCONOCIDA_PERSONA = `${Comun.PREFIJO_ID_PERSONA}99999`;
const LOCALE = 'es-ES';
const RUTA_ORGANISMOS = `${RUTA_DATOS}organismos/`;
// Personas físicas según su clave: identificador propio o NIF enmascarado
const TIPOS_CLAVE_PERSONA = [
  { tipo: 'identificador', prefijo: Comun.PREFIJO_ID_PERSONA, inventada: CLAVE_DESCONOCIDA_PERSONA },
  { tipo: 'NIF enmascarado', prefijo: Comun.CARACTER_OCULTO, inventada: '***0000**' },
];

/** Apunta los errores de JavaScript y de consola de la página. */
function vigilarErrores(page) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', mensaje => {
    if (mensaje.type() === 'error') errores.push(mensaje.text());
  });
  return errores;
}

const rutaFicha = (idioma, nombre) => `${idioma.ruta}${RUTA_ORGANISMO}?organismo=${encodeURIComponent(nombre)}`;

/** @returns {Promise<object>} El organismo con mayor importe adjudicado (el primero del índice) */
async function mayorOrganismo(request) {
  const { organismos } = await (await request.get(`${RUTA_ORGANISMOS}indice.json`)).json();
  return (await request.get(RUTA_ORGANISMOS + organismos[0].archivo)).json();
}

/** Abre el ranking y espera a que estén los listados. */
async function abrirRanking(page, ruta = RUTA_RANKING) {
  await page.goto(ruta);
  await expect(page.locator('#results-count .results-count-num')).toBeVisible();
}

for (const idioma of IDIOMAS) {
  test(`${idioma.ruta}organismo.html: cifras, adjudicatarios y contratos recientes`, async ({ page, request }) => {
    const organismo = await mayorOrganismo(request);
    const errores = vigilarErrores(page);
    await page.goto(rutaFicha(idioma, organismo.nombre));
    await expect(page.locator('html')).toHaveAttribute('lang', idioma.codigo);
    await expect(page.locator('#organismo-nombre')).toHaveText(organismo.nombre);
    await expect(page.locator('#stat-contratos'))
      .toHaveText(organismo.contratos.toLocaleString(idioma.codigo === ESPANOL.codigo ? LOCALE : 'en-GB', { useGrouping: 'always' }));
    await expect(page.locator('#lista-adjudicatarios li')).toHaveCount(organismo.primeros.length);
    await expect(page.locator('#titulo-recientes'))
      .toHaveText(leerTraducciones(idioma.codigo).organismo.recientes);
    await expect(page.locator('#tabla-recientes tr a[href*="contrato="]').first()).toBeVisible();
    expect(errores).toEqual([]);
  });
}

for (const { nombre, ruta, clave } of [
  { nombre: 'inexistente', ruta: rutaFicha(ESPANOL, ORGANISMO_INEXISTENTE), clave: 'noEncontrado' },
  { nombre: 'sin indicar', ruta: '/organismo.html', clave: 'sinNombre' },
]) {
  test(`organismo ${nombre}: muestra un mensaje`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(ruta);
    await expect(page.locator('#organismo-nombre')).toHaveText(leerTraducciones(ESPANOL.codigo).organismo[clave]);
    await expect(page.locator('#organismo-mensaje a')).toBeVisible();
    await expect(page.locator('#organismo-ficha')).toBeHidden();
    expect(errores).toEqual([]);
  });
}

test('de la ficha de un contrato se llega a la de su organismo', async ({ page }) => {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto('/');
  await expect(page.locator('#results-count .results-count-num')).toBeVisible();
  await page.locator('#tabla-body tr').first().click();
  const enlace = page.locator('#modal-content a.enlace-organismo');
  const nombre = await enlace.textContent();
  const destino = new URL(await enlace.getAttribute('href'));
  expect(destino.pathname).toBe(`/${RUTA_ORGANISMO}.html`);
  expect(destino.searchParams.get('organismo')).toBe(nombre);
  await page.goto(destino.href.replace(EXTENSION_ANTES_DE_CONSULTA, '?'));
  await expect(page.locator('#organismo-nombre')).toHaveText(nombre);
});

for (const { tipo, inventada } of TIPOS_CLAVE_PERSONA) {
  test(`un enlace a la ficha de una persona física (${tipo}) no abre nada`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await abrirRanking(page, `${RUTA_RANKING}?empresa=${encodeURIComponent(inventada)}`);
    await expect(page.locator('#modal-detalle')).toBeHidden();
    expect(errores).toEqual([]);
  });
}

/** @returns {object[]} El ranking de los años que carga la web, en su vista por defecto */
async function rankingPublicado(request) {
  const [vista] = CalculosCAM.VISTAS_IMPORTE;
  return RankingCAM.rankingDeVista(await listadosPorDefecto(request), vista).ranking;
}

for (const { tipo, prefijo } of TIPOS_CLAVE_PERSONA) {
  test(`abrir una persona física (${tipo}) en el ranking no cambia la URL`, async ({ page, request }) => {
    const persona = (await rankingPublicado(request)).find(e => e.clave.startsWith(prefijo));
    expect(persona, 'No hay ninguna persona física en el ranking').toBeDefined();
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await abrirRanking(page);
    await page.locator('#input-busqueda').fill(persona.nombre);
    const fila = page.locator('#tabla-body tr', { has: page.getByText(persona.nombre, { exact: true }) }).first();
    await expect(page).toHaveURL(/q=/);
    const url = page.url();
    await fila.click();
    await expect(page.locator('#modal-content .modal-empresa-nombre')).toContainText(persona.nombre);
    expect(page.url()).toBe(url);
  });
}

test('el modal de una empresa con UTE muestra sus socios y enlaza a los organismos', async ({ page, request }) => {
  const empresa = (await rankingPublicado(request)).find(e => RankingCAM.sociosUte(e).length > 0);
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await abrirRanking(page, `${RUTA_RANKING}?empresa=${encodeURIComponent(empresa.clave)}`);
  const socios = RankingCAM.sociosUte(empresa);
  await expect(page.locator('.modal-socios-ute tbody tr')).toHaveCount(socios.length);
  await expect(page.locator('.modal-socios-ute tbody tr').first()).toContainText(socios[0].nombre);
  await expect(page.locator('a.modal-organismo-tag').first()).toHaveAttribute('href', /organismo\.html\?organismo=/);
});
