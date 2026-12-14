/**
 * scripts/lib/importes.js
 *
 * Operaciones con importes que comparten el ETL (parse.js) y los datos de la
 * web (datos-web.js).
 */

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
