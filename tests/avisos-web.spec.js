/**
 * tests/avisos-web.spec.js
 *
 * «Recibir avisos de contratos nuevos» en la ficha de un ayuntamiento, en la de
 * una empresa del ranking y en la página de datos: el panel se abre y se
 * cierra, da la URL absoluta del feed y la copia al portapapeles.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { RUTA_FEEDS, ARCHIVO_FEED_GLOBAL, ARCHIVO_INDICE_FEEDS, DIR_FEEDS_EMPRESAS } from '../scripts/lib/feeds-web.js';
import { listadosPorDefecto, RUTA_DATOS } from './listados.js';
import { ARCHIVOS_CHART, abrirAvisos, leerTraducciones } from './utilidades.js';

const IDIOMAS = [
  { codigo: 'es', ruta: '/' },
  { codigo: 'en', ruta: '/en/' },
];
const [ESPANOL] = IDIOMAS;
const MUNICIPIO = 'Getafe';
const PANTALLA_MOVIL = { width: 390, height: 844 };

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

/** @returns {Promise<{ clave: string, ruta: string }>} Una empresa con feed y la ruta del suyo */
async function empresaConFeed(request) {
  const { empresas } = await (await request.get(`/${RUTA_FEEDS}/${ARCHIVO_INDICE_FEEDS}`)).json();
  const clave = (await listadosPorDefecto(request))
    .map(c => c.entity_id).find(id => Object.hasOwn(empresas, id));
  expect(clave, 'Ninguna empresa de los años por defecto tiene feed').toBeDefined();
  return { clave, ruta: `/${RUTA_FEEDS}/${DIR_FEEDS_EMPRESAS}${empresas[clave]}` };
}

/** Las tres páginas que ofrecen avisos: cómo abrirlas y qué deben dar */
const PAGINAS = [
  {
    nombre: 'la ficha de un ayuntamiento',
    contenedor: '#acciones-ficha',
    async abrir(page, idioma, request) {
      const { ayuntamientos } = await (await request.get(`${RUTA_DATOS}ayuntamientos/indice.json`)).json();
      const { archivo } = ayuntamientos.find(a => a.nombre === MUNICIPIO);
      await page.goto(`${idioma.ruta}organismo?ayuntamiento=${MUNICIPIO}`);
      return {
        feed: `/${RUTA_FEEDS}/ayuntamientos/${archivo.replace('.json', '.xml')}`,
        titulo: textos => textos.titulo.replace('{{nombre}}', MUNICIPIO),
      };
    },
  },
  {
    nombre: 'la ficha de una empresa del ranking',
    contenedor: '.modal-empresa-feed',
    async abrir(page, idioma, request) {
      const { clave, ruta } = await empresaConFeed(request);
      await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
      await page.goto(`${idioma.ruta}ranking?empresa=${encodeURIComponent(clave)}`);
      const nombre = await page.locator('#modal-content .modal-empresa-nombre').textContent();
      return { feed: ruta, titulo: textos => textos.tituloEmpresa.replace('{{nombre}}', nombre.trim()) };
    },
  },
  {
    nombre: 'la página de datos',
    contenedor: '#avisos-contratos',
    async abrir(page, idioma) {
      await page.goto(`${idioma.ruta}datos.html`);
      return { feed: `/${RUTA_FEEDS}/${ARCHIVO_FEED_GLOBAL}`, titulo: textos => textos.tituloGeneral };
    },
  },
];

for (const idioma of IDIOMAS) {
  for (const pagina of PAGINAS) {
    test(`${idioma.ruta}: ${pagina.nombre} da la dirección de los avisos y la copia`, async ({ page, request }) => {
      const textos = leerTraducciones(idioma.codigo).avisos;
      const { feed, titulo } = await pagina.abrir(page, idioma, request);
      const contenedor = page.locator(pagina.contenedor);
      await expect(contenedor.locator('.avisos-boton')).toHaveAttribute('aria-expanded', 'false');
      await expect(contenedor.locator('.avisos-panel')).toBeHidden();

      const { boton, panel, campo } = await abrirAvisos(contenedor);
      await expect(boton).toHaveText(textos.boton);
      await expect(boton).toHaveAttribute('aria-expanded', 'true');
      await expect(boton).toHaveAttribute('aria-controls', await panel.getAttribute('id'));
      await expect(panel.locator('.avisos-titulo')).toHaveText(titulo(textos));
      // El panel va en su propia línea, bajo los botones
      const [cajaBoton, cajaPanel] = await Promise.all([boton.boundingBox(), panel.boundingBox()]);
      expect(cajaPanel.y).toBeGreaterThanOrEqual(cajaBoton.y + cajaBoton.height);
      const url = new URL(feed, page.url()).href;
      await expect(campo).toHaveValue(url);
      expect((await request.get(url)).status()).toBe(200);

      const copiar = panel.locator('.avisos-copiar');
      await copiar.click();
      await expect(copiar).toHaveText(textos.copiada);
      await expect(panel.locator('[role="status"]')).toHaveText(textos.direccionCopiada);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      await expect(copiar).toHaveText(textos.copiar);

      await boton.click();
      await expect(panel).toBeHidden();
    });
  }
}

test('Escape cierra el panel y no el diálogo de la empresa que lo contiene', async ({ page, request }) => {
  const [, empresa] = PAGINAS;
  await empresa.abrir(page, ESPANOL, request);
  const { boton, panel, campo } = await abrirAvisos(page.locator(empresa.contenedor));
  await campo.focus();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(boton).toBeFocused();
  await expect(page.locator('#modal-detalle')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-detalle')).toBeHidden();
});

test('si no se puede copiar, deja la dirección seleccionada y lo dice', async ({ page, request }) => {
  const textos = leerTraducciones(ESPANOL.codigo).avisos;
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('sin permiso'));
  });
  const [ayuntamiento] = PAGINAS;
  await ayuntamiento.abrir(page, ESPANOL, request);
  const { panel, campo } = await abrirAvisos(page.locator(ayuntamiento.contenedor));
  await panel.locator('.avisos-copiar').click();
  await expect(panel.locator('[role="status"]')).toHaveText(textos.copiaManual);
  await expect(panel.locator('[role="status"]')).not.toHaveClass('sr-only');
  expect(await campo.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd) === el.value)).toBe(true);
});

test('en el móvil la dirección no ensancha la página', async ({ page, request }) => {
  await page.setViewportSize(PANTALLA_MOVIL);
  const [ayuntamiento] = PAGINAS;
  await ayuntamiento.abrir(page, ESPANOL, request);
  await abrirAvisos(page.locator(ayuntamiento.contenedor));
  expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(PANTALLA_MOVIL.width);
});
