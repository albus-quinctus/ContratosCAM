/**
 * scripts/correcciones/011-cpv-cero-inicial.js
 *
 * Devuelve el cero inicial a los CPV guardados con 7 cifras: el parser XML
 * convertía el código en número. Solo lo pierden las divisiones 03 y 09. Su
 * descripción, que PLACSP no publica y transform.js deduce de la división, se
 * dedujo de dos cifras equivocadas: pasa a ser la de la división real.
 */

import { CAMPO_ORIGEN } from '../lib/origen-campos.js';

/**
 * Código CPV al que le falta el cero inicial: 7 cifras de una división cuyo
 * código empieza por cero (3 o 9, las de DESCRIPCION_DIVISION)
 */
const CPV_SIN_CERO = /^[39]\d{6}$/;

/** Cifras de un código CPV */
const CIFRAS_CPV = 8;

/**
 * Descripción de las divisiones que empiezan por cero, las de CPV_DIVISIONES de
 * transform.js. Es un dato congelado.
 */
const DESCRIPCION_DIVISION = Object.freeze({
  '03': 'Productos agrícolas y ganaderos',
  '09': 'Productos petrolíferos y combustibles',
});

/**
 * @param {string} cpv - Código de 7 cifras
 * @returns {{ cpv: string, division: string }}
 */
function completar(cpv) {
  const completo = cpv.padStart(CIFRAS_CPV, '0');
  return { cpv: completo, division: completo.substring(0, 2) };
}

/**
 * Versiones de origen anotadas sin la de la descripción, que deja de venir de
 * otra versión.
 * @param {object} contrato
 * @returns {object} El contrato
 */
function sinOrigenDeDescripcion(contrato) {
  if (!contrato[CAMPO_ORIGEN]?.cpv_descripcion) return contrato;
  const { [CAMPO_ORIGEN]: origen, ...resto } = contrato;
  const restante = Object.entries(origen).filter(([campo]) => campo !== 'cpv_descripcion');
  return restante.length > 0 ? { ...contrato, [CAMPO_ORIGEN]: Object.fromEntries(restante) } : resto;
}

/**
 * @param {object} contrato
 * @returns {object|null} El contrato con el CPV de 8 cifras, o null si no hay nada que corregir
 */
function corregir(contrato) {
  if (!CPV_SIN_CERO.test(contrato.cpv ?? '')) return null;
  const { cpv, division } = completar(contrato.cpv);
  return sinOrigenDeDescripcion({ ...contrato, cpv, cpv_descripcion: DESCRIPCION_DIVISION[division] });
}

export default Object.freeze({
  motivo: 'CPV de 7 cifras: se perdió el cero inicial al leer el XML; se completa y la descripción pasa a ser la de su división',
  corregir,
  cambio: original => ({ division: completar(original.cpv).division }),
  describir: ({ division }) => `división ${division}: CPV de 8 cifras y descripción «${DESCRIPCION_DIVISION[division]}»`,
});
