/**
 * scripts/lib/lotes.js
 *
 * Adjudicaciones repetidas en los contratos con lotes. PLACSP publica a veces
 * varias veces el mismo resultado de un lote, y sumarlo cada vez infla el
 * importe del contrato. Lo comparten el ETL (parse.js) y la corrección de lo
 * ya almacenado.
 */

import { claveEmpresa } from './entity-resolver.js';

/**
 * Quita las adjudicaciones que repiten número de lote, empresa e importe de
 * una anterior. No se comparan las que no traen alguno de los tres: no se sabe
 * si son la misma adjudicación. El NIF no cuenta, porque la fuente repite
 * adjudicaciones cambiando solo el NIF.
 * @param {object[]} adjudicaciones - Con `lote`, `adjudicatario` y el importe
 * @param {string} campoImporte - Campo con el importe de cada adjudicación
 * @returns {object[]} Las adjudicaciones sin repetir, en el mismo orden
 */
export function sinAdjudicacionesRepetidas(adjudicaciones, campoImporte) {
  const vistas = new Set();
  return adjudicaciones.filter(adjudicacion => {
    const { lote, adjudicatario, [campoImporte]: importe } = adjudicacion;
    if (lote == null || !adjudicatario || importe == null) return true;
    const huella = JSON.stringify([lote, claveEmpresa(adjudicatario), importe]);
    if (vistas.has(huella)) return false;
    vistas.add(huella);
    return true;
  });
}
