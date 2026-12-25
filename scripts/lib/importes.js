/**
 * scripts/lib/importes.js
 *
 * Operaciones con importes que comparten el ETL (parse.js), los datos de la
 * web (datos-web.js), la validación y las correcciones.
 */

/** El importe con IVA no puede bajar de esta parte del importe sin IVA (margen por redondeos) */
export const PROPORCION_MINIMA_IVA = 0.9;

/**
 * Indica si el importe con IVA es incoherente por ser menor que el importe.
 * @param {{ importe?: number|null, importe_iva?: number|null }} contrato
 * @returns {boolean} false si falta alguno de los dos
 */
export function ivaMenorQueImporte({ importe, importe_iva }) {
  return importe != null && importe_iva != null && importe_iva < importe * PROPORCION_MINIMA_IVA;
}

/**
 * Suma los importes conocidos de una lista.
 * @param {(number|null)[]} importes
 * @returns {number|null} null si no hay ningún importe conocido
 */
export function sumarImportes(importes) {
  const conocidos = importes.filter(i => i != null);
  if (conocidos.length === 0) return null;
  return Math.round(conocidos.reduce((total, i) => total + i, 0) * 100) / 100;
}
