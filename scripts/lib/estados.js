/**
 * scripts/lib/estados.js
 *
 * Estados de los contratos: valores, mapeo desde PLACSP, derivación del
 * estado y motivos de baja de las entradas del feed. Fuente única de estos
 * valores para el pipeline (transform.js, update-estados.js, validate.js).
 */

/** Estados derivados de un contrato, tal como se guardan en `estado` */
export const ESTADO = Object.freeze({
  EN_LICITACION: 'en_licitacion',
  EN_EVALUACION: 'en_evaluacion',
  // «Anuncio previo» de la fuente (código PRE): avisa de un contrato que se
  // prevé licitar. El valor es el que ya tienen los datos publicados
  ANUNCIO_PREVIO: 'pre_adjudicado',
  ADJUDICADO: 'adjudicado',
  FORMALIZADO: 'formalizado',
  RESUELTO: 'resuelto',
  ANULADO: 'anulado',
  POSIBLEMENTE_RESUELTO: 'posiblemente_resuelto',
});

/**
 * Estado del histórico previo a derivarEstado y valor legible de `estado_xml`
 * para el código PUB. Sigue siendo válido en los datos publicados.
 */
export const ESTADO_LEGACY = Object.freeze({
  PUBLICADO: 'publicado',
});

/** Todos los estados válidos: derivados y legacy */
export const ESTADOS_VALIDOS = Object.freeze([
  ...Object.values(ESTADO),
  ...Object.values(ESTADO_LEGACY),
]);

/**
 * Códigos de estado del XML de PLACSP (cbc-place-ext:ContractFolderStatusCode).
 * Fuente: https://contrataciondelestado.es/codice/cl/2.04/SyndicationContractFolderStatusCode-2.04.gc
 * (copia en tests/fixtures/codice/, comprobada en scripts/_qa-estados.js)
 */
export const CODIGO_ESTADO_XML = Object.freeze({
  PUB: 'PUB',
  EV: 'EV',
  ADJ: 'ADJ',
  RES: 'RES',
  ANUL: 'ANUL',
  PRE: 'PRE',
});

/**
 * Estados del contrato — mapeo del código XML a valor legible
 */
export const ESTADOS_XML = Object.freeze({
  [CODIGO_ESTADO_XML.PUB]: ESTADO_LEGACY.PUBLICADO,
  [CODIGO_ESTADO_XML.EV]: ESTADO.EN_EVALUACION,
  [CODIGO_ESTADO_XML.ADJ]: ESTADO.ADJUDICADO,
  [CODIGO_ESTADO_XML.RES]: ESTADO.RESUELTO,
  [CODIGO_ESTADO_XML.ANUL]: ESTADO.ANULADO,
  [CODIGO_ESTADO_XML.PRE]: ESTADO.ANUNCIO_PREVIO,
});

/** Motivos de baja de una entrada del feed (<at:comment type>, especificación de sindicación §3.1.2) */
export const MOTIVO_BAJA = Object.freeze({
  ANULADA: 'ANULADA',
  CERRADA: 'CERRADA',
});

export const MOTIVOS_BAJA = Object.freeze(Object.values(MOTIVO_BAJA));

/** Código de estado al que pasa el expediente con cada motivo; null: solo se anota */
export const ESTADO_DE_BAJA = Object.freeze({
  [MOTIVO_BAJA.ANULADA]: CODIGO_ESTADO_XML.ANUL,
  [MOTIVO_BAJA.CERRADA]: null,
});

/**
 * Tipos de documento de TED (TD_DOCUMENT_TYPE) y el código de estado al que
 * equivale cada uno: adjudicado los que publican una adjudicación, un resultado
 * o la modificación de un contrato, y publicado el resto.
 * Fuente: code_natnotice.xml de las tablas de codificación del esquema R2.0.9
 * (copia en tests/fixtures/ted/, comprobada en scripts/_qa-estados.js)
 */
export const ESTADOS_TED = Object.freeze({
  '0': CODIGO_ESTADO_XML.PUB,
  '1': CODIGO_ESTADO_XML.PUB,
  '2': CODIGO_ESTADO_XML.PUB,
  '3': CODIGO_ESTADO_XML.PUB,
  '4': CODIGO_ESTADO_XML.PUB,
  '5': CODIGO_ESTADO_XML.PUB,
  '6': CODIGO_ESTADO_XML.PUB,
  '7': CODIGO_ESTADO_XML.ADJ,
  '8': CODIGO_ESTADO_XML.PUB,
  '9': CODIGO_ESTADO_XML.PUB,
  'A': CODIGO_ESTADO_XML.PUB,
  'B': CODIGO_ESTADO_XML.PUB,
  'C': CODIGO_ESTADO_XML.PUB,
  'D': CODIGO_ESTADO_XML.PUB,
  'E': CODIGO_ESTADO_XML.PUB,
  'F': CODIGO_ESTADO_XML.PUB,
  'G': CODIGO_ESTADO_XML.PUB,
  'H': CODIGO_ESTADO_XML.PUB,
  'I': CODIGO_ESTADO_XML.PUB,
  'J': CODIGO_ESTADO_XML.ADJ,
  'K': CODIGO_ESTADO_XML.ADJ,
  'M': CODIGO_ESTADO_XML.PUB,
  'O': CODIGO_ESTADO_XML.PUB,
  'P': CODIGO_ESTADO_XML.PUB,
  'Q': CODIGO_ESTADO_XML.PUB,
  'R': CODIGO_ESTADO_XML.ADJ,
  'S': CODIGO_ESTADO_XML.PUB,
  'V': CODIGO_ESTADO_XML.PUB,
  'Y': CODIGO_ESTADO_XML.PUB,
});

/**
 * Valores de `estado_xml` que salen de un código conocido. Un código que no
 * está en ESTADOS_XML se guarda tal cual en `estado_xml`, y derivarEstado lo
 * trata como en licitación: validate.js avisa de los valores que no están aquí.
 */
export const ESTADOS_XML_CONOCIDOS = Object.freeze(Object.values(ESTADOS_XML));

/**
 * Mapeo de textos de estado encontrados en el HTML de PLACSP
 * a los valores normalizados del modelo de datos.
 */
export const ESTADOS_HTML = Object.freeze({
  // Textos en español que aparecen en la ficha PLACSP
  'publicada':                ESTADO.EN_LICITACION,
  'en plazo':                 ESTADO.EN_LICITACION,
  'admisión de solicitudes':  ESTADO.EN_LICITACION,
  'en evaluación':            ESTADO.EN_EVALUACION,
  'evaluación':               ESTADO.EN_EVALUACION,
  'anuncio previo':           ESTADO.ANUNCIO_PREVIO,
  'pre-adjudicada':           ESTADO.EN_EVALUACION,
  'pre adjudicada':           ESTADO.EN_EVALUACION,
  'adjudicada':               ESTADO.ADJUDICADO,
  'adjudicado':               ESTADO.ADJUDICADO,
  'formalizada':              ESTADO.FORMALIZADO,
  'formalizado':              ESTADO.FORMALIZADO,
  'resuelta':                 ESTADO.RESUELTO,
  'resuelto':                 ESTADO.RESUELTO,
  'anulada':                  ESTADO.ANULADO,
  'anulado':                  ESTADO.ANULADO,
  'desistida':                ESTADO.ANULADO,
  'desierta':                 ESTADO.ANULADO,
});

/** Estados no terminales: los contratos en ellos son candidatos a actualizarse */
export const ESTADOS_ACTIVOS = Object.freeze([
  ESTADO.EN_LICITACION,
  ESTADO.EN_EVALUACION,
  ESTADO.ANUNCIO_PREVIO,
  ESTADO_LEGACY.PUBLICADO,
]);

/**
 * Deriva el estado más probable de un contrato a partir de los datos disponibles.
 * El estado del feed Atom refleja el momento de la descarga, no el estado actual.
 * Esta función infiere un estado más fiable combinando el código XML con otros campos.
 *
 * @param {object} params
 * @param {string|null} params.estadoXml - Código de estado del XML (PUB, EV, ADJ, RES, ANUL, PRE)
 * @param {string|null} params.adjudicatario - Nombre del adjudicatario (si existe)
 * @param {string|null} params.fechaAdjudicacion - Fecha de adjudicación ISO
 * @param {string|null} params.fechaFormalizacion - Fecha de formalización ISO (si disponible)
 * @param {string|null} params.fechaPublicacion - Fecha de publicación ISO
 * @returns {string} Estado derivado normalizado
 */
export function derivarEstado({ estadoXml, adjudicatario, fechaAdjudicacion, fechaFormalizacion, fechaPublicacion }) {
  // Prioridad 1: Estados terminales del XML
  if (estadoXml === CODIGO_ESTADO_XML.ANUL) return ESTADO.ANULADO;
  if (estadoXml === CODIGO_ESTADO_XML.RES) return ESTADO.RESUELTO;

  // Prioridad 2: Si tiene fecha de formalización → formalizado
  if (fechaFormalizacion) return ESTADO.FORMALIZADO;

  // Prioridad 3: Si tiene adjudicatario y fecha de adjudicación → adjudicado
  if (adjudicatario && fechaAdjudicacion) return ESTADO.ADJUDICADO;

  // Prioridad 4: Estados intermedios del XML
  if (estadoXml === CODIGO_ESTADO_XML.ADJ) return ESTADO.ADJUDICADO;
  if (estadoXml === CODIGO_ESTADO_XML.PRE) return ESTADO.ANUNCIO_PREVIO;
  if (estadoXml === CODIGO_ESTADO_XML.EV) return ESTADO.EN_EVALUACION;

  // Prioridad 5: Si es PUB (publicado) pero tiene mucha antigüedad → posiblemente resuelto
  if (estadoXml === CODIGO_ESTADO_XML.PUB || !estadoXml) {
    if (fechaPublicacion) {
      const fechaPub = new Date(fechaPublicacion);
      const ahora = new Date();
      const mesesTranscurridos = (ahora - fechaPub) / (1000 * 60 * 60 * 24 * 30);
      if (mesesTranscurridos > 6) return ESTADO.POSIBLEMENTE_RESUELTO;
    }
    return ESTADO.EN_LICITACION;
  }

  return ESTADO.EN_LICITACION;
}
