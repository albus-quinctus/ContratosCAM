/**
 * scripts/lib/marcas-importe.js
 *
 * Marcas que ayudan a leer el importe de un contrato sin cambiarlo. La web
 * muestra siempre el importe que publica la fuente; estas marcas solo dicen
 * cómo sumarlo y cuándo avisar:
 *
 *   - Acuerdo marco: su importe es un techo de gasto, no gasto. Se suma
 *     aparte, porque el gasto real son los contratos basados en él.
 *   - Avisos de importe: reglas que señalan un importe que conviene revisar.
 *     Solo el error de escala evidente y los importes que no son gasto se
 *     quedan fuera de las sumas; los demás se suman tal cual y se avisa.
 *
 * Las reglas son configuración que se recorre (REGLAS_AVISO_IMPORTE). La web
 * explica cada una en datos.html («Cómo leer las cifras»).
 */

/** @import { Contrato, Lote } from './esquema-contrato.js' */
import { claveOrganismo } from './entity-resolver.js';
import { sumarImportes } from './importes.js';
import { PROCEDIMIENTO } from './procedimientos.js';
import { TIPO } from './tipos.js';

// ─────────────────────────────────────────────────────────────────────────────
// Acuerdos marco
// ─────────────────────────────────────────────────────────────────────────────

/** Mención de un acuerdo marco en el objeto (normalizado con claveOrganismo) */
const PATRON_ACUERDO_MARCO = /\bacuerdos? marco\b/;

/**
 * Objetos que mencionan un acuerdo marco pero son un contrato que deriva de
 * él: son gasto real, no un techo.
 */
const PATRONES_CONTRATO_DERIVADO = Object.freeze([
  /\bcontratos? (basad|derivad)[oa]s?\b/,               // «contrato basado 4 para el suministro…»
  /\b(basad|derivad)[oa]s?\b.{0,40}\bacuerdos? marco\b/, // «… basado en el acuerdo marco …»
  /\blote \S+ del acuerdo marco\b/,                      // «… correspondiente al lote 2 del acuerdo marco …»
]);

/**
 * El objeto se describe a sí mismo como el acuerdo marco. Manda sobre los
 * patrones de contrato derivado: un acuerdo marco suele hablar de sus
 * «contratos basados».
 */
const PATRON_SE_DESCRIBE_ACUERDO_MARCO =
  /\b(?:(?:el|este|el presente) acuerdo marco tiene por objeto|objeto del (?:presente )?acuerdo marco)\b/;

/**
 * Indica si un contrato es un acuerdo marco (su importe es un techo de
 * gasto). PLACSP no informa el tipo de sistema de contratación en los datos
 * que se guardan, así que se deduce del objeto: lo menciona, no tiene el
 * procedimiento de los basados y se describe como acuerdo marco o no es un
 * contrato basado en él.
 * @param {{ objeto?: string|null, procedimiento?: string|null }} contrato
 * @returns {boolean}
 */
export function esAcuerdoMarco(contrato) {
  if (!contrato.objeto || contrato.procedimiento === PROCEDIMIENTO.BASADO_ACUERDO_MARCO) return false;
  const objeto = claveOrganismo(contrato.objeto);
  return PATRON_ACUERDO_MARCO.test(objeto)
    && (PATRON_SE_DESCRIBE_ACUERDO_MARCO.test(objeto)
      || !PATRONES_CONTRATO_DERIVADO.some(patron => patron.test(objeto)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Avisos de importe
// ─────────────────────────────────────────────────────────────────────────────

/** Avisos sobre el importe, tal como se publican en `avisos_importe` */
export const AVISO_IMPORTE = Object.freeze({
  ERROR_ESCALA: 'error_escala',
  SUPERA_VALOR_ESTIMADO: 'supera_valor_estimado',
  SIMBOLICO: 'simbolico',
  LOTES_SUPERAN: 'lotes_superan',
  NO_ES_GASTO: 'no_es_gasto',
});

/** Umbrales de los avisos */
export const UMBRAL_IMPORTE = Object.freeze({
  // Un valor estimado menor es de relleno y no sirve para comparar
  VALOR_ESTIMADO_MINIMO: 1,
  // Error de escala: el importe es 10^k veces el valor estimado, con k al menos este
  ESCALA_EXPONENTE_MINIMO: 2,
  // Diferencia relativa con la potencia de 10 que se admite como coincidencia exacta
  ESCALA_TOLERANCIA: 0.001,
  // Supera el valor estimado: más de este número de veces…
  VECES_VALOR_ESTIMADO: 2,
  // …y con al menos este exceso, en euros
  EXCESO_MINIMO: 100000,
  // Por debajo, el importe es simbólico o un precio unitario
  IMPORTE_SIMBOLICO: 10,
  // Margen de redondeo al comparar la suma de los lotes con el importe
  TOLERANCIA_LOTES: 0.01,
});

/**
 * Importe y valor estimado comparables (los dos conocidos y el valor
 * estimado no es de relleno).
 * @param {Contrato} contrato
 * @returns {boolean}
 */
function comparableConValorEstimado(contrato) {
  return contrato.importe != null && contrato.valor_estimado >= UMBRAL_IMPORTE.VALOR_ESTIMADO_MINIMO;
}

/**
 * El importe es exactamente 100, 1.000… veces el valor estimado: la coma está
 * corrida en la fuente.
 * @param {Contrato} contrato
 * @returns {boolean}
 */
function esErrorDeEscala(contrato) {
  if (!comparableConValorEstimado(contrato)) return false;
  const veces = contrato.importe / contrato.valor_estimado;
  const exponente = Math.round(Math.log10(veces));
  return exponente >= UMBRAL_IMPORTE.ESCALA_EXPONENTE_MINIMO
    && Math.abs(veces / 10 ** exponente - 1) <= UMBRAL_IMPORTE.ESCALA_TOLERANCIA;
}

/**
 * El importe supera con mucho el valor estimado (sin ser un error de escala).
 * @param {Contrato} contrato
 * @returns {boolean}
 */
function superaValorEstimado(contrato) {
  return comparableConValorEstimado(contrato)
    && !esErrorDeEscala(contrato)
    && contrato.importe > UMBRAL_IMPORTE.VECES_VALOR_ESTIMADO * contrato.valor_estimado
    && contrato.importe - contrato.valor_estimado >= UMBRAL_IMPORTE.EXCESO_MINIMO;
}

/**
 * Indica si los lotes suman más que un importe, con el margen de redondeo.
 * @param {number|null} importe
 * @param {Lote[]} lotes
 * @returns {boolean} false si no consta el importe o ningún importe de lote
 */
export function sumaSuperaImporte(importe, lotes) {
  if (importe == null) return false;
  const sumaLotes = sumarImportes(lotes.map(lote => lote.importe));
  return sumaLotes != null && sumaLotes > importe * (1 + UMBRAL_IMPORTE.TOLERANCIA_LOTES);
}

/**
 * Los lotes, tal como los publica la fuente, suman más que el importe.
 * @param {Contrato} contrato
 * @returns {boolean}
 */
function lotesSuperanImporte(contrato) {
  return Boolean(contrato.lotes) && sumaSuperaImporte(contrato.importe, contrato.lotes);
}

/** Tipos de contrato en los que el importe puede no ser un gasto de la Administración */
const TIPOS_SIN_GASTO = Object.freeze([TIPO.PATRIMONIAL, TIPO.PRIVADO]);

/** Objetos que empiezan como una compra o un servicio: su importe sí es gasto */
const PATRON_OBJETO_DE_GASTO = /^(servicios?|adquisicion|suministros?)\b/;

/** Objetos cuyo importe es un ingreso o una financiación (normalizados con claveOrganismo) */
const PATRONES_INGRESO_O_FINANCIACION = Object.freeze([
  // Enajenaciones y ventas: la Administración cobra
  /\benajenacion(es)?\b/,
  /\bventa (mediante subasta publica )?de (la |las |los )?(parcelas?|inmuebles?|vehiculos?|fincas?|bienes|solar(es)?|madera|viviendas?|local(es)?)\b/,
  /\badjudicar la venta\b/,
  /\bderechos? de superficie\b/,
  // Financiación: préstamos y operaciones de crédito
  /\bprestamos?\b/,
  /\boperacion(es)? de (credito|endeudamiento|tesoreria|prestamo)\b/,
  /\bpolizas? de credito\b/,
  // Uso del dominio público: paga quien lo usa
  /\bdemanial(es)?\b/,
  /\buso privativo\b/,
  /\baprovechamientos?\b/,
  /\bdominio publico\b/,
]);

/**
 * El importe de un contrato patrimonial o privado es un ingreso, una
 * financiación o lo que se paga por usar un bien público, no un gasto.
 * @param {Contrato} contrato
 * @returns {boolean}
 */
function noEsGasto(contrato) {
  if (contrato.importe == null || !contrato.objeto || !TIPOS_SIN_GASTO.includes(contrato.tipo)) return false;
  const objeto = claveOrganismo(contrato.objeto);
  return !PATRON_OBJETO_DE_GASTO.test(objeto)
    && PATRONES_INGRESO_O_FINANCIACION.some(patron => patron.test(objeto));
}

/**
 * Reglas de los avisos, en el orden en que se publican. `fueraDeTotales`:
 * el importe no entra en las sumas de la web (se sigue mostrando).
 * @type {ReadonlyArray<{ aviso: string, fueraDeTotales: boolean,
 *   aplica: (contrato: Contrato) => boolean }>}
 */
export const REGLAS_AVISO_IMPORTE = Object.freeze([
  { aviso: AVISO_IMPORTE.ERROR_ESCALA, fueraDeTotales: true, aplica: esErrorDeEscala },
  { aviso: AVISO_IMPORTE.SUPERA_VALOR_ESTIMADO, fueraDeTotales: false, aplica: superaValorEstimado },
  {
    aviso: AVISO_IMPORTE.SIMBOLICO,
    fueraDeTotales: false,
    aplica: contrato => contrato.importe != null && contrato.importe < UMBRAL_IMPORTE.IMPORTE_SIMBOLICO,
  },
  { aviso: AVISO_IMPORTE.LOTES_SUPERAN, fueraDeTotales: false, aplica: lotesSuperanImporte },
  { aviso: AVISO_IMPORTE.NO_ES_GASTO, fueraDeTotales: true, aplica: noEsGasto },
]);

/**
 * Avisos que tiene el importe de un contrato.
 * @param {Contrato} contrato - Contrato completo
 * @returns {string[]} Claves de AVISO_IMPORTE (vacío si ninguno)
 */
export function avisosImporte(contrato) {
  return REGLAS_AVISO_IMPORTE.filter(regla => regla.aplica(contrato)).map(regla => regla.aviso);
}

/**
 * Indica si el importe de un contrato se queda fuera de las sumas de la web.
 * @param {Contrato} contrato - Contrato completo
 * @returns {boolean}
 */
export function fueraDeTotales(contrato) {
  return REGLAS_AVISO_IMPORTE.some(regla => regla.fueraDeTotales && regla.aplica(contrato));
}
