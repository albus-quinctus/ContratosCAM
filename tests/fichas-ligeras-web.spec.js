/**
 * tests/fichas-ligeras-web.spec.js
 *
 * Licitaciones abiertas y duración de los contratos en la portada, la ficha de
 * organismo y de ayuntamiento sin descargar listados (recientes, reparto por
 * tema y CSV), la explicación de los avisos y el ranking sin adjudicatarios
 * genéricos. Los casos salen de los datos publicados.
 *
 * Uso: npm run test:web
 */

import { test, expect } from '@playwright/test';
import { CalculosCAM, Comun } from '../scripts/lib/calculos-web.js';
import { esAdjudicatarioGenerico } from '../scripts/lib/entity-resolver.js';
import { listadosPorDefecto, RUTA_DATOS } from './listados.js';
import { ARCHIVOS_CHART, abrirAvisos, leerTraducciones } from './utilidades.js';

const IDIOMAS = [
  { codigo: 'es', ruta: '/', locale: 'es-ES' },
  { codigo: 'en', ruta: '/en/', locale: 'en-GB' },
];
const [ESPANOL] = IDIOMAS;
const FICHAS = [
  { parametro: 'organismo', carpeta: 'organismos' },
  { parametro: 'ayuntamiento', carpeta: 'ayuntamientos', nombre: 'Getafe' },
];
// El día en que se hacen las pruebas: antes del primer fin de plazo de los datos
const HOY = '2026-12-29';
const PATRON_LISTADOS = /\/data\/web\/(listado|objeto|detalle)\//;

/** @returns {Promise<object>} La ficha pedida o la primera del índice */
async function cargarFicha(request, { carpeta, nombre }) {
  const indice = await (await request.get(`${RUTA_DATOS}${carpeta}/indice.json`)).json();
  const entrada = nombre ? indice[carpeta].find(e => e.nombre === nombre) : indice[carpeta][0];
  return { entrada, cifras: await (await request.get(`${RUTA_DATOS}${carpeta}/${entrada.archivo}`)).json() };
}

const rutaFicha = (idioma, parametro, nombre) => `${idioma.ruta}organismo?${parametro}=${encodeURIComponent(nombre)}`;

/** Fija el día del navegador sin parar sus temporizadores. */
const fijarHoy = page => page.clock.setFixedTime(new Date(`${HOY}T12:00:00`));

for (const idioma of IDIOMAS) {
  test(`${idioma.ruta}: «Licitaciones abiertas ahora» las muestra por fecha límite`, async ({ page, request }) => {
    const abiertas = (await listadosPorDefecto(request)).filter(c => CalculosCAM.plazoAbierto(c, HOY));
    expect(abiertas.length).toBeGreaterThan(0);
    const textos = leerTraducciones(idioma.codigo).indice;
    await fijarHoy(page);
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.goto(idioma.ruta);
    const boton = page.locator('#btn-abiertas');
    const total = abiertas.length.toLocaleString(idioma.locale, { useGrouping: 'always' });
    await expect(boton).toHaveText(textos.abiertasBoton.replace('{{total}}', total));
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#results-count')).toContainText(textos.tituloAbiertas);
    await expect(page.locator('#results-count .results-count-num')).toContainText(total);
    await expect(page).toHaveURL(/plazo=abierto&col=fin_plazo&dir=asc/);
    const plazos = await page.locator('#tabla-body .cell-plazo').allTextContents();
    expect(plazos).toHaveLength(await page.locator('#tabla-body tr').count());
    const dias = plazos.map(texto => texto.match(/(\d{2})\/(\d{2})\/(\d{4})/).slice(1).reverse().join('-'));
    expect(dias).toEqual([...dias].sort());
    expect(dias[0] >= HOY).toBe(true);
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    await expect(page).not.toHaveURL(/plazo=|col=/);
  });

  test(`${idioma.ruta}: la ficha de un contrato muestra su duración junto al importe`, async ({ page, request }) => {
    const textos = leerTraducciones(idioma.codigo);
    const indice = await (await request.get(`${RUTA_DATOS}indice.json`)).json();
    const [entrada] = indice.archivos;
    const trozo = await (await request.get(RUTA_DATOS + entrada.detalle[0])).json();
    const [id] = Object.entries(trozo).find(([, c]) => c.duracion_unidad === 'ANN' && c.duracion_valor > 1);
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.goto(`${idioma.ruta}?contrato=${encodeURIComponent(id)}&anio=${entrada.anio}`);
    const campo = page.locator('#modal-content .modal-field', { hasText: textos.indice.detalle.duracion });
    await expect(campo.locator('.modal-field-value'))
      .toHaveText(textos.duracion.anios_other.replace('{{count, number}}', trozo[id].duracion_valor));
  });

  for (const ficha of FICHAS) {
    test(`${idioma.ruta}: la ficha de ${ficha.parametro} no descarga listados y enseña temas y CSV`, async ({ page, request }) => {
      const { entrada, cifras } = await cargarFicha(request, ficha);
      const textos = leerTraducciones(idioma.codigo);
      const pedidos = [];
      page.on('request', pedido => pedidos.push(pedido.url()));
      await page.goto(rutaFicha(idioma, ficha.parametro, entrada.nombre));
      await expect(page.locator('#tabla-recientes tr')).toHaveCount(cifras.recientes.length);
      await expect(page.locator('#tabla-recientes tr a').first()).toHaveText(cifras.recientes[0].objeto);
      await expect(page.locator('#tabla-temas tbody tr')).toHaveCount(cifras.temas.length);
      const [primero] = cifras.temas;
      await expect(page.locator('#tabla-temas tbody th').first())
        .toHaveText(primero.tema ? textos.temas[primero.tema] : textos.comun.sinClasificar);
      const { panel } = await abrirAvisos(page.locator('#acciones-ficha'));
      await expect(panel.locator('.avisos-titulo'))
        .toHaveText(textos.avisos.titulo.replace('{{nombre}}', entrada.nombre));
      const csv = await request.get(await page.locator('#enlace-csv').getAttribute('href'));
      expect(csv.status()).toBe(200);
      const [cabecera, ...filas] = (await csv.text()).split('\r\n');
      expect(cabecera).toBe(`\uFEFF${Comun.CAMPOS_CSV.join(';')}`);
      // Una fila por contrato (un salto de línea dentro de un texto va con «\n» solo)
      expect(filas).toHaveLength(cifras.contratos);
      expect(pedidos.filter(url => PATRON_LISTADOS.test(url))).toEqual([]);
    });
  }
}

test('el ranking no tiene fila de ningún adjudicatario genérico', async ({ page, request }) => {
  const contratos = await listadosPorDefecto(request);
  const genericos = contratos.filter(c => c.adjudicatario_generico);
  expect(genericos.length).toBeGreaterThan(0);
  expect(genericos.every(c => esAdjudicatarioGenerico(c.adjudicatario))).toBe(true);
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(`/ranking?q=${encodeURIComponent('varios adjudicatarios')}`);
  await expect(page.locator('#results-count .results-count-num')).toBeVisible();
  await expect(page.locator('#tabla-body')).not.toContainText(/varios adjudicatarios/i);
});

test('la página de datos explica cómo recibir los avisos', async ({ page }) => {
  const textos = leerTraducciones(ESPANOL.codigo).avisos;
  await page.goto('/datos.html');
  const { panel } = await abrirAvisos(page.locator('#avisos-contratos'));
  await expect(panel.locator('.avisos-titulo')).toHaveText(textos.tituloGeneral);
  await expect(panel.locator('li')).toContainText([textos.pasoAplicacion, textos.pasoDireccion]);
  await expect(panel.locator('.avisos-texto').last())
    .toHaveText(textos.nota.replace('{{enlace}}', textos.fuenteAtom));
});
