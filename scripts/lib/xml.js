/**
 * scripts/lib/xml.js
 *
 * Lectura de valores de los nodos que devuelve fast-xml-parser. Compartido
 * por los parsers de PLACSP (parse.js) y de TED (parse-ted.js). Los dos leen
 * el texto de cada elemento sin convertirlo (parseTagValue: false), para que
 * los códigos conserven los ceros a la izquierda.
 */

/**
 * Extrae de forma segura un valor anidado de un objeto.
 * @param {object} obj - Objeto fuente
 * @param {...string} keys - Ruta de claves
 * @returns {*} Valor encontrado o undefined
 */
export function get(obj, ...keys) {
  let current = obj;
  for (const key of keys) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[key];
  }
  return current;
}

/**
 * Extrae el texto de un nodo XML que puede ser string o {#text: ..., @_attr: ...}
 * @param {*} node
 * @returns {string|null}
 */
export function texto(node) {
  if (node == null) return null;
  if (typeof node === 'string') return node.trim() || null;
  if (typeof node === 'object' && node['#text'] != null) {
    return String(node['#text']).trim() || null;
  }
  return null;
}

/**
 * Extrae un número de un nodo XML. El 0 es un valor válido.
 * @param {*} node
 * @returns {number|null} null si el nodo no existe o no es un número
 */
export function numero(node) {
  const val = texto(node);
  if (val == null) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * Extrae un número entero de un nodo XML. El 0 es un valor válido.
 * @param {*} node
 * @returns {number|null} null si el nodo no existe o no es un entero
 */
export function entero(node) {
  const num = numero(node);
  return Number.isInteger(num) ? num : null;
}

/** Errores de lectura que se muestran uno a uno; el resto solo se cuenta */
export const MAX_ERRORES_MOSTRADOS = 20;

/**
 * Muestra un error al leer un elemento de una fuente, hasta el máximo.
 * @param {number} orden - Número de errores que van, contando este
 * @param {string} archivo - Fichero en el que está
 * @param {string|null} id - Identificador del elemento; null si el error es de todo el fichero
 * @param {Error} err
 */
export function avisarErrorLectura(orden, archivo, id, err) {
  if (orden > MAX_ERRORES_MOSTRADOS) return;
  console.error(`  ❌ ${archivo}${id ? ` [${id}]` : ''}: ${err.message}`);
}

/**
 * Muestra cuántos errores de lectura han quedado sin mostrar, si los hay.
 * @param {number} total - Errores de lectura
 */
export function avisarErroresNoMostrados(total) {
  if (total > MAX_ERRORES_MOSTRADOS) console.error(`  ❌ … y ${total - MAX_ERRORES_MOSTRADOS} errores más sin mostrar`);
}
