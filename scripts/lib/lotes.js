/**
 * scripts/lib/lotes.js
 *
 * Adjudicaciones repetidas en los contratos. PLACSP publica a veces varias
 * veces el mismo resultado, y sumarlo cada vez infla el importe del contrato.
 * Lo comparten el ETL (parse.js) y las correcciones de lo ya almacenado.
 */

import { claveEmpresa } from './entity-resolver.js';
import { sumarImportes } from './importes.js';
import { UMBRAL_IMPORTE } from './marcas-importe.js';

/**
 * Indica si todas las adjudicaciones son de la misma empresa, con el mismo
 * importe y la misma fecha, y ninguna dice de qué lote es.
 * @param {object[]} adjudicaciones
 * @param {string} campoImporte
 * @returns {boolean} false con menos de dos o si a alguna le falta empresa o importe
 */
export function esUnaSolaSinLote(adjudicaciones, campoImporte) {
  if (adjudicaciones.length < 2) return false;
  if (adjudicaciones.some(a => a.lote != null || !a.adjudicatario || a[campoImporte] == null)) return false;
  return new Set(adjudicaciones.map(a => JSON.stringify(
    [claveEmpresa(a.adjudicatario), a[campoImporte], a.fecha_adjudicacion]))).size === 1;
}

/**
 * Sin número de lote, unas adjudicaciones iguales pueden ser lotes o pedidos
 * distintos: solo son la misma, sin duda, cuando no caben juntas en el valor
 * estimado del contrato y una sola sí. Con lotes declarados no se sabe.
 * @param {object[]} adjudicaciones
 * @param {string} campoImporte
 * @param {{ valorEstimado?: number|null, numLotes?: number|null }} contrato
 * @returns {boolean}
 */
export function esRepeticionImposible(adjudicaciones, campoImporte, { valorEstimado, numLotes }) {
  if (numLotes || !valorEstimado || !esUnaSolaSinLote(adjudicaciones, campoImporte)) return false;
  const maximo = valorEstimado * (1 + UMBRAL_IMPORTE.TOLERANCIA_LOTES);
  return adjudicaciones[0][campoImporte] <= maximo
    && sumarImportes(adjudicaciones.map(a => a[campoImporte])) > maximo;
}

/**
 * Quita las adjudicaciones repetidas: las que repiten número de lote, empresa
 * e importe de una anterior y, en un contrato sin lotes, las que no caben en
 * su valor estimado (ver esRepeticionImposible). Las demás a las que les falta
 * alguno de esos tres datos no se comparan: no se sabe si son la misma. El NIF
 * no cuenta, porque la fuente repite adjudicaciones cambiando solo el NIF.
 * @param {object[]} adjudicaciones - Con `lote`, `adjudicatario` y el importe
 * @param {string} campoImporte - Campo con el importe de cada adjudicación
 * @param {{ valorEstimado?: number|null, numLotes?: number|null }} [contrato]
 *   Sin estos datos solo se comparan las que traen número de lote
 * @returns {object[]} Las adjudicaciones sin repetir, en el mismo orden
 */
export function sinAdjudicacionesRepetidas(adjudicaciones, campoImporte, contrato = {}) {
  if (esRepeticionImposible(adjudicaciones, campoImporte, contrato)) return adjudicaciones.slice(0, 1);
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
