/**
 * scripts/_qa-utes.js
 *
 * Suite de tests unitarios para la detección de UTEs y la extracción de sus
 * miembros (detectarUTE, extraerMiembrosUTE y marcarUTE,
 * scripts/lib/entity-resolver.js).
 * Cubre los casos de la sección 5 de plans/diseno-utes.md, cada separador
 * de miembros y los falsos positivos.
 *
 * Uso: node scripts/_qa-utes.js
 */

import { detectarUTE, extraerMiembrosUTE, marcarUTE } from './lib/entity-resolver.js';
import { assertDeep, terminar } from './lib/qa.js';

// Cada caso: [descripción, nombre, NIF, resultado esperado de detectarUTE]
const CASOS_DETECCION = [
  // Casos de la sección 5 del diseño
  ['UTE con nombre propio y NIF U: sin miembros',
    'UTE ESPACIOS PUBLICOS CHAMARTIN 2023', 'U12345678',
    { esUte: true, miembros: [] }],
  ['"abreviadamente": se parsea la parte anterior',
    'UTE PACSA SERVICIOS URBANOS Y DEL MEDIO NATURAL, S.L. y OBRAS Y SERVICIOS TAGA, S.A., abreviadamente U.T.E. INFRAESTRUCTURAS L2', null,
    { esUte: true, miembros: ['PACSA SERVICIOS URBANOS Y DEL MEDIO NATURAL, S.L.', 'OBRAS Y SERVICIOS TAGA, S.A.'] }],
  ['UTE al final del nombre, con NIF U: sin miembros',
    'UN DIA CUALQUIERA SL TEKILAJAZZ SL UTE', 'U12345678',
    { esUte: true, miembros: [] }],
  ['UTE al final del nombre, detectada solo por el nombre',
    'UN DIA CUALQUIERA SL TEKILAJAZZ SL UTE', null,
    { esUte: true, miembros: [] }],
  ['UNION TEMPORAL DE EMPRESAS al final: se corta antes y se separa por " Y "',
    'ELECTRONIC TRAFIC, S.A. Y PORTILLO SERVICIOS, S.L. UNION TEMPORAL DE EMPRESAS', null,
    { esUte: true, miembros: ['ELECTRONIC TRAFIC, S.A.', 'PORTILLO SERVICIOS, S.L.'] }],
  ['UNION TEMPORAL DE EMPRESAS con tilde al principio',
    'UNIÓN TEMPORAL DE EMPRESAS ALFA, S.A. - BETA, S.L.', null,
    { esUte: true, miembros: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['NIF U sin UTE en el nombre',
    'APAREGRA', 'U02784700',
    { esUte: true, miembros: [] }],
  ['Separador ".-" conserva el punto de la forma societaria',
    'UTE EULEN, S.A.- INLLAMA', null,
    { esUte: true, miembros: ['EULEN, S.A.', 'INLLAMA'] }],
  ['Separador " e " sin coma tras forma con puntos',
    'UTE Imesapi S.A. e INGENIERIA Y PROYECTOS, S.L.', null,
    { esUte: true, miembros: ['Imesapi S.A.', 'INGENIERIA Y PROYECTOS, S.L.'] }],
  ['Separador " e " con coma tras forma con puntos',
    'UTE IMESAPI, S.A. e INGENIERIA Y PROYECTOS, S.L.', null,
    { esUte: true, miembros: ['IMESAPI, S.A.', 'INGENIERIA Y PROYECTOS, S.L.'] }],

  // Separadores existentes
  ['5a: tres miembros separados por " - "',
    'UTE ACEINSA MOVILIDAD, S.A. - ETRALUX, S.A. - URBALUX, S.A', null,
    { esUte: true, miembros: ['ACEINSA MOVILIDAD, S.A.', 'ETRALUX, S.A.', 'URBALUX, S.A'] }],
  ['5b: varios miembros separados por ".-"',
    'UTE EMERGIS CONSTRUCCION S.L.- CONSTRUCCIONES ALEA, S.L.- INGELECTOR, S.L.', null,
    { esUte: true, miembros: ['EMERGIS CONSTRUCCION S.L.', 'CONSTRUCCIONES ALEA, S.L.', 'INGELECTOR, S.L.'] }],
  ['5d: " Y " entre dos formas societarias',
    'UTE ALFA, S.A. Y BETA, S.L.', null,
    { esUte: true, miembros: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['Prefijo U.T.E.',
    'U.T.E. ALFA, S.A. - BETA, S.L.', null,
    { esUte: true, miembros: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['Prefijo UTE:',
    'UTE: ALFA, S.A. - BETA, S.L.', null,
    { esUte: true, miembros: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['Prefijo UNION TEMPORAL DE EMPRESAS',
    'UNION TEMPORAL DE EMPRESAS ALFA, S.A. - BETA, S.L.', null,
    { esUte: true, miembros: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['Prefijo UTE. pegado al nombre',
    'UTE.ALFA', null,
    { esUte: true, miembros: [] }],
  ['Fragmentos demasiado cortos: sin miembros',
    'UTE A - B', null,
    { esUte: true, miembros: [] }],

  // Casos que no son UTE
  ['No UTE: forma societaria con " Y " en el nombre',
    'OBRAS Y SERVICIOS TAGA, S.A.', 'A12345678',
    { esUte: false, miembros: [] }],
  ['No UTE: "UTE" dentro de otra palabra',
    'COMPUTE SOLUTIONS SL', null,
    { esUte: false, miembros: [] }],
  ['NIF U en minúsculas y con espacios',
    'ALFA OBRAS', ' u12345678 ',
    { esUte: true, miembros: [] }],
  ['No UTE: nombre corto "UX"',
    'UX', null,
    { esUte: false, miembros: [] }],
  ['Nombre null',
    null, 'U12345678',
    { esUte: false, miembros: [] }],
  ['Nombre vacío',
    '', 'U12345678',
    { esUte: false, miembros: [] }],
];

console.log('\n📋 Tests: detectarUTE()');

for (const [descripcion, nombre, nif, esperado] of CASOS_DETECCION) {
  assertDeep(descripcion, detectarUTE(nombre, nif), esperado);
}

console.log('\n📋 Tests: marcarUTE()');

// Cada caso: [descripción, contrato de entrada, contrato esperado tras marcar]
const CASOS_MARCADO = [
  ['Quita la marca heredada si el adjudicatario no es UTE',
    { adjudicatario: 'INCO, ESTUDIO TÉCNICO, S.L.', nif_adjudicatario: null, es_ute: true, miembros_ute: ['ALFA, S.A.', 'BETA, S.L.'] },
    { adjudicatario: 'INCO, ESTUDIO TÉCNICO, S.L.', nif_adjudicatario: null }],
  ['Quita los miembros que el nombre ya no respalda',
    { adjudicatario: 'UTE ESPACIOS PUBLICOS CHAMARTIN 2023', nif_adjudicatario: 'U12345678', es_ute: true, miembros_ute: ['ALFA, S.A.'] },
    { adjudicatario: 'UTE ESPACIOS PUBLICOS CHAMARTIN 2023', nif_adjudicatario: 'U12345678', es_ute: true }],
  ['Marca una UTE nueva con sus miembros',
    { adjudicatario: 'UTE ALFA, S.A. Y BETA, S.L.', nif_adjudicatario: null },
    { adjudicatario: 'UTE ALFA, S.A. Y BETA, S.L.', nif_adjudicatario: null, es_ute: true, miembros_ute: ['ALFA, S.A.', 'BETA, S.L.'] }],
  ['No cambia un contrato sin UTE ni marcas',
    { adjudicatario: 'OBRAS Y SERVICIOS TAGA, S.A.', nif_adjudicatario: 'A12345678' },
    { adjudicatario: 'OBRAS Y SERVICIOS TAGA, S.A.', nif_adjudicatario: 'A12345678' }],
];

for (const [descripcion, contrato, esperado] of CASOS_MARCADO) {
  marcarUTE(contrato);
  assertDeep(descripcion, contrato, esperado);
}

const contratoOrdenado = { es_ute: true, miembros_ute: [], adjudicatario: 'UTE ALFA, S.A. Y BETA, S.L.' };
marcarUTE(contratoOrdenado);
assertDeep('Conserva el orden de los campos ya presentes',
  Object.keys(contratoOrdenado), ['es_ute', 'miembros_ute', 'adjudicatario']);

console.log('\n📋 Tests: extraerMiembrosUTE()');

for (const [descripcion, nombre, , esperado] of CASOS_DETECCION.filter(caso => caso[1])) {
  assertDeep(`Coherente con detectarUTE: ${descripcion}`,
    extraerMiembrosUTE(nombre), esperado.miembros);
}

assertDeep('Nombre null devuelve []', extraerMiembrosUTE(null), []);
assertDeep('Nombre vacío devuelve []', extraerMiembrosUTE(''), []);
assertDeep('Solo el prefijo UTE devuelve []', extraerMiembrosUTE('UTE'), []);

terminar();
