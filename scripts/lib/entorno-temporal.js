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
import { pathToFileURL } from 'url';
import { RAIZ } from './comprobaciones.js';

/** @import { Contrato } from './esquema-contrato.js' */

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
 * @param {Omit<import('child_process').SpawnSyncOptions, 'encoding'>} [opciones]
 * @returns {import('child_process').SpawnSyncReturns<string>}
 */
export function ejecutarEnEntorno(raiz, script, args = [], opciones = {}) {
  return spawnSync(process.execPath, [path.join(raiz, 'scripts', script), ...args],
    { cwd: raiz, encoding: 'utf-8', maxBuffer: MAX_SALIDA, ...opciones });
}

/**
 * Ejecuta un script de la copia temporal y junta su salida.
 * @param {string} raiz
 * @param {string} script - Nombre del fichero en scripts/
 * @param {string[]} [args]
 * @returns {{ codigo: number|null, salida: string }}
 */
export function ejecutarConSalida(raiz, script, args = []) {
  const r = ejecutarEnEntorno(raiz, script, args);
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

/**
 * Deja unos contratos como publicados en la copia temporal, en lugar de lo que
 * hubiera y sin copia de trabajo. Los escribe el almacén de esa copia, así que
 * tienen el formato de producción: un fichero por año de publicación.
 * @param {string} raiz
 * @param {Contrato[]} contratos
 * @param {import('./almacen-contratos.js').Carga[]} [cargas] - Registro de cargas de partida
 */
export async function publicarEnEntorno(raiz, contratos, cargas = []) {
  /** @type {typeof import('./almacen-contratos.js')} */
  const almacen = await import(pathToFileURL(path.join(raiz, 'scripts/lib/almacen-contratos.js')).href);
  for (const dir of [almacen.TRABAJO_DIR, almacen.PUBLICADO_DIR]) fs.rmSync(dir, { recursive: true, force: true });
  almacen.guardarContratos(contratos);
  // El almacén añade una carga por escritura a las de la anterior
  for (const carga of cargas) almacen.guardarContratos(contratos, carga);
  fs.mkdirSync(path.dirname(almacen.PUBLICADO_DIR), { recursive: true });
  fs.renameSync(almacen.TRABAJO_DIR, almacen.PUBLICADO_DIR);
}
