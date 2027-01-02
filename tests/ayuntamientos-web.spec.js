/**
 * tests/ayuntamientos-web.spec.js
 *
 * Fichas de ayuntamiento (organismo.html?ayuntamiento=) y «Busca tu
 * ayuntamiento», en la portada y en las fichas. Los casos salen de los datos
 * publicados.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { RUTA_DATOS } from './listados.js';
import { leerTraducciones, abrirAvisos } from './utilidades.js';

const IDIOMAS = [
  { codigo: 'es', ruta: '/', locale: 'es-ES' },
  { codigo: 'en', ruta: '/en/', locale: 'en-GB' },
];
const [ESPANOL] = IDIOMAS;
const RUTA_AYUNTAMIENTOS = `${RUTA_DATOS}ayuntamientos/`;
// El servidor local quita «.html» con una redirección que pierde la consulta
const rutaFicha = (idioma, parametro, nombre) => `${idioma.ruta}organismo?${parametro}=${encodeURIComponent(nombre)}`;
const MUNICIPIOS_DE_PRUEBA = ['Getafe', 'Madrid'];

/** @returns {Promise<object>} Las cifras publicadas de un ayuntamiento */
async function cifrasDe(request, municipio) {
  const { ayuntamientos } = await (await request.get(`${RUTA_AYUNTAMIENTOS}indice.json`)).json();
  const { archivo } = ayuntamientos.find(a => a.nombre === municipio);
  return (await request.get(RUTA_AYUNTAMIENTOS + archivo)).json();
}

/** Apunta los errores de JavaScript y de consola de la página. */
function vigilarErrores(page) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', mensaje => {
    if (mensaje.type() === 'error') errores.push(mensaje.text());
  });
  return errores;
}

for (const idioma of IDIOMAS) {
  for (const municipio of MUNICIPIOS_DE_PRUEBA) {
    test(`${idioma.ruta}: la ficha del ayuntamiento de ${municipio} suma sus órganos y los lista`, async ({ page, request }) => {
      const cifras = await cifrasDe(request, municipio);
      const textos = leerTraducciones(idioma.codigo).ayuntamiento;
      const errores = vigilarErrores(page);
      await page.goto(rutaFicha(idioma, 'ayuntamiento', municipio));
      await expect(page.locator('#organismo-nombre')).toHaveText(textos.nombre.replace('{{municipio}}', municipio));
      await expect(page.locator('#organismo-antetitulo')).toHaveText(textos.antetitulo);
      await expect(page.locator('#stat-contratos'))
        .toHaveText(cifras.contratos.toLocaleString(idioma.locale, { useGrouping: 'always' }));
      expect(cifras.contratos).toBe(cifras.organos.reduce((suma, o) => suma + o.contratos, 0));
      await expect(page.locator('#seccion-organos tbody a')).toHaveText(cifras.organos.map(o => o.nombre));
      await expect(page.locator('#seccion-entes tbody a')).toHaveText(cifras.entes.map(o => o.nombre));
      await expect(page.locator('#lista-adjudicatarios li')).toHaveCount(cifras.primeros.length);
      await expect(page.locator('#accion-contratos')).toBeHidden();
      await expect(page.locator('#tabla-recientes tr a[href*="contrato="]').first()).toBeVisible();
      const { campo } = await abrirAvisos(page.locator('#acciones-ficha'));
      const feed = await campo.inputValue();
      expect(new URL(feed).href).toBe(feed);
      expect(feed).toContain('data/feeds/ayuntamientos/');
      expect((await request.get(feed)).status()).toBe(200);
      expect(errores).toEqual([]);
    });
  }
}

test('de la ficha de un ayuntamiento se va a la de un órgano y se vuelve', async ({ page, request }) => {
  const { organos } = await cifrasDe(request, 'Getafe');
  await page.goto(rutaFicha(ESPANOL, 'ayuntamiento', 'Getafe'));
  const href = await page.locator('#seccion-organos tbody a').first().getAttribute('href');
  await page.goto(href.replace('.html?', '?'));
  await expect(page.locator('#organismo-nombre')).toHaveText(organos[0].nombre);
  await expect(page.locator('#seccion-organos')).toBeHidden();
  await expect(page.locator('#accion-contratos')).toBeVisible();
  const alAyuntamiento = page.locator('#enlace-ayuntamiento');
  await expect(alAyuntamiento)
    .toHaveText(leerTraducciones(ESPANOL.codigo).ayuntamiento.verTodo.replace('{{municipio}}', 'Getafe'));
  expect(new URL(await alAyuntamiento.getAttribute('href')).searchParams.get('ayuntamiento')).toBe('Getafe');
});

test('un ayuntamiento que no existe muestra un mensaje', async ({ page }) => {
  await page.goto(rutaFicha(ESPANOL, 'ayuntamiento', 'Villa Inventada'));
  await expect(page.locator('#organismo-nombre'))
    .toHaveText(leerTraducciones(ESPANOL.codigo).ayuntamiento.noEncontrado);
  await expect(page.locator('#organismo-ficha')).toBeHidden();
});

for (const { pagina, ruta } of [
  { pagina: 'la portada', ruta: '/' },
  { pagina: 'una ficha', ruta: rutaFicha(ESPANOL, 'ayuntamiento', 'Getafe') },
]) {
  test(`desde ${pagina} se encuentra un ayuntamiento por parte de su nombre, sin tildes`, async ({ page }) => {
    await page.goto(ruta);
    await expect(page.locator('#lista-municipios option[value="Móstoles"]')).toHaveCount(1);
    await page.getByLabel(leerTraducciones(ESPANOL.codigo).ayuntamiento.buscar).fill('mostol');
    // El servidor local pierde la consulta de «.html»: se comprueba la dirección
    // pedida (como en el resto de enlaces) y se abre sin la extensión. La navegación
    // del formulario se corta para que no llegue después del page.goto y lo pise
    await page.route(/organismo\.html\?/, cortar => cortar.abort());
    const peticion = page.waitForRequest(/organismo\.html\?/);
    await page.locator('#form-ayuntamiento button').click();
    const destino = new URL((await peticion).url());
    expect(destino.searchParams.get('ayuntamiento')).toBe('Móstoles');
    await page.goto(destino.href.replace('.html?', '?'));
    await expect(page.locator('#organismo-nombre')).toHaveText('Ayuntamiento de Móstoles');
  });
}

test('si casan varios municipios se enlazan, y si ninguno se dice', async ({ page }) => {
  await page.goto('/en/');
  const campo = page.locator('#input-ayuntamiento');
  const resultado = page.locator('#resultado-ayuntamiento');
  await campo.fill('rozas');
  await campo.press('Enter');
  await expect(resultado.locator('a')).toHaveText(['Las Rozas de Madrid', 'Rozas de Puerto Real']);
  await campo.fill('xyz');
  await campo.press('Enter');
  await expect(resultado).toHaveText(leerTraducciones('en').ayuntamiento.ninguno);
});
