/**
 * scripts/_qa-nif.js
 *
 * Suite de tests unitarios del módulo de NIF (scripts/lib/nif.js):
 * formato, carácter de control y estado de cada tipo de NIF.
 *
 * Uso: node scripts/_qa-nif.js
 */

import {
  TIPO_NIF,
  ESTADO_NIF,
  TIPOS_NIF,
  NIFS_DE_RELLENO,
  esNifDeRelleno,
  tipoDeNif,
  controlValido,
  estadoNif,
  nifFiable,
  sinCeroSobrante,
} from './lib/nif.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Casos de control: NIF de un tipo con su control correcto y otro con control erróneo */
const CASOS_CONTROL = Object.freeze([
  { descripcion: 'DNI', tipo: TIPO_NIF.DNI, validos: ['12345678Z'], erroneos: ['12345678A'] },
  { descripcion: 'NIE', tipo: TIPO_NIF.NIE, validos: ['X1234567L', 'Y1234567X', 'Z1234567R'], erroneos: ['X1234567A'] },
  { descripcion: 'CIF con dígito de control', tipo: TIPO_NIF.PERSONA_JURIDICA, validos: ['A12345674', 'A28002335', 'B87654323'], erroneos: ['A12345678'] },
  { descripcion: 'CIF con letra de control', tipo: TIPO_NIF.PERSONA_JURIDICA, validos: ['P1234567D'], erroneos: ['P1234567E'] },
  { descripcion: 'NIF K/L/M', tipo: TIPO_NIF.KLM, validos: ['K1234567L'], erroneos: ['K1234567A'] },
  { descripcion: 'UTE', tipo: TIPO_NIF.PERSONA_JURIDICA, validos: ['U12345674'], erroneos: ['U12345675'] },
]);

/** NIF con un formato que ningún tipo reconoce (casos reales de errata) */
const NIFS_FORMATO_DESCONOCIDO = Object.freeze(['A280177143', '0A28013050', 'A2801714', 'X99999999']);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: control por tipo
// ─────────────────────────────────────────────────────────────────────────────

for (const { descripcion, tipo, validos, erroneos } of CASOS_CONTROL) {
  console.log(`\n📋 Tests: ${descripcion}`);
  for (const nif of validos) {
    assert(`${nif} tiene el tipo ${tipo}`, tipoDeNif(nif).tipo, tipo);
    assert(`${nif} tiene el control correcto`, controlValido(nif), true);
    assert(`${nif} es válido`, estadoNif(nif), ESTADO_NIF.VALIDO);
  }
  for (const nif of erroneos) {
    assert(`${nif} tiene el tipo ${tipo}`, tipoDeNif(nif).tipo, tipo);
    assert(`${nif} tiene el control erróneo`, controlValido(nif), false);
    assert(`${nif} se clasifica como control erróneo`, estadoNif(nif), ESTADO_NIF.CONTROL_ERRONEO);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: formato desconocido y relleno
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: formato desconocido');

for (const nif of NIFS_FORMATO_DESCONOCIDO) {
  assert(`${nif} no tiene tipo`, tipoDeNif(nif), null);
  assert(`${nif} no tiene control válido`, controlValido(nif), false);
  assert(`${nif} es de formato desconocido`, estadoNif(nif), ESTADO_NIF.FORMATO_DESCONOCIDO);
}
assert('Un NIF vacío no tiene tipo', tipoDeNif(null), null);

console.log('\n📋 Tests: NIF de relleno');

for (const nif of [...NIFS_DE_RELLENO, 'A00000000', 'U00000000', 'B00000000', 'G00000000', 'X00000000', '00000000T']) {
  assert(`${nif} es de relleno`, estadoNif(nif), ESTADO_NIF.RELLENO);
  assert(`${nif} no es fiable`, nifFiable(nif), false);
}
assertDeep('A00000000 pasa el control, pero se trata como relleno',
  [controlValido('A00000000'), estadoNif('A00000000')], [true, ESTADO_NIF.RELLENO]);
assertDeep('U00000000 pasa el control, pero se trata como relleno',
  [controlValido('U00000000'), estadoNif('U00000000')], [true, ESTADO_NIF.RELLENO]);
assert('Un NIF con ceros solo en parte no es de relleno', esNifDeRelleno('B00000010'), false);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: tipos y fiabilidad
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: persona física y fiabilidad');

assertDeep('Solo la persona jurídica no es persona física',
  TIPOS_NIF.map(({ tipo, personaFisica }) => [tipo, personaFisica]),
  [[TIPO_NIF.PERSONA_JURIDICA, false], [TIPO_NIF.DNI, true], [TIPO_NIF.NIE, true], [TIPO_NIF.KLM, true]]);
assert('Un NIF válido es fiable', nifFiable('B87654323'), true);
assert('Un NIF con control erróneo no es fiable', nifFiable('B87654321'), false);
assert('Un NIF vacío no es fiable', nifFiable(null), false);

console.log('\n📋 Tests: cero que sobra delante de un DNI');

const CASOS_CERO = Object.freeze([
  ['un DNI con un cero delante lo pierde', '012345678Z', '12345678Z'],
  ['aunque el control sea erróneo', '012345678A', '12345678A'],
  ['un DNI que empieza por cero no cambia', '01234567L', '01234567L'],
  ['nueve cifras que no empiezan por cero no cambian', '123456789Z', '123456789Z'],
  ['un NIE no cambia', 'X1234567L', 'X1234567L'],
  ['vacío', null, null],
]);

for (const [descripcion, nif, esperado] of CASOS_CERO) {
  assert(descripcion, sinCeroSobrante(nif), esperado);
}

terminar();
