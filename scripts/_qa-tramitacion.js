/**
 * scripts/_qa-tramitacion.js
 *
 * Suite de tests de las tramitaciones (scripts/lib/tramitacion.js) contra la
 * lista oficial DiligenceTypeCode de CODICE, copiada en tests/fixtures/codice/.
 *
 * Uso: node scripts/_qa-tramitacion.js
 */

import { TRAMITACION, TRAMITACIONES_PLACSP, TRAMITACIONES_VALIDAS } from './lib/tramitacion.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Nombre en la lista oficial que se espera de cada tramitación */
const NOMBRE_ESPERADO_POR_TRAMITACION = Object.freeze({
  [TRAMITACION.ORDINARIA]: 'Ordinaria',
  [TRAMITACION.URGENTE]: 'Urgente',
  [TRAMITACION.EMERGENCIA]: 'Emergencia',
});

const ordenados = (valores) => [...valores].sort();

console.log('\n📋 Tests: tramitaciones contra la lista CODICE DiligenceTypeCode 1.04');

{
  const lista = leerCopia(LISTA.TRAMITACION_PLACSP);
  assertDeep('TRAMITACIONES_PLACSP tiene exactamente los códigos de la lista oficial',
    ordenados(Object.keys(TRAMITACIONES_PLACSP)), ordenados(Object.keys(lista)));
  assertDeep('cada tramitación tiene su código', ordenados(Object.values(TRAMITACIONES_PLACSP)), ordenados(TRAMITACIONES_VALIDAS));
  for (const [codigo, tramitacion] of Object.entries(TRAMITACIONES_PLACSP)) {
    const nombre = NOMBRE_ESPERADO_POR_TRAMITACION[tramitacion];
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
  }
}

terminar();
