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
  NEGOCIADO: 'negociado', // Solo TED: sus códigos antiguos no distinguen la publicidad
  NEGOCIADO_SIN_PUBLICIDAD: 'negociado_sin_publicidad',
  NEGOCIADO_CON_PUBLICIDAD: 'negociado_con_publicidad',
  DIALOGO_COMPETITIVO: 'dialogo_competitivo',
  MENOR: 'menor',
  BASADO_ACUERDO_MARCO: 'basado_acuerdo_marco',
  CONCURSO_PROYECTOS: 'concurso_proyectos',
  ABIERTO_SIMPLIFICADO: 'abierto_simplificado',
  ASOCIACION_INNOVACION: 'asociacion_innovacion',
  DERIVADO_ASOCIACION_INNOVACION: 'derivado_asociacion_innovacion',
  SISTEMA_DINAMICO: 'sistema_dinamico',
  LICITACION_CON_NEGOCIACION: 'licitacion_con_negociacion',
  ABIERTO_SIMPLIFICADO_ABREVIADO: 'abierto_simplificado_abreviado',
  NORMAS_INTERNAS: 'normas_internas',
  OTROS: 'otros',
});

/** Todos los procedimientos válidos */
export const PROCEDIMIENTOS_VALIDOS = Object.freeze(Object.values(PROCEDIMIENTO));

/**
 * Procedimientos de adjudicación según PLACSP SyndicationTenderingProcessCode.
 * Fuente: https://contrataciondelestado.es/codice/cl/2.13/SyndicationTenderingProcessCode-2.13.gc
 * (copia en tests/fixtures/codice/, comprobada en scripts/_qa-procedimientos.js)
 */
export const PROCEDIMIENTOS_PLACSP = Object.freeze({
  '1': PROCEDIMIENTO.ABIERTO,
  '2': PROCEDIMIENTO.RESTRINGIDO,
  '3': PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD,
  '4': PROCEDIMIENTO.NEGOCIADO_CON_PUBLICIDAD,
  '5': PROCEDIMIENTO.DIALOGO_COMPETITIVO,
  '6': PROCEDIMIENTO.MENOR,
  '7': PROCEDIMIENTO.BASADO_ACUERDO_MARCO,
  '8': PROCEDIMIENTO.CONCURSO_PROYECTOS,
  '9': PROCEDIMIENTO.ABIERTO_SIMPLIFICADO,
  '10': PROCEDIMIENTO.ASOCIACION_INNOVACION,
  '11': PROCEDIMIENTO.DERIVADO_ASOCIACION_INNOVACION,
  '12': PROCEDIMIENTO.SISTEMA_DINAMICO,
  '13': PROCEDIMIENTO.LICITACION_CON_NEGOCIACION,
  '14': PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_ABREVIADO,
  '100': PROCEDIMIENTO.NORMAS_INTERNAS,
  '999': PROCEDIMIENTO.OTROS,
});

/**
 * Procedimientos de adjudicación según la lista PR_PROC de TED (esquema
 * TED_EXPORT R2.0.8 y R2.0.9, el que lee parse-ted.js). Es otra codificación
 * que la de PLACSP: no se recurre a PROCEDIMIENTOS_PLACSP.
 * Fuente: Codif_Data_R209.zip, code_proc.xml, en
 * https://docs.ted.europa.eu/ODS/latest/reuse/ftp.html
 * (copia en tests/fixtures/ted/, comprobada en scripts/_qa-procedimientos.js)
 *
 * Los códigos que la lista reconoce pero que no dicen el procedimiento
 * («No procede», «Sin especificar») se traducen a null.
 */
export const PROCEDIMIENTOS_TED = Object.freeze({
  '1': PROCEDIMIENTO.ABIERTO,
  '2': PROCEDIMIENTO.RESTRINGIDO,
  '3': PROCEDIMIENTO.RESTRINGIDO, // Restringido acelerado
  '4': PROCEDIMIENTO.NEGOCIADO, // La lista no distingue si hubo publicidad
  '6': PROCEDIMIENTO.NEGOCIADO_CON_PUBLICIDAD, // Negociado acelerado: solo se acelera con anuncio de licitación
  '8': PROCEDIMIENTO.OTROS,
  '9': null, // No procede
  'A': PROCEDIMIENTO.OTROS, // Adjudicación directa: no tiene equivalente en la ley española
  'B': PROCEDIMIENTO.LICITACION_CON_NEGOCIACION,
  'C': PROCEDIMIENTO.DIALOGO_COMPETITIVO,
  'E': PROCEDIMIENTO.OTROS, // Procedimiento de adjudicación de concesión
  'F': PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, // Concesión sin anuncio previo
  'G': PROCEDIMIENTO.ASOCIACION_INNOVACION,
  'T': PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, // Negociado sin convocatoria de licitación
  'V': PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, // Adjudicación sin publicación previa
  'Z': null, // Sin especificar
});
