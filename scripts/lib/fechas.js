/**
 * scripts/lib/fechas.js
 *
 * Reglas compartidas sobre las fechas de los contratos: formato de día y
 * detección de fechas imposibles (erratas de origen como 0003-03-30 o
 * 2023-02-30). Una fecha imposible no es un dato: el pipeline la descarta al
 * normalizar (transform.js), no cuenta al elegir la más antigua (parse.js,
 * lib/integrar-lote.js), se anula al integrar (lib/integrar-lote.js) y la
 * validación (validate.js) la rechaza.
 */

/** @import { Contrato, Lote } from './esquema-contrato.js' */

/** Fecha sin hora (AAAA-MM-DD), con año, mes y día como grupos */
export const FECHA_SOLO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Longitud de la parte de día de una fecha ISO (AAAA-MM-DD) */
export const LONGITUD_DIA = 10;

/**
 * Primer año con fechas legítimas. PLACSP existe desde 2008 y la fecha
 * legítima más antigua de los datos es de 2013; las erratas de origen son
 * años de dos cifras (00AA).
 */
export const ANIO_MINIMO_FECHA = 2000;

/** Años por delante del actual que se admiten (adjudicaciones y formalizaciones previstas) */
export const MARGEN_ANIOS_FUTURO = 1;

/** Último año con fechas legítimas: se calcula al ejecutar, así solo crece con el tiempo */
export const ANIO_MAXIMO_FECHA = new Date().getUTCFullYear() + MARGEN_ANIOS_FUTURO;

/** Campos de fecha de un contrato y de cada uno de sus lotes (si los tiene) */
export const CAMPOS_FECHA = Object.freeze([
  'fecha_publicacion', 'fecha_adjudicacion', 'fecha_formalizacion', 'fecha_fin_plazo',
]);

/**
 * Indica si una fecha es imposible: su año queda fuera del rango legítimo o
 * su día no existe en el calendario. Solo juzga el día (los primeros
 * LONGITUD_DIA caracteres) de las fechas ISO; otros formatos o valores no
 * texto no se juzgan.
 * @param {*} fecha
 * @returns {boolean}
 */
export function esFechaImposible(fecha) {
  if (typeof fecha !== 'string') return false;
  const partes = FECHA_SOLO_DIA.exec(fecha.substring(0, LONGITUD_DIA));
  if (!partes) return false;
  const [anio, mes, dia] = partes.slice(1).map(Number);
  if (anio < ANIO_MINIMO_FECHA || anio > ANIO_MAXIMO_FECHA) return true;
  // Después del rango: Date.UTC trata los años 0-99 como 1900-1999
  const calendario = new Date(Date.UTC(anio, mes - 1, dia));
  return calendario.getUTCMonth() !== mes - 1 || calendario.getUTCDate() !== dia;
}

/**
 * Elementos con campos de fecha de un contrato: él mismo y cada lote.
 * @param {Contrato} contrato
 * @returns {Array<{ prefijo: string, elemento: Contrato|Lote }>}
 */
function elementosConFechas(contrato) {
  const lotes = Array.isArray(contrato.lotes) ? contrato.lotes : [];
  return [
    { prefijo: '', elemento: contrato },
    ...lotes.map((lote, i) => ({ prefijo: `lotes[${i}].`, elemento: lote })),
  ];
}

/**
 * Fechas imposibles de un contrato y de sus lotes.
 * @param {Contrato} contrato
 * @returns {Array<{ ruta: string, valor: string }>} Ruta del campo (p. ej.
 *   'fecha_adjudicacion' o 'lotes[0].fecha_adjudicacion') y su valor
 */
export function fechasImposibles(contrato) {
  return elementosConFechas(contrato).flatMap(({ prefijo, elemento }) =>
    CAMPOS_FECHA
      .filter(campo => esFechaImposible(elemento[campo]))
      .map(campo => ({ ruta: `${prefijo}${campo}`, valor: elemento[campo] })));
}

/**
 * Anula (null) las fechas imposibles de un contrato y de sus lotes.
 * @param {Contrato} contrato
 * @returns {Contrato} El mismo contrato si no tiene ninguna; si no, una copia
 *   con las mismas claves y esas fechas a null
 */
export function anularFechasImposibles(contrato) {
  if (fechasImposibles(contrato).length === 0) return contrato;
  const anular = elemento => Object.fromEntries(Object.entries(elemento).map(([campo, valor]) =>
    [campo, CAMPOS_FECHA.includes(campo) && esFechaImposible(valor) ? null : valor]));
  const anulado = anular(contrato);
  if (Array.isArray(contrato.lotes)) anulado.lotes = contrato.lotes.map(anular);
  return anulado;
}
