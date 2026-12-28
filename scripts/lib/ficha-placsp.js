/**
 * scripts/lib/ficha-placsp.js
 *
 * Módulo puro para las fichas web de PLACSP, compartido por los scripts que
 * las consultan (enrich-nif.js, update-estados.js).
 */

/** Inicio de la URL de las fichas de PLACSP */
const URL_PLACSP = 'https://contrataciondelestado.es';

/**
 * Indica si una URL es la de una ficha de PLACSP.
 * @param {string|null} url
 * @returns {boolean}
 */
export function esFichaPlacsp(url) {
  return Boolean(url?.startsWith(URL_PLACSP));
}

/**
 * Sustituye las entidades HTML numéricas y las de vocales acentuadas y eñe.
 * @param {string} texto
 * @returns {string}
 */
function decodificarEntidades(texto) {
  return texto
    .replace(/&#(\d+);/g, (_, codigo) => String.fromCodePoint(Number(codigo)))
    .replace(/&([aeiou])acute;/gi, (_, vocal) => `${vocal}\u0301`.normalize('NFC'))
    .replace(/&([n])tilde;/gi, (_, letra) => `${letra}\u0303`.normalize('NFC'))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/**
 * Textos visibles de una página, uno por cada tramo entre etiquetas.
 * @param {string} html
 * @returns {string[]}
 */
export function textosDeHTML(html) {
  return html
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .split(/<[^>]*>/)
    .map(tramo => decodificarEntidades(tramo).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}
