/**
 * scripts/lib/duracion.js
 *
 * Duración de un contrato (cbc:DurationMeasure de PLACSP): se guarda tal como
 * se publica, con su valor y su unidad, y los meses se calculan aparte.
 */

import { traducirCodigo } from './traducir-codigo.js';

/**
 * Unidades de la lista oficial CODICE PeriodUnitCode-1.04
 * (https://contrataciondelestado.es/codice/cl/1.04/PeriodUnitCode-1.04.gc).
 */
export const UNIDAD_DURACION = Object.freeze({ DIA: 'DAY', MES: 'MON', ANIO: 'ANN' });

/** Unidad de una duración que no indica ninguna */
export const UNIDAD_DURACION_POR_DEFECTO = UNIDAD_DURACION.MES;

export const DIAS_POR_MES = 30;
export const MESES_POR_ANIO = 12;

/** Meses que dura una unidad de cada código */
export const MESES_POR_UNIDAD = Object.freeze({
  [UNIDAD_DURACION.DIA]: 1 / DIAS_POR_MES,
  [UNIDAD_DURACION.MES]: 1,
  [UNIDAD_DURACION.ANIO]: MESES_POR_ANIO,
});

/**
 * Campos de duración de un contrato a partir de lo que publica la fuente.
 * Los meses quedan a null si la unidad no se conoce o si, redondeados, son 0.
 * @param {string|null} valor - Texto de cbc:DurationMeasure
 * @param {string|null|undefined} unidad - Su unitCode
 * @returns {{ duracion_valor: number|null, duracion_unidad: string|null, duracion_meses: number|null }}
 *   Todo null si el valor no es un número mayor o igual que 0
 */
export function duracionDe(valor, unidad) {
  const numero = valor == null ? NaN : Number(valor);
  if (!Number.isFinite(numero) || numero < 0) {
    return { duracion_valor: null, duracion_unidad: null, duracion_meses: null };
  }
  const codigo = unidad || UNIDAD_DURACION_POR_DEFECTO;
  const factor = traducirCodigo(MESES_POR_UNIDAD, codigo);
  const meses = factor === null ? 0 : Math.round(numero * factor);
  return { duracion_valor: numero, duracion_unidad: codigo, duracion_meses: meses || null };
}

/**
 * Avisa de las unidades de duración que la tabla no conoce.
 * @param {{ duracion_unidad: string|null }[]} contratos
 */
export function avisarUnidadesDesconocidas(contratos) {
  const desconocidas = {};
  for (const { duracion_unidad: unidad } of contratos) traducirCodigo(MESES_POR_UNIDAD, unidad, desconocidas);
  for (const [codigo, total] of Object.entries(desconocidas)) {
    console.warn(`   ⚠️  Código de unidad de duración desconocido "${codigo}" en ${total} contratos: quedan sin duracion_meses (revisa MESES_POR_UNIDAD en lib/duracion.js)`);
  }
}
