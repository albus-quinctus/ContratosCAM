/**
 * scripts/correcciones/006-limpieza-textos.js
 *
 * Limpia los textos libres guardados antes de que transform.js los limpiara, o
 * con una limpieza anterior (ver lib/correccion-textos.js). Como cambian
 * nombres de adjudicatarios, si modifica contratos hay que ejecutar después
 * npm run resolve (recalcula entity_id y miembros_ute).
 */

import { corregirTextosDeContrato, MOTIVO_LIMPIEZA_TEXTOS } from '../lib/correccion-textos.js';

/**
 * Corrige los textos de un contrato y de sus lotes.
 * @param {object} contrato
 * @returns {object|null} El contrato corregido, o null si no hay nada que corregir
 */
function corregir(contrato) {
  const { contrato: limpio, cambios } = corregirTextosDeContrato(contrato);
  return cambios.length > 0 ? limpio : null;
}

export default Object.freeze({
  motivo: MOTIVO_LIMPIEZA_TEXTOS,
  corregir,
  // Un campo que cambia en varios lotes se nombra una sola vez
  cambio: original => ({ campos: [...new Set(corregirTextosDeContrato(original).cambios.map(c => c.campo))] }),
  describir: ({ campos }) => campos.join(', '),
});
