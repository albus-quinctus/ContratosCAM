/**
 * tests/datos-web.spec.js
 *
 * Comprueba la página de datos (datos.html): la tabla de descargas, el
 * diccionario de columnas, que un CSV anual descargado coincide con ambos y que
 * se llega desde la navegación. Se ejecuta sobre el build (_site/).
 *
 * Uso: npm run test:web
 */

import fs from 'fs';
import { test, expect } from '@playwright/test';
import { XMLValidator } from 'fast-xml-parser';
import { RUTA_DESCARGAS, ARCHIVO_INDICE_DESCARGAS } from '../scripts/lib/datos-web.js';
import { Comun } from '../scripts/lib/calculos-web.js';
import { ARCHIVOS_CHART, leerTraducciones, abrirAvisos } from './utilidades.js';

const PAGINAS = [
  { ruta: '/datos.html', idioma: 'es' },
  { ruta: '/en/datos.html', idioma: 'en' },
];
// Páginas desde las que se llega con la navegación
const PAGINAS_CON_NAV = ['/', '/ranking.html', '/organismo.html', '/datos.html'];
const RUTA_INDICE_DESCARGAS = `/${RUTA_DESCARGAS}/${ARCHIVO_INDICE_DESCARGAS}`;
const FILAS_DESCARGAS = '#tabla-descargas tbody tr';
const COLUMNAS_DICCIONARIO = '#tabla-diccionario tbody th';
const BOM = '\uFEFF';

const leerIndiceDescargas = async request => (await request.get(RUTA_INDICE_DESCARGAS)).json();

/**
 * Filas de datos de un CSV sin salto final: los saltos de fila que quedan fuera
 * de las comillas (los de dentro de un campo van entre ellas).
 */
const filasDeDatos = csv => csv.split('"').filter((_, i) => i % 2 === 0).join('').split('\r\n').length - 1;

for (const pagina of PAGINAS) {
  test(`${pagina.ruta}: una fila por año del índice y el diccionario traducido, sin errores`, async ({ page, request }) => {
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    page.on('console', mensaje => { if (mensaje.type() === 'error') errores.push(mensaje.text()); });
    const indice = await leerIndiceDescargas(request);
    const traducciones = leerTraducciones(pagina.idioma);
    await page.goto(pagina.ruta);
    await expect(page.locator('html')).toHaveAttribute('lang', pagina.idioma);
    await expect(page.locator('[data-i18n="datos.titulo"]')).toHaveText(traducciones.datos.titulo);
    await expect(page.locator(`${FILAS_DESCARGAS} th`))
      .toHaveText(indice.archivos.map(a => a.anio || traducciones.anios.sinFecha));
    await expect(page.locator(COLUMNAS_DICCIONARIO)).toHaveText([...Comun.CAMPOS_CSV]);
    await expect(page.locator('#tabla-diccionario tbody td'))
      .toHaveText(Comun.CAMPOS_CSV.map(campo => traducciones.datos.columnas[campo]));
    await expect(page.locator('#fecha-corte')).toHaveText(/\d{4}/);
    await expect(page.locator('#cita-sugerida')).toContainText(pagina.ruta);
    await expect(page.locator('.header-nav [aria-current="page"]')).toHaveText(traducciones.nav.datos);
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: el CSV de un año coincide con el diccionario y el índice`, async ({ page, request }) => {
    const indice = await leerIndiceDescargas(request);
    await page.goto(pagina.ruta);
    const columnas = page.locator(COLUMNAS_DICCIONARIO);
    await expect(columnas).toHaveCount(Comun.CAMPOS_CSV.length);
    const [descarga] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(FILAS_DESCARGAS).first().locator('a').first().click(),
    ]);
    const csv = fs.readFileSync(await descarga.path(), 'utf8');
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.slice(BOM.length).split('\r\n')[0]).toBe((await columnas.allTextContents()).join(';'));
    expect(filasDeDatos(csv)).toBe(indice.archivos[0].filas);
    expect(Buffer.byteLength(csv)).toBe(indice.archivos[0].csv.bytes);
  });
}

test('los enlaces de cada año existen con el tamaño del índice', async ({ request }) => {
  const indice = await leerIndiceDescargas(request);
  for (const { csv, json } of indice.archivos) {
    for (const { ruta, bytes } of [csv, json]) {
      const respuesta = await request.head(`/${ruta}`);
      expect(respuesta.status(), ruta).toBe(200);
      expect(Number(respuesta.headers()['content-length']), ruta).toBe(bytes);
    }
  }
});

for (const ruta of PAGINAS_CON_NAV) {
  test(`${ruta}: la navegación lleva a la página de datos`, async ({ page }) => {
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.goto(ruta);
    await page.locator('.header-nav a', { hasText: leerTraducciones(PAGINAS[0].idioma).nav.datos }).click();
    await expect(page.locator('[data-i18n="datos.titulo"]')).toBeVisible();
  });
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta}: da la dirección del feed de contratos nuevos, que es XML`, async ({ page, request }) => {
    await page.goto(pagina.ruta);
    const { boton, panel, campo } = await abrirAvisos(page.locator('#avisos-contratos'));
    await expect(boton).toHaveText(leerTraducciones(pagina.idioma).avisos.boton);
    const url = await campo.inputValue();
    await expect(panel.locator('.avisos-texto a')).toHaveJSProperty('href', url);
    expect(await page.locator('head link[type="application/atom+xml"]').evaluate(l => l.href)).toBe(url);
    const respuesta = await request.get(url);
    expect(respuesta.status()).toBe(200);
    expect(XMLValidator.validate(await respuesta.text())).toBe(true);
  });
}
