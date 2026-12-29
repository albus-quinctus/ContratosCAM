/**
 * scripts/correcciones/012-expediente-ted.js
 *
 * Contratos de TED guardados con la referencia en el DOUE de un anuncio
 * anterior (REF_NOTICE, p. ej. «2016/S 094-169487») como expediente. Pasa a
 * `ted_referencia_anuncio_anterior` y el expediente, a ser el número de
 * publicación, que es lo que pone parse-ted.js cuando el anuncio no trae
 * expediente. El expediente del comprador que sí trajera el formulario no se
 * guardó: solo se recupera releyendo el anuncio.
 */

import { FUENTE } from '../lib/fuentes.js';

/** Referencia de un anuncio en el DOUE: AAAA/S NNN-NNNNNN */
const REFERENCIA_DOUE = /^\d{4}\/S \d{3}-\d{6}$/;

/**
 * @param {object} contrato
 * @returns {object|null} El contrato corregido, o null si no hay nada que corregir
 */
function corregir(contrato) {
  if (contrato.fuente !== FUENTE.TED || !REFERENCIA_DOUE.test(contrato.expediente)) return null;
  return {
    ...contrato,
    expediente: contrato.ted_publication_number,
    ted_referencia_anuncio_anterior: contrato.expediente,
  };
}

export default Object.freeze({
  motivo: 'Expediente de TED que era la referencia en el DOUE de un anuncio anterior: pasa a su campo y el expediente es el número de publicación',
  corregir,
  cambio: () => ({}),
  describir: () => 'referencia del DOUE → ted_referencia_anuncio_anterior; expediente = número de publicación',
});
