/**
 * tests/utilidades.js
 *
 * Constantes y lecturas que comparten las pruebas de la web.
 */

import fs from 'fs';

export const RUTA_INDICE = '/data/web/indice.json';

const PREFIJO_CHART = 'chart.js-';
/** Carpeta de Chart.js en el sitio: su versión es la de la copia de src/web/js/vendor/ */
export const CARPETA_CHART = `js/vendor/${fs.readdirSync('src/web/js/vendor').find(nombre => nombre.startsWith(PREFIJO_CHART))}/`;
export const ARCHIVOS_CHART = `**/${CARPETA_CHART}**`;

/**
 * Despliega el panel para recibir avisos de contratos nuevos.
 * @param {import('@playwright/test').Locator} contenedor - El que tiene el botón (.avisos)
 * @returns {Promise<{ boton: object, panel: object, campo: object }>} El botón,
 *   el panel y el campo con la dirección del feed
 */
export async function abrirAvisos(contenedor) {
  const boton = contenedor.locator('.avisos-boton');
  await boton.click();
  const panel = contenedor.locator('.avisos-panel');
  return { boton, panel, campo: panel.locator('input') };
}

/** Botón que abre el selector de años y botón que aplica lo marcado en él */
export const BOTON_ANIOS = '.anios-boton';
export const VER_ANIOS = '.anios-ver';

/** @returns {Promise<void>} Abre el panel del selector de años */
export const abrirSelectorAnios = page => page.locator(BOTON_ANIOS).click();

/** Textos de src/web/locales/<idioma>.json, la fuente de las traducciones. */
export function leerTraducciones(idioma) {
  return JSON.parse(fs.readFileSync(`src/web/locales/${idioma}.json`, 'utf8'));
}
