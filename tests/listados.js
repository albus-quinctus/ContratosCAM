/**
 * tests/listados.js
 *
 * Los listados publicados, leídos como los lee la web (ver
 * scripts/lib/datos-web.js), para las pruebas que sacan sus casos de ellos.
 */

import { CalculosCAM } from '../scripts/lib/calculos-web.js';

export const RUTA_DATOS = '/data/web/';

/**
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {{ archivo: string, objeto: string }} entrada - Entrada del índice
 * @returns {Promise<object[]>} Los contratos del año, con su objeto
 */
export async function pedirListado(request, entrada) {
  const [listado, objetos] = await Promise.all([entrada.archivo, entrada.objeto]
    .map(async ruta => (await request.get(RUTA_DATOS + ruta)).json()));
  return CalculosCAM.completarFilas(CalculosCAM.filasDeColumnas(listado), objetos);
}

/**
 * @param {import('@playwright/test').APIRequestContext} request
 * @returns {Promise<object[]>} Los contratos de los años que carga la web por defecto
 */
export async function listadosPorDefecto(request) {
  const indice = await (await request.get(RUTA_DATOS + 'indice.json')).json();
  const listados = await Promise.all(indice.archivos
    .filter(a => indice.porDefecto.includes(a.archivo))
    .map(a => pedirListado(request, a)));
  return listados.flat();
}
