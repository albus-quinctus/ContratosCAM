/**
 * scripts/lib/memorizar.js
 *
 * Memoriza funciones puras de un solo argumento que se llaman muchas veces con
 * los mismos valores (claves de nombres, NIF, nombres de campo…): cada valor
 * se calcula una vez y las demás llamadas devuelven el resultado guardado.
 *
 * Solo para funciones puras: el resultado depende únicamente del argumento.
 * La memoria dura lo que el proceso; los scripts del ETL y de la web terminan
 * al acabar, así que no hace falta vaciarla.
 */

/**
 * Versión memorizada de una función pura de un argumento.
 * @template A, R
 * @param {(argumento: A) => R} calcular
 * @returns {(argumento: A) => R}
 */
export function memorizar(calcular) {
  const resultados = new Map();
  return argumento => {
    if (resultados.has(argumento)) return resultados.get(argumento);
    const resultado = calcular(argumento);
    resultados.set(argumento, resultado);
    return resultado;
  };
}
