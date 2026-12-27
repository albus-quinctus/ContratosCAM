/**
 * tests/calidad-dato.spec.js
 *
 * La calidad del dato que ve quien visita la web: la tabla de completitud de
 * «Sobre» y el aviso sobre las fechas en la ficha. Las cifras y los textos
 * salen de los datos publicados y de las traducciones.
 *
 * Uso: npm run test:web
 */

import fs from 'fs';
import { test, expect } from '@playwright/test';

const RUTA_DATOS = '/data/web/';
const ARCHIVOS_CHART = '**/js/vendor/chart.js-4.4.0/**';
const AVISO_OTRO_ANIO = 'otro_anio_adjudicacion';
const SELECTOR_ANIO = '#anio-completitud';
const FILAS = '#tabla-completitud tbody tr';
const PAGINAS_SOBRE = [
  { ruta: '/sobre.html', idioma: 'es', locale: 'es-ES' },
  { ruta: '/en/sobre.html', idioma: 'en', locale: 'en-GB' },
];

function leerTraducciones(idioma) {
  return JSON.parse(fs.readFileSync(`src/web/locales/${idioma}.json`, 'utf8'));
}

async function pedirJson(request, ruta) {
  return (await request.get(RUTA_DATOS + ruta)).json();
}

/** Comprueba que la tabla dice, para cada dato, las cifras de un año o del total. */
async function comprobarTabla(page, completitud, ambito, { idioma, locale }) {
  const textos = leerTraducciones(idioma).completitud;
  const numero = valor => valor.toLocaleString(locale, { useGrouping: 'always' });
  const filas = page.locator(FILAS);
  await expect(filas).toHaveCount(completitud.tabla.length);
  for (const [i, campo] of completitud.tabla.entries()) {
    const fila = filas.nth(i);
    await expect(fila.locator('th')).toContainText(textos.campos[campo]);
    await expect(fila.locator('td').first()).toHaveText(textos.nDeM
      .replace('{{n}}', numero(ambito.campos[campo].count))
      .replace('{{m}}', numero(ambito.contratos)));
  }
  await expect(page.locator('#nif-completitud')).toContainText(numero(ambito.nif.sinNif));
}

for (const pagina of PAGINAS_SOBRE) {
  test(`${pagina.ruta} dice en cuántos contratos consta cada dato, en total y por año`, async ({ page, request }) => {
    const completitud = await pedirJson(request, 'completitud.json');
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    await page.goto(pagina.ruta);
    await comprobarTabla(page, completitud, completitud.total, pagina);

    const [anio] = completitud.porAnio;
    await page.locator(SELECTOR_ANIO).selectOption({ label: anio.anio });
    await comprobarTabla(page, completitud, anio, pagina);
    expect(errores).toEqual([]);
  });
}

/** Primer contrato publicado con un aviso de fecha, buscando del año más reciente al más antiguo. */
async function contratoConAviso(request, aviso) {
  const indice = await pedirJson(request, 'indice.json');
  for (const entrada of indice.archivos.filter(a => a.anio)) {
    for (const ruta of entrada.detalle) {
      const encontrado = Object.entries(await pedirJson(request, ruta))
        .find(([, detalle]) => detalle.avisos_fecha?.includes(aviso));
      if (encontrado) return { id: encontrado[0], anio: entrada.anio };
    }
  }
  return null;
}

test('la ficha avisa de que la publicación y la adjudicación son de años distintos', async ({ page, request }) => {
  const { id, anio } = await contratoConAviso(request, AVISO_OTRO_ANIO);
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(`/?contrato=${encodeURIComponent(id)}&anio=${anio}`);
  const aviso = page.locator('#modal-content a[href="sobre.html#fecha-publicacion"]');
  await expect(aviso).toHaveText(leerTraducciones('es').avisosFecha[AVISO_OTRO_ANIO]);
  await aviso.click();
  await expect(page.locator('#fecha-publicacion')).toBeVisible();
});
