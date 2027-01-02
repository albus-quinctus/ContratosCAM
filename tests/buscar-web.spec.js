/**
 * tests/buscar-web.spec.js
 *
 * Buscar y entender en la portada: ordenar en el móvil, buscar en singular o
 * plural, filtrar por tema (división del CPV) y las ayudas de la ficha. Los
 * contratos y los textos salen de los datos publicados y de las traducciones.
 *
 * Uso: npm run test:web
 */

import { test, expect, devices } from '@playwright/test';
import { CalculosCAM, Comun } from '../scripts/lib/calculos-web.js';
import { listadosPorDefecto } from './listados.js';
import { ARCHIVOS_CHART, leerTraducciones } from './utilidades.js';

const RECUENTO = '#results-count .results-count-num';
const FILA = '#tabla-body tr[data-idx]';
const BUSCADOR = '#input-busqueda';
const SELECTOR_ORDEN = '#orden-movil';
const FILTRO_TEMA = '#filtro-tema';
const CONTENIDO_DIALOGO = '#modal-content';
const TABLA_CONTRATOS = '#tabla-contratos';
const ORDEN_MAYOR_IMPORTE = 'importe:desc';
const PAGINAS = [{ ruta: '/', idioma: 'es' }, { ruta: '/en/', idioma: 'en' }];
// El ancho y el tacto de un móvil, con el mismo navegador que el resto
const { viewport, isMobile, hasTouch } = devices['Pixel 7'];

const enCifra = (total, locale) => total.toLocaleString(locale, { useGrouping: 'always' });

/** Abre una página, sin gráficas, y espera a que la tabla tenga sus datos. */
async function abrir(page, ruta) {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
  await expect(page.locator(RECUENTO)).toBeVisible();
  await expect(page.locator(BUSCADOR)).toBeEnabled();
}

const parametro = (page, nombre) => new URL(page.url()).searchParams.get(nombre);

test.describe('en el móvil', () => {
  test.use({ viewport, isMobile, hasTouch });

  test('se ordena por importe con el selector, que queda en la URL', async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const [mayor] = CalculosCAM.ordenarContratos(contratos, 'importe', CalculosCAM.DIRECCION_DESCENDENTE);
    const importe = new Intl.NumberFormat('es-ES',
      { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(mayor.importe);
    await abrir(page, '/');
    await expect(page.locator('#tabla-contratos thead')).toBeHidden();

    await page.locator(SELECTOR_ORDEN).selectOption(ORDEN_MAYOR_IMPORTE);
    await expect(page.locator(`${FILA} .cell-importe`).first()).toHaveText(importe);
    expect([parametro(page, 'col'), parametro(page, 'dir'), parametro(page, 'orden')])
      .toEqual(['importe', 'desc', null]);

    await page.reload();
    await expect(page.locator(SELECTOR_ORDEN)).toHaveValue(ORDEN_MAYOR_IMPORTE);
    await expect(page.locator(`${FILA} .cell-importe`).first()).toHaveText(importe);
  });
});

test('en el escritorio se ordena con la cabecera y no hay selector', async ({ page }) => {
  await abrir(page, '/');
  await expect(page.locator(SELECTOR_ORDEN)).toBeHidden();
  // Cada columna que ordena en la cabecera está también en el selector
  const columnas = await page.locator('.contratos-table th.sortable').evaluateAll(
    celdas => celdas.map(th => th.dataset.col).sort());
  const ofrecidas = await page.locator(`${SELECTOR_ORDEN} option`).evaluateAll(
    opciones => [...new Set(opciones.map(o => o.value.split(':')[0]))].sort());
  expect(ofrecidas).toEqual(columnas);
});

test('el plural y el singular encuentran lo mismo', async ({ page }) => {
  await abrir(page, '/');
  await page.locator(BUSCADOR).fill('comedor');
  await expect.poll(() => parametro(page, 'q')).toBe('comedor');
  const recuento = await page.locator(RECUENTO).textContent();
  await page.locator(BUSCADOR).fill('comedores');
  await expect.poll(() => parametro(page, 'q')).toBe('comedores');
  await expect(page.locator(RECUENTO)).toHaveText(recuento);
  await expect(page.locator(`${FILA} mark`).first()).toBeVisible();
});

for (const { ruta, idioma } of PAGINAS) {
  const textos = leerTraducciones(idioma);

  test(`filtrar por tema en ${ruta} y conservarlo en la URL`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const total = contratos.filter(c => Comun.temaDeDivision(c.cpv_division) === 'limpieza').length;
    expect(total).toBeGreaterThan(0);
    await abrir(page, ruta);

    await page.locator('#btn-filtros').click();
    await page.getByLabel(textos.filtros.tema).selectOption({ label: textos.temas.limpieza });
    await expect(page.locator(RECUENTO)).toContainText(enCifra(total, idioma === 'es' ? 'es-ES' : 'en-GB'));
    expect(parametro(page, 'tema')).toBe('limpieza');

    await page.reload();
    await expect(page.locator(FILTRO_TEMA)).toHaveValue('limpieza');
    await expect(page.locator(RECUENTO)).toContainText(enCifra(total, idioma === 'es' ? 'es-ES' : 'en-GB'));
  });

  test(`la ficha explica el estado en ${ruta}`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const contrato = contratos.find(c => c.estado === 'resuelto' && c.expediente);
    await abrir(page, ruta);
    await page.locator(BUSCADOR).fill(contrato.expediente);
    await expect.poll(() => parametro(page, 'q')).toBe(contrato.expediente);
    // La URL se escribe antes de filtrar si aún faltan los objetos: hay que esperar a la tabla
    await expect(page.locator(TABLA_CONTRATOS)).not.toHaveAttribute('aria-busy', 'true');
    await page.locator(`${FILA} .btn-ficha`).first().click();

    const boton = page.locator(`${CONTENIDO_DIALOGO} [data-termino="estado.resuelto"]`);
    const texto = page.locator(`${CONTENIDO_DIALOGO} .termino-def`);
    await expect(boton).toHaveText(textos.estados.resuelto);
    await expect(texto).toHaveCount(0);
    await boton.press('Enter');
    await expect(texto).toContainText(textos.ayudas.cortas.estado.resuelto);
    await expect(texto.getByRole('link', { name: textos.ayudas.glosario }))
      .toHaveAttribute('href', 'datos.html#glosario-estado-resuelto');
    await expect(page.locator(CONTENIDO_DIALOGO)).not.toContainText('XML');
  });
}
