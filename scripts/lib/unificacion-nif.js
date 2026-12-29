/**
 * scripts/lib/unificacion-nif.js
 *
 * Módulo puro con las reglas para juntar a una empresa que la fuente publica
 * con su NIF mal escrito. Son conservadoras: mejor separada que mal unida.
 * Nunca se unen dos NIF válidos por el nombre solo, porque pueden ser
 * filiales distintas.
 *
 * - Dos CIF válidos son el mismo si solo cambia la letra de la forma jurídica
 *   (mismas cifras) y comparten un nombre normalizado.
 * - Un NIF no válido, con varios candidatos por su nombre, solo se asigna si
 *   es una errata revisada (NIF_MAL_ESCRITOS): un parecido no basta.
 * - Un NIF enmascarado de una sociedad solo es el de un CIF cuyas cifras
 *   coinciden con las visibles.
 *
 * Sin efectos secundarios.
 */

import { nifFiable, tipoDeNif, TIPO_NIF } from './nif.js';
import { esNifEnmascarado, CARACTER_OCULTO } from './enmascarar-nif.js';
import { NIF_MAL_ESCRITOS } from './empresas-conocidas.js';

/**
 * Formas de escribir en un nombre que el adjudicatario es una sociedad (u otra
 * entidad con personalidad jurídica) y no una persona física. Las siglas solo
 * cuentan al final del nombre y sin tildes, para no confundirlas con apellidos.
 * @type {ReadonlyArray<RegExp>}
 */
const PATRONES_FORMA_SOCIETARIA = Object.freeze([
  /(?<=[\s,.-])(?:s\.? ?a\.?(?: ?[uls])?|s\.? ?l\.?(?: ?(?:ne|[upl]))?|s\.? ?r\.? ?l|s\.? ?coop(?:\.? ?mad)?)\.?$/i,
  /(?<![\p{L}])sociedad (?:an[oó]nima|limitada|cooperativa)(?![\p{L}])/iu,
  /^(?:fundaci[oó]n|asociaci[oó]n)\s/i,
]);

/** Aclaración entre paréntesis y puntuación con las que puede acabar un nombre */
const PATRON_COLA_DEL_NOMBRE = /(?:\s*\([^()]*\))?[\s,;.]*$/;

/**
 * Letra de CIF que corresponde a la forma jurídica de un nombre normalizado
 * (claveEmpresa): decide cuál de los NIF unidos es el principal.
 */
const LETRAS_POR_FORMA = Object.freeze([
  { forma: / sau?$/, letra: 'A' },
  { forma: / (?:sl|slu|slp|sll|slne|srl)$/, letra: 'B' },
]);

/** Cifras de un CIF que identifican al titular, sin la letra ni el control */
const POSICION_CIFRAS_CIF = Object.freeze({ desde: 1, hasta: 8 });

/**
 * Indica si el nombre lleva una forma societaria.
 * @param {string|null} nombre - Tal como lo publica la fuente
 * @returns {boolean}
 */
export function esSociedadPorNombre(nombre) {
  if (!nombre) return false;
  const sinCola = nombre.trim().replace(PATRON_COLA_DEL_NOMBRE, '');
  return PATRONES_FORMA_SOCIETARIA.some(patron => patron.test(sinCola));
}

/**
 * @param {string} nif
 * @returns {boolean} Si es un CIF con el control correcto
 */
function esCifFiable(nif) {
  return nifFiable(nif) && tipoDeNif(nif).tipo === TIPO_NIF.PERSONA_JURIDICA;
}

/**
 * Indica si las cifras visibles de un NIF enmascarado son las de un CIF. Vale
 * tanto si la fuente escribió el CIF sin la letra como con una al final.
 * @param {string} enmascarado
 * @param {string} cif
 * @returns {boolean}
 */
export function cifrasCoinciden(enmascarado, cif) {
  if (!esNifEnmascarado(enmascarado) || !esCifFiable(cif)) return false;
  const cifras = cif.slice(POSICION_CIFRAS_CIF.desde);
  return [...enmascarado].every((caracter, i) => caracter === CARACTER_OCULTO || caracter === cifras[i]);
}

/**
 * De varios candidatos, el que consta como la forma correcta de un NIF mal
 * escrito (NIF_MAL_ESCRITOS).
 * @param {string} nif
 * @param {string[]} candidatos - NIF válidos que usan su mismo nombre
 * @returns {string[]} Vacío si no consta o no está entre ellos
 */
export function candidatosDeErrata(nif, candidatos) {
  return candidatos.filter(candidato => candidato === NIF_MAL_ESCRITOS[nif]);
}

/**
 * Orden de preferencia para ser el NIF principal: la letra de su forma
 * jurídica, después el que más contratos tiene y, a igualdad, el menor.
 * @param {{ nif: string, claves: Set<string>, contratos: number }} a
 * @param {{ nif: string, claves: Set<string>, contratos: number }} b
 * @returns {number}
 */
function compararPrincipal(a, b) {
  const concuerda = ({ nif, claves }) => Number(LETRAS_POR_FORMA
    .some(({ forma, letra }) => nif.startsWith(letra) && [...claves].some(clave => forma.test(clave))));
  return concuerda(b) - concuerda(a) || b.contratos - a.contratos || a.nif.localeCompare(b.nif);
}

/**
 * CIF válidos que solo se diferencian en la letra y comparten un nombre.
 * @param {ReadonlyArray<{ nif: string, claves: Set<string>, contratos: number }>} empresas
 *   Cada NIF con sus nombres normalizados y sus contratos
 * @returns {Record<string, string>} NIF secundario → NIF principal
 */
export function equivalenciasNif(empresas) {
  const porCifras = new Map();
  for (const empresa of empresas.filter(e => esCifFiable(e.nif))) {
    const cifras = empresa.nif.slice(POSICION_CIFRAS_CIF.desde, POSICION_CIFRAS_CIF.hasta);
    porCifras.set(cifras, [...(porCifras.get(cifras) ?? []), empresa]);
  }

  const equivalencias = {};
  for (const grupo of porCifras.values()) {
    const principales = [];
    for (const empresa of [...grupo].sort(compararPrincipal)) {
      const principal = principales.find(p => [...empresa.claves].some(clave => p.claves.has(clave)));
      if (principal) equivalencias[empresa.nif] = principal.nif;
      else principales.push(empresa);
    }
  }
  return equivalencias;
}
