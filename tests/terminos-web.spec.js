/**
 * tests/terminos-web.spec.js
 *
 * Términos explicados: la definición de un estado en la tabla de la portada, de
 * un filtro y de la ficha de un ayuntamiento, con teclado, ratón y dedo; la
 * leyenda del ranking en inglés, y que cada término lleva a una entrada del
 * glosario. Los textos salen de las traducciones.
 *
 * Uso: npm run test:web
 */

/* global window */

import { test, expect, devices } from '@playwright/test';
import { ARCHIVOS_CHART, leerTraducciones } from './utilidades.js';

const textos = leerTraducciones('es');
const DEFINICION = '.termino-def';
const DIALOGO = '#modal-detalle';
const ESTADO_EN_TABLA = '#tabla-body [data-termino="estado.resuelto"]';
const PANTALLA_MOVIL = { width: 390, height: 844 };

/** Abre una página sin las gráficas, que no hacen falta. */
async function abrir(page, ruta) {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
}

/** La definición a la vista es la de un término, con su enlace al glosario. */
async function comprobarDefinicion(page, texto, ancla) {
  const definicion = page.locator(DEFINICION);
  await expect(definicion).toBeVisible();
  await expect(definicion).toContainText(texto);
  await expect(definicion.getByRole('link', { name: textos.ayudas.glosario }))
    .toHaveAttribute('href', `datos.html#${ancla}`);
  await expect(definicion).toBeInViewport({ ratio: 1 });
}

test('el estado «Terminado» de la tabla se explica al enfocarlo y Esc lo cierra', async ({ page }) => {
  await abrir(page, '/');
  const estado = page.locator(ESTADO_EN_TABLA).first();
  await expect(estado).toHaveText(textos.estados.resuelto);
  await expect(page.locator(DEFINICION)).toHaveCount(0);

  await estado.focus();
  await comprobarDefinicion(page, textos.ayudas.cortas.estado.resuelto, 'glosario-estado-resuelto');
  await expect(estado).toHaveAttribute('aria-expanded', 'true');
  await expect(estado).toHaveAccessibleDescription(new RegExp(textos.ayudas.glosario));

  // Con el tabulador se llega al enlace, y Esc devuelve el foco a la palabra
  await page.keyboard.press('Tab');
  await expect(page.locator(`${DEFINICION} a`)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator(DEFINICION)).toHaveCount(0);
  await expect(estado).toBeFocused();
  await expect(estado).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator(DIALOGO)).toBeHidden();
});

test('con el ratón se abre al pasar y se cierra al apartarlo', async ({ page }) => {
  await abrir(page, '/');
  await page.locator(ESTADO_EN_TABLA).first().hover();
  await comprobarDefinicion(page, textos.ayudas.cortas.estado.resuelto, 'glosario-estado-resuelto');
  await page.locator(DEFINICION).hover();
  await expect(page.locator(DEFINICION)).toBeVisible();
  await page.locator('#apertura-titular').hover();
  await expect(page.locator(DEFINICION)).toHaveCount(0);
});

test.describe('con el dedo', () => {
  const { viewport, hasTouch, isMobile, userAgent } = devices['Pixel 7'];
  test.use({ viewport: { ...viewport, width: PANTALLA_MOVIL.width }, hasTouch, isMobile, userAgent });

  test('tocar el estado lo explica sin abrir la ficha, y otro toque lo cierra', async ({ page }) => {
    await abrir(page, '/');
    const estado = page.locator(ESTADO_EN_TABLA).first();
    await estado.tap();
    await comprobarDefinicion(page, textos.ayudas.cortas.estado.resuelto, 'glosario-estado-resuelto');
    await expect(page.locator(DIALOGO)).toBeHidden();
    await estado.tap();
    await expect(page.locator(DEFINICION)).toHaveCount(0);
  });
});

test('un filtro se explica y su selector conserva el nombre', async ({ page }) => {
  await page.setViewportSize(PANTALLA_MOVIL);
  await abrir(page, '/');
  await page.locator('#btn-filtros').click();
  await page.locator('#panel-filtros [data-termino="plazoOfertas"]').click();
  await comprobarDefinicion(page, textos.ayudas.textos.plazoOfertas, 'glosario-plazoOfertas');
  await expect(page.getByLabel(textos.filtros.plazo)).toHaveId('filtro-plazo');
});

test('en la ficha de un contrato, Esc cierra la definición y no la ficha', async ({ page }) => {
  await abrir(page, '/');
  await page.locator('#tabla-body .btn-ficha').first().click();
  const importe = page.locator(`${DIALOGO} [data-termino="importe"]`);
  await importe.click();
  await comprobarDefinicion(page, textos.ayudas.textos.importe, 'glosario-importe');
  await page.keyboard.press('Escape');
  await expect(page.locator(DEFINICION)).toHaveCount(0);
  await expect(page.locator(DIALOGO)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(DIALOGO)).toBeHidden();
});

test('la ficha de un ayuntamiento explica quién firma sus contratos', async ({ page }) => {
  await abrir(page, '/organismo?ayuntamiento=Getafe');
  const titulo = page.locator('#seccion-organos [data-termino="organoContratacion"]');
  await expect(titulo).toHaveText(textos.ayuntamiento.organos);
  await titulo.click();
  await comprobarDefinicion(page, textos.ayudas.textos.organoContratacion, 'glosario-organoContratacion');
});

test('la leyenda de medallas del ranking está en inglés en /en/', async ({ page }) => {
  await abrir(page, '/en/ranking.html');
  await expect(page.locator('.ranking-legend dd'))
    .toHaveText(Object.values(leerTraducciones('en').ranking.puestos));
});

for (const ruta of ['/', '/en/']) {
  test(`${ruta}: cada término lleva a una entrada que existe en el glosario`, async ({ page }) => {
    await abrir(page, ruta);
    const anclas = await page.evaluate(() => Object.values(window.Terminos.TERMINOS).map(t => t.ancla));
    expect(anclas.length).toBeGreaterThan(0);
    await abrir(page, `${ruta}datos.html`);
    const ids = await page.locator('[id^="glosario"]').evaluateAll(elementos => elementos.map(e => e.id));
    expect(ids).toEqual(expect.arrayContaining(anclas));
    expect(new Set(ids).size).toBe(ids.length);
  });
}
