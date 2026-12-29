/**
 * scripts/_qa-estados.js
 *
 * Suite de tests de los estados de los contratos (scripts/lib/estados.js).
 *
 * Comprueba los códigos de estado del XML contra la lista oficial de CODICE
 * (copia en tests/fixtures/codice/), los tipos de documento de TED contra la
 * suya (tests/fixtures/ted/), la coherencia de los valores, la derivación del
 * estado y que las
 * copias que guarda el frontend (que no puede importar los módulos de
 * scripts/lib) coinciden con ESTADOS_VALIDOS, para que no se desincronicen.
 *
 * Uso: node scripts/_qa-estados.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ESTADO, ESTADO_LEGACY, ESTADOS_VALIDOS, CODIGO_ESTADO_XML, ESTADOS_XML, ESTADOS_XML_CONOCIDOS, ESTADOS_HTML, ESTADOS_ACTIVOS,
  ESTADOS_TED, derivarEstado,
} from './lib/estados.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS = path.join(__dirname, '../src/web/js/app.js');
const LOCALES_DIR = path.join(__dirname, '../src/web/locales');

/**
 * Lo que se espera de cada código de la lista oficial: su nombre en la lista
 * y el valor con que se guarda en `estado_xml`.
 */
const ESPERADO_POR_CODIGO_ESTADO = Object.freeze({
  [CODIGO_ESTADO_XML.PRE]: { nombre: 'Anuncio Previo', estadoXml: ESTADO.ANUNCIO_PREVIO },
  [CODIGO_ESTADO_XML.PUB]: { nombre: 'EN PLAZO', estadoXml: ESTADO_LEGACY.PUBLICADO },
  [CODIGO_ESTADO_XML.EV]: { nombre: 'PENDIENTE DE ADJUDICACION', estadoXml: ESTADO.EN_EVALUACION },
  [CODIGO_ESTADO_XML.ADJ]: { nombre: 'Adjudicada', estadoXml: ESTADO.ADJUDICADO },
  [CODIGO_ESTADO_XML.RES]: { nombre: 'Resuelta', estadoXml: ESTADO.RESUELTO },
  [CODIGO_ESTADO_XML.ANUL]: { nombre: 'Anulada', estadoXml: ESTADO.ANULADO },
});

/**
 * Lo mismo para cada tipo de documento de TED: su nombre en la lista y el
 * código de estado al que equivale.
 */
const ESPERADO_POR_TIPO_DOCUMENTO_TED = Object.freeze({
  '0': { nombre: 'Información previa sin convocatoria de concurso', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '1': { nombre: 'Rectificativo', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '2': { nombre: 'Información complementaria', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '3': { nombre: 'Anuncio de licitación', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '4': { nombre: 'Anuncio de precualificación', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '5': { nombre: 'Convocatoria de presentación de propuestas', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '6': { nombre: 'Información general', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '7': { nombre: 'Anuncio de adjudicación de contrato', codigoEstado: CODIGO_ESTADO_XML.ADJ },
  '8': { nombre: 'Otros', codigoEstado: CODIGO_ESTADO_XML.PUB },
  '9': { nombre: 'No procede', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'A': { nombre: 'Información previa con convocatoria de concurso', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'B': { nombre: 'Perfil de comprador', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'C': { nombre: 'Concesión de obras', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'D': { nombre: 'Anuncio de concurso de proyectos', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'E': { nombre: 'Contratos de obras conrtados por el concesionario', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'F': { nombre: 'Anuncio de subcontratación', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'G': { nombre: 'Agrupación Europea de Interés Económico (AEIE)', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'H': { nombre: 'Concesión de servicios', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'I': { nombre: 'Convocatoria de manifestaciones de interés', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'J': { nombre: 'Anuncio de adjudicación de concesiones', codigoEstado: CODIGO_ESTADO_XML.ADJ },
  'K': { nombre: 'Modificación de un contrato / concesión durante su periodo de vigencia', codigoEstado: CODIGO_ESTADO_XML.ADJ },
  'M': { nombre: 'Anuncio periódico indicativo con convocatoria de concurso', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'O': { nombre: 'Sistema de clasificación con convocatoria de concurso', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'P': { nombre: 'Anuncio periôdico indicativo - que no sirve de convocatoria de licitaciôn-', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'Q': { nombre: 'Sistema de clasificación sin convocatoria de concurso', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'R': { nombre: 'Resultados de concursos de proyectos', codigoEstado: CODIGO_ESTADO_XML.ADJ },
  'S': { nombre: 'Sociedad europea', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'V': { nombre: 'Anuncio de transparencia previa voluntaria', codigoEstado: CODIGO_ESTADO_XML.PUB },
  'Y': { nombre: 'sistema dinámico de adquisición', codigoEstado: CODIGO_ESTADO_XML.PUB },
});

/** Valor del estado `pre_adjudicacion`, que ya no se genera ni es válido */
const ESTADO_PRE_ADJUDICACION_OBSOLETO = 'pre_adjudicacion';

const ordenados = (valores) => [...valores].sort();
const estadosValidosOrdenados = ordenados(ESTADOS_VALIDOS);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: códigos del XML contra la lista oficial
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: CODIGO_ESTADO_XML contra la lista CODICE 2.04');

{
  const lista = leerCopia(LISTA.ESTADOS_PLACSP);
  assertDeep('CODIGO_ESTADO_XML tiene exactamente los códigos de la lista oficial',
    ordenados(Object.values(CODIGO_ESTADO_XML)), ordenados(Object.keys(lista)));
  assertDeep('ESTADOS_XML traduce todos los códigos de la lista oficial',
    ordenados(Object.keys(ESTADOS_XML)), ordenados(Object.keys(lista)));
  assertDeep('la lista oficial tiene los códigos que se esperan',
    ordenados(Object.keys(lista)), ordenados(Object.keys(ESPERADO_POR_CODIGO_ESTADO)));
  for (const [codigo, { nombre, estadoXml }] of Object.entries(ESPERADO_POR_CODIGO_ESTADO)) {
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
    assert(`código ${codigo}: se guarda en estado_xml como ${estadoXml}`, ESTADOS_XML[codigo], estadoXml);
  }
  assertDeep('ESTADOS_XML_CONOCIDOS son los valores de ESTADOS_XML', ESTADOS_XML_CONOCIDOS, Object.values(ESTADOS_XML));
  assert('el valor obsoleto pre_adjudicacion no es un estado XML conocido',
    ESTADOS_XML_CONOCIDOS.includes(ESTADO_PRE_ADJUDICACION_OBSOLETO), false);
}

console.log('\n📋 Tests: ESTADOS_TED contra la lista TD_DOCUMENT_TYPE');

{
  const lista = leerCopia(LISTA.ESTADOS_TED);
  assertDeep('ESTADOS_TED tiene exactamente los códigos de la lista oficial',
    ordenados(Object.keys(ESTADOS_TED)), ordenados(Object.keys(lista)));
  assertDeep('la lista oficial tiene los códigos que se esperan',
    ordenados(Object.keys(lista)), ordenados(Object.keys(ESPERADO_POR_TIPO_DOCUMENTO_TED)));
  for (const [codigo, { nombre, codigoEstado }] of Object.entries(ESPERADO_POR_TIPO_DOCUMENTO_TED)) {
    assert(`tipo de documento ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
    assert(`tipo de documento ${codigo}: equivale a ${codigoEstado}`, ESTADOS_TED[codigo], codigoEstado);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: coherencia de los valores
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: valores de estado válidos');

/** Conjuntos de estados que deben estar todos en ESTADOS_VALIDOS */
const CONJUNTOS = Object.freeze({
  ESTADO: Object.values(ESTADO),
  ESTADOS_XML: Object.values(ESTADOS_XML),
  ESTADOS_HTML: Object.values(ESTADOS_HTML),
  ESTADOS_ACTIVOS,
});
for (const [nombre, valores] of Object.entries(CONJUNTOS)) {
  const invalidos = valores.filter(v => !ESTADOS_VALIDOS.includes(v));
  assertDeep(`Todo valor de ${nombre} está en ESTADOS_VALIDOS`, invalidos, []);
}
assert('ESTADOS_VALIDOS no contiene pre_adjudicacion', ESTADOS_VALIDOS.includes(ESTADO_PRE_ADJUDICACION_OBSOLETO), false);
assert('ESTADOS_XML[PRE] es el anuncio previo', ESTADOS_XML[CODIGO_ESTADO_XML.PRE], ESTADO.ANUNCIO_PREVIO);
assert('El texto «anuncio previo» de la ficha es el mismo estado que el código PRE',
  ESTADOS_HTML['anuncio previo'], ESTADOS_XML[CODIGO_ESTADO_XML.PRE]);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: derivarEstado
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: derivarEstado');

const HOY = new Date().toISOString().split('T')[0];
const FECHA_ANTIGUA = '2000-01-01';
const SIN_DATOS = Object.freeze({ estadoXml: null, adjudicatario: null, fechaAdjudicacion: null, fechaFormalizacion: null, fechaPublicacion: null });

/** Casos: datos (sobre SIN_DATOS) y estado esperado */
const CASOS_DERIVAR = Object.freeze([
  { caso: 'ANUL → anulado', datos: { estadoXml: CODIGO_ESTADO_XML.ANUL }, esperado: ESTADO.ANULADO },
  { caso: 'RES → resuelto aun con formalización', datos: { estadoXml: CODIGO_ESTADO_XML.RES, fechaFormalizacion: HOY }, esperado: ESTADO.RESUELTO },
  { caso: 'fecha de formalización → formalizado', datos: { fechaFormalizacion: HOY }, esperado: ESTADO.FORMALIZADO },
  { caso: 'adjudicatario y fecha de adjudicación → adjudicado', datos: { adjudicatario: 'Empresa SL', fechaAdjudicacion: HOY }, esperado: ESTADO.ADJUDICADO },
  { caso: 'ADJ → adjudicado', datos: { estadoXml: CODIGO_ESTADO_XML.ADJ }, esperado: ESTADO.ADJUDICADO },
  { caso: 'PRE → anuncio previo', datos: { estadoXml: CODIGO_ESTADO_XML.PRE }, esperado: ESTADO.ANUNCIO_PREVIO },
  { caso: 'EV → en_evaluacion', datos: { estadoXml: CODIGO_ESTADO_XML.EV }, esperado: ESTADO.EN_EVALUACION },
  { caso: 'PUB publicado hoy → en_licitacion', datos: { estadoXml: CODIGO_ESTADO_XML.PUB, fechaPublicacion: HOY }, esperado: ESTADO.EN_LICITACION },
  { caso: 'PUB publicado hace años → posiblemente_resuelto', datos: { estadoXml: CODIGO_ESTADO_XML.PUB, fechaPublicacion: FECHA_ANTIGUA }, esperado: ESTADO.POSIBLEMENTE_RESUELTO },
  { caso: 'sin código → en_licitacion', datos: {}, esperado: ESTADO.EN_LICITACION },
  { caso: 'código desconocido → en_licitacion', datos: { estadoXml: 'XXX' }, esperado: ESTADO.EN_LICITACION },
]);
for (const { caso, datos, esperado } of CASOS_DERIVAR) {
  assert(caso, derivarEstado({ ...SIN_DATOS, ...datos }), esperado);
}

const estadoPre = derivarEstado({ ...SIN_DATOS, estadoXml: CODIGO_ESTADO_XML.PRE });
assert('El estado derivado de PRE coincide con su estado_xml', estadoPre, ESTADOS_XML[CODIGO_ESTADO_XML.PRE]);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: copias de los estados en el frontend
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: estados en el frontend (src/web)');

for (const idioma of ['es', 'en']) {
  const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
  assertDeep(`locales/${idioma}.json: claves de estados == ESTADOS_VALIDOS`, ordenados(Object.keys(locale.estados)), estadosValidosOrdenados);
}

/**
 * Cuerpo (entre los delimitadores) de una declaración del código fuente.
 * @param {string} codigo
 * @param {RegExp} patron - Con un grupo de captura para el cuerpo
 * @returns {string} El cuerpo, o '' si no se encuentra
 */
function cuerpoDe(codigo, patron) {
  const encontrado = codigo.match(patron);
  return encontrado ? encontrado[1] : '';
}

const codigoApp = fs.readFileSync(APP_JS, 'utf-8');
const clavesClase = [...cuerpoDe(codigoApp, /const CLASE_ESTADO = Object\.freeze\(\{([^}]*)\}\)/).matchAll(/^\s*(\w+):/gm)].map(m => m[1]);
assertDeep('app.js: claves de CLASE_ESTADO == ESTADOS_VALIDOS', ordenados(clavesClase), estadosValidosOrdenados);
assertDeep('app.js: CLASE_ESTADO sigue el orden de ESTADOS_VALIDOS (es el orden del selector)', clavesClase, [...ESTADOS_VALIDOS]);

assert('app.js: ORDEN_ESTADOS sale de las claves de CLASE_ESTADO',
  /const ORDEN_ESTADOS = Object\.freeze\(Object\.keys\(CLASE_ESTADO\)\);/.test(codigoApp), true);

terminar();
