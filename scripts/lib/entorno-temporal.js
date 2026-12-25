/**
 * scripts/lib/entorno-temporal.js
 *
 * Carpetas temporales y copias del proyecto en ellas, para ejecutar los
 * scripts de verdad sin tocar los datos. Las usan los tests (scripts/_qa-*.js),
 * simular-etl.js y recortar-fixtures.js.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { RAIZ } from './comprobaciones.js';

/** Prefijo de las carpetas temporales de los tests */
export const PREFIJO_QA = 'contratoscam-qa-';

/** Salida máxima que se recoge de un script, en bytes */
const MAX_SALIDA = 64 * 1024 * 1024;

/**
 * Crea una carpeta temporal.
 * @param {object} [opciones]
 * @param {string} [opciones.prefijo]
 * @param {boolean} [opciones.borrarAlSalir] - Borrarla cuando termine el proceso
 * @returns {string} Ruta real: los scripts comparan la suya con la que se les pasa para saber si se ejecutan
 */
export function crearCarpetaTemporal({ prefijo = PREFIJO_QA, borrarAlSalir = true } = {}) {
  const carpeta = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefijo)));
  if (borrarAlSalir) process.on('exit', () => fs.rmSync(carpeta, { recursive: true, force: true }));
  return carpeta;
}

/**
 * Crea una carpeta temporal con una copia de los scripts, sin datos.
 * @param {object} [opciones] - Las de crearCarpetaTemporal
 * @returns {string} Ruta de la carpeta
 */
export function crearEntornoTemporal(opciones) {
  const raiz = crearCarpetaTemporal(opciones);
  fs.cpSync(path.join(RAIZ, 'scripts'), path.join(raiz, 'scripts'), { recursive: true });
  // Sin él, Node no trata como módulos los ficheros copiados
  fs.copyFileSync(path.join(RAIZ, 'package.json'), path.join(raiz, 'package.json'));
  fs.symlinkSync(path.join(RAIZ, 'node_modules'), path.join(raiz, 'node_modules'), 'dir');
  return raiz;
}

/**
 * Ruta de la copia temporal que corresponde a una ruta del proyecto.
 * @param {string} raiz - Carpeta temporal
 * @param {string} ruta - Ruta dentro del proyecto
 * @returns {string}
 */
export function rutaEnEntorno(raiz, ruta) {
  return path.join(raiz, path.relative(RAIZ, ruta));
}

/**
 * Ejecuta un script de la copia temporal.
 * @param {string} raiz
 * @param {string} script - Nombre del fichero en scripts/
 * @param {string[]} [args]
 * @param {import('child_process').SpawnSyncOptions} [opciones]
 * @returns {import('child_process').SpawnSyncReturns<string>}
 */
export function ejecutarEnEntorno(raiz, script, args = [], opciones = {}) {
  return spawnSync(process.execPath, [path.join(raiz, 'scripts', script), ...args],
    { cwd: raiz, encoding: 'utf-8', maxBuffer: MAX_SALIDA, ...opciones });
}
