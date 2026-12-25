/**
 * scripts/correcciones/007-importe-suma-de-lotes.js
 *
 * Contratos con varios lotes cuyo importe guardado es solo el del primero: se
 * almacenaron antes de que parse.js sumara los lotes. Solo se corrigen cuando
 * los lotes llevan un número cada uno, sin repetir (así son adjudicaciones
 * distintas), el importe es exactamente el del primero y la suma lo supera.
 * El importe con IVA se cambia solo si también era el del primer lote.
 */

import { sumarImportes } from '../lib/importes.js';
import { UMBRAL_IMPORTE } from '../lib/marcas-importe.js';

/** Qué pasa con el importe con IVA al corregir el importe */
const CAMBIO_IVA = Object.freeze({
  SUMA: 'suma',
  SIN_CONSTAR: 'sin_constar',
  SIN_CAMBIOS: 'sin_cambios',
});

const TEXTO_CAMBIO_IVA = Object.freeze({
  [CAMBIO_IVA.SUMA]: 'el importe con IVA pasa a la suma de los lotes',
  [CAMBIO_IVA.SIN_CONSTAR]: 'el importe con IVA pasa a no constar (falta el de algún lote)',
  [CAMBIO_IVA.SIN_CAMBIOS]: 'el importe con IVA no cambia',
});

/**
 * Indica si los lotes llevan número, cada uno el suyo.
 * @param {object[]} lotes
 * @returns {boolean}
 */
function numeradosSinRepetir(lotes) {
  return lotes.every(lote => lote.lote != null) && new Set(lotes.map(lote => lote.lote)).size === lotes.length;
}

/**
 * Suma de los lotes, si el importe del contrato es solo el del primero.
 * @param {object} contrato
 * @returns {number|null} null si el importe no hay que corregirlo
 */
function sumaDeLotes({ importe, lotes }) {
  if (importe == null || !lotes || lotes.length < 2) return null;
  if (!numeradosSinRepetir(lotes) || lotes[0].importe !== importe) return null;
  const suma = sumarImportes(lotes.map(lote => lote.importe));
  return suma > importe * (1 + UMBRAL_IMPORTE.TOLERANCIA_LOTES) ? suma : null;
}

/**
 * @param {object} contrato - Contrato con varios lotes
 * @returns {string} Clave de CAMBIO_IVA
 */
function cambioDeIva({ importe_iva, lotes }) {
  if (importe_iva !== lotes[0].importe_iva) return CAMBIO_IVA.SIN_CAMBIOS;
  return lotes.every(lote => lote.importe_iva != null) ? CAMBIO_IVA.SUMA : CAMBIO_IVA.SIN_CONSTAR;
}

/** Importe con IVA corregido según el caso */
const IVA_CORREGIDO = Object.freeze({
  [CAMBIO_IVA.SUMA]: contrato => sumarImportes(contrato.lotes.map(lote => lote.importe_iva)),
  [CAMBIO_IVA.SIN_CONSTAR]: () => null,
  [CAMBIO_IVA.SIN_CAMBIOS]: contrato => contrato.importe_iva,
});

/**
 * @param {object} contrato
 * @returns {object|null} El contrato con la suma de sus lotes, o null si no hay nada que corregir
 */
function corregir(contrato) {
  const suma = sumaDeLotes(contrato);
  if (suma === null) return null;
  return { ...contrato, importe: suma, importe_iva: IVA_CORREGIDO[cambioDeIva(contrato)](contrato) };
}

export default Object.freeze({
  motivo: 'Importe de contratos con varios lotes: se guardó solo el del primer lote; pasa a ser la suma de todos',
  corregir,
  cambio: original => ({ iva: cambioDeIva(original) }),
  describir: ({ iva }) => `importe → suma de los lotes; ${TEXTO_CAMBIO_IVA[iva]}`,
});
