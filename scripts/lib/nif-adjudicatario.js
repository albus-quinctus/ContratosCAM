/**
 * scripts/lib/nif-adjudicatario.js
 *
 * Módulo puro para obtener el NIF de un adjudicatario de lo que publica la
 * fuente: sus identificadores (cac:PartyIdentification) y, si no hay ninguno,
 * su nombre. Mejor vacío que erróneo: lo que no es un NIF se descarta.
 *
 * Sin efectos secundarios.
 */

import { nifFiable, sinCeroSobrante } from './nif.js';
import { esNifEnmascaradoPorFuente } from './enmascarar-nif.js';

/** Esquema de los identificadores que son un NIF */
export const ESQUEMA_NIF = 'NIF';

/** Esquema de los identificadores que no declaran ser un NIF */
export const ESQUEMA_OTROS = 'OTROS';

/** Longitudes entre las que un valor puede ser un NIF */
const LONGITUD_NIF = Object.freeze({ minima: 8, maxima: 10 });

/**
 * Normaliza un NIF: mayúsculas y sin símbolos. Los que la fuente publica ya
 * enmascarados (***6945**) quedan en null a propósito: al quitar los
 * asteriscos no llegan a 8 caracteres, y con solo 4 cifras el resolver
 * agruparía a adjudicatarios distintos. Lo mismo con los que tapa en parte con
 * X. El cero que a veces sobra delante de un DNI se quita.
 * @param {string|null} nif
 * @returns {string|null}
 */
export function normalizarNif(nif) {
  if (!nif) return null;
  const limpio = nif.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (limpio.length < LONGITUD_NIF.minima || limpio.length > LONGITUD_NIF.maxima) return null;
  if (esNifEnmascaradoPorFuente(limpio)) return null;
  return sinCeroSobrante(limpio);
}

/**
 * Reglas para elegir el identificador que es el NIF, por orden de preferencia:
 * el declarado como NIF se acepta tal cual; el de cualquier otro esquema
 * (OTROS…) solo si es un NIF español fiable.
 * @type {ReadonlyArray<{ aplica: (esquema: string) => boolean, acepta: (valor: string) => boolean }>}
 */
const REGLAS_IDENTIFICADOR = Object.freeze([
  {
    aplica: esquema => esquema === ESQUEMA_NIF,
    acepta: () => true,
  },
  {
    aplica: esquema => esquema !== ESQUEMA_NIF,
    acepta: valor => nifFiable(normalizarNif(valor)),
  },
]);

/**
 * Elige entre los identificadores de un adjudicatario el que es su NIF.
 * @param {{ esquema: string, valor: string|null }[]} identificadores
 * @returns {string|null} El valor tal como se publica, o null
 */
export function nifDeIdentificadores(identificadores) {
  for (const { aplica, acepta } of REGLAS_IDENTIFICADOR) {
    const elegido = identificadores.find(({ esquema, valor }) => valor && aplica(esquema) && acepta(valor));
    if (elegido) return elegido.valor;
  }
  return null;
}

/**
 * NIF de un adjudicatario cuyo nombre publicado es solo su NIF.
 * @param {string|null} nombre
 * @returns {string|null} null si el nombre entero no es un NIF fiable
 */
export function nifDelNombre(nombre) {
  const nif = normalizarNif(nombre);
  return nifFiable(nif) ? nif : null;
}

/**
 * NIF de una adjudicación: el publicado y, si no lo hay, el que venga como
 * nombre del adjudicatario.
 * @param {string|null} nif
 * @param {string|null} nombre
 * @returns {string|null}
 */
export function nifDeAdjudicacion(nif, nombre) {
  return normalizarNif(nif) ?? nifDelNombre(nombre);
}
