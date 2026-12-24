/**
 * scripts/_qa-procedimientos.js
 *
 * Suite de tests de los procedimientos de adjudicación: las tablas de PLACSP
 * y de TED (lib/procedimientos.js) contra sus listas oficiales, CODICE y
 * PR_PROC, copiadas en tests/fixtures/codice/ y tests/fixtures/ted/, la
 * traducción de códigos (lib/traducir-codigo.js) y la corrección de un
 * contrato guardado con las tablas antiguas
 * (lib/correccion-procedimientos.js, lib/correccion-procedimientos-ted.js).
 * Las correcciones sobre todos los contratos se prueban en
 * scripts/_qa-correcciones.js.
 *
 * Uso: node scripts/_qa-procedimientos.js
 */

import { PROCEDIMIENTO, PROCEDIMIENTOS_PLACSP, PROCEDIMIENTOS_TED, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { traducirCodigo } from './lib/traducir-codigo.js';
import { CODIGO_POR_ETIQUETA_ANTIGUA, corregirProcedimiento } from './lib/correccion-procedimientos.js';
import {
  DEDUCCION_POR_ETIQUETA_ANTIGUA, PROCEDIMIENTOS_TED_ANTIGUA, corregirProcedimientoTed,
} from './lib/correccion-procedimientos-ted.js';
import { CAMPO_ORIGEN } from './lib/integrar-lote.js';
import { CAMPO_CODIGO } from './lib/origen-campos.js';
import { FUENTE } from './lib/fuentes.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/**
 * Lo que se espera de cada código de la lista oficial: su nombre en la lista
 * y el procedimiento con que se guarda.
 */
const ESPERADO_POR_CODIGO = Object.freeze({
  '1': { nombre: 'Abierto', procedimiento: PROCEDIMIENTO.ABIERTO },
  '2': { nombre: 'Restringido', procedimiento: PROCEDIMIENTO.RESTRINGIDO },
  '3': { nombre: 'Negociado sin publicidad', procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD },
  '4': { nombre: 'Negociado con publicidad', procedimiento: PROCEDIMIENTO.NEGOCIADO_CON_PUBLICIDAD },
  '5': { nombre: 'Diálogo competitivo', procedimiento: PROCEDIMIENTO.DIALOGO_COMPETITIVO },
  '6': { nombre: 'Contrato menor', procedimiento: PROCEDIMIENTO.MENOR },
  '7': { nombre: 'Derivado de acuerdo marco', procedimiento: PROCEDIMIENTO.BASADO_ACUERDO_MARCO },
  '8': { nombre: 'Concurso de proyectos', procedimiento: PROCEDIMIENTO.CONCURSO_PROYECTOS },
  '9': { nombre: 'Abierto simplificado', procedimiento: PROCEDIMIENTO.ABIERTO_SIMPLIFICADO },
  '10': { nombre: 'Asociación para la innovación', procedimiento: PROCEDIMIENTO.ASOCIACION_INNOVACION },
  '11': { nombre: 'Derivado de asociación para la innovación', procedimiento: PROCEDIMIENTO.DERIVADO_ASOCIACION_INNOVACION },
  '12': { nombre: 'Basado en un sistema dinámico de adquisición', procedimiento: PROCEDIMIENTO.SISTEMA_DINAMICO },
  '13': { nombre: 'Licitación con negociación', procedimiento: PROCEDIMIENTO.LICITACION_CON_NEGOCIACION },
  '14': { nombre: 'Abierto simplificado abreviado', procedimiento: PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_ABREVIADO },
  '100': { nombre: 'Normas internas', procedimiento: PROCEDIMIENTO.NORMAS_INTERNAS },
  '999': { nombre: 'Otros', procedimiento: PROCEDIMIENTO.OTROS },
});

/** Lo mismo para la lista PR_PROC de TED (null: el código no dice el procedimiento) */
const ESPERADO_POR_CODIGO_TED = Object.freeze({
  '1': { nombre: 'Procedimiento abierto', procedimiento: PROCEDIMIENTO.ABIERTO },
  '2': { nombre: 'Procedimiento restringido', procedimiento: PROCEDIMIENTO.RESTRINGIDO },
  '3': { nombre: 'Procedimiento restringido acelerado', procedimiento: PROCEDIMIENTO.RESTRINGIDO },
  '4': { nombre: 'Procedimiento negociado', procedimiento: PROCEDIMIENTO.NEGOCIADO },
  '6': { nombre: 'Procedimiento negociado acelerado', procedimiento: PROCEDIMIENTO.NEGOCIADO_CON_PUBLICIDAD },
  '8': { nombre: 'Otra', procedimiento: PROCEDIMIENTO.OTROS },
  '9': { nombre: 'No procede', procedimiento: null },
  'A': { nombre: 'Adjudicación directa', procedimiento: PROCEDIMIENTO.OTROS },
  'B': { nombre: 'Procedimiento de licitación con negociación', procedimiento: PROCEDIMIENTO.LICITACION_CON_NEGOCIACION },
  'C': { nombre: 'Diálogo competitivo', procedimiento: PROCEDIMIENTO.DIALOGO_COMPETITIVO },
  'E': { nombre: 'Procedimiento de adjudicación de concesión', procedimiento: PROCEDIMIENTO.OTROS },
  'F': { nombre: 'Adjudicación de concesión sin anuncio previo de concesión', procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD },
  'G': { nombre: 'Asociación para la innovación', procedimiento: PROCEDIMIENTO.ASOCIACION_INNOVACION },
  'T': { nombre: 'Procedimiento negociado sin convocatoria de licitación', procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD },
  'V': { nombre: 'Adjudicación de contrato sin publicación previa', procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD },
  'Z': { nombre: 'Sin especificar', procedimiento: null },
});

/** Ordena textos como números (los códigos de CODICE) */
const porCodigo = (a, b) => Number(a) - Number(b);

/**
 * Contrato almacenado de prueba.
 * @param {string} procedimiento
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(procedimiento, cambios = {}) {
  return {
    id: `qa-${procedimiento}`,
    expediente: `QA-${procedimiento}`,
    procedimiento,
    estado: 'adjudicado',
    fuente: FUENTE.PLACSP,
    fuentes: [FUENTE.PLACSP],
    fecha_publicacion: '2026-09-01',
    fecha_actualizacion: '2026-10-05T07:00:00.000Z',
    ...cambios,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: la tabla de PLACSP contra la lista oficial
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: PROCEDIMIENTOS_PLACSP contra la lista CODICE 2.13');

{
  const lista = leerCopia(LISTA.PROCEDIMIENTOS_PLACSP);
  assertDeep('la tabla tiene exactamente los códigos de la lista oficial',
    Object.keys(PROCEDIMIENTOS_PLACSP).sort(porCodigo), Object.keys(lista).sort(porCodigo));
  assertDeep('la lista oficial tiene los códigos que se esperan',
    Object.keys(lista).sort(porCodigo), Object.keys(ESPERADO_POR_CODIGO).sort(porCodigo));
  for (const [codigo, { nombre, procedimiento }] of Object.entries(ESPERADO_POR_CODIGO)) {
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
    assert(`código ${codigo}: se guarda como ${procedimiento}`, PROCEDIMIENTOS_PLACSP[codigo], procedimiento);
  }
  assert('cada código tiene un procedimiento distinto',
    new Set(Object.values(PROCEDIMIENTOS_PLACSP)).size, Object.keys(PROCEDIMIENTOS_PLACSP).length);
  assert('todo procedimiento de la tabla es válido',
    Object.values(PROCEDIMIENTOS_PLACSP).every(p => PROCEDIMIENTOS_VALIDOS.includes(p)), true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: la tabla de TED contra la lista oficial
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: PROCEDIMIENTOS_TED contra la lista PR_PROC de TED');

{
  const lista = leerCopia(LISTA.PROCEDIMIENTOS_TED);
  assertDeep('la tabla tiene exactamente los códigos de la lista oficial',
    Object.keys(PROCEDIMIENTOS_TED).sort(), Object.keys(lista).sort());
  assertDeep('la lista oficial tiene los códigos que se esperan',
    Object.keys(lista).sort(), Object.keys(ESPERADO_POR_CODIGO_TED).sort());
  for (const [codigo, { nombre, procedimiento }] of Object.entries(ESPERADO_POR_CODIGO_TED)) {
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
    assert(`código ${codigo}: se guarda como ${procedimiento}`, PROCEDIMIENTOS_TED[codigo], procedimiento);
  }
  assert('todo procedimiento de la tabla es válido o null',
    Object.values(PROCEDIMIENTOS_TED).every(p => p === null || PROCEDIMIENTOS_VALIDOS.includes(p)), true);
  assert('no pone abierto por defecto: solo el código 1 es abierto',
    Object.keys(PROCEDIMIENTOS_TED).filter(c => PROCEDIMIENTOS_TED[c] === PROCEDIMIENTO.ABIERTO).join(), '1');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: traducción de códigos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: traducirCodigo()');

{
  const desconocidos = {};
  assert('traduce un código conocido', traducirCodigo(PROCEDIMIENTOS_PLACSP, '9', desconocidos), PROCEDIMIENTO.ABIERTO_SIMPLIFICADO);
  assert('…también uno nuevo de la 2.13', traducirCodigo(PROCEDIMIENTOS_PLACSP, '14', desconocidos), PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_ABREVIADO);
  assert('sin código no hay valor', traducirCodigo(PROCEDIMIENTOS_PLACSP, null, desconocidos), null);
  assert('un código desconocido no se inventa', traducirCodigo(PROCEDIMIENTOS_PLACSP, '15', desconocidos), null);
  traducirCodigo(PROCEDIMIENTOS_PLACSP, '15', desconocidos);
  assert('…ni lo confunde con una propiedad del objeto', traducirCodigo(PROCEDIMIENTOS_PLACSP, 'toString', desconocidos), null);
  assertDeep('…y se anota, con su número de apariciones', desconocidos, { '15': 2, toString: 1 });
  assert('sin dónde anotar, también da null', traducirCodigo(PROCEDIMIENTOS_PLACSP, '15'), null);

  const desconocidosTed = {};
  assert('TED: traduce un código con letra', traducirCodigo(PROCEDIMIENTOS_TED, 'T', desconocidosTed), PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD);
  assert('TED: no recurre a la tabla de PLACSP', traducirCodigo(PROCEDIMIENTOS_TED, '7', desconocidosTed), null);
  assert('TED: «No procede» da null', traducirCodigo(PROCEDIMIENTOS_TED, '9', desconocidosTed), null);
  assertDeep('TED: solo se anota el código que la lista no tiene', desconocidosTed, { '7': 1 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: corrección de los procedimientos guardados
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: corrección de los procedimientos guardados');

{
  const codigos = Object.values(CODIGO_POR_ETIQUETA_ANTIGUA);
  assert('la tabla antigua da un código distinto a cada etiqueta', new Set(codigos).size, codigos.length);
  assert('todo código de la tabla antigua está en la vigente',
    codigos.every(codigo => Object.hasOwn(PROCEDIMIENTOS_PLACSP, codigo)), true);

  // Los dos que se traducirían dos veces si se corrigiera en cadena
  assertDeep('negociado_sin_publicidad (código 9) pasa a abierto simplificado, y no más allá',
    [corregirProcedimiento(almacenado('negociado_sin_publicidad')).procedimiento,
      corregirProcedimiento(almacenado('negociado_sin_publicidad')).procedimiento_codigo],
    [PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, '9']);
  assertDeep('negociado (código 3) pasa a negociado sin publicidad, y no a abierto simplificado',
    [corregirProcedimiento(almacenado('negociado')).procedimiento, corregirProcedimiento(almacenado('negociado')).procedimiento_codigo],
    [PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, '3']);
  assert('menor (código 8) pasa a concurso de proyectos',
    corregirProcedimiento(almacenado('menor')).procedimiento, PROCEDIMIENTO.CONCURSO_PROYECTOS);
  assert('abierto_simplificado_sumario (código 100) pasa a normas internas',
    corregirProcedimiento(almacenado('abierto_simplificado_sumario')).procedimiento, PROCEDIMIENTO.NORMAS_INTERNAS);
  assertDeep('abierto (código 1) se queda igual, pero gana el código',
    [corregirProcedimiento(almacenado('abierto')).procedimiento, corregirProcedimiento(almacenado('abierto')).procedimiento_codigo],
    [PROCEDIMIENTO.ABIERTO, '1']);
  assert('el código queda junto al procedimiento, como en transform.js',
    Object.keys(corregirProcedimiento(almacenado('abierto'))).join(','),
    'id,expediente,procedimiento,procedimiento_codigo,estado,fuente,fuentes,fecha_publicacion,fecha_actualizacion');
  assert('las plataformas agregadas también se corrigen',
    corregirProcedimiento(almacenado('negociado', { fuente: FUENTE.PLACSP_AGREGADAS })).procedimiento, PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD);

  assert('no toca un contrato de TED', corregirProcedimiento(almacenado('negociado', { fuente: FUENTE.TED })), null);
  const versionPlacsp = { fuente: FUENTE.PLACSP, fecha_actualizacion: '2026-10-05T07:00:00.000Z' };
  const deTedConProcedimientoDePlacsp = almacenado('negociado_sin_publicidad', {
    fuente: FUENTE.TED, [CAMPO_ORIGEN]: { procedimiento: versionPlacsp },
  });
  const corregidoDeTed = corregirProcedimiento(deTedConProcedimientoDePlacsp);
  assert('corrige un contrato de TED cuyo procedimiento viene de PLACSP', corregidoDeTed.procedimiento, PROCEDIMIENTO.ABIERTO_SIMPLIFICADO);
  assertDeep('…y anota que el código viene de la misma versión',
    corregidoDeTed[CAMPO_ORIGEN], { procedimiento: versionPlacsp, procedimiento_codigo: versionPlacsp });
  assert('no toca un contrato de PLACSP cuyo procedimiento viene de TED',
    corregirProcedimiento(almacenado('negociado', { [CAMPO_ORIGEN]: { procedimiento: { fuente: FUENTE.TED } } })), null);
  assert('no toca un contrato sin procedimiento', corregirProcedimiento(almacenado(null)), null);
  assert('no toca un contrato que ya tiene el código',
    corregirProcedimiento(almacenado(PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, { procedimiento_codigo: '3' })), null);
  assert('no toca una etiqueta que la tabla antigua no daba',
    corregirProcedimiento(almacenado(PROCEDIMIENTO.CONCURSO_PROYECTOS)), null);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: corrección de los procedimientos de TED guardados
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: corrección de los procedimientos de TED guardados');

{
  const deTed = (procedimiento, cambios = {}) => almacenado(procedimiento, { fuente: FUENTE.TED, fuentes: [FUENTE.TED], ...cambios });

  assert('todo código de la tabla antigua de TED está en la lista oficial',
    Object.keys(PROCEDIMIENTOS_TED_ANTIGUA).every(codigo => Object.hasOwn(PROCEDIMIENTOS_TED, codigo)), true);
  assertDeep('de cada etiqueta antigua, los códigos de los que pudo salir',
    Object.fromEntries(Object.entries(DEDUCCION_POR_ETIQUETA_ANTIGUA).map(([etiqueta, { codigos }]) => [etiqueta, codigos.join()])),
    { abierto: '1,A,B,C,E,F,G,T,V,Z', restringido: '2', negociado: '3,4', negociado_sin_publicidad: '6,9', menor: '8' });
  assertDeep('…y el procedimiento que se deduce, null si los códigos no coinciden',
    Object.fromEntries(Object.entries(DEDUCCION_POR_ETIQUETA_ANTIGUA).map(([etiqueta, { despues }]) => [etiqueta, despues])),
    { abierto: null, restringido: PROCEDIMIENTO.RESTRINGIDO, negociado: null, negociado_sin_publicidad: null, menor: PROCEDIMIENTO.OTROS });
  const sinCodigo = DEDUCCION_POR_ETIQUETA_ANTIGUA.abierto.codigos.filter(c => !Object.hasOwn(PROCEDIMIENTOS_TED_ANTIGUA, c));
  assert('abierto incluye los códigos que la tabla antigua no conocía', sinCodigo.length > 0, true);

  assert('abierto de TED no se puede deducir: pasa a null', corregirProcedimientoTed(deTed(PROCEDIMIENTO.ABIERTO)).procedimiento, null);
  assert('negociado (3 o 4) pasa a null', corregirProcedimientoTed(deTed('negociado')).procedimiento, null);
  assert('negociado sin publicidad (6 o 9) pasa a null', corregirProcedimientoTed(deTed('negociado_sin_publicidad')).procedimiento, null);
  assert('menor (solo el 8) pasa a otros', corregirProcedimientoTed(deTed('menor')).procedimiento, PROCEDIMIENTO.OTROS);
  assert('restringido (solo el 2) se queda igual', corregirProcedimientoTed(deTed(PROCEDIMIENTO.RESTRINGIDO)), null);
  assert('no toca un contrato sin procedimiento', corregirProcedimientoTed(deTed(null)), null);
  assert('no toca uno integrado con la tabla vigente (trae su código)',
    corregirProcedimientoTed(deTed(PROCEDIMIENTO.ABIERTO, { [CAMPO_CODIGO.procedimiento]: '1' })), null);
  assert('no toca un contrato de PLACSP', corregirProcedimientoTed(almacenado(PROCEDIMIENTO.ABIERTO)), null);
  assert('no toca un contrato de TED cuyo procedimiento viene de PLACSP',
    corregirProcedimientoTed(deTed(PROCEDIMIENTO.ABIERTO, { [CAMPO_ORIGEN]: { procedimiento: { fuente: FUENTE.PLACSP } } })), null);
  assert('corrige un contrato de PLACSP cuyo procedimiento viene de TED',
    corregirProcedimientoTed(almacenado(PROCEDIMIENTO.ABIERTO, { [CAMPO_ORIGEN]: { procedimiento: { fuente: FUENTE.TED } } })).procedimiento, null);
  assert('conserva el orden de los campos', Object.keys(corregirProcedimientoTed(deTed(PROCEDIMIENTO.ABIERTO))).join(),
    Object.keys(deTed(PROCEDIMIENTO.ABIERTO)).join());
}

terminar();
