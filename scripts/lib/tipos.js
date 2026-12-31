/**
 * scripts/lib/tipos.js
 *
 * Tipos de contrato. Fuente única de estos valores para el pipeline
 * (transform.js, validate.js) y para las etiquetas de la web (locales).
 */

/** Tipos de contrato, tal como se guardan en `tipo` */
export const TIPO = Object.freeze({
  OBRAS: 'obras',
  SERVICIOS: 'servicios',
  SUMINISTROS: 'suministros',
  ADMINISTRATIVO_ESPECIAL: 'administrativo_especial',
  PRIVADO: 'privado',
  GESTION_SERVICIOS_PUBLICOS: 'gestion_servicios_publicos',
  CONCESION_SERVICIOS: 'concesion_servicios',
  CONCESION_OBRAS: 'concesion_obras',
  COLABORACION_PUBLICO_PRIVADA: 'colaboracion_publico_privada',
  PATRIMONIAL: 'patrimonial',
});

/** Todos los tipos válidos */
export const TIPOS_VALIDOS = Object.freeze(Object.values(TIPO));

/**
 * Tipos de contrato según PLACSP SyndicationContractCode, la lista de los feeds de sindicación.
 * Fuente: https://contrataciondelestado.es/codice/cl/2.07/SyndicationContractCode-2.07.gc
 * (copia en tests/fixtures/codice/, comprobada en scripts/_qa-tipos.js)
 *
 * Los códigos que la lista reconoce pero que no dicen el tipo se traducen a null.
 */
export const TIPOS_PLACSP = Object.freeze({
  '1': TIPO.SUMINISTROS,
  '2': TIPO.SERVICIOS,
  '3': TIPO.OBRAS,
  '7': TIPO.ADMINISTRATIVO_ESPECIAL,
  '8': TIPO.PRIVADO,
  '21': TIPO.GESTION_SERVICIOS_PUBLICOS,
  '22': TIPO.CONCESION_SERVICIOS,
  '31': TIPO.CONCESION_OBRAS, // Concesión de obras públicas (TRLCSP)
  '32': TIPO.CONCESION_OBRAS, // Concesión de obras (LCSP)
  '40': TIPO.COLABORACION_PUBLICO_PRIVADA,
  '50': TIPO.PATRIMONIAL,
  '999': null, // Otros: no dice el tipo. El código queda en `tipo_codigo`
});

/**
 * Tipos de contrato según la lista NC_CONTRACT_NATURE de TED (esquema
 * TED_EXPORT R2.0.9). Es otra codificación que la de PLACSP: no se recurre a
 * TIPOS_PLACSP.
 * Fuente: Codif_Data_R209.zip, code_market.xml, en
 * https://docs.ted.europa.eu/ODS/latest/reuse/ftp.html
 * (copia en tests/fixtures/ted/, comprobada en scripts/_qa-tipos.js)
 *
 * Los códigos que la lista reconoce pero que no dicen el tipo se traducen a null.
 */
export const TIPOS_TED = Object.freeze({
  '1': TIPO.OBRAS,
  '2': TIPO.SUMINISTROS,
  // Contratos combinados: la LCSP (art. 18) clasifica los mixtos por su prestación
  // principal, que TED no da. El código queda en `tipo_codigo`
  '3': null,
  '4': TIPO.SERVICIOS,
  '9': null, // No procede
  'Z': null, // Sin especificar
});
