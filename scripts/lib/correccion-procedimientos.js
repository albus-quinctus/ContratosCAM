/**
 * scripts/lib/correccion-procedimientos.js
 *
 * Corrección de los procedimientos guardados con la tabla antigua de
 * PROCEDIMIENTOS_PLACSP, que no coincidía con la lista oficial de CODICE
 * (p. ej. guardaba el código 9, abierto simplificado, como negociado sin
 * publicidad). Es la corrección scripts/correcciones/001-procedimientos-placsp.js.
 *
 * La tabla antigua daba una etiqueta distinta a cada código, así que de la
 * etiqueta guardada se recupera el código sin volver a descargar nada. La
 * corrección se hace en una sola pasada, de la etiqueta antigua al código y
 * de ahí a la etiqueta de la tabla vigente: aplicada en cadena, los códigos
 * 3 y 9 se traducirían dos veces.
 *
 * Solo se corrigen los contratos cuyo procedimiento viene de PLACSP, y solo
 * los que aún no tienen `procedimiento_codigo`: los integrados con la tabla
 * vigente ya lo traen, y una segunda pasada no cambia nada.
 */

import { esVacio } from './integrar-lote.js';
import { CAMPO_CODIGO, fuenteDelCampo, conCodigo, describirCambioConCodigo } from './origen-campos.js';
import { FUENTE } from './fuentes.js';
import { PROCEDIMIENTOS_PLACSP } from './procedimientos.js';

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Tabla antigua de PROCEDIMIENTOS_PLACSP, invertida: etiqueta guardada →
 * código de PLACSP. Es un dato congelado: las etiquetas van como texto, y no
 * con PROCEDIMIENTO, porque son las que se guardaron entonces aunque luego
 * cambien o desaparezcan.
 */
export const CODIGO_POR_ETIQUETA_ANTIGUA = Object.freeze({
  'abierto': '1',
  'restringido': '2',
  'negociado': '3',
  'dialogo_competitivo': '4',
  'asociacion_innovacion': '5',
  'abierto_simplificado': '6',
  'basado_acuerdo_marco': '7',
  'menor': '8',
  'negociado_sin_publicidad': '9',
  'abierto_simplificado_sumario': '100',
});

/**
 * Fuentes cuyos procedimientos se guardaron con la tabla de PLACSP
 * @type {Set<string>}
 */
const FUENTES_PLACSP = new Set([FUENTE.PLACSP, FUENTE.PLACSP_AGREGADAS]);

/**
 * Fuente de la que viene el procedimiento de un contrato.
 * @param {Contrato} contrato
 * @returns {string}
 */
export function fuenteDelProcedimiento(contrato) {
  return fuenteDelCampo(contrato, 'procedimiento');
}

/**
 * Corrige el procedimiento de un contrato.
 * @param {Contrato} contrato
 * @returns {Contrato|null} El contrato corregido, o null si no hay nada que corregir
 */
export function corregirProcedimiento(contrato) {
  if (!esVacio(contrato[CAMPO_CODIGO.procedimiento])) return null;
  if (!FUENTES_PLACSP.has(fuenteDelProcedimiento(contrato))) return null;
  if (!Object.hasOwn(CODIGO_POR_ETIQUETA_ANTIGUA, contrato.procedimiento)) return null;

  const codigo = CODIGO_POR_ETIQUETA_ANTIGUA[contrato.procedimiento];
  return conCodigo(contrato, 'procedimiento', PROCEDIMIENTOS_PLACSP[codigo], codigo);
}

/**
 * Corrección de los procedimientos de PLACSP: cómo se corrige un contrato y,
 * para el recuento, qué cambia: la etiqueta antigua, su código y el
 * procedimiento vigente.
 */
export const CORRECCION_PLACSP = Object.freeze({
  corregir: corregirProcedimiento,
  cambio: ({ procedimiento }) => {
    const codigo = CODIGO_POR_ETIQUETA_ANTIGUA[procedimiento];
    return { antes: procedimiento, codigo, despues: PROCEDIMIENTOS_PLACSP[codigo] };
  },
});

/** Texto del procedimiento corregido cuando queda vacío */
const SIN_PROCEDIMIENTO = 'sin procedimiento';

/**
 * Texto de una fila del resumen de una corrección de procedimientos.
 * @param {{ antes: string, codigo: string, despues: string|null }} cambio
 * @returns {string}
 */
export function describirCambioDeProcedimiento(cambio) {
  return describirCambioConCodigo(cambio, SIN_PROCEDIMIENTO);
}
