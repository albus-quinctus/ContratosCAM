/**
 * scripts/correcciones/014-lotes-sin-numero.js
 *
 * Contratos sin lotes en los que la misma adjudicación, sin número de lote,
 * está repetida. Se quitan las repeticiones solo cuando no hay duda:
 *  - no caben juntas en el valor estimado (ver lib/lotes.js), o
 *  - caben, pero el anuncio de TED del contrato publica una sola: son los de
 *    014-lotes-sin-numero.json, contrastados uno a uno, porque los anuncios
 *    (data/raw/) no se versionan.
 * El resto se deja como está: pueden ser lotes o pedidos distintos.
 */

import fs from 'fs';
import { fileURLToPath } from 'url';
import { esUnaSolaSinLote, sinAdjudicacionesRepetidas } from '../lib/lotes.js';
import { conLotesSinRepetir, cambioDeLotes, describirCambioDeLotes } from '../lib/correccion-lotes.js';

/** Contratos contrastados en TED: id, importe de la adjudicación y anuncio */
export const FICHERO_CONTRASTADOS = fileURLToPath(new URL('./014-lotes-sin-numero.json', import.meta.url));

const CONTRASTADOS = new Map(JSON.parse(fs.readFileSync(FICHERO_CONTRASTADOS, 'utf8'))
  .map(contrastado => [contrastado.id, contrastado]));

/**
 * @param {object} contrato
 * @returns {object[]} Sus lotes sin las repeticiones seguras
 */
function sinRepetidas({ id, lotes, valor_estimado: valorEstimado, num_lotes: numLotes }) {
  const contrastado = CONTRASTADOS.get(id);
  if (contrastado && esUnaSolaSinLote(lotes, 'importe') && lotes[0].importe === contrastado.importe) {
    return lotes.slice(0, 1);
  }
  return sinAdjudicacionesRepetidas(lotes, 'importe', { valorEstimado, numLotes });
}

/**
 * @param {object} contrato
 * @returns {object|null} El contrato sin las adjudicaciones repetidas, o null si no hay seguras
 */
function corregir(contrato) {
  // Las repeticiones con número de lote son de la 013
  if (!contrato.lotes || contrato.lotes.some(lote => lote.lote != null)) return null;
  return conLotesSinRepetir(contrato, sinRepetidas(contrato));
}

export default Object.freeze({
  motivo: 'Adjudicaciones repetidas sin número de lote: la misma adjudicación se sumaba cada vez en el importe',
  corregir,
  cambio: original => cambioDeLotes(original, corregir(original)),
  describir: describirCambioDeLotes,
});
