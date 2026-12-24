/**
 * scripts/lib/correccion-procedimientos.js
 *
 * Corrección de los procedimientos guardados con la tabla antigua de
 * PROCEDIMIENTOS_PLACSP, que no coincidía con la lista oficial de CODICE
 * (p. ej. guardaba el código 9, abierto simplificado, como negociado sin
 * publicidad). La usa scripts/corregir-procedimientos.js.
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

import { CAMPO_ORIGEN, esVacio } from './integrar-lote.js';
import { FUENTE } from './fuentes.js';
import { PROCEDIMIENTOS_PLACSP } from './procedimientos.js';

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

/** Fuentes cuyos procedimientos se guardaron con la tabla de PLACSP */
const FUENTES_PLACSP = new Set([FUENTE.PLACSP, FUENTE.PLACSP_AGREGADAS]);

/** Campo donde se guarda el código de procedimiento tal como viene */
const CAMPO_CODIGO = 'procedimiento_codigo';

/**
 * Fuente de la que viene el procedimiento de un contrato: la anotada en
 * origen_campos o, si no hay, la del propio contrato.
 * @param {object} contrato
 * @returns {string}
 */
function fuenteDelProcedimiento(contrato) {
  return contrato[CAMPO_ORIGEN]?.procedimiento?.fuente || contrato.fuente;
}

/**
 * Corrige el procedimiento de un contrato.
 * @param {object} contrato
 * @returns {object|null} El contrato corregido, o null si no hay nada que corregir
 */
export function corregirProcedimiento(contrato) {
  if (!esVacio(contrato[CAMPO_CODIGO])) return null;
  if (!FUENTES_PLACSP.has(fuenteDelProcedimiento(contrato))) return null;
  if (!Object.hasOwn(CODIGO_POR_ETIQUETA_ANTIGUA, contrato.procedimiento)) return null;

  const codigo = CODIGO_POR_ETIQUETA_ANTIGUA[contrato.procedimiento];
  // El código va junto al procedimiento, como lo deja transform.js
  const corregido = Object.fromEntries(Object.entries(contrato)
    .filter(([campo]) => campo !== CAMPO_CODIGO)
    .flatMap(([campo, valor]) => (campo === 'procedimiento'
      ? [[campo, PROCEDIMIENTOS_PLACSP[codigo]], [CAMPO_CODIGO, codigo]]
      : [[campo, valor]])));

  // El código viene de la misma versión de origen que el procedimiento
  const origenProcedimiento = contrato[CAMPO_ORIGEN]?.procedimiento;
  if (origenProcedimiento) {
    corregido[CAMPO_ORIGEN] = { ...contrato[CAMPO_ORIGEN], [CAMPO_CODIGO]: origenProcedimiento };
  }
  return corregido;
}

/**
 * Corrige los procedimientos de todos los contratos.
 * @param {object[]} contratos
 * @returns {{ contratos: object[], corregidos: number, cambios: Array<{ antes: string, codigo: string, despues: string, total: number }> }}
 *   Los contratos (corregidos o tal cual), cuántos cambian y el recuento por etiqueta antigua
 */
export function corregirProcedimientos(contratos) {
  const porEtiqueta = new Map();
  const resultado = contratos.map(contrato => {
    const corregido = corregirProcedimiento(contrato);
    if (!corregido) return contrato;
    porEtiqueta.set(contrato.procedimiento, (porEtiqueta.get(contrato.procedimiento) || 0) + 1);
    return corregido;
  });

  const cambios = [...porEtiqueta].map(([antes, total]) => {
    const codigo = CODIGO_POR_ETIQUETA_ANTIGUA[antes];
    return { antes, codigo, despues: PROCEDIMIENTOS_PLACSP[codigo], total };
  });
  const corregidos = cambios.reduce((suma, c) => suma + c.total, 0);
  return { contratos: resultado, corregidos, cambios };
}
