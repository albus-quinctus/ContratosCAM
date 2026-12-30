/**
 * scripts/correcciones/015-ute-repetidas.js
 *
 * Contratos con la adjudicación a una UTE publicada dos veces, como «X y Y» y
 * como «UTE X Y, abreviadamente…» (ver lib/lotes.js). Queda la formal y el
 * importe deja de sumarla dos veces (ver lib/correccion-lotes.js). Si la que
 * se quita es la que daba nombre al contrato, este pasa a llevar el de la
 * primera que queda, como en parse.js.
 */

import { sinUtesRepetidas } from '../lib/lotes.js';
import { conLotesSinRepetir, cambioDeLotes, describirCambioDeLotes } from '../lib/correccion-lotes.js';

/** Campos del contrato que salen de su primera adjudicación */
const CAMPOS_ADJUDICATARIO = Object.freeze(['adjudicatario', 'nif_adjudicatario']);

/**
 * @param {object} contrato
 * @returns {object|null} El contrato sin las UTE repetidas, o null si no tiene
 */
function corregir(contrato) {
  if (!contrato.lotes) return null;
  const unicos = sinUtesRepetidas(contrato.lotes, 'importe', contrato.num_lotes);
  const corregido = conLotesSinRepetir(contrato, unicos);
  if (!corregido || unicos[0] === contrato.lotes[0]) return corregido;
  for (const campo of CAMPOS_ADJUDICATARIO) corregido[campo] = unicos[0][campo] ?? null;
  // Era el nombre de la adjudicación quitada
  delete corregido.adjudicatario_original;
  return corregido;
}

export default Object.freeze({
  motivo: 'UTE repetidas: la misma adjudicación publicada con dos nombres se sumaba dos veces en el importe',
  requiereResolver: true,
  corregir,
  cambio: original => cambioDeLotes(original, corregir(original)),
  describir: describirCambioDeLotes,
});
