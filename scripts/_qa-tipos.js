/**
 * scripts/_qa-tipos.js
 *
 * Suite de tests de los tipos de contrato: las tablas de PLACSP y de TED
 * (lib/tipos.js) contra sus listas oficiales, SyndicationContractCode y
 * NC_CONTRACT_NATURE, copiadas en tests/fixtures/codice/ y tests/fixtures/ted/,
 * y la corrección de los tipos guardados con las tablas antiguas
 * (scripts/correcciones/004-tipos-contrato.js).
 *
 * Uso: node scripts/_qa-tipos.js
 */

import correccion, { TIPOS_PLACSP_ANTIGUA, TIPO_OTROS_ANTIGUO } from './correcciones/004-tipos-contrato.js';
import { aplicarCorreccion } from './correcciones/index.js';
import { TIPO, TIPOS_VALIDOS, TIPOS_PLACSP, TIPOS_TED } from './lib/tipos.js';
import { traducirCodigo } from './lib/traducir-codigo.js';
import { CAMPO_ORIGEN } from './lib/origen-campos.js';
import { FUENTE } from './lib/fuentes.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/**
 * Lo que se espera de cada código de la lista oficial: su nombre en la lista
 * y el tipo con que se guarda (null: el código no dice el tipo).
 */
const ESPERADO_POR_CODIGO = Object.freeze({
  '1': { nombre: 'Suministros', tipo: TIPO.SUMINISTROS },
  '2': { nombre: 'Servicios', tipo: TIPO.SERVICIOS },
  '3': { nombre: 'Obras', tipo: TIPO.OBRAS },
  '7': { nombre: 'Administrativo especial', tipo: TIPO.ADMINISTRATIVO_ESPECIAL },
  '8': { nombre: 'Privado', tipo: TIPO.PRIVADO },
  '21': { nombre: 'Gestión de Servicios Públicos', tipo: TIPO.GESTION_SERVICIOS_PUBLICOS },
  '22': { nombre: 'Concesión de servicios', tipo: TIPO.CONCESION_SERVICIOS },
  '31': { nombre: 'Concesión de Obras Públicas', tipo: TIPO.CONCESION_OBRAS },
  '32': { nombre: 'Concesión de obras', tipo: TIPO.CONCESION_OBRAS },
  '40': { nombre: 'Colaboración entre el sector público y sector privado', tipo: TIPO.COLABORACION_PUBLICO_PRIVADA },
  '50': { nombre: 'Patrimonial', tipo: TIPO.PATRIMONIAL },
  '999': { nombre: 'Otros', tipo: null },
});

/** Lo mismo para la lista NC_CONTRACT_NATURE de TED */
const ESPERADO_POR_CODIGO_TED = Object.freeze({
  '1': { nombre: 'Obras', tipo: TIPO.OBRAS },
  '2': { nombre: 'Suministros', tipo: TIPO.SUMINISTROS },
  '3': { nombre: 'Contratos combinados', tipo: null },
  '4': { nombre: 'Servicios', tipo: TIPO.SERVICIOS },
  '9': { nombre: 'No procede', tipo: null },
  'Z': { nombre: 'Sin especificar', tipo: null },
});

/** Las dos tablas, con su lista oficial y lo que se espera de ellas */
const TABLAS = Object.freeze([
  { nombre: 'TIPOS_PLACSP', tabla: TIPOS_PLACSP, lista: LISTA.TIPOS_PLACSP, esperado: ESPERADO_POR_CODIGO },
  { nombre: 'TIPOS_TED', tabla: TIPOS_TED, lista: LISTA.TIPOS_TED, esperado: ESPERADO_POR_CODIGO_TED },
]);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: las tablas contra las listas oficiales
// ─────────────────────────────────────────────────────────────────────────────

for (const { nombre: nombreTabla, tabla, lista: id, esperado } of TABLAS) {
  console.log(`\n📋 Tests: ${nombreTabla} contra la lista oficial`);
  const lista = leerCopia(id);
  assertDeep('la tabla tiene exactamente los códigos de la lista oficial',
    Object.keys(tabla).sort(), Object.keys(lista).sort());
  assertDeep('la lista oficial tiene los códigos que se esperan',
    Object.keys(lista).sort(), Object.keys(esperado).sort());
  for (const [codigo, { nombre, tipo }] of Object.entries(esperado)) {
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
    assert(`código ${codigo}: se guarda como ${tipo}`, tabla[codigo], tipo);
  }
  assert('todo tipo de la tabla es un TIPO o null',
    Object.values(tabla).every(t => t === null || Object.values(TIPO).includes(t)), true);
}

console.log('\n📋 Tests: tipos válidos');

{
  const codigosDe = tipo => Object.keys(TIPOS_PLACSP).filter(codigo => TIPOS_PLACSP[codigo] === tipo);
  assertDeep('solo las concesiones de obras (31 y 32) comparten tipo',
    Object.values(TIPO).map(codigosDe).filter(codigos => codigos.length > 1), [['31', '32']]);
  assert('todo TIPO sale de algún código de PLACSP', Object.values(TIPO).every(t => codigosDe(t).length > 0), true);
  assert('ningún código da el tipo antiguo',
    TABLAS.some(({ tabla }) => Object.values(tabla).includes(TIPO_OTROS_ANTIGUO)), false);
  assertDeep('TIPOS_VALIDOS son los de TIPO', TIPOS_VALIDOS, Object.values(TIPO));
  assert('…y el tipo antiguo ya no es válido', TIPOS_VALIDOS.includes(TIPO_OTROS_ANTIGUO), false);
  assert('…sin repetidos', new Set(TIPOS_VALIDOS).size, TIPOS_VALIDOS.length);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: traducción de códigos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: traducción de los códigos de tipo');

{
  const desconocidos = {};
  assert('un código desconocido no se inventa', traducirCodigo(TIPOS_PLACSP, '99', desconocidos), null);
  assert('sin código no hay tipo', traducirCodigo(TIPOS_PLACSP, null, desconocidos), null);
  assertDeep('…y solo se anota el desconocido', desconocidos, { '99': 1 });

  const desconocidosOtros = {};
  assert('PLACSP: «Otros» da null', traducirCodigo(TIPOS_PLACSP, '999', desconocidosOtros), null);
  assertDeep('…sin anotarlo como desconocido', desconocidosOtros, {});

  const desconocidosTed = {};
  assert('TED: «No procede» da null', traducirCodigo(TIPOS_TED, '9', desconocidosTed), null);
  assertDeep('…sin anotarlo como desconocido', desconocidosTed, {});
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: corrección de los tipos guardados
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Contrato almacenado de prueba.
 * @param {string|null} tipo
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(tipo, cambios = {}) {
  return {
    id: `qa-${tipo}`,
    tipo,
    estado: 'adjudicado',
    fuente: FUENTE.PLACSP,
    fecha_actualizacion: '2026-10-05T07:00:00.000Z',
    ...cambios,
  };
}

const deTed = (tipo, cambios = {}) => almacenado(tipo, { fuente: FUENTE.TED, ...cambios });
const tipoYCodigo = contrato => [contrato.tipo, contrato.tipo_codigo];

console.log('\n📋 Tests: corrección 004 de los tipos guardados');

{
  const etiquetas = Object.values(TIPOS_PLACSP_ANTIGUA);
  assert('la tabla antigua de PLACSP da una etiqueta distinta a cada código', new Set(etiquetas).size, etiquetas.length);

  /** Etiqueta antigua de PLACSP → tipo y código corregidos */
  const CORREGIDOS_PLACSP = [
    ['suministros', TIPO.SUMINISTROS, '1'],
    ['servicios', TIPO.SERVICIOS, '2'],
    ['obras', TIPO.OBRAS, '3'],
    ['administrativo_especial', TIPO.ADMINISTRATIVO_ESPECIAL, '7'],
    ['privado', TIPO.PRIVADO, '8'],
    ['concesion_obras', TIPO.GESTION_SERVICIOS_PUBLICOS, '21'],
    ['concesion_servicios', TIPO.CONCESION_OBRAS, '31'],
    ['patrimonial', TIPO.COLABORACION_PUBLICO_PRIVADA, '40'],
    [TIPO_OTROS_ANTIGUO, TIPO.PATRIMONIAL, '50'],
  ];
  for (const fuente of [FUENTE.PLACSP, FUENTE.PLACSP_AGREGADAS]) {
    assertDeep(`${fuente}: cada etiqueta antigua pasa a su tipo, con su código`,
      CORREGIDOS_PLACSP.map(([antes]) => tipoYCodigo(correccion.corregir(almacenado(antes, { fuente })))),
      CORREGIDOS_PLACSP.map(([, tipo, codigo]) => [tipo, codigo]));
  }

  assertDeep('TED: obras y suministros salen de un solo código',
    [TIPO.OBRAS, TIPO.SUMINISTROS].map(tipo => tipoYCodigo(correccion.corregir(deTed(tipo)))),
    [[TIPO.OBRAS, '1'], [TIPO.SUMINISTROS, '2']]);
  assertDeep('TED: servicios (3 o 4) y otros (9 o Z) no se pueden deducir',
    [TIPO.SERVICIOS, TIPO_OTROS_ANTIGUO].map(tipo => tipoYCodigo(correccion.corregir(deTed(tipo)))),
    [[null, null], [null, null]]);

  assert('el código queda junto al tipo',
    Object.keys(correccion.corregir(almacenado(TIPO.OBRAS))).join(), 'id,tipo,tipo_codigo,estado,fuente,fecha_actualizacion');

  const versionPlacsp = { fuente: FUENTE.PLACSP, fecha_actualizacion: '2026-10-05T07:00:00.000Z' };
  assertDeep('el código se anota con la misma versión de origen que el tipo',
    correccion.corregir(deTed(TIPO.OBRAS, { [CAMPO_ORIGEN]: { tipo: versionPlacsp } }))[CAMPO_ORIGEN],
    { tipo: versionPlacsp, tipo_codigo: versionPlacsp });
  assert('un tipo de TED en un contrato de PLACSP usa la tabla de TED',
    correccion.corregir(almacenado(TIPO.SERVICIOS, { [CAMPO_ORIGEN]: { tipo: { fuente: FUENTE.TED } } })).tipo, null);

  assert('no toca un contrato sin tipo', correccion.corregir(almacenado(null)), null);
  assert('no toca un contrato que ya tiene el código',
    correccion.corregir(almacenado(TIPO.PATRIMONIAL, { tipo_codigo: '50' })), null);
  assert('no toca una etiqueta que la tabla antigua no daba',
    correccion.corregir(almacenado(TIPO.GESTION_SERVICIOS_PUBLICOS)), null);
  const original = almacenado(TIPO_OTROS_ANTIGUO);
  correccion.corregir(original);
  assertDeep('no modifica el contrato que recibe', original, almacenado(TIPO_OTROS_ANTIGUO));
}

console.log('\n📋 Tests: aplicarCorreccion() con los tipos');

{
  const contratos = [
    almacenado(TIPO_OTROS_ANTIGUO), almacenado(TIPO_OTROS_ANTIGUO), deTed(TIPO.SERVICIOS), almacenado(TIPO.SERVICIOS),
  ];
  const primera = aplicarCorreccion(contratos, correccion);
  assert('corrige todos los que lo necesitan', primera.modificados, 4);
  assertDeep('…con el recuento de cada cambio', primera.cambios.map(c => `${correccion.describir(c)}: ${c.total}`), [
    `otros (código 50) → ${TIPO.PATRIMONIAL}: 2`,
    'servicios (código TED 3/4) → sin tipo: 1',
    'servicios (código 2) solo se añade el código: 1',
  ]);
  assert('una segunda pasada no cambia nada', aplicarCorreccion(primera.contratos, correccion).modificados, 0);
}

terminar();
