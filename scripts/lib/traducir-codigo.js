/**
 * scripts/lib/traducir-codigo.js
 *
 * Traducción de los códigos de las listas oficiales (CODICE de PLACSP) a los
 * valores que se guardan, compartida por las tablas de mapeo del pipeline
 * (transform.js). Un código que la tabla no conoce no se inventa: se traduce
 * a null y se anota, para avisar de que la lista oficial ha cambiado.
 */

/**
 * Traduce un código con su tabla de mapeo.
 * @template T
 * @param {Readonly<Record<string, T>>} tabla - Código de la fuente → valor guardado
 * @param {string|null|undefined} codigo - Código tal como viene en la fuente
 * @param {Record<string, number>} [desconocidos] - Recuento de códigos que la tabla no conoce, por código
 * @returns {T|null} null si no hay código o la tabla no lo conoce
 */
export function traducirCodigo(tabla, codigo, desconocidos) {
  if (!codigo) return null;
  if (Object.hasOwn(tabla, codigo)) return tabla[codigo];
  if (desconocidos) desconocidos[codigo] = (Object.hasOwn(desconocidos, codigo) ? desconocidos[codigo] : 0) + 1;
  return null;
}
