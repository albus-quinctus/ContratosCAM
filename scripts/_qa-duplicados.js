/**
 * scripts/_qa-duplicados.js
 *
 * Suite de tests de los contratos publicados más de una vez
 * (scripts/lib/duplicados.js): agrupación, elección del principal, casos de
 * copia y los campos que se añaden para la web.
 *
 * Uso: node scripts/_qa-duplicados.js
 */

import {
  CASO_DUPLICADO, CASOS_DUPLICADO, gruposDuplicados, clasificarDuplicados, anotarDuplicados,
} from './lib/duplicados.js';
import { ESTADO } from './lib/estados.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/**
 * Contrato de prueba de un mismo expediente.
 * @param {string} id
 * @param {object} [cambios]
 * @returns {object}
 */
function contrato(id, cambios = {}) {
  return {
    id,
    organismo: 'Consejería de Prueba',
    expediente: 'EXP-1',
    objeto: 'Servicio de limpieza',
    estado: ESTADO.ADJUDICADO,
    adjudicatario: 'Alfa, S.L.',
    nif_adjudicatario: 'B11111111',
    importe: 1000,
    fecha_publicacion: '2026-05-01',
    fecha_actualizacion: '2026-05-01T00:00:00.000Z',
    url_origen: `https://contrataciondelestado.es/qa/${id}`,
    ...cambios,
  };
}

const SIN_ADJUDICATARIO = Object.freeze({ adjudicatario: null, nif_adjudicatario: null });
const OTRA_EMPRESA = Object.freeze({ adjudicatario: 'Beta, S.L.', nif_adjudicatario: 'B22222222' });
const principalDe = contratos => gruposDuplicados(contratos)[0][0].id;
const casoDe = cambios => clasificarDuplicados([contrato('a'), contrato('b', cambios)]).get('b').caso;

console.log('\n📋 Tests: agrupación');

assert('Organismo, expediente y objeto iguales, sin contar puntuación, forman un grupo',
  gruposDuplicados([contrato('a'), contrato('b', { expediente: 'EXP-1.' })]).length, 1);
assert('Otro expediente no', gruposDuplicados([contrato('a'), contrato('b', { expediente: 'EXP-2' })]).length, 0);
assert('Sin expediente no se agrupa',
  gruposDuplicados([contrato('a', { expediente: null }), contrato('b', { expediente: null })]).length, 0);
assert('El mismo id repetido no es un grupo', gruposDuplicados([contrato('a'), contrato('a')]).length, 0);

console.log('\n📋 Tests: registro principal');

assert('Gana el que tiene adjudicatario, aunque esté anulado y sea más antiguo',
  principalDe([
    contrato('a', { ...SIN_ADJUDICATARIO, fecha_actualizacion: '2026-09-01T00:00:00.000Z' }),
    contrato('b', { estado: ESTADO.ANULADO }),
  ]), 'b');
assert('Después, el que no está anulado',
  principalDe([contrato('a', { estado: ESTADO.ANULADO }), contrato('b')]), 'b');
assert('Después, el actualizado más tarde',
  principalDe([contrato('a'), contrato('b', { fecha_actualizacion: '2026-09-01T00:00:00.000Z' })]), 'b');
assert('Si empatan, el de menor id', principalDe([contrato('b'), contrato('a')]), 'a');

console.log('\n📋 Tests: casos de copia');

assert('Mismo adjudicatario e importe', casoDe({}), CASO_DUPLICADO.COPIA_EXACTA);
assert('Sin NIF, el adjudicatario se compara por su nombre normalizado',
  clasificarDuplicados([
    contrato('a', { nif_adjudicatario: null }),
    contrato('b', { nif_adjudicatario: null, adjudicatario: 'ALFA SL' }),
  ]).get('b').caso, CASO_DUPLICADO.COPIA_EXACTA);
assert('Sin adjudicatario es una fase previa, aunque cambie el importe',
  casoDe({ ...SIN_ADJUDICATARIO, importe: 1 }), CASO_DUPLICADO.FASE_PREVIA);
assert('Otra empresa con el mismo importe',
  casoDe(OTRA_EMPRESA), CASO_DUPLICADO.OTRO_ADJUDICATARIO_MISMO_IMPORTE);
assert('Otro importe queda para revisar', casoDe({ importe: 2000 }), CASO_DUPLICADO.REVISAR);
assertDeep('Solo los casos a revisar siguen sumando',
  CASOS_DUPLICADO.filter(c => c.cuentaEnTotales).map(c => c.caso), [CASO_DUPLICADO.REVISAR]);
assertDeep('Todos los casos tienen su regla',
  CASOS_DUPLICADO.map(c => c.caso), Object.values(CASO_DUPLICADO));

{
  const clasificados = clasificarDuplicados([contrato('a'), contrato('b'), contrato('c', SIN_ADJUDICATARIO)]);
  assertDeep('El principal no se clasifica y cada copia apunta a él',
    [...clasificados].map(([id, copia]) => [id, copia.duplicado_de]), [['b', 'a'], ['c', 'a']]);
}

console.log('\n📋 Tests: campos para la web');

{
  const anotaciones = anotarDuplicados([
    contrato('a'),
    contrato('b'),
    contrato('c', SIN_ADJUDICATARIO),
    contrato('d', { importe: 2000 }),
    contrato('e', { expediente: 'EXP-9' }),
  ]);
  const publicacion = id => ({ id, fecha_publicacion: '2026-05-01', url_origen: contrato(id).url_origen });

  assertDeep('Solo se anotan el principal y las copias que no suman', [...anotaciones.keys()], ['a', 'b', 'c']);
  assert('El principal no lleva duplicado_de', 'duplicado_de' in anotaciones.get('a'), false);
  assertDeep('El principal enlaza a sus copias', anotaciones.get('a').otras_publicaciones,
    [publicacion('b'), publicacion('c')]);
  assertDeep('La copia lleva su principal, su caso y las demás publicaciones', anotaciones.get('c'), {
    duplicado_de: 'a',
    caso_duplicado: CASO_DUPLICADO.FASE_PREVIA,
    otras_publicaciones: [publicacion('a'), publicacion('b')],
  });
  assert('Un grupo solo con copias a revisar no se anota',
    anotarDuplicados([contrato('a'), contrato('d', { importe: 2000 })]).size, 0);
}

terminar();
