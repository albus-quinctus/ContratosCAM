/**
 * scripts/lib/correccion-procedimientos-ted.js
 *
 * Corrección de los procedimientos de TED guardados con la tabla antigua de
 * transform.js, que no coincidía con la lista oficial PR_PROC de TED (p. ej.
 * guardaba el código 6, negociado acelerado, como negociado sin publicidad),
 * recurría a la tabla de PLACSP si no conocía el código y, si tampoco, ponía
 * `abierto`. Es la corrección scripts/correcciones/002-procedimientos-ted.js.
 *
 * El código de TED no se guarda, y la tabla antigua daba la misma etiqueta a
 * varios códigos. De cada etiqueta guardada se sacan los códigos de los que
 * pudo salir: si con la tabla vigente todos dan el mismo procedimiento, se
 * guarda ese; si no, el procedimiento no se puede deducir y pasa a null, sin
 * volver a pedir los anuncios a TED.
 *
 * Solo se corrigen los contratos cuyo procedimiento viene de TED y no traen
 * su código: los que lo traen (procedimiento_codigo) se integraron ya con la
 * tabla vigente. Los anteriores no lo guardaban, así que una segunda pasada no
 * distingue lo corregido de lo integrado después sin código:
 * scripts/corregir-datos.js la aplica una sola vez.
 */

import { FUENTE } from './fuentes.js';
import { PROCEDIMIENTOS_TED } from './procedimientos.js';
import { CAMPO_CODIGO } from './origen-campos.js';
import { CODIGO_POR_ETIQUETA_ANTIGUA, fuenteDelProcedimiento } from './correccion-procedimientos.js';

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Tabla antigua de TED de transform.js: código de TED → etiqueta guardada.
 * Es un dato congelado, como CODIGO_POR_ETIQUETA_ANTIGUA.
 */
export const PROCEDIMIENTOS_TED_ANTIGUA = Object.freeze({
  '1': 'abierto',
  '2': 'restringido',
  '3': 'negociado',
  '4': 'negociado',
  '6': 'negociado_sin_publicidad',
});

/** Etiqueta que ponía la tabla antigua cuando no conocía el código */
export const ETIQUETA_POR_DEFECTO_ANTIGUA = 'abierto';

/** Tabla antigua de PLACSP, a la que se recurría: código → etiqueta */
const PLACSP_ANTIGUA = Object.freeze(Object.fromEntries(
  Object.entries(CODIGO_POR_ETIQUETA_ANTIGUA).map(([etiqueta, codigo]) => [codigo, etiqueta]),
));

/**
 * Etiqueta que la tabla antigua guardaba para un código de TED.
 * @param {string} codigo
 * @returns {string}
 */
function etiquetaAntigua(codigo) {
  if (Object.hasOwn(PROCEDIMIENTOS_TED_ANTIGUA, codigo)) return PROCEDIMIENTOS_TED_ANTIGUA[codigo];
  if (Object.hasOwn(PLACSP_ANTIGUA, codigo)) return PLACSP_ANTIGUA[codigo];
  return ETIQUETA_POR_DEFECTO_ANTIGUA;
}

/**
 * Códigos de la lista oficial agrupados por la etiqueta que les daba la tabla antigua.
 * @returns {Map<string, string[]>}
 */
function codigosPorEtiquetaAntigua() {
  const grupos = new Map();
  for (const codigo of Object.keys(PROCEDIMIENTOS_TED)) {
    const etiqueta = etiquetaAntigua(codigo);
    grupos.set(etiqueta, [...(grupos.get(etiqueta) || []), codigo]);
  }
  return grupos;
}

/**
 * Por cada etiqueta que guardaba la tabla antigua: los códigos de la lista
 * oficial de los que pudo salir y el procedimiento que se deduce con la tabla
 * vigente (null si esos códigos no dan todos el mismo).
 * @type {Readonly<Record<string, { codigos: string[], despues: string|null }>>}
 */
export const DEDUCCION_POR_ETIQUETA_ANTIGUA = Object.freeze(Object.fromEntries(
  [...codigosPorEtiquetaAntigua()].map(([etiqueta, codigos]) => {
    const vigentes = new Set(codigos.map(codigo => PROCEDIMIENTOS_TED[codigo]));
    return [etiqueta, Object.freeze({ codigos, despues: vigentes.size === 1 ? [...vigentes][0] : null })];
  }),
));

/**
 * Corrige el procedimiento de un contrato de TED.
 * @param {Contrato} contrato
 * @returns {Contrato|null} El contrato corregido, o null si no hay nada que corregir
 */
export function corregirProcedimientoTed(contrato) {
  if (fuenteDelProcedimiento(contrato) !== FUENTE.TED) return null;
  if (contrato[CAMPO_CODIGO.procedimiento]) return null;
  if (!Object.hasOwn(DEDUCCION_POR_ETIQUETA_ANTIGUA, contrato.procedimiento)) return null;
  const { despues } = DEDUCCION_POR_ETIQUETA_ANTIGUA[contrato.procedimiento];
  if (despues === contrato.procedimiento) return null;
  return { ...contrato, procedimiento: despues };
}

/**
 * Corrección de los procedimientos de TED: cómo se corrige un contrato y,
 * para el recuento, qué cambia: la etiqueta antigua, los códigos de los que
 * pudo salir y el procedimiento que se deduce.
 */
export const CORRECCION_TED = Object.freeze({
  corregir: corregirProcedimientoTed,
  cambio: ({ procedimiento }) => {
    const { codigos, despues } = DEDUCCION_POR_ETIQUETA_ANTIGUA[procedimiento];
    return { antes: procedimiento, codigo: `TED ${codigos.join('/')}`, despues };
  },
});
