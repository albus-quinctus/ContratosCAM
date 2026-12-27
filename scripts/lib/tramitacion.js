/**
 * scripts/lib/tramitacion.js
 *
 * Tramitación de los expedientes de contratación. Fuente única de estos
 * valores para el pipeline (transform.js, validate.js).
 */

/** Tramitaciones, tal como se guardan en `tramitacion` */
export const TRAMITACION = Object.freeze({
  ORDINARIA: 'ordinaria',
  URGENTE: 'urgente',
  EMERGENCIA: 'emergencia',
});

/** Todas las tramitaciones válidas */
export const TRAMITACIONES_VALIDAS = Object.freeze(Object.values(TRAMITACION));

/**
 * Tramitaciones según PLACSP DiligenceTypeCode (cbc:UrgencyCode).
 * Fuente: https://contrataciondelestado.es/codice/cl/1.04/DiligenceTypeCode-1.04.gc
 * (copia en tests/fixtures/codice/, comprobada en scripts/_qa-tramitacion.js)
 */
export const TRAMITACIONES_PLACSP = Object.freeze({
  '1': TRAMITACION.ORDINARIA,
  '2': TRAMITACION.URGENTE,
  '3': TRAMITACION.EMERGENCIA,
});
