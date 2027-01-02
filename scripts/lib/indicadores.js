/**
 * scripts/lib/indicadores.js
 *
 * Indicadores de competencia de la contratación, por total, año y organismo
 * (_site/data/web/indicadores.json). Señalan lo que conviene mirar, no prueban
 * ninguna irregularidad.
 *
 * Las reglas son configuración que se recorre (REGLAS_INDICADORES). Cada una
 * dice qué contratos son su universo, de cuáles consta el dato y cómo se mide.
 * La cobertura (qué parte del universo tiene el dato) se publica siempre. Por
 * debajo de COBERTURA_MINIMA_PCT, o con un universo de menos de
 * MINIMO_CONTRATOS_EVALUABLES contratos, el indicador se marca como no
 * publicable.
 *
 * Las copias de otra publicación (`duplicado_de`) no cuentan en ninguno.
 *
 * El plazo de presentación corto y los contratos menores aún no se miden: los
 * contratos no llevan los datos necesarios.
 */

/**
 * @import { Contrato } from './esquema-contrato.js'
 * @import { AnotacionDuplicado } from './duplicados.js'
 * @import { ContratoWeb } from './datos-web.js'
 * @import { ApiCalculosCAM } from './calculos-web.js'
 */

import { anioDe, ETIQUETA_SIN_FECHA } from './almacen-contratos.js';
import { CalculosCAM, Comun } from './calculos-web.js';
import { porcentaje, CAMPO_ADJUDICACION } from './completitud.js';
import { compactar, CAMPOS_LISTADO, DERIVADOS_LISTADO } from './datos-web.js';
import { sumarImportes } from './importes.js';

/** Fichero de los indicadores dentro de los datos de la web, y versión de su formato */
export const ARCHIVO_INDICADORES = 'indicadores.json';
export const VERSION_INDICADORES = 1;

/**
 * Claves de los indicadores, umbrales para publicarlos y criterios de los que
 * cuentan contratos: los comparte la web (ver src/web/js/calculos.js).
 */
export const { INDICADOR, COBERTURA_MINIMA_PCT, MINIMO_CONTRATOS_EVALUABLES } = CalculosCAM;
const { CRITERIOS_CONTRATO } = CalculosCAM;

/** Qué se cuenta en el numerador y el denominador */
export const MEDIDA = Object.freeze({
  CONTRATOS: 'contratos',
  IMPORTE: 'importe',
});

/** Campos de cada contrato que leen las reglas, además de los derivados del listado */
const CAMPOS_INDICADORES = Object.freeze([...CAMPOS_LISTADO, 'num_ofertas']);

/** @typedef {{ numerador: number, denominador: number, numero?: number }} Medicion */

/**
 * Regla de un indicador.
 * @typedef {object} Regla
 * @property {string} clave
 * @property {string|null} referencia
 * @property {(typeof MEDIDA)[keyof typeof MEDIDA]} medida
 * @property {(c: ContratoWeb) => boolean} enUniverso
 * @property {(c: ContratoWeb) => boolean} tieneDato
 * @property {(conDato: ContratoWeb[], calculos: ApiCalculosCAM, contratos: ContratoWeb[]) => Medicion} medir
 */

/**
 * Resultado de una regla.
 * @typedef {Medicion & { pct: number, cobertura: { conDato: number, universo: number, pct: number },
 *   publicable: boolean }} ResultadoIndicador
 */

/** @param {ContratoWeb} c */
const conAdjudicatario = c => Boolean(c[CAMPO_ADJUDICACION.ADJUDICATARIO]);

/**
 * Medida de los indicadores que cuentan contratos: cuántos de los que tienen el
 * dato cumplen la condición.
 * @param {(c: ContratoWeb) => boolean} predicado
 * @returns {(conDato: ContratoWeb[]) => Medicion}
 */
const contarSi = predicado => conDato => ({
  numerador: conDato.filter(predicado).length,
  denominador: conDato.length,
});

/**
 * Importe que reúnen los adjudicatarios que más suman, sobre el adjudicado. Se
 * calcula con todos los contratos, no solo los evaluables: el denominador es el
 * importe adjudicado de las cifras de la portada y de las fichas. Los
 * adjudicatarios se agrupan como en el ranking, igual que la lista de la ficha.
 * @param {ContratoWeb[]} _conDato
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @param {ContratoWeb[]} contratos - Todos los del grupo
 * @returns {{ numerador: number, denominador: number, numero: number }}
 *   `numero`: cuántos adjudicatarios se cuentan
 */
function medirConcentracion(_conDato, calculos, contratos) {
  const { numero, suma, adjudicado } = calculos.mayoresAdjudicatarios(contratos, Comun.claveNombre);
  return {
    numerador: sumarImportes([suma]),
    denominador: sumarImportes([adjudicado]),
    numero,
  };
}

/**
 * Regla de un indicador que cuenta contratos, con sus criterios.
 * @param {string} clave
 * @param {string|null} referencia
 */
const reglaDeContratos = (clave, referencia) => {
  const { enUniverso, tieneDato, cumple } = CRITERIOS_CONTRATO[clave];
  return { clave, referencia, medida: MEDIDA.CONTRATOS, enUniverso, tieneDato, medir: contarSi(cumple) };
};

/**
 * Reglas de los indicadores, en el orden en que se publican. `referencia`:
 * código de la bandera roja de Open Contracting, si la tiene. La oferta única
 * se mide por contrato, no por lote (el contrato guarda el máximo de sus
 * lotes), así que se queda corta en los contratos con varios lotes.
 * @type {ReadonlyArray<Regla>}
 */
export const REGLAS_INDICADORES = Object.freeze([
  reglaDeContratos(INDICADOR.NO_COMPETITIVOS, null),
  reglaDeContratos(INDICADOR.OFERTA_UNICA, 'R018'),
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
 * @param {Regla} regla
 * @param {ContratoWeb[]} contratos - Vista compacta, sin copias
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {ResultadoIndicador}
 */
function evaluar(regla, contratos, calculos) {
  const universo = contratos.filter(regla.enUniverso);
  const conDato = universo.filter(regla.tieneDato);
  const { numerador, denominador, ...extra } = regla.medir(conDato, calculos, contratos);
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
    publicable: cobertura.pct >= COBERTURA_MINIMA_PCT && universo.length >= MINIMO_CONTRATOS_EVALUABLES,
    ...extra,
  };
}

/**
 * Resultado de todas las reglas sobre unos contratos, por clave.
 * @param {ContratoWeb[]} contratos
 * @param {ApiCalculosCAM} calculos
 */
function evaluarTodas(contratos, calculos) {
  return Object.fromEntries(
    REGLAS_INDICADORES.map(regla => [regla.clave, evaluar(regla, contratos, calculos)]));
}

/**
 * Resultados por grupo de contratos.
 * @param {ContratoWeb[]} contratos
 * @param {(c: ContratoWeb) => string} grupoDe
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {Record<string, ReturnType<typeof evaluarTodas>>}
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
 * @param {Array<Contrato & AnotacionDuplicado>} contratos
 * @returns {ContratoWeb[]} Los contratos que cuentan para los indicadores, sin copias
 */
function vistaIndicadores(contratos) {
  return contratos
    .filter(c => !c.duplicado_de)
    .map(c => compactar(c, CAMPOS_INDICADORES, DERIVADOS_LISTADO));
}

/**
 * @param {ContratoWeb[]} vista
 * @param {(c: ContratoWeb) => string|null} claveDe
 * @param {ApiCalculosCAM} calculos
 * @returns {ReturnType<typeof evaluarPorGrupo>} Indicadores de cada grupo, sin los contratos sin clave
 */
function porGrupoConClave(vista, claveDe, calculos) {
  return evaluarPorGrupo(vista.filter(c => claveDe(c)), claveDe, calculos);
}

/**
 * Indicadores de los contratos agrupados de otra forma que por organismo, con
 * los mismos mínimos y coberturas.
 * @param {Array<Contrato & AnotacionDuplicado>} contratos - Contratos del listado
 * @param {(contrato: ContratoWeb) => string|null} claveDe - null: no cuenta
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {ReturnType<typeof porGrupoConClave>} Indicadores de cada clave
 */
export function indicadoresPorGrupo(contratos, claveDe, calculos) {
  return porGrupoConClave(vistaIndicadores(contratos), claveDe, calculos);
}

/**
 * Indicadores del total, de cada año de publicación y de cada organismo (los
 * contratos sin organismo solo cuentan en el total y en su año).
 * Función pura: no escribe nada.
 * @param {Array<Contrato & AnotacionDuplicado>} contratos - Contratos completos, ya anotados con anotarDuplicados
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApiCalculosCAM} calculos - CalculosCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, generado_en: string|null, cobertura_minima: number,
 *   minimo_contratos: number, indicadores: Array<Pick<Regla, 'clave'|'referencia'|'medida'>>,
 *   total: ReturnType<typeof evaluarTodas>, porAnio: ReturnType<typeof evaluarPorGrupo>,
 *   porOrganismo: ReturnType<typeof evaluarPorGrupo> }}
 */
export function calcularIndicadores(contratos, generadoEn, calculos) {
  const vista = vistaIndicadores(contratos);
  return {
    version: VERSION_INDICADORES,
    generado_en: generadoEn,
    cobertura_minima: COBERTURA_MINIMA_PCT,
    minimo_contratos: MINIMO_CONTRATOS_EVALUABLES,
    indicadores: REGLAS_INDICADORES.map(({ clave, referencia, medida }) => ({ clave, referencia, medida })),
    total: evaluarTodas(vista, calculos),
    porAnio: evaluarPorGrupo(vista, c => anioDe(c) ?? ETIQUETA_SIN_FECHA, calculos),
    porOrganismo: porGrupoConClave(vista, c => c.organismo, calculos),
  };
}
