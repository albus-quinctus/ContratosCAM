/**
 * scripts/_qa-nif-adjudicatario.js
 *
 * Suite de tests unitarios de la obtención del NIF del adjudicatario
 * (scripts/lib/nif-adjudicatario.js): elección entre sus identificadores,
 * normalización y NIF publicado como nombre.
 *
 * Uso: node scripts/_qa-nif-adjudicatario.js
 */

import {
  ESQUEMA_NIF,
  ESQUEMA_OTROS,
  normalizarNif,
  nifDeIdentificadores,
  nifDelNombre,
  nifDeAdjudicacion,
} from './lib/nif-adjudicatario.js';
import { assert, terminar } from './lib/qa.js';

const conNif = valor => ({ esquema: ESQUEMA_NIF, valor });
const conOtros = valor => ({ esquema: ESQUEMA_OTROS, valor });

/** Identificadores de un adjudicatario y el que se elige */
const CASOS_IDENTIFICADORES = Object.freeze([
  { descripcion: 'esquema NIF', identificadores: [conNif('A28002335')], esperado: 'A28002335' },
  { descripcion: 'esquema NIF sin control correcto', identificadores: [conNif('A12345678')], esperado: 'A12345678' },
  { descripcion: 'OTROS con un CIF válido', identificadores: [conOtros('B16609844')], esperado: 'B16609844' },
  { descripcion: 'OTROS con el CIF válido de una UTE', identificadores: [conOtros('U93850519')], esperado: 'U93850519' },
  { descripcion: 'OTROS con un CIF con guion', identificadores: [conOtros('B-56515828')], esperado: 'B-56515828' },
  { descripcion: 'OTROS numérico (registro)', identificadores: [conOtros('300761')], esperado: null },
  { descripcion: 'OTROS con un IVA francés', identificadores: [conOtros('FR10449282821')], esperado: null },
  { descripcion: 'OTROS con un IVA británico', identificadores: [conOtros('GB364453489')], esperado: null },
  { descripcion: 'OTROS con dos NIF pegados', identificadores: [conOtros('B82492687- B82425364')], esperado: null },
  { descripcion: 'OTROS con control erróneo', identificadores: [conOtros('A12345678')], esperado: null },
  { descripcion: 'OTROS con un NIF de relleno', identificadores: [conOtros('A00000000')], esperado: null },
  { descripcion: 'esquema NIF enmascarado', identificadores: [conNif('***6945**')], esperado: '***6945**' },
  { descripcion: 'OTROS enmascarado', identificadores: [conOtros('****0684*')], esperado: null },
  { descripcion: 'OTROS con asteriscos mal puestos', identificadores: [conOtros('B1660**44')], esperado: null },
  { descripcion: 'NIF antes que OTROS', identificadores: [conOtros('B16609844'), conNif('A28002335')], esperado: 'A28002335' },
  { descripcion: 'NIF sin valor y OTROS válido', identificadores: [conNif(null), conOtros('B16609844')], esperado: 'B16609844' },
  { descripcion: 'sin identificadores', identificadores: [], esperado: null },
]);

/** Valores y cómo quedan normalizados */
const CASOS_NORMALIZAR = Object.freeze([
  { valor: 'B-56515828', esperado: 'B56515828' },
  { valor: 'a79669430 ', esperado: 'A79669430' },
  { valor: 'B1234567', esperado: 'B1234567' },
  { valor: '300761', esperado: null },
  { valor: 'FR10449282821', esperado: null },
  { valor: '***6945**', esperado: null },
  { valor: ' ****0684* ', esperado: null },
  { valor: '***-6945-**', esperado: null },
  { valor: 'B1660**44', esperado: null },
  { valor: '*A28002335', esperado: 'A28002335' },
  { valor: '012345678Z', esperado: '12345678Z' },
  { valor: 'XXX4567XX', esperado: null },
  { valor: '1XXXXX78Z', esperado: null },
  { valor: 'XXXXX678Z', esperado: null },
  { valor: 'X1234567X', esperado: 'X1234567X' },
  { valor: null, esperado: null },
]);

/** Nombres de adjudicatario y el NIF que dan */
const CASOS_NOMBRE = Object.freeze([
  { nombre: 'A28206712', esperado: 'A28206712' },
  { nombre: 'a-28206712', esperado: 'A28206712' },
  { nombre: '12345678Z', esperado: '12345678Z' },
  { nombre: 'ACME, S.L.', esperado: null },
  { nombre: 'ACME A28206712', esperado: null },
  { nombre: 'A12345678', esperado: null },
  { nombre: '***6945**', esperado: null },
  { nombre: null, esperado: null },
]);

/** NIF publicado y nombre de una adjudicación, y el NIF que queda */
const CASOS_ADJUDICACION = Object.freeze([
  { descripcion: 'el NIF publicado', nif: 'B-16609844', nombre: 'A28206712', esperado: 'B16609844' },
  { descripcion: 'el del nombre si no hay NIF', nif: null, nombre: 'A28206712', esperado: 'A28206712' },
  { descripcion: 'ninguno', nif: null, nombre: 'ACME, S.L.', esperado: null },
  { descripcion: 'ninguno si el NIF publicado está enmascarado', nif: '***6945**', nombre: 'ACME, S.L.', esperado: null },
  { descripcion: 'el del nombre si el NIF publicado está enmascarado', nif: '***6945**', nombre: 'A28206712', esperado: 'A28206712' },
]);

console.log('\n📋 Tests: elección del identificador');
for (const { descripcion, identificadores, esperado } of CASOS_IDENTIFICADORES) {
  assert(descripcion, nifDeIdentificadores(identificadores), esperado);
}

console.log('\n📋 Tests: normalización');
for (const { valor, esperado } of CASOS_NORMALIZAR) {
  assert(`${JSON.stringify(valor)} queda en ${esperado}`, normalizarNif(valor), esperado);
}

console.log('\n📋 Tests: NIF publicado como nombre');
for (const { nombre, esperado } of CASOS_NOMBRE) {
  assert(`El nombre ${JSON.stringify(nombre)} da ${esperado}`, nifDelNombre(nombre), esperado);
}

console.log('\n📋 Tests: NIF de una adjudicación');
for (const { descripcion, nif, nombre, esperado } of CASOS_ADJUDICACION) {
  assert(`Queda ${descripcion}`, nifDeAdjudicacion(nif, nombre), esperado);
}

terminar();
