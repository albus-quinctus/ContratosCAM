/**
 * scripts/lib/origen-campos.js
 *
 * De dónde viene cada campo de un contrato almacenado: la versión de origen
 * anotada en `origen_campos`, los códigos de la fuente que acompañan a los
 * valores traducidos y el origen de la fecha de publicación. No importa otros
 * módulos, para que puedan usarlo tanto la integración como las correcciones.
 */

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Fecha y hora (ISO) en que la integración incorporó el contrato al almacén. Los
 * contratos que ya estaban cuando se empezó a anotar no la tienen.
 */
export const CAMPO_FECHA_ALTA = 'fecha_alta';

/** Baja de la entrada del contrato en el feed, { motivo, fecha }; la anota la integración */
export const CAMPO_BAJA_EN_ORIGEN = 'baja_en_origen';

/** Campo donde se anota la versión de origen de los campos rellenados */
export const CAMPO_ORIGEN = 'origen_campos';

/**
 * Campo con el código tal como viene en la fuente, por cada campo traducido.
 * El código va siempre con su valor: sale de la misma versión de origen. Se
 * interpreta según la fuente de la que viene el campo
 * (origen_campos.<campo>.fuente || fuente), porque cada una tiene sus listas:
 *
 *   campo          PLACSP                                     TED
 *   tipo           SyndicationContractCode-2.07               NC_CONTRACT_NATURE
 *   procedimiento  SyndicationTenderingProcessCode-2.13       PR_PROC
 *   tramitacion    DiligenceTypeCode-1.04                     (no la publica)
 *   resultado      TenderResultCode-2.09                      (no lo publica)
 *   estado_xml     SyndicationContractFolderStatusCode-2.04   TD_DOCUMENT_TYPE
 */
export const CAMPO_CODIGO = Object.freeze({
  tipo: 'tipo_codigo',
  procedimiento: 'procedimiento_codigo',
  tramitacion: 'tramitacion_codigo',
  resultado: 'resultado_codigo',
  estado_xml: 'estado_codigo',
});

/** Campo traducido al que acompaña cada campo de código */
export const CAMPO_DE_CODIGO = Object.freeze(Object.fromEntries(
  Object.entries(CAMPO_CODIGO).map(([campo, campoCodigo]) => [campoCodigo, campo]),
));

/**
 * De dónde sale `fecha_publicacion`, tal como se guarda en
 * `origen_fecha_publicacion`: de un anuncio o, si la fuente no trae ninguno,
 * de respaldo (la de la última modificación). En TED, `anuncio` es la fecha
 * del propio aviso (REF_OJS/DATE_PUB).
 */
export const ORIGEN_FECHA_PUBLICACION = Object.freeze({
  ANUNCIO: 'anuncio',
  RESPALDO: 'respaldo',
});

/**
 * Fuente de la que viene un campo de un contrato: la anotada en origen_campos
 * o, si no hay, la del propio contrato.
 * @param {Contrato} contrato
 * @param {string} campo
 * @returns {string}
 */
export function fuenteDelCampo(contrato, campo) {
  return contrato[CAMPO_ORIGEN]?.[campo]?.fuente || contrato.fuente;
}

/**
 * Copia de un contrato con el valor de un campo traducido y su código, que
 * queda justo detrás, como lo deja transform.js.
 * @param {Contrato} contrato - No se modifica
 * @param {string} campo - Un campo de CAMPO_CODIGO
 * @param {string|null} valor
 * @param {string|null} codigo
 * @returns {Contrato}
 */
export function conCodigo(contrato, campo, valor, codigo) {
  const campoCodigo = CAMPO_CODIGO[campo];
  const copia = Object.fromEntries(Object.entries(contrato)
    .filter(([nombre]) => nombre !== campoCodigo)
    .flatMap(([nombre, anterior]) => (nombre === campo
      ? [[campo, valor], [campoCodigo, codigo]]
      : [[nombre, anterior]])));

  // El código viene de la misma versión de origen que su campo
  const origenCampo = contrato[CAMPO_ORIGEN]?.[campo];
  if (origenCampo) {
    const origen = { ...contrato[CAMPO_ORIGEN], [campoCodigo]: origenCampo };
    // Con las claves ordenadas, como las deja lib/integrar-lote.js
    copia[CAMPO_ORIGEN] = Object.fromEntries(Object.keys(origen).sort().map(nombre => [nombre, origen[nombre]]));
  }
  return copia;
}

/**
 * Texto de una fila del resumen de una corrección de un campo traducido.
 * @param {{ antes: string, codigo: string, despues: string|null }} cambio
 * @param {string} textoSinValor - Texto para cuando el campo queda vacío
 * @returns {string}
 */
export function describirCambioConCodigo({ antes, codigo, despues }, textoSinValor) {
  const accion = antes === despues ? 'solo se añade el código' : `→ ${despues ?? textoSinValor}`;
  return `${antes} (código ${codigo}) ${accion}`;
}
