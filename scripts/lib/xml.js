/**
 * scripts/lib/xml.js
 *
 * Lectura de valores de los nodos que devuelve fast-xml-parser. Compartido
 * por los parsers de PLACSP (parse.js) y de TED (parse-ted.js).
 */

/**
 * Extrae el texto de un nodo XML que puede ser string, number o {#text: ..., @_attr: ...}
 * @param {*} node
 * @returns {string|null}
 */
export function texto(node) {
  if (node == null) return null;
  if (typeof node === 'string') return node.trim() || null;
  if (typeof node === 'number') return String(node);
  if (typeof node === 'object' && node['#text'] != null) {
    return String(node['#text']).trim() || null;
  }
  return null;
}

/**
 * Extrae un número entero de un nodo XML. El 0 es un valor válido.
 * @param {*} node
 * @returns {number|null} null si el nodo no existe o no es un entero
 */
export function entero(node) {
  const val = texto(node);
  if (val == null) return null;
  const num = Number(val);
  return Number.isInteger(num) ? num : null;
}
