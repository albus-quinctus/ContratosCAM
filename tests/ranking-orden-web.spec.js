/**
 * tests/ranking-orden-web.spec.js
 *
 * Orden de los contratos en la ficha de una empresa del ranking: por fecha y por
 * importe, en los dos sentidos, sobre todos sus contratos antes de cortar la
 * lista. La empresa sale de los datos publicados.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { CalculosCAM, Comun } from '../scripts/lib/calculos-web.js';
import { ARCHIVOS_CHART, leerTraducciones } from './utilidades.js';

const { DIRECCION_ASCENDENTE, DIRECCION_DESCENDENTE, ARIA_SORT } = CalculosCAM;

const MAX_CONTRATOS_MODAL = 20;
const PAGINAS = [
  { idioma: 'es', ruta: '/ranking.html', locale: 'es-ES' },
  { idioma: 'en', ruta: '/en/ranking.html', locale: 'en-GB' },
];
const [ESPANOL] = PAGINAS;
const COLUMNA = { fecha: 'fecha_publicacion', importe: 'importe' };
const FILAS = '#modal-content .modal-tabla-wrapper tbody tr';
const FECHAS = `${FILAS} .modal-contrato-fecha`;
const IMPORTES = `${FILAS} .modal-contrato-importe`;
const ENLACES_CARGANDO = `${FILAS} .modal-contrato-link[aria-busy]`;
const ENLACES = `${FILAS} .modal-contrato-link a`;
const AVISO = '#modal-content .modal-mas-contratos';
const ARCHIVOS_DETALLE = '**/data/web/detalle/**';
const PANTALLA_MOVIL = { width: 390, height: 844 };

const cabecera = col => `#modal-content th[data-col="${col}"]`;

/**
 * Abre la ficha de la primera empresa del ranking con más contratos de los que
 * lista, y devuelve su total.
 */
async function abrirEmpresaGrande(page, ruta) {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
  await expect(page.locator('#results-count .results-count-num')).toBeVisible();
  await expect(page.locator('#tabla-body .btn-detalle').first()).toBeEnabled();
  const filas = page.locator('#tabla-body tr');
  const numeros = await filas.locator('.num-contratos').allTextContents();
  const posicion = numeros.findIndex(n => Number(n.replace(/\D/g, '')) > MAX_CONTRATOS_MODAL);
  expect(posicion).toBeGreaterThanOrEqual(0);
  await filas.nth(posicion).locator('.btn-detalle').click();
  await expect(page.locator(FILAS)).toHaveCount(MAX_CONTRATOS_MODAL);
  return Number(numeros[posicion].replace(/\D/g, ''));
}

/** @returns {Promise<string[]>} Fechas mostradas, como AAAA-MM-DD ('' sin fecha) */
async function fechas(page) {
  const textos = await page.locator(FECHAS).allTextContents();
  return textos.map(texto => (texto === Comun.SIN_DATO ? '' : texto.split('/').reverse().join('-')));
}

/** @returns {Promise<number[]>} Importes mostrados de los contratos que suman */
async function importes(page) {
  const textos = await page.locator(FILAS)
    .filter({ hasNot: page.locator('.badge--marca') })
    .locator('.modal-contrato-importe').allTextContents();
  return textos.map(texto => Number(texto.replace(/[^\d-]/g, '')));
}

const ordenados = (valores, dir) => [...valores].sort((a, b) => {
  const signo = dir === DIRECCION_ASCENDENTE ? 1 : -1;
  if (a === b) return 0;
  return a < b ? -signo : signo;
});

/** Pulsa una cabecera y comprueba que es la única marcada, con su dirección. */
async function ordenar(page, col, dir) {
  await page.locator(`${cabecera(col)} button`).click();
  await expect(page.locator(cabecera(col))).toHaveAttribute('aria-sort', ARIA_SORT[dir]);
  await expect(page.locator('#modal-content th[aria-sort]')).toHaveCount(1);
}

for (const { idioma, ruta, locale } of PAGINAS) {
  test(`${ruta}: la ficha de una empresa ordena sus contratos por fecha y por importe`, async ({ page }) => {
    const total = await abrirEmpresaGrande(page, ruta);
    const avisos = leerTraducciones(idioma).ranking.detalle.masContratos;
    const aviso = (col, dir) => avisos[col][dir]
      .replace('{{max}}', MAX_CONTRATOS_MODAL).replace('{{total, number}}', total.toLocaleString(locale));

    // Al abrir, de mayor a menor importe
    await expect(page.locator(cabecera(COLUMNA.importe))).toHaveAttribute('aria-sort', ARIA_SORT[DIRECCION_DESCENDENTE]);
    const porDefecto = await importes(page);
    expect(porDefecto).toEqual(ordenados(porDefecto, DIRECCION_DESCENDENTE));
    await expect(page.locator(AVISO)).toHaveText(aviso(COLUMNA.importe, DIRECCION_DESCENDENTE));

    await ordenar(page, COLUMNA.fecha, DIRECCION_ASCENDENTE);
    const antiguas = await fechas(page);
    expect(antiguas).toEqual(ordenados(antiguas, DIRECCION_ASCENDENTE));
    await expect(page.locator(AVISO)).toHaveText(aviso(COLUMNA.fecha, DIRECCION_ASCENDENTE));

    await ordenar(page, COLUMNA.fecha, DIRECCION_DESCENDENTE);
    const recientes = await fechas(page);
    expect(recientes).toEqual(ordenados(recientes, DIRECCION_DESCENDENTE));
    // Se cortan después de ordenar: ninguno de los más antiguos es posterior
    expect(recientes[MAX_CONTRATOS_MODAL - 1] >= antiguas[0]).toBe(true);
    await expect(page.locator(AVISO)).toHaveText(aviso(COLUMNA.fecha, DIRECCION_DESCENDENTE));

    await ordenar(page, COLUMNA.importe, DIRECCION_ASCENDENTE);
    const menores = await importes(page);
    expect(menores).toEqual(ordenados(menores, DIRECCION_ASCENDENTE));
    expect(menores[0]).toBeLessThanOrEqual(porDefecto[porDefecto.length - 1]);

    await ordenar(page, COLUMNA.importe, DIRECCION_DESCENDENTE);
    expect(await importes(page)).toEqual(porDefecto);
  });
}

test('las filas reordenadas se rellenan y una respuesta vieja no las pinta', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  // Se retiene el detalle para que se reordene antes de que llegue
  let soltar;
  const retenido = new Promise(resolver => { soltar = resolver; });
  await page.route(ARCHIVOS_DETALLE, async ruta => {
    await retenido;
    await ruta.continue();
  });
  await abrirEmpresaGrande(page, ESPANOL.ruta);
  await ordenar(page, COLUMNA.fecha, DIRECCION_ASCENDENTE);
  await ordenar(page, COLUMNA.fecha, DIRECCION_DESCENDENTE);
  await expect(page.locator(ENLACES_CARGANDO)).toHaveCount(MAX_CONTRATOS_MODAL);
  const esperadas = await fechas(page);
  soltar();
  await expect(page.locator(ENLACES_CARGANDO)).toHaveCount(0);
  await expect(page.locator(ENLACES).first()).toBeVisible();
  expect(await fechas(page)).toEqual(esperadas);
  expect(errores).toEqual([]);
});

test('se ordena con el teclado, sin perder el foco, también en móvil', async ({ page }) => {
  await page.setViewportSize(PANTALLA_MOVIL);
  await abrirEmpresaGrande(page, ESPANOL.ruta);
  const boton = page.locator(`${cabecera(COLUMNA.fecha)} button`);
  await boton.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(boton).toBeFocused();
  await expect(page.locator(cabecera(COLUMNA.fecha))).toHaveAttribute('aria-sort', ARIA_SORT[DIRECCION_DESCENDENTE]);
  await expect(page.locator(IMPORTES)).toHaveCount(MAX_CONTRATOS_MODAL);
});
