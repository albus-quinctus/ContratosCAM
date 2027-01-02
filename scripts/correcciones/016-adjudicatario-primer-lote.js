/**
 * scripts/correcciones/016-adjudicatario-primer-lote.js
 *
 * Contratos con lotes que se quedaron sin adjudicatario porque parse.js lo
 * tomaba, con su NIF y su fecha, del primer resultado aunque ese lote estuviera
 * desierto. Pasan a llevar los del primer lote con empresa (ver lib/lotes.js) y
 * el estado que les daría transform.js con esos datos. El importe ya era la
 * suma de los lotes.
 */

import { primeraConAdjudicatario } from '../lib/lotes.js';
import { derivarEstado, ESTADOS_XML } from '../lib/estados.js';

/**
 * Código de cada valor de `estado_xml`. Se invierte ESTADOS_XML porque
 * `estado_codigo` no sirve: en TED es el tipo de documento y en los guardados
 * antiguos de PLACSP falta.
 */
const CODIGO_POR_ESTADO_XML = Object.freeze(Object.fromEntries(
  Object.entries(ESTADOS_XML).map(([codigo, valor]) => [valor, codigo])));

/**
 * Campos que salen del lote y de qué campo suyo. El NIF se copia tal como está
 * guardado en el lote, que puede estar ya enmascarado.
 */
const CAMPOS_DEL_LOTE = Object.freeze({
  adjudicatario: 'adjudicatario',
  adjudicatario_original: 'adjudicatario',
  nif_adjudicatario: 'nif_adjudicatario',
  // Como en parse.js, la del lote con empresa, no la que tuviera el contrato
  fecha_adjudicacion: 'fecha_adjudicacion',
  adjudicatario_pyme: 'pyme',
});

/**
 * @param {object} contrato
 * @returns {object|null} El contrato con la adjudicación del primer lote con
 *   empresa, o null si ya tiene adjudicatario o ningún lote la tiene
 */
function corregir(contrato) {
  if (!contrato.lotes || contrato.adjudicatario) return null;
  const principal = primeraConAdjudicatario(contrato.lotes);
  if (!principal) return null;
  const corregido = { ...contrato };
  for (const [campo, campoLote] of Object.entries(CAMPOS_DEL_LOTE)) corregido[campo] = principal[campoLote] ?? null;
  corregido.estado = derivarEstado({
    // Un código desconocido se guarda tal cual en estado_xml
    estadoXml: CODIGO_POR_ESTADO_XML[contrato.estado_xml] ?? contrato.estado_xml,
    adjudicatario: corregido.adjudicatario,
    fechaAdjudicacion: corregido.fecha_adjudicacion,
    fechaFormalizacion: contrato.fecha_formalizacion,
    fechaPublicacion: contrato.fecha_publicacion,
  });
  return corregido;
}

export default Object.freeze({
  motivo: 'Lotes con el primero sin adjudicar: el contrato se quedaba sin adjudicatario aunque otro lote tuviera empresa',
  requiereResolver: true,
  corregir,
  cambio: original => ({ fuente: original.fuente, antes: original.estado, despues: corregir(original).estado }),
  describir: ({ fuente, antes, despues }) =>
    `${fuente}: gana el adjudicatario de su primer lote con empresa; `
    + (antes === despues ? `sigue en ${antes}` : `el estado pasa de ${antes} a ${despues}`),
});
