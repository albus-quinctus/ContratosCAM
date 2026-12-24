/**
 * scripts/_qa-procedimientos.js
 *
 * Suite de tests de los procedimientos de adjudicación: la tabla de PLACSP
 * (lib/procedimientos.js) contra la lista oficial de CODICE, copiada en
 * tests/fixtures/codice/, la traducción de códigos (lib/traducir-codigo.js)
 * y la corrección de los procedimientos guardados con la tabla antigua
 * (lib/correccion-procedimientos.js y scripts/corregir-procedimientos.js, que
 * se ejecuta de verdad sobre una copia de los scripts en una carpeta temporal,
 * sin tocar los datos del proyecto).
 *
 * Uso: node scripts/_qa-procedimientos.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { XMLParser } from 'fast-xml-parser';
import { PROCEDIMIENTO, PROCEDIMIENTOS_PLACSP, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { traducirCodigo } from './lib/traducir-codigo.js';
import { CODIGO_POR_ETIQUETA_ANTIGUA, corregirProcedimiento, corregirProcedimientos } from './lib/correccion-procedimientos.js';
import { CAMPO_ORIGEN } from './lib/integrar-lote.js';
import { FUENTE } from './lib/fuentes.js';
import { TIPO_CARGA } from './lib/almacen-contratos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Copia de la lista oficial de procedimientos de CODICE */
const LISTA_CODICE = path.join(__dirname, '../tests/fixtures/codice/SyndicationTenderingProcessCode-2.13.gc');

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

/**
 * Códigos de la lista oficial con su nombre en español.
 * @returns {Record<string, string>}
 */
function leerListaCodice() {
  const xml = new XMLParser({ ignoreAttributes: false }).parse(fs.readFileSync(LISTA_CODICE, 'utf-8'));
  const valor = (fila, columna) => fila.Value.find(v => v['@_ColumnRef'] === columna).SimpleValue;
  return Object.fromEntries(xml['gc:CodeList'].SimpleCodeList.Row.map(fila => [String(valor(fila, 'code')), valor(fila, 'nombre')]));
}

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
  const lista = leerListaCodice();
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

  const contratos = ['negociado_sin_publicidad', 'negociado', 'negociado', 'abierto', null].map((p, i) => almacenado(p, { id: `qa-${i}` }));
  const primera = corregirProcedimientos(contratos);
  assert('corrige todos los que lo necesitan', primera.corregidos, 4);
  assertDeep('…con el recuento por etiqueta antigua',
    primera.cambios.map(c => [c.antes, c.codigo, c.despues, c.total]),
    [['negociado_sin_publicidad', '9', PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, 1], ['negociado', '3', PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, 2], ['abierto', '1', PROCEDIMIENTO.ABIERTO, 1]]);
  assert('conserva todos los contratos, en el mismo orden', primera.contratos.map(c => c.id).join(','), contratos.map(c => c.id).join(','));
  assert('no modifica los contratos que recibe', contratos[0].procedimiento, 'negociado_sin_publicidad');
  const segunda = corregirProcedimientos(primera.contratos);
  assert('una segunda pasada no cambia nada', segunda.corregidos, 0);
  assertDeep('…y deja los contratos igual', segunda.contratos, primera.contratos);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: scripts/corregir-procedimientos.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: corregir-procedimientos.js');

{
  const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(RAIZ, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(RAIZ, 'scripts'), { recursive: true });
  const publicado = path.join(RAIZ, 'data/processed/contratos');
  const trabajo = path.join(RAIZ, 'data/trabajo/contratos');
  const ejecutar = (args = []) => spawnSync(process.execPath, [path.join(RAIZ, 'scripts/corregir-procedimientos.js'), ...args], { cwd: RAIZ, encoding: 'utf-8' });

  const contratos = [
    almacenado('negociado_sin_publicidad', { id: 'qa-1' }),
    almacenado('negociado', { id: 'qa-2' }),
    almacenado('negociado', { id: 'qa-3', fuente: FUENTE.TED, fuentes: [FUENTE.TED] }),
  ];
  fs.mkdirSync(publicado, { recursive: true });
  fs.writeFileSync(path.join(publicado, '2026.json'), JSON.stringify(contratos), 'utf-8');
  fs.writeFileSync(path.join(publicado, 'indice.json'),
    JSON.stringify({ total: contratos.length, archivos: [{ anio: '2026', archivo: '2026.json', total: contratos.length }], cargas: [] }), 'utf-8');

  const simulacion = ejecutar();
  assert('sin --confirmar termina sin errores', simulacion.status, 0);
  assert('…dice cuántos contratos cambian', simulacion.stdout.includes('A modificar: 2'), true);
  assert('…y no escribe nada', fs.existsSync(trabajo), false);
  assert('con --dry-run tampoco escribe', [ejecutar(['--dry-run', '--confirmar=2']).status, fs.existsSync(trabajo)].join(), '0,false');
  assert('un número que no coincide se rechaza', ejecutar(['--confirmar=3']).status, 1);
  assert('…sin escribir nada', fs.existsSync(trabajo), false);

  assert('con el número exacto termina sin errores', ejecutar(['--confirmar=2']).status, 0);
  const corregidos = JSON.parse(fs.readFileSync(path.join(trabajo, '2026.json'), 'utf-8'));
  assertDeep('corrige en la copia de trabajo los de PLACSP y deja el de TED',
    corregidos.map(c => [c.procedimiento, c.procedimiento_codigo ?? null]),
    [[PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, '9'], [PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, '3'], ['negociado', null]]);
  const carga = JSON.parse(fs.readFileSync(path.join(trabajo, 'indice.json'), 'utf-8')).cargas.at(-1);
  assertDeep('anota la corrección en el registro de cargas', [carga.tipo, carga.modificados], [TIPO_CARGA.CORRECCION, 2]);
  assert('no toca lo publicado', JSON.parse(fs.readFileSync(path.join(publicado, '2026.json'), 'utf-8'))[0].procedimiento, 'negociado_sin_publicidad');
  const repeticion = ejecutar(['--confirmar=2']);
  assertDeep('repetirla no cambia nada', [repeticion.status, repeticion.stdout.includes('No hay procedimientos que corregir')], [0, true]);
}

terminar();
