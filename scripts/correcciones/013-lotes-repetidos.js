/**
 * scripts/correcciones/013-lotes-repetidos.js
 *
 * Contratos con la misma adjudicación de un lote repetida (ver lib/lotes.js):
 * se guardaron antes de que parse.js quitara las repeticiones. Se quitan de
 * `lotes` y del importe (ver lib/correccion-lotes.js).
 */

import { sinAdjudicacionesRepetidas } from '../lib/lotes.js';
import { conLotesSinRepetir, cambioDeLotes, describirCambioDeLotes } from '../lib/correccion-lotes.js';

/**
 * @param {object} contrato
 * @returns {object|null} El contrato sin las adjudicaciones repetidas, o null si no tiene
 */
function corregir(contrato) {
  if (!contrato.lotes) return null;
  return conLotesSinRepetir(contrato, sinAdjudicacionesRepetidas(contrato.lotes, 'importe'));
}

export default Object.freeze({
  motivo: 'Lotes repetidos: la misma adjudicación publicada varias veces se sumaba cada vez en el importe',
  corregir,
  cambio: original => cambioDeLotes(original, corregir(original)),
  describir: describirCambioDeLotes,
});
