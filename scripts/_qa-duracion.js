/**
 * scripts/_qa-duracion.js
 *
 * Suite de tests de las unidades de duración (scripts/lib/duracion.js) contra
 * la lista oficial PeriodUnitCode de CODICE, copiada en tests/fixtures/codice/.
 *
 * Uso: node scripts/_qa-duracion.js
 */

import { UNIDAD_DURACION, MESES_POR_UNIDAD } from './lib/duracion.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Nombre en la lista oficial que se espera de cada unidad */
const NOMBRE_ESPERADO_POR_UNIDAD = Object.freeze({
  [UNIDAD_DURACION.DIA]: 'Día',
  [UNIDAD_DURACION.MES]: 'Mes',
  [UNIDAD_DURACION.ANIO]: 'Año',
});

const ordenados = (valores) => [...valores].sort();

console.log('\n📋 Tests: unidades de duración contra la lista CODICE PeriodUnitCode 1.04');

{
  const lista = leerCopia(LISTA.UNIDADES_DURACION);
  const codigos = ordenados(Object.keys(lista));
  assertDeep('UNIDAD_DURACION tiene exactamente los códigos de la lista oficial',
    ordenados(Object.values(UNIDAD_DURACION)), codigos);
  assertDeep('MESES_POR_UNIDAD convierte todos los códigos de la lista oficial',
    ordenados(Object.keys(MESES_POR_UNIDAD)), codigos);
  assertDeep('la lista oficial tiene los códigos que se esperan',
    codigos, ordenados(Object.keys(NOMBRE_ESPERADO_POR_UNIDAD)));
  for (const [codigo, nombre] of Object.entries(NOMBRE_ESPERADO_POR_UNIDAD)) {
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
  }
}

terminar();
