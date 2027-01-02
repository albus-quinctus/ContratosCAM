/**
 * tests/administraciones-web.spec.js
 *
 * La pestaña de administraciones del ranking: el reparto, el desglose de cada
 * bloque, su orden, «Ver más» y la vista por municipio. Las cifras esperadas
 * salen de los datos publicados.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { AdministracionesCAM } from '../scripts/lib/calculos-web.js';
import { listadosPorDefecto, RUTA_DATOS } from './listados.js';
import {
  ARCHIVOS_CHART, BOTON_ANIOS, VER_ANIOS, abrirSelectorAnios, leerTraducciones,
} from './utilidades.js';

const { CRITERIOS, resumenAdministraciones, porMunicipio, ordenar } = AdministracionesCAM;
const [CRITERIO_CONTRATOS, CRITERIO_IMPORTE] = CRITERIOS.map(c => c.id);
const PAGINAS = [
  { idioma: 'es', ruta: '/ranking.html', locale: 'es-ES' },
  { idioma: 'en', ruta: '/en/ranking.html', locale: 'en-GB' },
];
const [ESPANOL] = PAGINAS;
const ANCLA = '#administraciones';
const TAMANO_PAGINA = 25;
const RESTO = 'restoAyuntamientos';
const COMUNIDAD = 'comunidad';
const PANTALLA_MOVIL = { width: 390, height: 844 };

const PESTANA_EMPRESAS = '#pestana-empresas';
const PESTANA_ADMINISTRACIONES = '#pestana-administraciones';
const FILAS = '#adm-desglose tbody tr';
const NOMBRES = `${FILAS} a`;
const TITULO = '#adm-desglose h3';
const VER_MAS = '#adm-desglose [data-ver-mas]';
const bloqueLeyenda = id => `#adm-leyenda [data-bloque="${id}"]`;
const bloqueBarra = id => `#adm-reparto [data-bloque="${id}"]`;
const criterio = id => `#adm-criterios [data-criterio="${id}"]`;
const vista = id => `#adm-desglose [data-vista="${id}"]`;
const ANIO_ANTERIOR = '#selector-anios-casillas label:has(input:not(:checked))';

/** Las cifras esperadas de los años por defecto y el municipio de cada órgano */
async function esperado(request) {
  const resumen = resumenAdministraciones(await listadosPorDefecto(request));
  const { organos } = await (await request.get(RUTA_DATOS + 'municipios-organos.json')).json();
  const bloque = id => resumen.bloques.find(b => b.id === id);
  return { resumen, organos, bloque };
}

async function abrir(page, ruta) {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta + ANCLA);
  await expect(page.locator(FILAS).first()).toBeVisible();
}

/** Los primeros nombres del desglose según el criterio */
const primeros = (filas, idCriterio) => ordenar(filas, idCriterio).slice(0, TAMANO_PAGINA).map(f => f.nombre);

for (const { idioma, ruta, locale } of PAGINAS) {
  test(`${ruta}${ANCLA}: reparto, desglose, orden, «Ver más» y municipios`, async ({ page, request }) => {
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    const { resumen, organos, bloque } = await esperado(request);
    const textos = leerTraducciones(idioma).administraciones;
    await abrir(page, ruta);

    await expect(page.locator(PESTANA_ADMINISTRACIONES)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panel-empresas')).toBeHidden();
    await expect(page.locator('#adm-frase')).toContainText(resumen.contratos.toLocaleString(locale));
    await expect(page.locator('#adm-reparto button')).toHaveCount(resumen.bloques.length);
    await expect(page.locator('#adm-leyenda button')).toHaveCount(resumen.bloques.length);

    // Al abrir, el bloque con más contratos
    const [mayor] = ordenar(resumen.bloques, CRITERIO_CONTRATOS);
    await expect(page.locator(TITULO)).toHaveText(textos.bloques[mayor.id].nombre);
    await expect(page.locator(bloqueLeyenda(mayor.id))).toHaveAttribute('aria-pressed', 'true');

    await page.locator(bloqueBarra(COMUNIDAD)).click();
    await expect(page.locator(TITULO)).toHaveText(textos.bloques[COMUNIDAD].nombre);
    await expect(page.locator(bloqueLeyenda(COMUNIDAD))).toHaveAttribute('aria-pressed', 'true');
    const deLaComunidad = bloque(COMUNIDAD).organismos;
    await expect(page.locator(NOMBRES)).toHaveText(primeros(deLaComunidad, CRITERIO_CONTRATOS));
    await expect(page.locator(NOMBRES).first()).toHaveAttribute('href',
      new RegExp(`organismo(\\.html)?\\?organismo=`));

    await page.locator(criterio(CRITERIO_IMPORTE)).click();
    await expect(page.locator(criterio(CRITERIO_IMPORTE))).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(NOMBRES)).toHaveText(primeros(deLaComunidad, CRITERIO_IMPORTE));
    await expect(page.locator(TITULO)).toHaveText(textos.bloques[COMUNIDAD].nombre);

    await page.locator(VER_MAS).click();
    await expect(page.locator(FILAS)).toHaveCount(Math.min(2 * TAMANO_PAGINA, deLaComunidad.length));
    await expect(page.locator(NOMBRES).nth(TAMANO_PAGINA)).toBeFocused();

    // El resto de ayuntamientos, por municipio y por organismo
    await page.locator(bloqueLeyenda(RESTO)).click();
    const municipios = porMunicipio(bloque(RESTO).organismos, organos);
    await expect(page.locator(vista('municipio'))).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(NOMBRES)).toHaveText(primeros(municipios, CRITERIO_IMPORTE));
    await expect(page.locator('#adm-desglose')).toContainText(textos.notaMunicipio);
    await expect(page.locator(NOMBRES).first()).toHaveAttribute('href', /\?ayuntamiento=/);

    await page.locator(vista('organismo')).click();
    await expect(page.locator(vista('organismo'))).toBeFocused();
    await expect(page.locator(NOMBRES)).toHaveText(primeros(bloque(RESTO).organismos, CRITERIO_IMPORTE));
    await expect(page.locator(NOMBRES).first()).toHaveAttribute('href', /\?organismo=/);
    expect(errores).toEqual([]);
  });
}

test('las pestañas cambian el ancla, sin recargar, y se manejan con el teclado', async ({ page }) => {
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ESPANOL.ruta);
  await expect(page.locator(PESTANA_EMPRESAS)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#panel-administraciones')).toBeHidden();
  await expect(page.locator('#results-count .results-count-num')).toBeVisible();

  await page.locator(PESTANA_EMPRESAS).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(PESTANA_ADMINISTRACIONES)).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`${ANCLA}$`));
  await expect(page.locator(FILAS).first()).toBeVisible();
  await expect(page.locator(`#panel-administraciones ${BOTON_ANIOS}`)).toBeVisible();
  await expect(page.locator('a[data-idioma="en"]')).toHaveAttribute('href', new RegExp(`${ANCLA}$`));

  await page.keyboard.press('Home');
  await expect(page.locator(PESTANA_EMPRESAS)).toBeFocused();
  await expect(page).not.toHaveURL(new RegExp(ANCLA));
  await expect(page.locator(`#panel-empresas ${BOTON_ANIOS}`)).toBeVisible();
});

test('al marcar otro año se recalculan las cifras, que quedan en la URL', async ({ page }) => {
  await abrir(page, ESPANOL.ruta);
  const frase = await page.locator('#adm-frase').textContent();
  await abrirSelectorAnios(page);
  await page.locator(ANIO_ANTERIOR).last().click();
  await page.locator(VER_ANIOS).click();
  await expect(page.locator('#adm-frase')).not.toHaveText(frase);
  await expect(page.locator(FILAS).first()).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?anios=.*${ANCLA}$`));
});

test('antes de que lleguen los listados se pinta con el resumen', async ({ page, request }) => {
  const { resumen } = await esperado(request);
  await page.route('**/data/web/listado/**', () => {});
  await abrir(page, ESPANOL.ruta);
  await expect(page.locator('#adm-frase')).toContainText(resumen.contratos.toLocaleString(ESPANOL.locale));
});

test('en móvil solo se ve la cifra del criterio elegido y la barra pasa bajo el nombre', async ({ page }) => {
  await page.setViewportSize(PANTALLA_MOVIL);
  await abrir(page, ESPANOL.ruta);
  const fila = page.locator(FILAS).first();
  await expect(fila.locator('.adm-col-contratos')).toBeVisible();
  await expect(fila.locator('.adm-col-importe')).toBeHidden();
  await page.click(criterio(CRITERIO_IMPORTE));
  await expect(fila.locator('.adm-col-importe')).toBeVisible();
  await expect(fila.locator('.adm-col-contratos')).toBeHidden();
  const nombre = await fila.locator('a').boundingBox();
  const barra = await fila.locator('.adm-barra').boundingBox();
  expect(barra.y).toBeGreaterThanOrEqual(nombre.y + nombre.height);
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(PANTALLA_MOVIL.width);
});
