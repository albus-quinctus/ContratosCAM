/**
 * tests/responsive-web.spec.js
 *
 * Que las páginas se adapten a la pantalla: en ningún ancho la página se
 * desplaza de lado, el botón de cerrar una ficha no pisa su título y los
 * porcentajes de la barra de administraciones caben en su bloque.
 *
 * Uso: npm run test:web
 */

/* global document, window, getComputedStyle */
import { test, expect } from '@playwright/test';
import { ARCHIVOS_CHART, abrirSelectorAnios } from './utilidades.js';

const ANCHOS = [320, 360, 390, 768, 1024, 1280];
const ALTO = 800;
const PAGINAS = [
  '/index.html', '/ranking.html', '/ranking.html#administraciones', '/datos.html',
  '/organismo.html?ayuntamiento=Getafe', '/en/index.html', '/en/ranking.html#administraciones',
];
const BOTON_FICHA_EMPRESA = '#tabla-body .btn-detalle';
const CERRAR_FICHA = '#modal-close';
const PRIMERO_DE_LA_FICHA = '#modal-content > :first-child';
const PORCENTAJES_BARRA = '#adm-reparto button span';
const PAGINAS_CON_SELECTOR = ['/index.html', '/ranking.html#administraciones', '/en/index.html', '/en/ranking.html'];
const PANEL_ANIOS = '.anios-panel';
// Grupos de elementos del selector de años que no deben pisarse entre sí
const GRUPOS_SELECTOR = [
  '.anios-panel > *', '.anios-atajo', '.anio-barra', '.anios-extremos > span', '.anios-pie > *',
  '.anios-aviso > *',
];

/** @returns {Promise<number>} Píxeles que la página es más ancha que la ventana */
const desborde = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** @returns {boolean} Si dos rectángulos se solapan */
const seSolapan = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.beforeEach(async ({ page }) => {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
});

for (const ruta of PAGINAS) {
  test(`${ruta}: no se desplaza de lado en ningún ancho`, async ({ page }) => {
    for (const ancho of ANCHOS) {
      await page.setViewportSize({ width: ancho, height: ALTO });
      await page.goto(ruta, { waitUntil: 'networkidle' });
      expect(await desborde(page), `${ancho} px`).toBeLessThanOrEqual(0);
    }
  });
}

test('el botón de cerrar la ficha de empresa no pisa su nombre', async ({ page }) => {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: ALTO });
    await page.goto('/ranking.html', { waitUntil: 'networkidle' });
    await page.locator(BOTON_FICHA_EMPRESA).first().click();
    const cerrar = await page.locator(CERRAR_FICHA).boundingBox();
    const texto = await page.locator(PRIMERO_DE_LA_FICHA).evaluate(el => {
      const rango = document.createRange();
      rango.selectNodeContents(el);
      return [...rango.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height }));
    });
    expect(texto.filter(linea => seSolapan(linea, cerrar)), `${ancho} px`).toEqual([]);
  }
});

test('los porcentajes de la barra de administraciones caben en su bloque', async ({ page }) => {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: ALTO });
    await page.goto('/ranking.html#administraciones', { waitUntil: 'networkidle' });
    await expect(page.locator(PORCENTAJES_BARRA).first()).toBeVisible();
    const recortados = await page.locator(PORCENTAJES_BARRA).evaluateAll(porcentajes => porcentajes
      .filter(span => getComputedStyle(span).visibility !== 'hidden')
      .filter(span => span.getBoundingClientRect().right > span.parentElement.getBoundingClientRect().right)
      .map(span => span.textContent));
    expect(recortados, `${ancho} px`).toEqual([]);
  }
});

for (const ruta of PAGINAS_CON_SELECTOR) {
  test(`${ruta}: el selector de años abierto cabe y no se pisa en ningún ancho`, async ({ page }) => {
    for (const ancho of ANCHOS) {
      await page.setViewportSize({ width: ancho, height: ALTO });
      await page.goto(ruta, { waitUntil: 'networkidle' });
      await abrirSelectorAnios(page);
      expect(await desborde(page), `${ancho} px`).toBeLessThanOrEqual(0);
      // Nada se sale del panel, salvo las barras, que se deslizan dentro de su fila
      const fuera = await page.locator(PANEL_ANIOS).evaluate(panel => {
        const limite = panel.getBoundingClientRect();
        return [...panel.querySelectorAll('*')]
          .filter(el => !el.closest('.anios-barras'))
          .filter(el => {
            const caja = el.getBoundingClientRect();
            return caja.left < limite.left - 0.5 || caja.right > limite.right + 0.5 || el.scrollWidth > el.clientWidth + 1
              && !el.matches('.anios-carril, input, i');
          })
          .map(el => el.className || el.tagName);
      });
      expect(fuera, `${ancho} px`).toEqual([]);
      for (const grupo of GRUPOS_SELECTOR) {
        const cajas = await page.locator(grupo).evaluateAll(elementos => elementos.map(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        }));
        const pisadas = cajas.filter((a, i) => cajas.slice(i + 1).some(b => seSolapan(a, b)));
        expect(pisadas, `${ancho} px, ${grupo}`).toEqual([]);
      }
    }
  });
}

test('el panel de años no cambia de alto con la selección ni con más años', async ({ page }) => {
  for (const ancho of ANCHOS) {
    await page.setViewportSize({ width: ancho, height: ALTO });
    await page.goto('/index.html', { waitUntil: 'networkidle' });
    await abrirSelectorAnios(page);
    const panel = page.locator(PANEL_ANIOS);
    const alto = async () => (await panel.boundingBox()).height;
    const inicial = await alto();
    await page.locator('.anio-barra input:checked').evaluateAll(casillas => casillas.forEach(c => c.click()));
    expect(await alto(), `${ancho} px, sin años`).toBeCloseTo(inicial, 0);
    await page.locator('#selector-anios-casillas').evaluate(barras => {
      for (let i = 0; i < 25; i++) barras.append(barras.firstElementChild.cloneNode(true));
    });
    expect(await alto(), `${ancho} px, con más años`).toBeCloseTo(inicial, 0);
    expect(await desborde(page), `${ancho} px, con más años`).toBeLessThanOrEqual(0);
  }
});
