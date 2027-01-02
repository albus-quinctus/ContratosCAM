/**
 * scripts/lib/resultados.js
 *
 * Resultado de la licitación de cada lote y de cada contrato. Fuente única de
 * estos valores para el pipeline (parse.js, transform.js, validate.js) y los
 * datos de la web.
 */

import { primeraConAdjudicatario } from './lotes.js';

/** Resultados, tal como se guardan en `resultado` */
export const RESULTADO = Object.freeze({
  ADJUDICADO_PROVISIONAL: 'adjudicado_provisional',
  ADJUDICADO_DEFINITIVO: 'adjudicado_definitivo',
  DESIERTO: 'desierto',
  DESISTIMIENTO: 'desistimiento',
  RENUNCIA: 'renuncia',
  DESIERTO_PROVISIONAL: 'desierto_provisional',
  DESIERTO_DEFINITIVO: 'desierto_definitivo',
  ADJUDICADO: 'adjudicado',
  FORMALIZADO: 'formalizado',
  MEJOR_VALORADO: 'mejor_valorado',
  ENCARGO_FORMALIZADO: 'encargo_formalizado',
});

/** Todos los resultados válidos */
export const RESULTADOS_VALIDOS = Object.freeze(Object.values(RESULTADO));

/**
 * Resultados según PLACSP TenderResultCode (cbc:ResultCode).
 * Fuente: https://contrataciondelestado.es/codice/cl/2.09/TenderResultCode-2.09.gc
 * (copia en tests/fixtures/codice/, comprobada en scripts/_qa-resultados.js)
 */
export const RESULTADOS_PLACSP = Object.freeze({
  '1': RESULTADO.ADJUDICADO_PROVISIONAL,
  '2': RESULTADO.ADJUDICADO_DEFINITIVO,
  '3': RESULTADO.DESIERTO,
  '4': RESULTADO.DESISTIMIENTO,
  '5': RESULTADO.RENUNCIA,
  '6': RESULTADO.DESIERTO_PROVISIONAL,
  '7': RESULTADO.DESIERTO_DEFINITIVO,
  '8': RESULTADO.ADJUDICADO,
  '9': RESULTADO.FORMALIZADO,
  '10': RESULTADO.MEJOR_VALORADO,
  '11': RESULTADO.ENCARGO_FORMALIZADO,
});

/**
 * Resultados con los que no hay adjudicación. El desierto provisional no está:
 * aún puede cambiar.
 * @type {ReadonlyArray<string>}
 */
export const RESULTADOS_SIN_ADJUDICACION = Object.freeze([
  RESULTADO.DESIERTO,
  RESULTADO.DESISTIMIENTO,
  RESULTADO.RENUNCIA,
  RESULTADO.DESIERTO_DEFINITIVO,
]);

/**
 * Código de resultado de un contrato a partir de los de sus lotes: el del
 * primer lote con empresa; si ninguno la tiene, el primero que no sea «sin
 * adjudicación» y, si todos lo son, el primero.
 * @param {{ adjudicatario?: string|null, resultado_code?: string|null }[]} adjudicaciones
 * @returns {string|null}
 */
export function codigoResultadoDelContrato(adjudicaciones) {
  const conEmpresa = primeraConAdjudicatario(adjudicaciones);
  if (conEmpresa) return conEmpresa.resultado_code ?? null;
  const codigos = adjudicaciones.map(a => a.resultado_code).filter(Boolean);
  return codigos.find(codigo => !RESULTADOS_SIN_ADJUDICACION.includes(RESULTADOS_PLACSP[codigo]))
    ?? codigos[0]
    ?? null;
}

/**
 * @param {{ adjudicatario?: string|null, resultado?: string|null }} contrato
 * @returns {boolean} Si no tiene adjudicatario y su resultado es sin adjudicación
 */
export function esSinAdjudicacion(contrato) {
  return !contrato.adjudicatario && RESULTADOS_SIN_ADJUDICACION.includes(contrato.resultado);
}
