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

/** Textos de src/web/locales/<idioma>.json, la fuente de las traducciones. */
export function leerTraducciones(idioma) {
  return JSON.parse(fs.readFileSync(`src/web/locales/${idioma}.json`, 'utf8'));
}
