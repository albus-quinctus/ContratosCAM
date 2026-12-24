/**
 * scripts/lib/privacidad.js
 *
 * Busca NIF de persona física sin enmascarar (ver lib/enmascarar-nif.js) en
 * los ficheros de una carpeta: los datos que se suben a git
 * (data/processed/) y el sitio que se publica (_site/). Debe dar 0.
 *
 * - En los JSON busca lo que enmascararDatos cambiaría: NIF en sus campos,
 *   DNI y NIE en los textos y en las claves.
 * - En el resto de ficheros de texto busca DNI y NIE completos.
 *
 * Los resultados llevan el NIF ya enmascarado, para poder mostrarlos sin
 * publicar el completo en un log.
 */

import fs from 'fs';
import path from 'path';
import { enmascararNif, nifsEnTexto, nifsSinEnmascarar } from './enmascarar-nif.js';

/** Extensión de los ficheros de datos, que se recorren campo a campo */
const EXTENSION_JSON = '.json';

/** Extensiones del resto de ficheros de texto que se publican */
export const EXTENSIONES_TEXTO = Object.freeze(['.html', '.js', '.css', '.csv', '.txt', '.md', '.xml', '.svg', '.webmanifest']);

/**
 * Ficheros de una carpeta y sus subcarpetas.
 * @param {string} dir
 * @returns {string[]} Rutas absolutas
 */
function ficherosDe(dir) {
  return fs.readdirSync(dir, { recursive: true })
    .map(relativa => path.join(dir, relativa))
    .filter(ruta => fs.statSync(ruta).isFile());
}

/**
 * NIF sin enmascarar de un fichero de texto que no es JSON.
 * @param {string} texto
 * @returns {Array<{ ruta: string, enmascarado: string }>}
 */
function nifsDeTexto(texto) {
  return nifsEnTexto(texto).map(nif => ({ ruta: '', enmascarado: enmascararNif(nif.toUpperCase()) }));
}

/**
 * Busca NIF de persona física sin enmascarar en los ficheros de una carpeta.
 * Los ficheros que no son de texto (imágenes, fuentes…) no se miran.
 * @param {string} dir
 * @returns {{ ficheros: number, hallazgos: Array<{ fichero: string, ruta: string, enmascarado: string }> }}
 *   `fichero` es relativo a la carpeta
 */
export function buscarNifsEnCarpeta(dir) {
  const ficheros = ficherosDe(dir).filter(f => [EXTENSION_JSON, ...EXTENSIONES_TEXTO].includes(path.extname(f)));
  const hallazgos = ficheros.flatMap(ruta => {
    const texto = fs.readFileSync(ruta, 'utf8');
    const encontrados = path.extname(ruta) === EXTENSION_JSON ? nifsSinEnmascarar(JSON.parse(texto)) : nifsDeTexto(texto);
    const fichero = path.relative(dir, ruta);
    return encontrados.map(hallazgo => ({ fichero, ...hallazgo }));
  });
  return { ficheros: ficheros.length, hallazgos };
}
