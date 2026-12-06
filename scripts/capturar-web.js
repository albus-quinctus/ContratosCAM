/**
 * scripts/capturar-web.js
 *
 * Genera las capturas de la web con Playwright: las tres imágenes del README
 * (docs/capturas/, a escala 2 para que se vean nítidas) y la imagen que se
 * muestra al compartir el enlace en redes (src/web/img/compartir.png, 1200x630).
 *
 * Necesita la web servida en local (el build de _site/) y datos publicados.
 * Las gráficas se cargan desde un CDN: sin acceso a él no aparecen.
 *
 * Uso:
 *   npm run preview:web      → en otra terminal, construye y sirve el sitio
 *   npm run capturas         → regenera las capturas
 *
 * Variables de entorno (opcionales):
 *   CAPTURAS_URL   URL base del sitio (por defecto http://localhost:3000)
 *   CHROMIUM_PATH  Ejecutable de Chromium a usar en lugar del de Playwright
 *   CAPTURAS_SIN_GRAFICAS=1  Sustituye Chart.js por un stub vacío, para entornos sin acceso
 *                  al CDN: sin él, el error "Chart is not defined" aborta la inicialización
 *                  de app.js y los filtros no responden (las gráficas no se dibujan)
 */

import fs from 'fs';
import path from 'path';
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(__dirname, '..');

const URL_BASE = process.env.CAPTURAS_URL || 'http://localhost:3000';
const RUTA_CHROMIUM = process.env.CHROMIUM_PATH;
// Idioma por defecto del sitio: sin esto el navegador redirigiría a /en/
const LOCALE = 'es-ES';
// Margen para que terminen las transiciones CSS antes de capturar
const ESPERA_ANIMACION_MS = 500;
const BYTES_POR_KB = 1024;

const VENTANA_ESCRITORIO = Object.freeze({ width: 1280, height: 800 });
const ESCALA_README = 2;

// Filtro de estado de la portada y el valor de su opción de contratos adjudicados (con adjudicatario e importe)
const BOTON_FILTROS = '#btn-filtros';
const FILTRO_ESTADO = '#filtro-estado';
const ESTADO_ADJUDICADO = 'adjudicado';

// Con CAPTURAS_SIN_GRAFICAS=1 se sustituye Chart.js (CDN) por un stub mínimo
const SIN_GRAFICAS = process.env.CAPTURAS_SIN_GRAFICAS === '1';
const STUB_CHART = `window.Chart = class { constructor() {} update() {} destroy() {} };
  window.Chart.register = () => {}; window.Chart.defaults = { font: {}, plugins: {} };`;

/**
 * Capturas a generar. Campos:
 *  - archivo: ruta de salida, relativa a la raíz del repositorio
 *  - ruta: página a abrir
 *  - esperar: selector de una cifra que solo es un número cuando han cargado los datos
 *  - seleccionar: (opcional) { selector, valor, abrir } opción que se elige en un select antes del clic;
 *    abrir (opcional) es el botón que despliega el panel donde está el select
 *  - clic / visible: (opcionales) elemento que se pulsa y el que debe aparecer después
 *  - ventana, escala: tamaño de la ventana y factor de escala
 */
const CAPTURAS = Object.freeze([
  { archivo: 'docs/capturas/portada.png', ruta: '/', esperar: '#stat-total',
    ventana: VENTANA_ESCRITORIO, escala: ESCALA_README },
  { archivo: 'docs/capturas/ranking.png', ruta: '/ranking.html', esperar: '#stat-total-adj',
    ventana: VENTANA_ESCRITORIO, escala: ESCALA_README },
  { archivo: 'docs/capturas/ficha.png', ruta: '/', esperar: '#stat-total',
    seleccionar: { abrir: BOTON_FILTROS, selector: FILTRO_ESTADO, valor: ESTADO_ADJUDICADO },
    clic: '#tabla-body tr', visible: '#modal-overlay',
    ventana: VENTANA_ESCRITORIO, escala: ESCALA_README },
  { archivo: 'src/web/img/compartir.png', ruta: '/', esperar: '#stat-total',
    ventana: { width: 1200, height: 630 }, escala: 1 },
]);

/** Abre la página, espera a que tenga datos y, si se pide, elige un filtro y abre el detalle. */
async function prepararPagina(page, { ruta, esperar, seleccionar, clic, visible }) {
  if (SIN_GRAFICAS) await page.addInitScript(STUB_CHART);
  await page.goto(URL_BASE + ruta, { waitUntil: 'networkidle' });
  await page.locator(esperar).filter({ hasText: /\d/ }).waitFor();
  await page.evaluate('document.fonts.ready');
  const pasosSeleccion = seleccionar ? [seleccionar] : [];
  for (const { abrir, selector, valor } of pasosSeleccion) {
    if (abrir) await page.locator(abrir).click();
    await page.locator(selector).selectOption(valor);
  }
  const pasosClic = clic ? [{ pulsar: clic, esperarVisible: visible }] : [];
  for (const { pulsar, esperarVisible } of pasosClic) {
    await page.locator(pulsar).first().click();
    await page.locator(esperarVisible).waitFor({ state: 'visible' });
  }
  await page.waitForTimeout(ESPERA_ANIMACION_MS);
}

async function capturar(browser, captura) {
  const { archivo, ventana, escala } = captura;
  const contexto = await browser.newContext({
    viewport: ventana,
    deviceScaleFactor: escala,
    locale: LOCALE,
  });
  try {
    const page = await contexto.newPage();
    await prepararPagina(page, captura);
    const destino = path.join(RAIZ, archivo);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    await page.screenshot({ path: destino });
    const kb = Math.round(fs.statSync(destino).size / BYTES_POR_KB);
    console.log(`✅ ${archivo} (${kb} KB)`);
  } finally {
    await contexto.close();
  }
}

async function main() {
  const opciones = RUTA_CHROMIUM && fs.existsSync(RUTA_CHROMIUM)
    ? { executablePath: RUTA_CHROMIUM }
    : {};
  const browser = await chromium.launch(opciones);
  try {
    for (const captura of CAPTURAS) {
      await capturar(browser, captura);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(`❌ No se pudieron generar las capturas: ${error.message}`);
  console.error(`   ¿Está el sitio en ${URL_BASE}? Lanza antes npm run preview:web`);
  process.exit(1);
});
