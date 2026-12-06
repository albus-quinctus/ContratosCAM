/**
 * scripts/lib/completitud.js
 *
 * Cálculo y presentación de la completitud de los datos: porcentaje de
 * contratos que tienen valor en cada campo y de adjudicados sin NIF.
 * Lo comparten validate.js (informe de validación) y completitud.js
 * (informe reproducible en Markdown).
 */

import { anioDe, ETIQUETA_SIN_FECHA } from './almacen-contratos.js';

/** Campos cuya completitud se vigila al validar (y se informa en completitud.js) */
export const CAMPOS_COMPLETITUD = Object.freeze([
  'expediente', 'objeto', 'tipo', 'subtipo', 'procedimiento', 'estado',
  'estado_xml', 'organismo',
  'importe', 'importe_iva', 'valor_estimado', 'cpv', 'cpv_descripcion',
  'duracion_meses', 'num_lotes', 'adjudicatario', 'nif_adjudicatario',
  'fecha_publicacion', 'fecha_adjudicacion', 'url_origen', 'fuente',
  'num_ofertas', 'ted_publication_number', 'criterios_adjudicacion',
]);

/** Campos que solo se incluyen en el informe de completitud, no en la validación */
export const CAMPOS_SOLO_INFORME = Object.freeze(['fecha_formalizacion']);

/** Campos que definen un contrato adjudicado y su identificación fiscal */
export const CAMPO_ADJUDICACION = Object.freeze({
  ADJUDICATARIO: 'adjudicatario',
  NIF: 'nif_adjudicatario',
});

/** Umbrales de completitud, de mayor a menor: el primero cuyo mínimo se alcanza */
export const UMBRALES_COMPLETITUD = Object.freeze([
  Object.freeze({ min: 90, icono: '✅' }),
  Object.freeze({ min: 50, icono: '⚠️' }),
  Object.freeze({ min: 0, icono: '❌' }),
]);

/**
 * Icono que corresponde a un porcentaje de completitud.
 * @param {number} pct
 * @returns {string}
 */
export function iconoCompletitud(pct) {
  return UMBRALES_COMPLETITUD.find(({ min }) => pct >= min).icono;
}

/**
 * Indica si un valor cuenta como informado (ni null/undefined ni cadena vacía).
 * @param {*} valor
 * @returns {boolean}
 */
function tieneValor(valor) {
  return valor != null && valor !== '';
}

/**
 * Porcentaje de una parte sobre un total, con un decimal.
 * @param {number} parte
 * @param {number} total
 * @returns {number} 0 si el total es 0
 */
export function porcentaje(parte, total) {
  return total === 0 ? 0 : parseFloat(((parte / total) * 100).toFixed(1));
}

/**
 * Número de contratos con valor y porcentaje, por campo.
 * @param {object[]} contratos
 * @param {readonly string[]} [campos]
 * @returns {Object<string, { count: number, pct: number }>} En el orden de los campos
 */
export function calcularCompletitud(contratos, campos = CAMPOS_COMPLETITUD) {
  const completitud = {};
  for (const campo of campos) {
    const count = contratos.filter(c => tieneValor(c[campo])).length;
    completitud[campo] = { count, pct: porcentaje(count, contratos.length) };
  }
  return completitud;
}

/**
 * Adjudicados (con adjudicatario) que no tienen NIF.
 * @param {object[]} contratos
 * @returns {{ adjudicados: number, sinNif: number, pct: number }}
 */
export function calcularAdjudicadosSinNif(contratos) {
  const adjudicados = contratos.filter(c => tieneValor(c[CAMPO_ADJUDICACION.ADJUDICATARIO]));
  const sinNif = adjudicados.filter(c => !tieneValor(c[CAMPO_ADJUDICACION.NIF])).length;
  return { adjudicados: adjudicados.length, sinNif, pct: porcentaje(sinNif, adjudicados.length) };
}

/**
 * Adjudicados sin NIF por año de publicación, del más reciente al más antiguo
 * y los contratos sin fecha al final.
 * @param {object[]} contratos
 * @returns {Array<{ anio: string, adjudicados: number, sinNif: number, pct: number }>}
 */
export function adjudicadosSinNifPorAnio(contratos) {
  const porAnio = new Map();
  for (const contrato of contratos) {
    const anio = anioDe(contrato) ?? ETIQUETA_SIN_FECHA;
    if (!porAnio.has(anio)) porAnio.set(anio, []);
    porAnio.get(anio).push(contrato);
  }
  return [...porAnio.entries()]
    .map(([anio, delAnio]) => ({ anio, ...calcularAdjudicadosSinNif(delAnio) }))
    .sort((a, b) => {
      if (a.anio === ETIQUETA_SIN_FECHA) return 1;
      if (b.anio === ETIQUETA_SIN_FECHA) return -1;
      return b.anio.localeCompare(a.anio);
    });
}

/**
 * Número con separador de miles español (también para 4 cifras).
 * @param {number} n
 * @returns {string} Ej.: 3410 → "3.410"
 */
export function formatearNumero(n) {
  return new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(n);
}

/**
 * Porcentaje con coma decimal.
 * @param {number} pct
 * @returns {string} Ej.: 5.9 → "5,9 %"
 */
export function formatearPct(pct) {
  return `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(pct)} %`;
}

/**
 * Tabla en formato Markdown.
 * @param {string[]} cabeceras
 * @param {Array<Array<string|number>>} filas
 * @returns {string}
 */
export function tablaMarkdown(cabeceras, filas) {
  const linea = celdas => `| ${celdas.join(' | ')} |`;
  return [linea(cabeceras), linea(cabeceras.map(() => '---')), ...filas.map(linea)].join('\n');
}
