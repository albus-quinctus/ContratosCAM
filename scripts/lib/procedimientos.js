/**
 * scripts/lib/procedimientos.js
 *
 * Procedimientos de adjudicación de los contratos. Fuente única de estos
 * valores para el pipeline (transform.js, validate.js) y para las marcas de
 * importe de la web (lib/marcas-importe.js).
 */

/** Procedimientos, tal como se guardan en `procedimiento` */
export const PROCEDIMIENTO = Object.freeze({
  ABIERTO: 'abierto',
  RESTRINGIDO: 'restringido',
  NEGOCIADO: 'negociado',
  DIALOGO_COMPETITIVO: 'dialogo_competitivo',
  ASOCIACION_INNOVACION: 'asociacion_innovacion',
  ABIERTO_SIMPLIFICADO: 'abierto_simplificado',
  BASADO_ACUERDO_MARCO: 'basado_acuerdo_marco',
  MENOR: 'menor',
  NEGOCIADO_SIN_PUBLICIDAD: 'negociado_sin_publicidad',
  ABIERTO_SIMPLIFICADO_SUMARIO: 'abierto_simplificado_sumario',
});

/** Todos los procedimientos válidos */
export const PROCEDIMIENTOS_VALIDOS = Object.freeze(Object.values(PROCEDIMIENTO));

/**
 * Procedimientos de adjudicación según PLACSP SyndicationTenderingProcessCode
 * Fuente: https://contrataciondelestado.es/codice/cl/2.07/SyndicationTenderingProcessCode-2.07.gc
 */
export const PROCEDIMIENTOS_PLACSP = Object.freeze({
  '1': PROCEDIMIENTO.ABIERTO,
  '2': PROCEDIMIENTO.RESTRINGIDO,
  '3': PROCEDIMIENTO.NEGOCIADO,
  '4': PROCEDIMIENTO.DIALOGO_COMPETITIVO,
  '5': PROCEDIMIENTO.ASOCIACION_INNOVACION,
  '6': PROCEDIMIENTO.ABIERTO_SIMPLIFICADO,
  '7': PROCEDIMIENTO.BASADO_ACUERDO_MARCO,
  '8': PROCEDIMIENTO.MENOR,
  '9': PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD,
  '100': PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_SUMARIO,
});
