/**
 * scripts/lib/correccion-lotes.js
 *
 * Cómo queda un contrato almacenado al quitarle adjudicaciones repetidas. Lo
 * comparten las correcciones 013 y 014. Si el importe era la suma con
 * repeticiones (o solo el del primer lote, que la 007 no corrigió por tener
 * números repetidos), pasa a ser la suma sin ellas. El importe con IVA se trata
 * igual, por separado. Un importe que no sale de los lotes no se toca.
 */

import { sumarImportes } from './importes.js';
import { UMBRAL_IMPORTE } from './marcas-importe.js';

/** @import { Contrato, Lote } from './esquema-contrato.js' */

/** Importes del contrato que se suman a partir de los lotes */
const CAMPOS_IMPORTE = Object.freeze(['importe', 'importe_iva']);

/** Qué pasa con el importe al corregir */
const CAMBIO_IMPORTE = Object.freeze({
  SIN_REPETICIONES: 'sin_repeticiones',
  SIN_CAMBIOS: 'sin_cambios',
});

const TEXTO_CAMBIO = Object.freeze({
  [CAMBIO_IMPORTE.SIN_REPETICIONES]: 'el importe pasa a la suma sin repeticiones',
  [CAMBIO_IMPORTE.SIN_CAMBIOS]: 'el importe no cambia',
});

/**
 * @param {number} a
 * @param {number|null} b
 * @returns {boolean} Si coinciden salvo redondeos
 */
function coinciden(a, b) {
  return b != null && Math.abs(a - b) <= b * UMBRAL_IMPORTE.TOLERANCIA_LOTES;
}

/**
 * Valor corregido de un importe del contrato.
 * @param {Contrato} contrato
 * @param {Lote[]} unicos - Lotes sin repeticiones
 * @param {string} campo - Uno de CAMPOS_IMPORTE
 * @returns {number|null}
 */
function importeCorregido(contrato, unicos, campo) {
  const actual = contrato[campo];
  if (actual == null) return actual;
  const sinRepetir = sumarImportes(unicos.map(lote => lote[campo]));
  // La suma que hacía parse.js: se repite sin las repeticiones
  if (coinciden(actual, sumarImportes(contrato.lotes.map(lote => lote[campo])))) return sinRepetir;
  if (actual !== contrato.lotes[0][campo]) return actual;
  // Solo el del primer lote: como en la 007, la suma necesita todos los lotes
  return unicos.every(lote => lote[campo] != null) ? sinRepetir : null;
}

/**
 * @param {Contrato} contrato
 * @param {Lote[]} unicos - Sus lotes sin repeticiones
 * @returns {Contrato|null} El contrato con ellos, o null si no se quita ninguno
 */
export function conLotesSinRepetir(contrato, unicos) {
  if (unicos.length === contrato.lotes.length) return null;
  const importes = Object.fromEntries(CAMPOS_IMPORTE
    .filter(campo => campo in contrato)
    .map(campo => [campo, importeCorregido(contrato, unicos, campo)]));
  // Como en transform.js: con una sola adjudicación no hay detalle por lotes
  return { ...contrato, ...importes, lotes: unicos.length > 1 ? unicos : null };
}

/**
 * Fila del resumen de una corrección de adjudicaciones repetidas.
 * @param {Contrato} original
 * @param {Contrato} corregido
 * @returns {{ fuente: string, importe: string }}
 */
export function cambioDeLotes(original, corregido) {
  return {
    fuente: original.fuente,
    importe: corregido.importe === original.importe ? CAMBIO_IMPORTE.SIN_CAMBIOS : CAMBIO_IMPORTE.SIN_REPETICIONES,
  };
}

/**
 * @param {{ fuente: string, importe: string }} cambio - Fila de cambioDeLotes
 * @returns {string}
 */
export function describirCambioDeLotes({ fuente, importe }) {
  return `${fuente}: se quitan las adjudicaciones repetidas; ${TEXTO_CAMBIO[importe]}`;
}
