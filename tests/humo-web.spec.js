/**
 * tests/humo-web.spec.js
 *
 * Prueba de humo de la web publicada: cada página carga los datos reales,
 * pinta la tabla, tiene el idioma correcto y no da errores en la consola.
 * Se ejecuta sobre el build (_site/), igual que lo que se despliega.
 *
 * Uso: npm run test:web
 */

// Globales de las funciones que se ejecutan dentro de la página (page.evaluate)
/* global window, document, getComputedStyle */

import fs from 'fs';
import { test, expect } from '@playwright/test';
import { ANIOS_POR_DEFECTO, CAMPOS_APARTE, CAMPOS_LISTADO, VERSION_LISTADO, columnar } from '../scripts/lib/datos-web.js';
import { CalculosCAM } from '../scripts/lib/calculos-web.js';
import { ESTADO, ESTADOS_ABIERTOS } from '../scripts/lib/estados.js';
import { listadosPorDefecto, pedirListado, RUTA_DATOS } from './listados.js';
import {
  ARCHIVOS_CHART, BOTON_ANIOS, CARPETA_CHART, RUTA_INDICE, VER_ANIOS, abrirSelectorAnios, leerTraducciones,
} from './utilidades.js';

// Páginas del sitio, el dato que solo aparece cuando han cargado los contratos,
// la sección que contiene sus gráficas y el botón de cada fila que abre el detalle
const PAGINAS = [
  { ruta: '/', botonDetalle: '.btn-ficha', idioma: 'es', estadistica: '#stat-total', graficas: '#estadisticas', tabla: '#tabla-contratos', entradilla: 'indice' },
  { ruta: '/ranking.html', botonDetalle: '.btn-detalle', idioma: 'es', estadistica: '#stat-total-adj', graficas: '.chart-section-ranking', tabla: '#tabla-ranking', entradilla: 'ranking' },
  { ruta: '/en/', botonDetalle: '.btn-ficha', idioma: 'en', estadistica: '#stat-total', graficas: '#estadisticas', tabla: '#tabla-contratos', entradilla: 'indice' },
  { ruta: '/en/ranking.html', botonDetalle: '.btn-detalle', idioma: 'en', estadistica: '#stat-total-adj', graficas: '.chart-section-ranking', tabla: '#tabla-ranking', entradilla: 'ranking' },
];

// Páginas de contenido estático: sin datos que cargar, solo idioma y textos
const PAGINAS_SIN_DATOS = [
  { ruta: '/datos.html', idioma: 'es' },
  { ruta: '/en/datos.html', idioma: 'en' },
];
// Elemento de la página cuyo texto viene de locales/<idioma>.json
const TITULO_METODOLOGIA = '[data-i18n="datos.titulo"]';

// Valor de las estadísticas antes de cargar los datos (ver src/web/*.html)
const SIN_DATOS = '—';
const IDIOMA_INGLES = PAGINAS.find(p => p.idioma === 'en');
// Chart.js, servido desde el sitio: la web debe seguir mostrando los datos si no carga
// Listados y resumen de la portada (ver src/web/js/datos.js)
const ARCHIVOS_LISTADO = '**/data/web/listado/**';
const ARCHIVO_RESUMEN = 'data/web/resumen.json';
// Cuántos hay en la cabecera de la tabla: solo aparece al pintarla con los listados
const RECUENTO_RESULTADOS = '#results-count .results-count-num';
// Detalle de los contratos: se pide al abrir una ficha (ver src/web/js/datos.js)
const DETALLE_CONTRATOS = '**/data/web/detalle/**';
// Enlace al anuncio original dentro de una ficha
const ENLACE_ANUNCIO = '#modal-content a[href^="http"]';
// Celda del enlace al anuncio de cada contrato del modal del ranking
const CELDA_ENLACE_RANKING = 'td.modal-contrato-link';
// Columnas del CSV exportado, tal como se publican (se escriben aquí a propósito:
// el test avisa si cambian)
const CABECERA_CSV = 'id;expediente;objeto;tipo;procedimiento;estado;organismo;categoria_organismo;cpv;importe;importe_iva;valor_estimado;acuerdo_marco;avisos_importe;duplicado_de;fuera_de_totales;sin_adjudicacion;adjudicatario;nif_adjudicatario;reparto_lotes;fecha_publicacion;fecha_adjudicacion;url_origen';
// Celda de la portada en la que se pulsa para abrir una ficha: en el centro de
// la fila está el estado, que al pulsarlo se explica en vez de abrirla
const CELDA_QUE_ABRE_FICHA = '#tabla-body tr .col-organismo';
// Una fila del CSV con la URL del anuncio al final (campo url_origen)
const FILA_CSV_CON_URL = /;https?:\/\/[^;\r\n]+\r?$/m;
const BOM = '\uFEFF';
// Búsqueda que no coincide con ningún contrato: deja las estadísticas a cero
const BUSQUEDA_SIN_RESULTADOS = 'zzqxjwv';
const CERO_RESULTADOS = '0';
const PAGINAS_ESPANOL = PAGINAS.filter(p => p.idioma === 'es');
// Marcador del número en los textos de las traducciones
const MARCADOR_NUMERO = '{{count, number}}';
// Texto con el que la web da formato a los importes (ver formatearImporte)
const FORMATO_IMPORTE = { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 };

/**
 * Apunta los errores de JavaScript y de consola de la página.
 * @param {import('@playwright/test').Page} page
 * @param {string} [urlIgnorada] - No apunta los errores de consola de recursos cuya URL la contenga
 */
function vigilarErrores(page, urlIgnorada) {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  page.on('console', mensaje => {
    if (mensaje.type() !== 'error') return;
    if (urlIgnorada && mensaje.location().url.includes(urlIgnorada)) return;
    errores.push(mensaje.text());
  });
  return errores;
}

/** Abre una página con Chart.js cortado, apuntando sus errores. */
async function abrirSinGraficas(page, ruta) {
  const errores = vigilarErrores(page, CARPETA_CHART);
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(ruta);
  return errores;
}

async function comprobarDatosCargados(page, { idioma, estadistica }) {
  await expect(page.locator('html')).toHaveAttribute('lang', idioma);
  await expect(page.locator(estadistica)).not.toHaveText(SIN_DATOS);
  await expect(page.locator(estadistica)).toHaveText(/\d/);
  await expect(page.locator('#tabla-body tr').first()).toBeVisible();
  // La portada se pinta antes con el resumen: hay que esperar a los listados
  await expect(page.locator(RECUENTO_RESULTADOS)).toBeVisible();
}

/** Lleva la sección de las gráficas a la pantalla, que es cuando se carga Chart.js. */
async function verGraficas(page, pagina) {
  await page.locator(pagina.graficas).evaluate(seccion => seccion.scrollIntoView());
}

/** Muestra las gráficas y espera a que todas estén pintadas. */
async function esperarGraficas(page, pagina) {
  await verGraficas(page, pagina);
  const canvas = page.locator(`${pagina.graficas} canvas`);
  await expect(page.locator(TABLA_GRAFICA)).toHaveCount(await canvas.count());
  await expect.poll(() => canvas.evaluateAll(lista => lista.every(c => Boolean(window.Chart?.getChart(c))))).toBe(true);
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta} carga los datos sin errores`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_SIN_DATOS) {
  test(`${pagina.ruta} se muestra traducida y sin errores`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await expect(page.locator('html')).toHaveAttribute('lang', pagina.idioma);
    await expect(page.locator(TITULO_METODOLOGIA)).toHaveText(leerTraducciones(pagina.idioma).datos.titulo);
    expect(errores).toEqual([]);
  });
}

test('con el navegador en inglés, la portada redirige a /en/', async ({ browser }) => {
  const contexto = await browser.newContext({ locale: 'en-US' });
  const page = await contexto.newPage();
  await page.goto(PAGINAS[0].ruta);
  await expect(page).toHaveURL(new RegExp(`${IDIOMA_INGLES.ruta}$`));
  await comprobarDatosCargados(page, IDIOMA_INGLES);
  await contexto.close();
});

for (const pagina of PAGINAS_ESPANOL) {
  test(`sin Chart.js, ${pagina.ruta} oculta las gráficas y los filtros funcionan`, async ({ page }) => {
    const erroresJs = [];
    page.on('pageerror', error => erroresJs.push(error.message));
    await page.route(ARCHIVOS_CHART, ruta => ruta.abort());
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await verGraficas(page, pagina);
    await expect(page.locator(pagina.graficas)).toBeHidden();
    await page.locator('#input-busqueda').fill(BUSQUEDA_SIN_RESULTADOS);
    await expect(page.locator(pagina.estadistica)).toHaveText(CERO_RESULTADOS);
    expect(erroresJs).toEqual([]);
  });
}

const PAGINAS_RANKING = PAGINAS.filter(p => p.estadistica === '#stat-total-adj');
const PAGINAS_INDICE = PAGINAS.filter(p => p.estadistica === '#stat-total');

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: la ficha de un contrato carga su detalle y enlaza al anuncio`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator(CELDA_QUE_ABRE_FICHA).first().click();
    // El último es el del propio contrato: antes van los de sus otras publicaciones
    await expect(page.locator(ENLACE_ANUNCIO).last()).toHaveText(leerTraducciones(pagina.idioma).indice.detalle.verAnuncio);
    expect(errores).toEqual([]);
  });
}

/** Respuestas con las que falla el detalle: sin conexión o sin el contrato pedido */
const FALLOS_DETALLE = [
  { nombre: 'sin conexión', responder: ruta => ruta.abort() },
  { nombre: 'sin el contrato en su trozo', responder: ruta => ruta.fulfill({ json: {} }) },
];

for (const { nombre, responder } of FALLOS_DETALLE) {
  test(`si falla el detalle (${nombre}), la ficha lo avisa y no muestra enlaces`, async ({ page }) => {
    const errores = [];
    page.on('pageerror', error => errores.push(error.message));
    await page.route(DETALLE_CONTRATOS, responder);
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.goto(PAGINAS[0].ruta);
    await comprobarDatosCargados(page, PAGINAS[0]);
    await page.locator(CELDA_QUE_ABRE_FICHA).first().click();
    await expect(page.locator('#modal-content')).toContainText(leerTraducciones(PAGINAS[0].idioma).comun.errorCargaDetalle);
    await expect(page.locator(ENLACE_ANUNCIO)).toHaveCount(0);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_RANKING) {
  test(`${pagina.ruta}: el modal de una empresa carga los enlaces a sus anuncios`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#tabla-body tr').first().click();
    await expect(page.locator(`${CELDA_ENLACE_RANKING} a[href^="http"]`).first()).toBeVisible();
    await expect(page.locator('#modal-content table caption'))
      .toHaveText(leerTraducciones(pagina.idioma).ranking.detalle.contratosIndividuales);
    expect(errores).toEqual([]);
  });
}

test('si falla el detalle, el modal del ranking lo avisa y no muestra enlaces', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route(DETALLE_CONTRATOS, ruta => ruta.abort());
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  const pagina = PAGINAS_RANKING[0];
  await page.goto(pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('#tabla-body tr').first().click();
  await expect(page.locator('#modal-content')).toContainText(leerTraducciones(pagina.idioma).comun.errorCargaDetalle);
  await expect(page.locator(`${CELDA_ENLACE_RANKING} a`)).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('el CSV exportado incluye las columnas del detalle', async ({ page }) => {
  const errores = await abrirSinGraficas(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  const [descarga] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btn-exportar').click(),
  ]);
  const csv = fs.readFileSync(await descarga.path(), 'utf8').replace(BOM, '');
  expect(csv.split(/\r?\n/)[0]).toBe(CABECERA_CSV);
  expect(csv).toMatch(FILA_CSV_CON_URL);
  await expect(page.locator('#btn-exportar')).toBeEnabled();
  await expect(page.locator('#btn-exportar')).toHaveText(leerTraducciones(PAGINAS_INDICE[0].idioma).comun.exportarCsv);
  expect(errores).toEqual([]);
});

test('si falla el detalle, el botón del CSV lo indica', async ({ page }) => {
  const errores = [];
  page.on('pageerror', error => errores.push(error.message));
  await page.route(DETALLE_CONTRATOS, ruta => ruta.abort());
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  await page.goto(PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await page.locator('#btn-exportar').click();
  await expect(page.locator('#btn-exportar')).toHaveText(leerTraducciones(PAGINAS_INDICE[0].idioma).comun.errorCsv);
  await expect(page.locator('#btn-exportar')).toBeEnabled();
  expect(errores).toEqual([]);
});

/**
 * Contrato con reparto de lotes que carga la web por defecto (el año más
 * reciente): el de mayor importe de su empresa que tiene otros adjudicatarios
 * con NIF. Se elige a partir de los datos publicados, no de un contrato fijo.
 * @param {import('@playwright/test').APIRequestContext} request
 */
async function contratoConReparto(request) {
  const indice = await (await request.get(RUTA_INDICE)).json();
  const listado = await pedirListado(request, indice.archivos.find(a => a.anio));
  const candidatos = listado
    .filter(c => !c.duplicado_de && c.reparto_lotes && c.reparto_lotes.otros.some(e => e.nif_adjudicatario))
    .sort((a, b) => (b.reparto_lotes.importe_propio || 0) - (a.reparto_lotes.importe_propio || 0));
  expect(candidatos.length).toBeGreaterThan(0);
  const [caso] = candidatos;
  return { caso, otroNif: caso.reparto_lotes.otros.find(e => e.nif_adjudicatario).nif_adjudicatario };
}

test('la portada encuentra un contrato por el NIF de otro adjudicatario y avisa de los demás', async ({ page, request }) => {
  const { caso, otroNif } = await contratoConReparto(request);
  const errores = await abrirSinGraficas(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await page.locator('#input-busqueda').fill(`${otroNif} ${caso.expediente}`);
  const fila = page.locator('#tabla-body tr').first();
  await expect(fila.locator('.cell-adjudicatario')).toContainText(caso.adjudicatario);
  const otros = caso.reparto_lotes.otros;
  await expect(fila.locator('.adjudicatarios-mas')).toHaveText(
    leerTraducciones(PAGINAS_INDICE[0].idioma).indice.adjudicatariosMas.replace(MARCADOR_NUMERO, String(otros.length)));
  expect(errores).toEqual([]);
});

/** @returns {string} El texto sin tildes, pero con su ñ */
const sinTildes = texto => texto.normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC');

test('la portada encuentra y resalta un texto con tildes al escribirlo sin ellas', async ({ page, request }) => {
  const [palabra] = (await listadosPorDefecto(request))
    .flatMap(c => (c.objeto || '').split(/\s+/)).filter(p => /^\p{L}{6,}$/u.test(p) && sinTildes(p) !== p);
  const errores = await abrirSinGraficas(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await page.locator('#input-busqueda').fill(sinTildes(palabra).toLowerCase());
  await expect(page.locator('#tabla-body mark').first()).toHaveText(/\p{L}/u);
  const marcado = await page.locator('#tabla-body mark').first().textContent();
  expect(sinTildes(marcado).toLowerCase()).toBe(sinTildes(palabra).toLowerCase());
  expect(errores).toEqual([]);
});

test('el ranking busca cada término por separado y sin tildes', async ({ page, request }) => {
  const empresa = (await listadosPorDefecto(request)).find(c => c.adjudicatario && !c.duplicado_de && !c.acuerdo_marco
    && c.adjudicatario.split(/\s+/).length > 1).adjudicatario;
  const pagina = PAGINAS_RANKING[0];
  const errores = await abrirSinGraficas(page, pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  const invertida = sinTildes(empresa).split(/\s+/).reverse().join(' ').toLowerCase();
  await page.locator('#input-busqueda').fill(invertida);
  await expect(page.locator('#tabla-body .empresa-nombre', { hasText: empresa }).first()).toBeVisible();
  expect(errores).toEqual([]);
});

/**
 * Un tipo y un organismo que una misma empresa tiene por separado, pero no en
 * un mismo contrato, habiendo otros contratos con los dos.
 * @param {object[]} contratos - Con tipo, organismo y adjudicatario
 * @returns {{ tipo: string, organismo: string, nif: string }}
 */
function casoSinContratoComun(contratos) {
  const clave = c => JSON.stringify([c.tipo, c.organismo]);
  const parejas = new Set(contratos.map(clave));
  const porNif = new Map();
  for (const c of contratos.filter(x => x.nif_adjudicatario)) {
    porNif.set(c.nif_adjudicatario, [...(porNif.get(c.nif_adjudicatario) || []), c]);
  }
  for (const [nif, suyos] of porNif) {
    const propias = new Set(suyos.map(clave));
    for (const { tipo } of suyos) {
      const otro = suyos.find(({ organismo }) => {
        const pareja = clave({ tipo, organismo });
        return parejas.has(pareja) && !propias.has(pareja);
      });
      if (otro) return { tipo, organismo: otro.organismo, nif };
    }
  }
  throw new Error('Ninguna empresa sirve para el caso');
}

test('el ranking con tipo y organismo no lista empresas sin contratos', async ({ page, request }) => {
  const contratos = (await listadosPorDefecto(request))
    .filter(c => c.adjudicatario && !c.duplicado_de && !c.acuerdo_marco && c.tipo && c.organismo);
  const caso = casoSinContratoComun(contratos);
  const pagina = PAGINAS_RANKING[0];
  const errores = await abrirSinGraficas(page, pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('#filtro-tipo').selectOption(caso.tipo);
  await page.locator('#filtro-organismo').selectOption(caso.organismo);
  await expect(page.locator('#tabla-body .num-contratos').first()).toBeVisible();
  const numeros = await page.locator('#tabla-body .num-contratos').allTextContents();
  expect(numeros).not.toContain('0');
  await page.locator('#input-busqueda').fill(caso.nif);
  await expect(page.locator('#tabla-body tr[data-idx]')).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('el modal del ranking muestra a cada empresa solo el importe de sus lotes', async ({ page, request }) => {
  const { caso } = await contratoConReparto(request);
  const pagina = PAGINAS_RANKING[0];
  const errores = await abrirSinGraficas(page, pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('#input-busqueda').fill(caso.nif_adjudicatario);
  await page.locator('#tabla-body tr').first().click();
  const importe = page.locator('#modal-content tr', { hasText: caso.objeto }).locator('.modal-contrato-importe');
  await expect(importe).toHaveText(caso.reparto_lotes.importe_propio.toLocaleString('es-ES', FORMATO_IMPORTE));
  await expect(importe).not.toHaveText(caso.importe.toLocaleString('es-ES', FORMATO_IMPORTE));
  expect(errores).toEqual([]);
});

// Categoría de los contratos sin organismo clasificado (ver src/web/js/filtros.js)
const CATEGORIA_SIN_CLASIFICAR = 'otros';
// Tipo con etiqueta traducida (ver locales/*.json → tipos)
const TIPO_CON_ETIQUETA = 'servicios';
// Las claves del ETL llevan guion bajo: no debe verse en los selectores
const SEPARADOR_CLAVE = '_';
// Importes de un rango inválido (mínimo mayor que el máximo)
const IMPORTE_MINIMO_INVALIDO = '1000';
const IMPORTE_MAXIMO_INVALIDO = '10';
const SELECTOR_ANIOS = '#selector-anios-casillas';

/** Contrato adjudicado a un genérico sin lotes que digan a quién: no está en el ranking. */
const esGenericoSinLotes = c => Boolean(c.adjudicatario_generico) && !c.reparto_lotes;

/** Categoría con más contratos y su recuento. */
function categoriaMayoritaria(contratos) {
  const conteo = new Map();
  for (const c of contratos) {
    const categoria = c.categoria_organismo || CATEGORIA_SIN_CLASIFICAR;
    conteo.set(categoria, (conteo.get(categoria) || 0) + 1);
  }
  const [categoria, total] = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0];
  return { categoria, total };
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta}: el contador de cada categoría cuenta sus contratos`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    // El ranking solo incluye contratos con adjudicatario, y cada uno cuenta una
    // vez; por defecto suma lo adjudicado, sin los acuerdos marco
    const contados = PAGINAS_RANKING.includes(pagina)
      ? contratos.filter(c => c.adjudicatario && !c.acuerdo_marco && !c.duplicado_de && !esGenericoSinLotes(c))
      : contratos;
    const { categoria, total } = categoriaMayoritaria(contados);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator(`#filtro-categoria option[value="${categoria}"]`)).toHaveText(new RegExp(`\\(${total}\\)$`));
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: tipo y procedimiento se muestran traducidos`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator(`#filtro-tipo option[value="${TIPO_CON_ETIQUETA}"]`))
      .toHaveText(leerTraducciones(pagina.idioma).tipos[TIPO_CON_ETIQUETA]);
    const selectores = PAGINAS_INDICE.includes(pagina) ? ['#filtro-tipo', '#filtro-procedimiento'] : ['#filtro-tipo'];
    for (const selector of selectores) {
      const textos = await page.locator(`${selector} option`).allTextContents();
      expect(textos.filter(texto => texto.includes(SEPARADOR_CLAVE))).toEqual([]);
    }
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: el selector de años sale del índice y nunca se queda vacío`, async ({ page, request }) => {
    const indice = await (await request.get(RUTA_INDICE)).json();
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    const etiquetas = page.locator(`${SELECTOR_ANIOS} label`);
    // Las barras van del año más antiguo al más reciente, con sus dos últimas cifras
    const { sinFechaCorta, sinSeleccion } = leerTraducciones(pagina.idioma).anios;
    await expect(etiquetas).toHaveText(indice.archivos.map(a => a.anio?.slice(-2) ?? sinFechaCorta).reverse());
    const marcadas = page.locator(`${SELECTOR_ANIOS} input:checked`);
    await expect(marcadas).toHaveCount(ANIOS_POR_DEFECTO);
    await abrirSelectorAnios(page);
    for (let i = 0; i < indice.archivos.length; i++) {
      await etiquetas.nth(i).locator('input').evaluate(casilla => { if (casilla.checked) casilla.click(); });
    }
    await expect(marcadas).toHaveCount(0);
    await expect(page.locator(VER_ANIOS)).toBeDisabled();
    await expect(page.locator('.anios-resumen')).toHaveText(sinSeleccion);
    // Sin años no se puede aplicar, y al cerrar vuelven los que había
    await page.locator(BOTON_ANIOS).click();
    await expect(marcadas).toHaveCount(ANIOS_POR_DEFECTO);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: avisa si el importe mínimo supera al máximo`, async ({ page }) => {
    const traducciones = leerTraducciones(pagina.idioma);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#btn-filtros').click();
    await page.locator('#filtro-importe-min').fill(IMPORTE_MINIMO_INVALIDO);
    await page.locator('#filtro-importe-max').fill(IMPORTE_MAXIMO_INVALIDO);
    await expect(page.locator('#aviso-importe')).toHaveText(traducciones.filtros.importeRangoInvalido);
    await expect(page.locator('#filtro-importe-min')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#filtro-importe-max')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#results-count')).not.toContainText(traducciones.comun.sinResultados);
    await page.locator('#filtro-importe-min').fill('');
    await expect(page.locator('#aviso-importe')).toBeHidden();
    expect(errores).toEqual([]);
  });
}

// Expediente con número y año, que la búsqueda no confunde con un nombre
const EXPEDIENTE_NUMERICO = /^\d+\/\d{4}$/;

/** Despliega el panel de filtros si la página lo pliega (la portada). */
async function abrirFiltros(page) {
  const boton = page.locator('#btn-filtros');
  if (await boton.count() > 0) await boton.click();
}

/** Marca todos los años, espera a que su valor esté entre las opciones y lo elige. */
async function elegirValor(page, id, valor) {
  await abrirSelectorAnios(page);
  await page.locator('#btn-todos-anios').click();
  await expect(page.locator(`#${id} option[value=${JSON.stringify(valor)}]`)).toHaveCount(1);
  await abrirFiltros(page);
  await page.locator(`#${id}`).selectOption(valor);
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta}: avisa del filtro que se quita al cambiar de años`, async ({ page, request }) => {
    const indice = await (await request.get(RUTA_INDICE)).json();
    const recientes = await listadosPorDefecto(request);
    const organismosRecientes = new Set(recientes.map(c => c.organismo));
    const antiguo = indice.archivos.filter(a => a.anio).at(-1);
    const listadoAntiguo = await pedirListado(request, antiguo);
    const organismo = listadoAntiguo.find(c => c.organismo && c.adjudicatario && !c.duplicado_de && !organismosRecientes.has(c.organismo)).organismo;

    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await elegirValor(page, 'filtro-organismo', organismo);
    await expect(page.locator('#aviso-filtros')).toBeHidden();
    await abrirSelectorAnios(page);
    for (const { archivo } of indice.archivos.slice(ANIOS_POR_DEFECTO)) {
      await page.locator(`${SELECTOR_ANIOS} input[value="${archivo}"]`).evaluate(casilla => casilla.click());
    }
    await page.locator(VER_ANIOS).click();
    await expect(page.locator('#aviso-filtros')).toBeVisible();
    await expect(page.locator('#aviso-filtros')).toContainText(organismo);
    await expect(page.locator('#filtro-organismo')).toHaveValue('');
    await page.locator('#btn-limpiar').evaluate(boton => boton.click());
    await expect(page.locator('#aviso-filtros')).toBeHidden();
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: sin resultados, ofrece buscar en todos los años`, async ({ page, request }) => {
    const indice = await (await request.get(RUTA_INDICE)).json();
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    // Un NIF (ranking) o un expediente (portada) de los años no cargados por
    // defecto que no aparece en los que sí lo están
    const recientes = await listadosPorDefecto(request);
    const antiguos = (await Promise.all(indice.archivos.filter(a => a.anio).slice(ANIOS_POR_DEFECTO)
      .map(a => pedirListado(request, a)))).flat();
    let busqueda;
    if (PAGINAS_RANKING.includes(pagina)) {
      const nifsRecientes = new Set(recientes.map(c => c.nif_adjudicatario));
      busqueda = antiguos.find(c => c.adjudicatario && !c.duplicado_de && c.nif_adjudicatario && !nifsRecientes.has(c.nif_adjudicatario))?.nif_adjudicatario;
    } else {
      const textoRecientes = recientes.map(c => JSON.stringify(c)).join('\n');
      busqueda = antiguos.find(c => EXPEDIENTE_NUMERICO.test(c.expediente)
        && !textoRecientes.includes(c.expediente))?.expediente;
    }
    expect(busqueda, 'Ningún contrato de otros años sirve para el caso').toBeDefined();
    const traducciones = leerTraducciones(pagina.idioma).comun;
    await page.locator('#input-busqueda').fill(busqueda);
    const boton = page.locator('.empty-state button', { hasText: traducciones.buscarTodosAnios });
    await expect(page.locator('.empty-state')).toContainText(traducciones.fueraDeAnios);
    await boton.click();
    await expect(page.locator(`${SELECTOR_ANIOS} input:checked`)).toHaveCount(indice.archivos.length);
    await expect(page.locator('#tabla-body .empty-state')).toHaveCount(0);
    await expect(page.locator('#tabla-body tr').first()).toBeVisible();
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: con fechas sin resultados, ofrece buscar en todos los años`, async ({ page, request }) => {
    // El año más antiguo del índice: no tiene contratos en los cargados por defecto
    const indice = await (await request.get(RUTA_INDICE)).json();
    const { anio } = indice.archivos.filter(a => a.anio).at(-1);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await abrirFiltros(page);
    await page.locator('#filtro-fecha-desde').fill(`${anio}-01-01`);
    await page.locator('#filtro-fecha-hasta').fill(`${anio}-12-31`);
    await expect(page.locator('.empty-state button', { hasText: leerTraducciones(pagina.idioma).comun.buscarTodosAnios })).toBeVisible();
    expect(errores).toEqual([]);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Importes: lo adjudicado y el techo de los acuerdos marco, por separado
// ─────────────────────────────────────────────────────────────────────────────

// Selector de la vista de importes del ranking y su opción del techo
const VISTA_IMPORTE = '#vista-importe';
const VISTA_TECHO = 'techo';
const NOTA_CIFRAS = '#nota-cifras';
const ENLACE_COMO_LEER = 'datos.html#como-leer-cifras';
const ENLACE_DUPLICADOS = 'datos.html#duplicados';

// Locale de Intl de cada idioma, como en js/i18n.js
const LOCALE_INTL = Object.freeze({ es: 'es-ES', en: 'en-GB' });

/** Importe con el formato entero de la web, en el idioma de la página. */
function formatear(valor, idioma) {
  return valor.toLocaleString(LOCALE_INTL[idioma], FORMATO_IMPORTE);
}

/** @returns {boolean} Si el importe de un contrato entra en las sumas */
function esSumable(c) {
  return !c.fuera_de_totales && !c.sin_adjudicacion && c.estado !== ESTADO.ANULADO;
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: el importe adjudicado no suma el techo de los acuerdos marco ni lo sin adjudicar`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const suma = lista => lista.filter(esSumable).reduce((s, c) => s + (c.importe || 0), 0);
    const acuerdosMarco = contratos.filter(c => c.acuerdo_marco);
    expect(acuerdosMarco.length).toBeGreaterThan(0);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator('#stat-importe')).toHaveAttribute('title',
      formatear(suma(contratos.filter(c => !c.acuerdo_marco && c.adjudicatario)), pagina.idioma));
    const sinAdjudicatario = contratos.filter(c => !c.acuerdo_marco && !c.adjudicatario && !c.sin_adjudicacion);
    await expect(page.locator('#stat-en-licitacion')).toHaveAttribute('title',
      formatear(suma(sinAdjudicatario.filter(c => ESTADOS_ABIERTOS.includes(c.estado))), pagina.idioma));
    await expect(page.locator('#stat-cerrados-sin-adjudicatario')).toHaveAttribute('title',
      formatear(suma(sinAdjudicatario.filter(c => !ESTADOS_ABIERTOS.includes(c.estado))), pagina.idioma));
    await expect(page.locator('#cobertura-texto')).toContainText(
      leerTraducciones(pagina.idioma).cobertura.periodo.split('{{')[0]);
    await expect(page.locator('#stat-techo')).toHaveAttribute('title', formatear(suma(acuerdosMarco), pagina.idioma));
    await expect(page.locator(`${NOTA_CIFRAS} a`)).toHaveAttribute('href', ENLACE_COMO_LEER);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: una copia se marca y su ficha enlaza a la otra publicación`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const copia = contratos.find(c => c.duplicado_de && c.expediente && c.organismo);
    expect(copia).toBeDefined();
    const traducciones = leerTraducciones(pagina.idioma);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#input-busqueda').fill(`${copia.expediente} ${copia.organismo}`);
    await page.locator('#tabla-body tr', { hasText: traducciones.comun.copiaPublicacion }).first().click();
    await expect(page.locator('#modal-content')).toContainText(traducciones.indice.detalle.copiaDe);
    await expect(page.locator('#modal-content a.badge--marca', { hasText: traducciones.comun.copiaPublicacion }))
      .toHaveAttribute('href', ENLACE_DUPLICADOS);
    expect(errores).toEqual([]);
  });
}

/**
 * Lo que suma el ranking de unos contratos: a cada empresa, su parte del
 * importe (con lotes repartidos, la de sus lotes; un lote sin importe no
 * suma), salvo los anulados y los errores evidentes de la fuente. Lo de un
 * adjudicatario genérico («Varios adjudicatarios») no es de ninguna empresa.
 */
function sumaDelRanking(contratos) {
  const partes = c => (c.reparto_lotes
    ? [c.reparto_lotes.importe_propio, ...c.reparto_lotes.otros.map(e => e.importe)]
    : [esGenericoSinLotes(c) ? 0 : c.importe]);
  return contratos
    .filter(c => c.adjudicatario && esSumable(c))
    .flatMap(partes)
    .reduce((s, importe) => s + (importe || 0), 0);
}

for (const pagina of PAGINAS_RANKING) {
  test(`${pagina.ruta}: el importe del ranking reparte cada contrato sin contarlo dos veces`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator('#stat-importe-total')).toHaveAttribute('title',
      formatear(sumaDelRanking(contratos.filter(c => !c.acuerdo_marco)), pagina.idioma));
    await page.locator(VISTA_IMPORTE).selectOption(VISTA_TECHO);
    await expect(page.locator('#stat-importe-total')).toHaveAttribute('title',
      formatear(sumaDelRanking(contratos.filter(c => c.acuerdo_marco)), pagina.idioma));
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: la vista del techo ordena los acuerdos marco`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const acuerdosMarco = contratos.filter(c => c.acuerdo_marco && c.adjudicatario && !c.duplicado_de);
    const { categoria, total } = categoriaMayoritaria(acuerdosMarco);
    const traducciones = leerTraducciones(pagina.idioma);
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator(VISTA_IMPORTE).selectOption(VISTA_TECHO);
    await expect(page.locator('#stat-importe-etiqueta')).toHaveText(traducciones.comun.techoAcuerdosMarco);
    await expect(page.locator(`#filtro-categoria option[value="${categoria}"]`)).toHaveText(new RegExp(`\\(${total}\\)$`));
    // Cada contrato del modal es un acuerdo marco, con su marca enlazada a la explicación
    await page.locator('#tabla-body tr').first().click();
    await expect(page.locator('.modal-contrato-objeto a.badge--marca').first())
      .toHaveText(traducciones.comun.acuerdoMarco);
    await page.keyboard.press('Escape');
    // «Limpiar» vuelve a lo adjudicado
    await page.locator('#btn-limpiar').click();
    await expect(page.locator(VISTA_IMPORTE)).not.toHaveValue(VISTA_TECHO);
    await expect(page.locator('#stat-importe-etiqueta')).toHaveText(traducciones.comun.importeAdjudicado);
    expect(errores).toEqual([]);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Accesibilidad: teclado, diálogos, gráficas, movimiento y tamaño de controles
// ─────────────────────────────────────────────────────────────────────────────

const DIALOGO_DETALLE = '#modal-detalle';
const CERRAR_DETALLE = '#modal-close';
const TABLA_GRAFICA = '.tabla-grafica';
const SALTAR_CONTENIDO = '.saltar-contenido';
const CONTENIDO = '#contenido';
const CABECERA_FECHA = 'th[data-col="fecha_publicacion"]';
const CABECERA_IMPORTE = 'th[data-col="importe"]';
// Elementos del diálogo que pueden recibir el foco
const ENFOCABLES = 'a[href], button';
// Punto de la ventana que queda fuera del cuadro del diálogo
const FUERA_DEL_DIALOGO = Object.freeze({ x: 5, y: 5 });
// Lado mínimo, en píxeles, de los controles pequeños
const LADO_MINIMO = 24;
// Valor de una cifra en la etiqueta de una gráfica
const CON_CIFRAS = /\d/;

/**
 * Dónde está el foco respecto al diálogo abierto. Al pasar del último elemento
 * de un diálogo modal, Chromium lleva el foco a la interfaz del navegador y la
 * página informa de document.body: el resto del documento queda inerte.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<'dialogo'|'navegador'|'fuera'>}
 */
function dondeEstaElFoco(page) {
  return page.evaluate(selector => {
    const activo = document.activeElement;
    if (document.querySelector(selector).contains(activo)) return 'dialogo';
    return activo === document.body ? 'navegador' : 'fuera';
  }, DIALOGO_DETALLE);
}

test('la portada ordena con el teclado y lo indica con aria-sort', async ({ page }) => {
  const errores = await abrirSinGraficas(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  await expect(page.locator(CABECERA_FECHA)).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('th[aria-sort]')).toHaveCount(1);
  const iconos = page.locator('.sort-icon');
  await expect(page.locator('.sort-icon[aria-hidden="true"]')).toHaveCount(await iconos.count());
  await page.locator(`${CABECERA_IMPORTE} .boton-orden`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(CABECERA_IMPORTE)).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator(CABECERA_FECHA)).not.toHaveAttribute('aria-sort');
  await page.keyboard.press('Enter');
  await expect(page.locator(CABECERA_IMPORTE)).toHaveAttribute('aria-sort', 'descending');
  expect(errores).toEqual([]);
});

for (const pagina of PAGINAS_ESPANOL) {
  test(`${pagina.ruta}: el detalle se abre con el teclado, no deja salir el foco y Escape lo devuelve al botón`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator('#tabla-body tr[role="button"]')).toHaveCount(0);
    const boton = page.locator(pagina.botonDetalle).first();
    const dialogo = page.locator(DIALOGO_DETALLE);
    await boton.focus();
    await page.keyboard.press('Enter');
    await expect(dialogo).toBeVisible();
    await expect(page.locator(CERRAR_DETALLE)).toBeFocused();
    const cargado = PAGINAS_INDICE.includes(pagina) ? ENLACE_ANUNCIO : `${CELDA_ENLACE_RANKING} a`;
    await expect(page.locator(cargado).first()).toBeVisible();
    const pulsaciones = await dialogo.locator(ENFOCABLES).count() + 2;
    for (let i = 0; i < pulsaciones; i++) {
      await page.keyboard.press('Tab');
      expect(await dondeEstaElFoco(page)).not.toBe('fuera');
    }
    // Con el foco en un término, el primer Escape solo cerraría su definición
    await page.locator(CERRAR_DETALLE).focus();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(boton).toBeFocused();

    // Con el ratón: se abre desde la fila y se cierra con su botón o pulsando fuera
    const celda = page.locator('#tabla-body tr').first().locator('td').nth(1);
    await celda.click();
    await page.locator(CERRAR_DETALLE).click();
    await expect(dialogo).toBeHidden();
    await expect(boton).toBeFocused();
    await celda.click();
    await expect(dialogo).toBeVisible();
    await page.mouse.click(FUERA_DEL_DIALOGO.x, FUERA_DEL_DIALOGO.y);
    await expect(dialogo).toBeHidden();
    expect(errores).toEqual([]);
  });
}

/** Indica, por cada gráfica de la página, su opción `animation`. */
function animacionesDeGraficas(page, pagina) {
  return page.locator(`${pagina.graficas} canvas`)
    .evaluateAll(canvas => canvas.map(c => window.Chart.getChart(c).options.animation !== false));
}

for (const pagina of PAGINAS_ESPANOL) {
  test(`${pagina.ruta}: cada gráfica tiene su tabla de datos y una etiqueta con cifras`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await esperarGraficas(page, pagina);
    const graficas = page.locator(`${pagina.graficas} canvas`);
    await expect(page.locator(TABLA_GRAFICA)).toHaveCount(await graficas.count());
    for (const grafica of await graficas.all()) {
      await expect(grafica).toHaveAttribute('role', 'img');
      await expect(grafica).toHaveAttribute('aria-label', CON_CIFRAS);
      const tabla = page.locator(`#${await grafica.getAttribute('id')}-tabla`);
      const primera = await tabla.locator('tbody tr th').first().textContent();
      expect(await grafica.getAttribute('aria-label')).toContain(primera);
    }
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: con movimiento reducido las gráficas no se animan`, async ({ page }) => {
    const comportamientoScroll = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await esperarGraficas(page, pagina);
    expect(await animacionesDeGraficas(page, pagina)).not.toContain(false);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await esperarGraficas(page, pagina);
    expect(await animacionesDeGraficas(page, pagina)).not.toContain(true);
    expect(await comportamientoScroll()).toBe('auto');
  });
}

test('al cambiar de métrica, la tabla de la gráfica del ranking y el botón pulsado cambian', async ({ page }) => {
  const errores = vigilarErrores(page);
  const pagina = PAGINAS_RANKING[0];
  await page.goto(pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await verGraficas(page, pagina);
  const cabecera = page.locator(`${TABLA_GRAFICA} thead th`).last();
  const textos = leerTraducciones(pagina.idioma).ranking;
  await expect(cabecera).toHaveText(textos.ejeImporte);
  const porContratos = page.locator('.chart-toggle-btn[data-metric="contratos"]');
  await expect(porContratos).toHaveAttribute('aria-pressed', 'false');
  const titulo = page.locator(`${pagina.graficas} .chart-title`);
  const pie = page.locator(PIE_GRAFICA_RANKING);
  await expect(titulo).toHaveText(textos.graficaTitulo);
  await expect(pie).toContainText(textos.calculoImporte);
  await porContratos.click();
  await expect(cabecera).toHaveText(textos.ejeContratos);
  await expect(titulo).toHaveText(textos.graficaTituloContratos);
  await expect(pie).toContainText(textos.calculoContratos);
  await expect(page.locator(`${TABLA_GRAFICA} caption`)).toHaveText(textos.graficaTituloContratos);
  await expect(porContratos).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.chart-toggle-btn[aria-pressed="true"]')).toHaveCount(1);
  expect(errores).toEqual([]);
});

for (const pagina of [...PAGINAS, ...PAGINAS_SIN_DATOS]) {
  test(`${pagina.ruta}: el primer Tab lleva al enlace para saltar al contenido`, async ({ page }) => {
    await page.goto(pagina.ruta);
    await expect(page.locator(SALTAR_CONTENIDO)).toHaveText(leerTraducciones(pagina.idioma).nav.saltarContenido);
    await page.keyboard.press('Tab');
    await expect(page.locator(SALTAR_CONTENIDO)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(CONTENIDO)).toBeFocused();
  });
}

// Controles pequeños: en qué página está cada uno y, si no está a la vista,
// con qué se muestra
const CONTROLES_PEQUENOS = [
  { pagina: PAGINAS_INDICE[0], selectores: ['.pagination .btn', BOTON_ANIOS, '.boton-orden'] },
  { pagina: PAGINAS_RANKING[0], selectores: ['.pagination .btn', BOTON_ANIOS, '.chart-toggle-btn'] },
  { pagina: PAGINAS_INDICE[0], abrir: BOTON_ANIOS, selectores: ['.anios-atajo', '.anio-barra', VER_ANIOS] },
  { pagina: PAGINAS_RANKING[0], abrir: BOTON_ANIOS, selectores: ['.anios-atajo', '.anio-barra', VER_ANIOS] },
  { pagina: PAGINAS_INDICE[0], abrir: PAGINAS_INDICE[0].botonDetalle, selectores: [CERRAR_DETALLE] },
];

test('los controles pequeños miden al menos 24 px', async ({ page }) => {
  for (const { pagina, abrir, selectores } of CONTROLES_PEQUENOS) {
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    if (abrir) await page.locator(abrir).first().click();
    for (const selector of selectores) {
      const controles = await page.locator(selector).all();
      expect(controles.length, selector).toBeGreaterThan(0);
      for (const control of controles) {
        const { width, height } = await control.boundingBox();
        expect(Math.min(width, height), selector).toBeGreaterThanOrEqual(LADO_MINIMO);
      }
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Diseño de informe: números, cifras en texto, pies de gráfica y tablas
// ─────────────────────────────────────────────────────────────────────────────

// Metadatos de la última actualización (ver src/web/js/datos.js)
const RUTA_META = '/data/processed/meta.json';
const FORMATO_FECHA_DATOS = Object.freeze({ year: 'numeric', month: 'long', day: 'numeric' });
const PIE_GRAFICA_RANKING = '#chart-top10-pie';
const ENTRADILLA_CIFRAS = '#entradilla-cifras';
const TITULAR = '#apertura-titular';
// Número de cuatro cifras, el que es-ES no separa por defecto
const NUMERO_CUATRO_CIFRAS = 8319;
// Cómo se escribe ese número en cada idioma, suelto, como importe y en un texto
const NUMEROS_ESPERADOS = Object.freeze({
  es: { numero: '8.319', importe: /^8\.319\s€$/ },
  en: { numero: '8,319', importe: /^€8,319$/ },
});
// Relación de contraste mínima de WCAG AA para texto normal
const CONTRASTE_AA = 4.5;

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: los números de cuatro cifras llevan separador de miles`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    const textos = await page.evaluate(valor => ({
      numero: window.Comun.formatearNumero(valor),
      importe: window.Comun.formatearImporte(valor),
      traducido: window.I18n.t('anios.contratos', { count: valor }),
    }), NUMERO_CUATRO_CIFRAS);
    const esperado = NUMEROS_ESPERADOS[pagina.idioma];
    expect(textos.numero).toBe(esperado.numero);
    expect(textos.importe).toMatch(esperado.importe);
    expect(textos.traducido).toContain(esperado.numero);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_ESPANOL) {
  test(`${pagina.ruta}: cada gráfica tiene un pie con la fecha de los datos`, async ({ page, request }) => {
    const meta = await (await request.get(RUTA_META)).json();
    const fecha = new Date(meta.generado_en).toLocaleDateString(LOCALE_INTL[pagina.idioma], FORMATO_FECHA_DATOS);
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await esperarGraficas(page, pagina);
    for (const grafica of await page.locator(`${pagina.graficas} canvas`).all()) {
      await expect(page.locator(`#${await grafica.getAttribute('id')}-pie`)).toContainText(fecha);
    }
    expect(errores).toEqual([]);
  });
}

/**
 * Contratos inventados de un año, repartidos entre varios adjudicatarios.
 * @param {string} anio
 * @param {number} cuantos
 * @param {number} [adjudicatarios] - Por defecto, uno distinto en cada contrato
 */
function contratosSinteticos(anio, cuantos, adjudicatarios = cuantos) {
  return Array.from({ length: cuantos }, (_, i) => ({
    id: `${anio}-${i}`,
    expediente: `${i}/${anio}`,
    objeto: `Contrato de prueba ${i}`,
    organismo: 'Organismo de prueba',
    adjudicatario: `Empresa de prueba ${i % adjudicatarios}`,
    importe: 1000,
    fecha_publicacion: `${anio}-01-01`,
  }));
}

/**
 * Sirve contratos inventados en lugar de los de los dos años más recientes.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {(anio: string, posicion: number) => object[]} contratosDe - posicion 0 es el más reciente
 * @returns {Promise<string>} El año más reciente
 */
async function servirSinteticos(page, request, contratosDe) {
  const indice = await (await request.get(RUTA_INDICE)).json();
  const recientes = indice.archivos.filter(a => a.anio).slice(0, 2);
  for (const [posicion, entrada] of recientes.entries()) {
    const contratos = contratosDe(entrada.anio, posicion);
    const cabecera = { version: VERSION_LISTADO, marca: `sintetico-${entrada.anio}`, total: contratos.length };
    const ficheros = [
      [entrada.archivo, CAMPOS_LISTADO.filter(campo => !CAMPOS_APARTE.includes(campo))],
      [entrada.objeto, CAMPOS_APARTE],
    ];
    for (const [archivo, campos] of ficheros) {
      await page.route(`**${RUTA_DATOS}${archivo}`,
        ruta => ruta.fulfill({ json: { ...cabecera, ...columnar(contratos, campos) } }));
    }
  }
  return recientes[0].anio;
}

// Contratos de cada año, adjudicatarios entre los que se reparten y el titular que sale
const CASOS_TITULAR = Object.freeze([
  { nombre: 'con el importe concentrado en 10 adjudicatarios', contratos: 600, adjudicatarios: 10, clave: 'concentracion' },
  { nombre: 'sin concentración', contratos: 600, adjudicatarios: 600, clave: null },
]);

for (const { nombre, contratos, adjudicatarios, clave } of CASOS_TITULAR) {
  test(`el titular de la portada, ${nombre}`, async ({ page, request }) => {
    const pagina = PAGINAS_INDICE[0];
    await servirSinteticos(page, request, anio => contratosSinteticos(anio, contratos, adjudicatarios));
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    const textos = leerTraducciones(pagina.idioma).indice;
    const porcentaje = (1).toLocaleString(LOCALE_INTL[pagina.idioma], { style: 'percent' });
    const esperado = clave
      ? textos.titulares[clave].replace('{{numero}}', adjudicatarios).replace('{{porcentaje}}', porcentaje)
      : textos.titular;
    await expect(page.locator(TITULAR)).toHaveText(esperado);
    expect(errores).toEqual([]);
  });
}

for (const pagina of PAGINAS_ESPANOL) {
  test(`${pagina.ruta}: la entradilla cuenta solo los contratos del año más reciente`, async ({ page, request }) => {
    const anio = await servirSinteticos(page, request,
      (anioServido, posicion) => contratosSinteticos(anioServido, posicion === 0 ? NUMERO_CUATRO_CIFRAS : 1));
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    const esperado = leerTraducciones(pagina.idioma)[pagina.entradilla].entradillaCifras_other
      .replace('{{fecha}}', '1 de enero')
      .replace('{{anio}}', anio)
      .replace(MARCADOR_NUMERO, NUMEROS_ESPERADOS[pagina.idioma].numero);
    await expect(page.locator(ENTRADILLA_CIFRAS)).toHaveText(esperado);
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: sus tablas tienen título`, async ({ page }) => {
    const errores = vigilarErrores(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    const textos = leerTraducciones(pagina.idioma)[pagina.entradilla];
    await expect(page.locator(`${pagina.tabla} caption`)).toHaveText(textos.tablaCaption);
    await esperarGraficas(page, pagina);
    for (const tabla of await page.locator(`${TABLA_GRAFICA} table`).all()) {
      await expect(tabla.locator('caption')).toHaveText(/\S/);
    }
    expect(errores).toEqual([]);
  });
}

/**
 * Relación de contraste (WCAG) entre el texto de un elemento y el fondo de su fila.
 * @param {import('@playwright/test').Locator} texto
 */
function contrasteConSuFila(texto) {
  return texto.evaluate(el => {
    const luminancia = color => {
      const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3)
        .map(canal => canal / 255)
        .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [menor, mayor] = [getComputedStyle(el).color, getComputedStyle(el.closest('tr')).backgroundColor]
      .map(luminancia).sort((a, b) => a - b);
    return (mayor + 0.05) / (menor + 0.05);
  });
}

test('el texto apagado de una fila resaltada cumple el contraste AA', async ({ page }) => {
  const errores = await abrirSinGraficas(page, PAGINAS_INDICE[0].ruta);
  await comprobarDatosCargados(page, PAGINAS_INDICE[0]);
  const fila = page.locator('#tabla-body tr').first();
  await fila.hover();
  for (const selector of ['.cell-organismo', '.cell-tipo']) {
    await expect.poll(() => contrasteConSuFila(fila.locator(selector)), selector).toBeGreaterThanOrEqual(CONTRASTE_AA);
  }
  expect(errores).toEqual([]);
});

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: el tipo va bajo el objeto, sin columna propia`, async ({ page }) => {
    const errores = await abrirSinGraficas(page, pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await expect(page.locator('#tabla-body td.col-objeto .cell-tipo').first()).toHaveText(/\S/);
    await expect(page.locator('th.col-tipo')).toHaveCount(0);
    expect(errores).toEqual([]);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Arranque: portada con el resumen y gráficas al verse
// ─────────────────────────────────────────────────────────────────────────────

// Cifras de la portada, su etiqueta de años y la entradilla
const CIFRAS_PORTADA = Object.freeze([
  '#stat-total', '#stat-total-etiqueta', '#stat-importe', '#stat-en-licitacion', '#stat-cerrados-sin-adjudicatario', '#stat-techo', '#stat-organismos',
  '#stat-adjudicatarios', '#entradilla-cifras', '#cobertura-texto',
]);
// Controles que necesitan los listados; en la primera página, «Anteriores»
// sigue desactivado cuando llegan
const CONTROLES_CON_LISTADOS = Object.freeze([
  '#input-busqueda', '#btn-filtros', '.selector-anios input', '.anios-atajo', VER_ANIOS, '.boton-orden',
  '#btn-siguiente', '#btn-exportar',
]);
const BOTON_ANTERIOR = '#btn-anterior';

/**
 * Deja sin responder unas peticiones hasta que se sueltan.
 * @param {import('@playwright/test').Page} page
 * @param {string} archivos - Patrón de sus URL
 * @returns {Promise<() => void>} Suelta las peticiones retenidas
 */
async function retener(page, archivos) {
  let soltar;
  const suelta = new Promise(resolve => { soltar = resolve; });
  await page.route(archivos, async ruta => {
    await suelta;
    await ruta.continue();
  });
  return soltar;
}

/** Texto de las cifras de la portada y de las filas de la tabla. */
async function leerPortada(page) {
  const cifras = await Promise.all(CIFRAS_PORTADA.map(selector => page.locator(selector).textContent()));
  return { cifras, filas: await page.locator('#tabla-body tr').allTextContents() };
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: antes de que lleguen los listados se ve el resumen con los controles desactivados`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const indice = await (await request.get(RUTA_INDICE)).json();
    const errores = vigilarErrores(page);
    const soltar = await retener(page, ARCHIVOS_LISTADO);
    await page.goto(pagina.ruta);

    await expect(page.locator('#results-count')).toHaveText(leerTraducciones(pagina.idioma).indice.cargandoResto);
    await expect(page.locator(pagina.estadistica)).toHaveText(/\d/);
    for (const { anio } of indice.archivos.filter(a => a.anio).slice(0, ANIOS_POR_DEFECTO)) {
      await expect(page.locator('#stat-total-etiqueta')).toContainText(anio);
    }
    await expect(page.locator('#tabla-body tr')).toHaveCount(CalculosCAM.TAMANO_PAGINA);
    await expect(page.locator('#pagination-info'))
      .toContainText(String(Math.ceil(contratos.length / CalculosCAM.TAMANO_PAGINA)));
    for (const selector of [...CONTROLES_CON_LISTADOS, BOTON_ANTERIOR]) {
      for (const control of await page.locator(selector).all()) await expect(control).toBeDisabled();
    }
    const conResumen = await leerPortada(page);

    soltar();
    await comprobarDatosCargados(page, pagina);
    expect(await leerPortada(page)).toEqual(conResumen);
    for (const selector of CONTROLES_CON_LISTADOS) {
      for (const control of await page.locator(selector).all()) await expect(control).toBeEnabled();
    }
    await expect(page.locator(BOTON_ANTERIOR)).toBeDisabled();
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: la ficha abierta antes de que lleguen los listados se completa al llegar`, async ({ page }) => {
    const errores = vigilarErrores(page);
    const soltar = await retener(page, ARCHIVOS_LISTADO);
    await page.goto(pagina.ruta);
    await expect(page.locator('#tabla-body tr')).toHaveCount(CalculosCAM.TAMANO_PAGINA);
    const boton = page.locator(pagina.botonDetalle).first();
    await boton.click();
    await expect(page.locator(DIALOGO_DETALLE)).toBeVisible();

    soltar();
    await expect(page.locator(ENLACE_ANUNCIO).last()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(boton).toBeFocused();
    expect(errores).toEqual([]);
  });
}

test('Chart.js no se pide hasta que las gráficas se ven, pero sus tablas ya están', async ({ page }) => {
  const pagina = PAGINAS_INDICE[0];
  const pedidos = [];
  page.on('request', peticion => { if (peticion.url().includes(CARPETA_CHART)) pedidos.push(peticion.url()); });
  await page.goto(pagina.ruta, { waitUntil: 'networkidle' });
  await comprobarDatosCargados(page, pagina);
  await expect(page.locator(TABLA_GRAFICA)).toHaveCount(await page.locator(`${pagina.graficas} canvas`).count());
  expect(pedidos).toEqual([]);
  await esperarGraficas(page, pagina);
  expect(pedidos).toHaveLength(1);
});

test('sin el resumen, la portada carga con los listados', async ({ page, request }) => {
  const pagina = PAGINAS_INDICE[0];
  const contratos = await listadosPorDefecto(request);
  const errores = vigilarErrores(page, ARCHIVO_RESUMEN);
  await page.route(`**/${ARCHIVO_RESUMEN}`, ruta => ruta.fulfill({ status: 404 }));
  await page.goto(pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await expect(page.locator(pagina.estadistica)).toHaveText(contratos.length.toLocaleString(
    LOCALE_INTL[pagina.idioma], { useGrouping: 'always' }));
  await expect(page.locator('#tabla-body tr')).toHaveCount(CalculosCAM.TAMANO_PAGINA);
  await expect(page.locator(ENTRADILLA_CIFRAS)).toBeVisible();
  await expect(page.locator('#input-busqueda')).toBeEnabled();
  expect(errores).toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// El objeto llega después que el listado
// ─────────────────────────────────────────────────────────────────────────────

const ARCHIVOS_OBJETO = '**/data/web/objeto/**';
const CELDAS_SIN_OBJETO = '#tabla-body [data-sin-objeto]';
const TABLA_CONTRATOS = '#tabla-contratos';
const PALABRA_FRECUENTE = 'hospital';

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: la búsqueda espera a los objetos y la tabla los completa al llegar`, async ({ page, request }) => {
    const contratos = await listadosPorDefecto(request);
    const textos = leerTraducciones(pagina.idioma).indice;
    const errores = vigilarErrores(page, CARPETA_CHART);
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    const soltar = await retener(page, ARCHIVOS_OBJETO);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);

    // Sin objetos se puede paginar y ordenar; las filas dicen que aún no los tienen
    await page.locator('#btn-siguiente').click();
    await expect(page.locator(CELDAS_SIN_OBJETO)).toHaveCount(CalculosCAM.TAMANO_PAGINA);
    await expect(page.locator(CELDAS_SIN_OBJETO).first()).toContainText('…');

    await page.locator('#input-busqueda').fill(PALABRA_FRECUENTE);
    await expect(page.locator('#results-count')).toHaveText(textos.esperandoObjetos);
    await expect(page.locator(TABLA_CONTRATOS)).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#btn-exportar')).toBeDisabled();

    soltar();
    await expect(page.locator(RECUENTO_RESULTADOS)).toBeVisible();
    await expect(page.locator(TABLA_CONTRATOS)).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#btn-exportar')).toBeEnabled();
    await expect(page.locator(CELDAS_SIN_OBJETO)).toHaveCount(0);
    // Los resultados son los mismos que si se busca con todo cargado
    const conObjetos = await page.locator(pagina.estadistica).textContent();
    await page.locator('#input-busqueda').fill('');
    await expect(page.locator(pagina.estadistica)).toHaveText(contratos.length.toLocaleString(
      LOCALE_INTL[pagina.idioma], { useGrouping: 'always' }));
    await page.locator('#input-busqueda').fill(PALABRA_FRECUENTE);
    await expect(page.locator(pagina.estadistica)).toHaveText(conObjetos);
    expect(errores).toEqual([]);
  });

  test(`${pagina.ruta}: si los objetos no llegan, la búsqueda lo dice en vez de dar resultados a medias`, async ({ page }) => {
    const textos = leerTraducciones(pagina.idioma).indice;
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.route(ARCHIVOS_OBJETO, ruta => ruta.abort());
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#input-busqueda').fill(PALABRA_FRECUENTE);
    await expect(page.locator('#results-count')).toHaveText(textos.errorObjetos);
    await expect(page.locator('#btn-exportar')).toBeDisabled();
    await page.locator('#input-busqueda').fill('');
    await expect(page.locator(RECUENTO_RESULTADOS)).toBeVisible();
  });
}

test('una ficha abierta antes de que lleguen los objetos muestra el suyo', async ({ page, request }) => {
  const pagina = PAGINAS_INDICE[0];
  const contratos = await listadosPorDefecto(request);
  const errores = vigilarErrores(page, CARPETA_CHART);
  await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
  const soltar = await retener(page, ARCHIVOS_OBJETO);
  await page.goto(pagina.ruta);
  await comprobarDatosCargados(page, pagina);
  await page.locator('th[data-col="importe"] .boton-orden').click();
  const expediente = await page.locator(CELDAS_SIN_OBJETO).first().textContent();
  await page.locator(pagina.botonDetalle).first().click();
  soltar();
  const contrato = contratos.find(c => expediente.includes(c.expediente));
  await expect(page.locator('#modal-content .modal-field-value--large')).toHaveText(contrato.objeto.trim());
  expect(errores).toEqual([]);
});

// ─────────────────────────────────────────────────────────────────────────────
// Resumen del ranking y marca de los resúmenes
// ─────────────────────────────────────────────────────────────────────────────

const CIFRAS_RANKING = Object.freeze([
  '#stat-total-adj', '#stat-total-contratos', '#stat-importe-total', '#stat-top-empresa', '#entradilla-cifras',
  '#apertura-titular', '#nota-cifras', '#pagination-info',
]);
const CONTROLES_RANKING = Object.freeze([
  '#input-busqueda', '.ranking-filters select', '.selector-anios input', '.anios-atajo', VER_ANIOS, '.chart-toggle-btn',
  '#btn-limpiar', '#btn-exportar', '.btn-detalle', BOTON_ANTERIOR,
]);

/** Texto de las cifras del ranking y de sus filas. */
async function leerRanking(page) {
  const cifras = await Promise.all(CIFRAS_RANKING.map(selector => page.locator(selector).textContent()));
  return { cifras, filas: await page.locator('#tabla-body tr').allTextContents() };
}

for (const pagina of PAGINAS_RANKING) {
  test(`${pagina.ruta}: antes de que lleguen los listados se ve el resumen con los controles desactivados`, async ({ page }) => {
    const errores = vigilarErrores(page);
    const soltar = await retener(page, ARCHIVOS_LISTADO);
    await page.goto(pagina.ruta);
    await expect(page.locator('#results-count')).toHaveText(leerTraducciones(pagina.idioma).indice.cargandoResto);
    await expect(page.locator(pagina.estadistica)).toHaveText(/\d/);
    for (const selector of CONTROLES_RANKING) {
      for (const control of await page.locator(selector).all()) await expect(control).toBeDisabled();
    }
    const conResumen = await leerRanking(page);

    soltar();
    await comprobarDatosCargados(page, pagina);
    expect(await leerRanking(page)).toEqual(conResumen);
    await expect(page.locator('#input-busqueda')).toBeEnabled();
    await expect(page.locator(pagina.botonDetalle).first()).toBeEnabled();
    await expect(page.locator(BOTON_ANTERIOR)).toBeDisabled();
    expect(errores).toEqual([]);
  });
}

// Cifra inventada de un resumen que no es de la publicación de los listados
const TOTAL_ANTIGUO = 7;
const MARCA_ANTIGUA = 'antigua';

test('un resumen de otra publicación no se pinta', async ({ page }) => {
  const pagina = PAGINAS_INDICE[0];
  await page.route(`**/${ARCHIVO_RESUMEN}`, async ruta => {
    const resumen = await (await ruta.fetch()).json();
    resumen.cifras.total = TOTAL_ANTIGUO;
    await ruta.fulfill({ json: { ...resumen, marcas: resumen.marcas.map(() => MARCA_ANTIGUA) } });
  });
  const soltar = await retener(page, ARCHIVOS_LISTADO);
  await page.goto(pagina.ruta);
  await expect(page.locator('#input-busqueda')).toBeVisible();
  await expect(page.locator(pagina.estadistica)).toHaveText(SIN_DATOS);
  soltar();
  await comprobarDatosCargados(page, pagina);
});

test('si los listados son de otra publicación que el resumen, la portada se repinta con ellos', async ({ page, request }) => {
  const pagina = PAGINAS_INDICE[0];
  const contratos = await listadosPorDefecto(request);
  await page.route(`**/${ARCHIVO_RESUMEN}`, async ruta => {
    const resumen = await (await ruta.fetch()).json();
    resumen.cifras.total = TOTAL_ANTIGUO;
    await ruta.fulfill({ json: resumen });
  });
  for (const archivos of [ARCHIVOS_LISTADO, ARCHIVOS_OBJETO]) {
    await page.route(archivos, async ruta => {
      const datos = await (await ruta.fetch()).json();
      await ruta.fulfill({ json: { ...datos, marca: MARCA_ANTIGUA } });
    });
  }
  await page.goto(pagina.ruta);
  await expect(page.locator(pagina.estadistica)).toHaveText(contratos.length.toLocaleString(
    LOCALE_INTL[pagina.idioma], { useGrouping: 'always' }));
  // Los objetos se piden en segundo plano: que no queden rutas a medias
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** Apunta la ruta de cada petición de la página. */
function apuntarPeticiones(page) {
  const rutas = [];
  page.on('request', peticion => rutas.push(new URL(peticion.url()).pathname));
  return rutas;
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: cada listado adelantado se descarga una sola vez`, async ({ page, request }) => {
    const indice = await (await request.get(RUTA_INDICE)).json();
    const rutas = apuntarPeticiones(page);
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.waitForLoadState('networkidle');
    for (const archivo of indice.porDefecto) {
      expect(rutas.filter(ruta => ruta === RUTA_DATOS + archivo)).toHaveLength(1);
    }
  });
}

// El navegador puede guardar un fichero de una publicación anterior
for (const campo of ['archivo', 'objeto']) {
  test(`un fichero de «${campo}» de otra publicación se vuelve a pedir y la búsqueda funciona`, async ({ page, request }) => {
    const pagina = PAGINAS_INDICE[0];
    const indice = await (await request.get(RUTA_INDICE)).json();
    const ruta = indice.archivos.find(a => a.archivo === indice.porDefecto[0])[campo];
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    let peticiones = 0;
    await page.route(`**${RUTA_DATOS}${ruta}`, async interceptada => {
      peticiones++;
      if (peticiones > 1) return interceptada.continue();
      const datos = await (await interceptada.fetch()).json();
      return interceptada.fulfill({ json: { ...datos, marca: MARCA_ANTIGUA } });
    });
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    await page.locator('#input-busqueda').fill(PALABRA_FRECUENTE);
    await expect(page.locator('.search-term-chip')).toHaveText(PALABRA_FRECUENTE);
    await expect(page.locator(TABLA_CONTRATOS)).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator(RECUENTO_RESULTADOS)).toBeVisible();
    expect(peticiones).toBe(2);
  });
}

for (const pagina of PAGINAS_INDICE) {
  test(`${pagina.ruta}: tras fallar los objetos solo se vuelven a pedir con «Reintentar»`, async ({ page, request }) => {
    const textos = leerTraducciones(pagina.idioma);
    const indice = await (await request.get(RUTA_INDICE)).json();
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    let fallan = true;
    let peticiones = 0;
    await page.route(ARCHIVOS_OBJETO, ruta => {
      peticiones++;
      return fallan ? ruta.abort() : ruta.continue();
    });
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    // Las páginas que se pintan después del fallo tampoco dicen que está
    // cargando (la primera trae sus objetos en el resumen)
    for (let paso = 0; paso < 2; paso++) {
      await page.locator('#btn-siguiente').click();
      await expect(page.locator(CELDAS_SIN_OBJETO).first()).toHaveText(textos.indice.objetoNoDisponible);
    }

    const reintentar = page.getByRole('button', { name: textos.comun.reintentar, exact: true });
    for (const busqueda of [PALABRA_FRECUENTE.slice(0, 3), PALABRA_FRECUENTE]) {
      await page.locator('#input-busqueda').fill(busqueda);
      await expect(page.locator('.search-term-chip')).toHaveCount(0);
      await expect(page.locator('#results-count')).toHaveText(textos.indice.errorObjetos);
      await expect(reintentar).toBeVisible();
      // Más que la espera antes de filtrar lo tecleado
      await page.waitForTimeout(500);
    }
    expect(peticiones).toBe(indice.porDefecto.length);

    fallan = false;
    await reintentar.click();
    await expect(page.locator(RECUENTO_RESULTADOS)).toBeVisible();
    await expect(page.locator('.search-term-chip')).toHaveText(PALABRA_FRECUENTE);
    await expect(reintentar).toHaveCount(0);
    await expect(page.locator(CELDAS_SIN_OBJETO)).toHaveCount(0);
    expect(peticiones).toBe(indice.porDefecto.length * 2);
  });

  test(`${pagina.ruta}: si el objeto no llega, la ficha muestra el resto del contrato`, async ({ page }) => {
    const textos = leerTraducciones(pagina.idioma).indice;
    await page.route(ARCHIVOS_CHART, cortar => cortar.abort());
    await page.route(ARCHIVOS_OBJETO, ruta => ruta.abort());
    await page.goto(pagina.ruta);
    await comprobarDatosCargados(page, pagina);
    // La primera página trae sus objetos en el resumen
    await page.locator('#btn-siguiente').click();
    await page.locator(pagina.botonDetalle).first().click();
    await expect(page.locator('#modal-content .modal-field-value--large')).toHaveText(textos.objetoNoDisponible);
    await expect(page.locator(ENLACE_ANUNCIO).last()).toHaveText(textos.detalle.verAnuncio);
  });
}

for (const pagina of PAGINAS) {
  test(`${pagina.ruta}: pide por adelantado los listados por defecto`, async ({ page, request }) => {
    const indice = await (await request.get(RUTA_INDICE)).json();
    await page.goto(pagina.ruta);
    const rutas = await page.locator('link[rel="preload"][href*="/listado/"]')
      .evaluateAll(enlaces => enlaces.map(enlace => new URL(enlace.href).pathname));
    expect(rutas).toEqual(indice.porDefecto.map(archivo => RUTA_DATOS + archivo));
  });
}
