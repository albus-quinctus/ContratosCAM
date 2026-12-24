/**
 * scripts/lib/texto.js
 *
 * Limpieza de los textos libres que publica la fuente (objeto, adjudicatario…).
 */

/** Entidades HTML con nombre que se decodifican */
export const ENTIDADES_HTML = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
});

const PATRON_ENTIDAD = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const PATRON_SALTO_HTML = /<br\s*\/?>/gi;
const PATRON_ESPACIOS = /\s+/g;
const BASE_DECIMAL = 10;
const BASE_HEXADECIMAL = 16;

/**
 * Variantes rotas de una entidad que la fuente publica tal cual (restos de
 * una concatenación SQL), con el texto que les corresponde.
 * @type {ReadonlyArray<{ patron: RegExp, reemplazo: string }>}
 */
const VARIANTES_ROTAS = Object.freeze([
  { patron: /&' \|\| 'nbsp;/g, reemplazo: ' ' },
]);

/**
 * Decodifica una entidad HTML (numérica o con nombre). Las desconocidas o
 * fuera de rango se devuelven intactas.
 * @param {string} entidad - Entidad completa, p. ej. «&amp;»
 * @param {string|undefined} decimal
 * @param {string|undefined} hexadecimal
 * @param {string|undefined} nombre
 * @returns {string}
 */
function decodificarEntidad(entidad, decimal, hexadecimal, nombre) {
  if (nombre !== undefined) return ENTIDADES_HTML[nombre.toLowerCase()] ?? entidad;
  const codigo = decimal !== undefined
    ? parseInt(decimal, BASE_DECIMAL)
    : parseInt(hexadecimal, BASE_HEXADECIMAL);
  try {
    return String.fromCodePoint(codigo);
  } catch {
    return entidad;
  }
}

/**
 * Limpia un texto de la fuente: corrige las variantes rotas de entidades,
 * decodifica las entidades HTML, convierte los «<br>» en espacio y colapsa
 * cualquier secuencia de espacios, tabuladores y saltos de línea en un
 * espacio. Lo que no es un texto se devuelve tal cual.
 *
 * @param {*} valor
 * @returns {*}
 */
export function limpiarTexto(valor) {
  if (typeof valor !== 'string') return valor;
  const sinRotas = VARIANTES_ROTAS.reduce((t, { patron, reemplazo }) => t.replace(patron, reemplazo), valor);
  return sinRotas
    .replace(PATRON_ENTIDAD, decodificarEntidad)
    .replace(PATRON_SALTO_HTML, ' ')
    .replace(PATRON_ESPACIOS, ' ')
    .trim();
}
