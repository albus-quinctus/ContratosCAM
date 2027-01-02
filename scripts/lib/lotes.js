/**
 * scripts/lib/lotes.js
 *
 * Adjudicaciones repetidas en los contratos. PLACSP publica a veces varias
 * veces el mismo resultado, y sumarlo cada vez infla el importe del contrato.
 * Lo comparten el ETL (parse.js) y las correcciones de lo ya almacenado.
 */

import { claveDeSocio, claveEmpresa, esNifDeUte, extraerMiembrosUTE, nombraUte } from './entity-resolver.js';
import { sumarImportes } from './importes.js';
import { UMBRAL_IMPORTE } from './marcas-importe.js';

/**
 * Lo que se compara de una adjudicación (un resultado o un lote), además de su
 * importe.
 * @typedef {{
 *   adjudicatario?: string|null,
 *   nif_adjudicatario?: string|null,
 *   lote?: string|number|null,
 *   fecha_adjudicacion?: string|null,
 * }} DatosAdjudicacion
 */

/**
 * Adjudicación con su importe en el campo `C`.
 * @template {string} C
 * @typedef {DatosAdjudicacion & Partial<Record<C, number|null>>} AdjudicacionConImporte
 */

/**
 * Primer elemento de una lista de adjudicaciones o lotes que tiene empresa.
 * @template {{ adjudicatario?: string|null }} T
 * @param {T[]} lista
 * @returns {T|null} null si ninguno la tiene
 */
export function primeraConAdjudicatario(lista) {
  return lista.find(elemento => elemento.adjudicatario) ?? null;
}

/**
 * Indica si todas las adjudicaciones son de la misma empresa, con el mismo
 * importe y la misma fecha, y ninguna dice de qué lote es.
 * @template {string} C
 * @param {AdjudicacionConImporte<C>[]} adjudicaciones
 * @param {C} campoImporte
 * @returns {boolean} false con menos de dos o si a alguna le falta empresa o importe
 */
export function esUnaSolaSinLote(adjudicaciones, campoImporte) {
  if (adjudicaciones.length < 2) return false;
  if (adjudicaciones.some(a => a.lote != null || !a.adjudicatario || a[campoImporte] == null)) return false;
  return new Set(adjudicaciones.map(a => JSON.stringify(
    [claveEmpresa(a.adjudicatario), a[campoImporte], a.fecha_adjudicacion]))).size === 1;
}

/**
 * Sin número de lote, unas adjudicaciones iguales pueden ser lotes o pedidos
 * distintos: solo son la misma, sin duda, cuando no caben juntas en el valor
 * estimado del contrato y una sola sí. Con lotes declarados no se sabe.
 * @template {string} C
 * @param {AdjudicacionConImporte<C>[]} adjudicaciones
 * @param {C} campoImporte
 * @param {{ valorEstimado?: number|null, numLotes?: number|null }} contrato
 * @returns {boolean}
 */
export function esRepeticionImposible(adjudicaciones, campoImporte, { valorEstimado, numLotes }) {
  if (numLotes || !valorEstimado || !esUnaSolaSinLote(adjudicaciones, campoImporte)) return false;
  const maximo = valorEstimado * (1 + UMBRAL_IMPORTE.TOLERANCIA_LOTES);
  return adjudicaciones[0][campoImporte] <= maximo
    && sumarImportes(adjudicaciones.map(a => a[campoImporte])) > maximo;
}

/**
 * @param {string} nombre
 * @returns {Set<string>} Las empresas que junta el nombre, comparables entre sí
 */
function clavesDeSocios(nombre) {
  return new Set(extraerMiembrosUTE(nombre).map(claveDeSocio));
}

/**
 * Indica si dos nombres son la misma adjudicación conjunta escrita de dos
 * formas («X y Y» y «UTE X Y, abreviadamente…»): alguno dice que es una UTE y
 * los dos juntan exactamente las mismas empresas.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function esLaMismaUte(a, b) {
  if (!nombraUte(a) && !nombraUte(b)) return false;
  const socios = clavesDeSocios(a);
  const otros = clavesDeSocios(b);
  return socios.size > 1 && socios.size === otros.size && [...socios].every(socio => otros.has(socio));
}

/**
 * Indica si dos adjudicaciones son la misma UTE publicada dos veces: mismo
 * lote (o ninguno), mismo importe y esLaMismaUte. Sin número de lote y con
 * lotes declarados en el contrato pueden ser lotes distintos de las mismas
 * empresas, y no se emparejan; tampoco dos nombres iguales, que no son dos
 * formas de escribirla (ver esRepeticionImposible).
 * @template {string} C
 * @param {AdjudicacionConImporte<C>} a
 * @param {AdjudicacionConImporte<C>} b
 * @param {C} campoImporte
 * @param {number|null} [numLotes]
 * @returns {boolean}
 */
function esUteRepetida(a, b, campoImporte, numLotes) {
  if (!a.adjudicatario || !b.adjudicatario || a[campoImporte] == null) return false;
  if (a[campoImporte] !== b[campoImporte] || (a.lote ?? null) !== (b.lote ?? null)) return false;
  if (a.lote == null && (numLotes || claveEmpresa(a.adjudicatario) === claveEmpresa(b.adjudicatario))) return false;
  return esLaMismaUte(a.adjudicatario, b.adjudicatario);
}

/**
 * De dos formas de escribir una UTE, la formal: la que dice «UTE»; si lo dicen
 * las dos o ninguna, la que trae el NIF de la UTE y, si no, la más larga.
 * @param {DatosAdjudicacion} a
 * @param {DatosAdjudicacion} b
 * @returns {number} Negativo si `a` es la formal
 */
function compararFormalidad(a, b) {
  return Number(nombraUte(b.adjudicatario)) - Number(nombraUte(a.adjudicatario))
    || Number(esNifDeUte(b.nif_adjudicatario)) - Number(esNifDeUte(a.nif_adjudicatario))
    || b.adjudicatario.length - a.adjudicatario.length;
}

/**
 * @template {DatosAdjudicacion} A
 * @param {A[]} adjudicaciones
 * @returns {A[]} Una por cada nombre distinto
 */
function unaPorNombre(adjudicaciones) {
  return [...new Map(adjudicaciones.map(a => [claveEmpresa(a.adjudicatario), a])).values()];
}

/**
 * Deja una sola adjudicación, la formal, de cada UTE publicada dos veces.
 * De la más a la menos formal, cada una absorbe a las que la repiten: todas si
 * hay número de lote y, si no, una por cada forma de escribirla (dos iguales
 * pueden ser dos lotes). Las ya tratadas no vuelven a absorberse.
 * @template {string} C
 * @template {AdjudicacionConImporte<C>} A
 * @param {A[]} adjudicaciones
 * @param {C} campoImporte
 * @param {number|null} [numLotes]
 * @returns {A[]} En el mismo orden
 */
export function sinUtesRepetidas(adjudicaciones, campoImporte, numLotes) {
  const porFormalidad = adjudicaciones.filter(a => a.adjudicatario).sort(compararFormalidad);
  const absorbidas = new Set();
  porFormalidad.forEach((formal, posicion) => {
    if (absorbidas.has(formal)) return;
    const repetidas = porFormalidad.slice(posicion + 1).filter(otra => !absorbidas.has(otra)
      && esUteRepetida(formal, otra, campoImporte, numLotes));
    for (const repetida of formal.lote == null ? unaPorNombre(repetidas) : repetidas) absorbidas.add(repetida);
  });
  return adjudicaciones.filter(adjudicacion => !absorbidas.has(adjudicacion));
}

/**
 * Quita las adjudicaciones repetidas: las que repiten número de lote, empresa
 * e importe de una anterior y, en un contrato sin lotes, las que no caben en
 * su valor estimado (ver esRepeticionImposible). Las demás a las que les falta
 * alguno de esos tres datos no se comparan: no se sabe si son la misma. El NIF
 * no cuenta, porque la fuente repite adjudicaciones cambiando solo el NIF.
 * @template {string} C
 * @template {AdjudicacionConImporte<C>} A
 * @param {A[]} adjudicaciones - Con `lote`, `adjudicatario` y el importe
 * @param {C} campoImporte - Campo con el importe de cada adjudicación
 * @param {{ valorEstimado?: number|null, numLotes?: number|null }} [contrato]
 *   Sin estos datos solo se comparan las que traen número de lote
 * @returns {A[]} Las adjudicaciones sin repetir, en el mismo orden
 */
export function sinAdjudicacionesRepetidas(adjudicaciones, campoImporte, contrato = {}) {
  if (esRepeticionImposible(adjudicaciones, campoImporte, contrato)) return adjudicaciones.slice(0, 1);
  const vistas = new Set();
  return adjudicaciones.filter(adjudicacion => {
    const { lote, adjudicatario, [campoImporte]: importe } = adjudicacion;
    if (lote == null || !adjudicatario || importe == null) return true;
    const huella = JSON.stringify([lote, claveEmpresa(adjudicatario), importe]);
    if (vistas.has(huella)) return false;
    vistas.add(huella);
    return true;
  });
}
