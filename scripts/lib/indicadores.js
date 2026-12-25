/**
 * scripts/lib/indicadores.js
 *
 * Indicadores de competencia de la contratación, por total, año y organismo
 * (_site/data/web/indicadores.json). Señalan lo que conviene mirar, no prueban
 * ninguna irregularidad.
 *
 * Las reglas son configuración que se recorre (REGLAS_INDICADORES). Cada una
 * dice qué contratos son su universo, de cuáles consta el dato y cómo se mide.
 * La cobertura (qué parte del universo tiene el dato) se publica siempre, y por
 * debajo de COBERTURA_MINIMA_PCT el indicador se marca como no publicable.
 *
 * Las copias de otra publicación (`duplicado_de`) no cuentan en ninguno.
 *
 * El plazo de presentación corto y los contratos menores aún no se miden: los
 * contratos no llevan los datos necesarios.
 */

import { anioDe, ETIQUETA_SIN_FECHA } from './almacen-contratos.js';
import { porcentaje, CAMPO_ADJUDICACION } from './completitud.js';
import { compactar, CAMPOS_LISTADO, DERIVADOS_LISTADO } from './datos-web.js';
import { ESTADO } from './estados.js';
import { sumarImportes } from './importes.js';
import { PROCEDIMIENTO } from './procedimientos.js';

/** Fichero de los indicadores dentro de los datos de la web, y versión de su formato */
export const ARCHIVO_INDICADORES = 'indicadores.json';
export const VERSION_INDICADORES = 1;

/** Cobertura por debajo de la cual un indicador no se publica (umbral provisional) */
export const COBERTURA_MINIMA_PCT = 50;

/** Claves de los indicadores */
export const INDICADOR = Object.freeze({
  NO_COMPETITIVOS: 'no_competitivos',
  OFERTA_UNICA: 'oferta_unica',
  CONCENTRACION: 'concentracion',
});

/** Qué se cuenta en el numerador y el denominador */
export const MEDIDA = Object.freeze({
  CONTRATOS: 'contratos',
  IMPORTE: 'importe',
});

/** Campos de cada contrato que leen las reglas, además de los derivados del listado */
const CAMPOS_INDICADORES = Object.freeze([...CAMPOS_LISTADO, 'num_ofertas']);

/** Procedimientos que adjudican sin anunciar la licitación */
const PROCEDIMIENTOS_NO_COMPETITIVOS = Object.freeze([PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD]);

/** Procedimientos de los que no se sabe si hubo publicidad */
const PROCEDIMIENTOS_SIN_DATO_PUBLICIDAD = Object.freeze([PROCEDIMIENTO.NEGOCIADO]);

/** Procedimientos en los que cualquier empresa puede presentar oferta o pedir participar */
const PROCEDIMIENTOS_CON_CONCURRENCIA = Object.freeze([
  PROCEDIMIENTO.ABIERTO,
  PROCEDIMIENTO.ABIERTO_SIMPLIFICADO,
  PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_ABREVIADO,
  PROCEDIMIENTO.RESTRINGIDO,
]);

/** Número de ofertas de una adjudicación sin competencia */
const OFERTAS_UNICA = 1;

const conAdjudicatario = c => Boolean(c[CAMPO_ADJUDICACION.ADJUDICATARIO]);

/**
 * Medida de los indicadores que cuentan contratos: cuántos de los que tienen el
 * dato cumplen la condición.
 * @param {(c: object) => boolean} predicado
 * @returns {(conDato: object[]) => { numerador: number, denominador: number }}
 */
const contarSi = predicado => conDato => ({
  numerador: conDato.filter(predicado).length,
  denominador: conDato.length,
});

/**
 * Importe que reúnen los adjudicatarios que más suman, sobre el adjudicado.
 * @param {object[]} conDato
 * @param {object} calculos - CalculosCAM
 * @returns {{ numerador: number, denominador: number, numero: number }}
 *   `numero`: cuántos adjudicatarios se cuentan
 */
function medirConcentracion(conDato, calculos) {
  const { numero, cuota } = calculos.concentracionAdjudicado(conDato);
  const { adjudicado } = calculos.resumenImportes(conDato);
  return {
    numerador: sumarImportes([cuota * adjudicado]),
    denominador: sumarImportes([adjudicado]),
    numero,
  };
}

/**
 * Reglas de los indicadores, en el orden en que se publican. `referencia`:
 * código de la bandera roja de Open Contracting, si la tiene. La oferta única
 * se mide por contrato, no por lote (el contrato guarda el máximo de sus
 * lotes), así que se queda corta en los contratos con varios lotes.
 */
export const REGLAS_INDICADORES = Object.freeze([
  {
    clave: INDICADOR.NO_COMPETITIVOS,
    referencia: null,
    medida: MEDIDA.CONTRATOS,
    enUniverso: c => c.estado !== ESTADO.ANULADO && !c.acuerdo_marco,
    tieneDato: c => c.procedimiento != null && !PROCEDIMIENTOS_SIN_DATO_PUBLICIDAD.includes(c.procedimiento),
    medir: contarSi(c => PROCEDIMIENTOS_NO_COMPETITIVOS.includes(c.procedimiento)),
  },
  {
    clave: INDICADOR.OFERTA_UNICA,
    referencia: 'R018',
    medida: MEDIDA.CONTRATOS,
    enUniverso: c => PROCEDIMIENTOS_CON_CONCURRENCIA.includes(c.procedimiento) && conAdjudicatario(c),
    tieneDato: c => c.num_ofertas != null,
    medir: contarSi(c => c.num_ofertas === OFERTAS_UNICA),
  },
  {
    clave: INDICADOR.CONCENTRACION,
    referencia: null,
    medida: MEDIDA.IMPORTE,
    enUniverso: c => !c.acuerdo_marco && conAdjudicatario(c),
    tieneDato: c => c.importe != null && !c.fuera_de_totales,
    medir: medirConcentracion,
  },
]);

/**
 * Resultado de una regla sobre unos contratos.
 * @param {object} regla
 * @param {object[]} contratos - Vista compacta, sin copias
 * @param {object} calculos - CalculosCAM
 * @returns {{ numerador: number, denominador: number, pct: number,
 *   cobertura: { conDato: number, universo: number, pct: number }, publicable: boolean, numero?: number }}
 */
function evaluar(regla, contratos, calculos) {
  const universo = contratos.filter(regla.enUniverso);
  const conDato = universo.filter(regla.tieneDato);
  const { numerador, denominador, ...extra } = regla.medir(conDato, calculos);
  const cobertura = {
    conDato: conDato.length,
    universo: universo.length,
    pct: porcentaje(conDato.length, universo.length),
  };
  return {
    numerador,
    denominador,
    pct: porcentaje(numerador, denominador),
    cobertura,
    publicable: cobertura.pct >= COBERTURA_MINIMA_PCT,
    ...extra,
  };
}

/** Resultado de todas las reglas sobre unos contratos, por clave. */
function evaluarTodas(contratos, calculos) {
  return Object.fromEntries(
    REGLAS_INDICADORES.map(regla => [regla.clave, evaluar(regla, contratos, calculos)]));
}

/**
 * Resultados por grupo de contratos.
 * @param {object[]} contratos
 * @param {(c: object) => string} grupoDe
 * @param {object} calculos - CalculosCAM
 * @returns {Object<string, ReturnType<typeof evaluarTodas>>}
 */
function evaluarPorGrupo(contratos, grupoDe, calculos) {
  const grupos = new Map();
  for (const contrato of contratos) {
    const grupo = grupoDe(contrato);
    if (!grupos.has(grupo)) grupos.set(grupo, []);
    grupos.get(grupo).push(contrato);
  }
  return Object.fromEntries(
    [...grupos].map(([grupo, delGrupo]) => [grupo, evaluarTodas(delGrupo, calculos)]));
}

/**
 * Indicadores del total, de cada año de publicación y de cada organismo (los
 * contratos sin organismo solo cuentan en el total y en su año).
 * Función pura: no escribe nada.
 * @param {object[]} contratos - Contratos completos, ya anotados con anotarDuplicados
 * @param {string|null} generadoEn - meta.generado_en
 * @param {object} calculos - CalculosCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, generado_en: string|null, cobertura_minima: number,
 *   indicadores: object[], total: object, porAnio: object, porOrganismo: object }}
 */
export function calcularIndicadores(contratos, generadoEn, calculos) {
  const vista = contratos
    .filter(c => !c.duplicado_de)
    .map(c => compactar(c, CAMPOS_INDICADORES, DERIVADOS_LISTADO));
  return {
    version: VERSION_INDICADORES,
    generado_en: generadoEn,
    cobertura_minima: COBERTURA_MINIMA_PCT,
    indicadores: REGLAS_INDICADORES.map(({ clave, referencia, medida }) => ({ clave, referencia, medida })),
    total: evaluarTodas(vista, calculos),
    porAnio: evaluarPorGrupo(vista, c => anioDe(c) ?? ETIQUETA_SIN_FECHA, calculos),
    porOrganismo: evaluarPorGrupo(vista.filter(c => c.organismo), c => c.organismo, calculos),
  };
}
