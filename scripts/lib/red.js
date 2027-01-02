/**
 * scripts/lib/red.js
 *
 * Utilidades compartidas por los scripts que descargan datos: identificación
 * ante los servidores, peticiones con timeout y reintentos, y escritura
 * atómica de ficheros.
 */

import fs from 'fs';
import { setTimeout as esperar } from 'timers/promises';

export { esperar };

/** User-Agent identificativo del proyecto */
export const USER_AGENT = 'ContratosCAM/0.1 (https://github.com/albus-quinctus/ContratosCAM)';

/** Intentos por petición: PLACSP corta conexiones de vez en cuando */
export const INTENTOS = 3;

/** Espera tras el primer intento fallido (ms); crece con cada intento */
export const PAUSA_REINTENTO_MS = 3_000;

/** Códigos HTTP por debajo de 500 que sí merece la pena reintentar */
const CODIGOS_TRANSITORIOS = Object.freeze([408, 425, 429]);

/** Primer código HTTP de error del servidor */
const CODIGO_ERROR_SERVIDOR = 500;

/** Nombre del error con el que se corta una petición que agota su tiempo */
const ERROR_TIMEOUT = 'TimeoutError';

/** Tipo de contenido cuyo cuerpo de error se incluye en el mensaje */
const TIPO_JSON = 'application/json';

/** Longitud máxima del cuerpo de error que se incluye en el mensaje */
const MAX_DETALLE_ERROR = 200;

/** Sufijo del fichero provisional de una escritura atómica */
const SUFIJO_PROVISIONAL = '.part';

/** Respuesta con un código HTTP de error */
class ErrorHttp extends Error {
  /**
   * @param {number} status
   * @param {string} detalle
   */
  constructor(status, detalle) {
    super(`HTTP ${status}: ${detalle}`);
    this.status = status;
  }
}

/**
 * fetch identificado y con un tiempo máximo, que cubre también la lectura del
 * cuerpo. Devuelve la respuesta sea cual sea su código.
 * @param {string} url
 * @param {RequestInit & { timeoutMs: number }} opciones
 * @returns {Promise<Response>}
 */
export function fetchConTimeout(url, { timeoutMs, headers, ...peticion }) {
  return fetch(url, {
    ...peticion,
    headers: { 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/**
 * Error de una respuesta sin éxito.
 * @param {Response} response
 * @returns {Promise<ErrorHttp>}
 */
async function errorHttp(response) {
  const esJson = response.headers.get('content-type')?.startsWith(TIPO_JSON);
  if (!esJson) await response.body?.cancel();
  const detalle = esJson ? (await response.text()).substring(0, MAX_DETALLE_ERROR) : response.statusText;
  return new ErrorHttp(response.status, detalle);
}

/**
 * @param {Error} error
 * @returns {boolean}
 */
function esReintentable(error) {
  if (error instanceof ErrorHttp) {
    return error.status >= CODIGO_ERROR_SERVIDOR || CODIGOS_TRANSITORIOS.includes(error.status);
  }
  return true;
}

/**
 * @param {Error} error
 * @param {number} timeoutMs
 * @returns {string}
 */
function mensajeDeError(error, timeoutMs) {
  if (error.name === ERROR_TIMEOUT) return `Timeout (>${timeoutMs / 1000}s)`;
  return /** @type {Error | undefined} */ (error.cause)?.message ?? error.message;
}

/**
 * Opciones de pedir: las de fetchConTimeout y las de los reintentos.
 * @template T
 * @typedef {RequestInit & {
 *   timeoutMs: number,
 *   leer?: (r: Response) => T | Promise<T>,
 *   intentos?: number,
 *   pausaMs?: number,
 *   plazoMs?: number,
 * }} OpcionesPedir
 */

/**
 * Pide una URL y lee la respuesta, reintentando con una espera creciente si
 * falla la conexión, el servidor o la lectura. Los errores del cliente (p. ej.
 * un 404) no se reintentan.
 * @template [T=Response]
 * @param {string} url
 * @param {OpcionesPedir<T>} opciones - Además de las de fetch:
 *   `timeoutMs`, tiempo máximo de cada intento;
 *   `leer`, lee y comprueba la respuesta (si lanza, se reintenta);
 *   `intentos` y `pausaMs`, y
 *   `plazoMs`, tiempo total para todos los intentos: no se empieza uno si no
 *   queda para agotar su timeoutMs. Por defecto, sin plazo
 * @returns {Promise<T>} Lo que devuelva `leer`; sin él, la respuesta
 * @throws {Error} Si fallan todos los intentos
 */
export async function pedir(url, {
  leer = /** @type {(r: Response) => T} */ (response => response), intentos = INTENTOS, pausaMs = PAUSA_REINTENTO_MS, plazoMs = Infinity, ...peticion
}) {
  const limite = Date.now() + plazoMs;
  for (let intento = 1; ; intento++) {
    try {
      const response = await fetchConTimeout(url, peticion);
      if (!response.ok) throw await errorHttp(response);
      return await leer(response);
    } catch (error) {
      const mensaje = mensajeDeError(error, peticion.timeoutMs);
      const cabeOtro = Date.now() + pausaMs * intento + peticion.timeoutMs <= limite;
      if (intento >= intentos || !cabeOtro || !esReintentable(error)) {
        throw new Error(mensaje, { cause: error });
      }
      console.warn(`  ⚠️  Intento ${intento}/${intentos} fallido: ${mensaje}`);
      await esperar(pausaMs * intento);
    }
  }
}

/**
 * Crea un fichero sin dejarlo nunca a medias: se produce con un nombre
 * provisional y solo recibe el definitivo cuando está completo.
 * @param {string} destino
 * @param {(provisional: string) => Promise<void>} producir - Escribe en la ruta provisional que recibe
 */
export async function crearAtomico(destino, producir) {
  const provisional = `${destino}${SUFIJO_PROVISIONAL}`;
  try {
    await producir(provisional);
    fs.renameSync(provisional, destino);
  } finally {
    fs.rmSync(provisional, { force: true });
  }
}

/**
 * Como crearAtomico, para un contenido que ya está en memoria.
 * @param {string} destino
 * @param {string|Uint8Array} contenido
 */
export function escribirAtomico(destino, contenido) {
  const provisional = `${destino}${SUFIJO_PROVISIONAL}`;
  try {
    fs.writeFileSync(provisional, contenido);
    fs.renameSync(provisional, destino);
  } finally {
    fs.rmSync(provisional, { force: true });
  }
}
