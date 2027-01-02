/**
 * scripts/_qa-correcciones.js
 *
 * Suite de tests de las correcciones de los contratos almacenados: el registro
 * de scripts/correcciones/, cómo se aplica cada una y scripts/corregir-datos.js,
 * que se ejecuta de verdad sobre una copia de los scripts en una carpeta
 * temporal, sin tocar los datos del proyecto.
 *
 * Uso: node scripts/_qa-correcciones.js
 */

import fs from 'fs';
import path from 'path';
import {
  CORRECCIONES, PATRON_CORRECCION, CAMPO_ID, ID_POR_MOTIVO_ANTERIOR, idsAplicados, aplicarCorreccion,
} from './correcciones/index.js';
import { FICHERO_DATOS } from './correcciones/009-relectura-ted.js';
import { FICHERO_CONTRASTADOS } from './correcciones/014-lotes-sin-numero.js';
import { PROCEDIMIENTO } from './lib/procedimientos.js';
import { CODIGO_ESTADO_XML, ESTADO, ESTADOS_TED, ESTADOS_XML, derivarEstado } from './lib/estados.js';
import { FUENTE } from './lib/fuentes.js';
import { TIPO_CARGA } from './lib/almacen-contratos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno, publicarEnEntorno } from './lib/entorno-temporal.js';

const ID_PLACSP = '001-procedimientos-placsp';
const ID_TED = '002-procedimientos-ted';
const ID_ESTADO_XML = '003-estado-xml-pre-adjudicado';
/** Los contratos de prueba no llevan tipo: la 004 no modifica ninguno, pero se anota */
const ID_TIPOS = '004-tipos-contrato';
/** Los contratos de corregir-datos.js no llevan duración: la 005 tampoco modifica ninguno */
const ID_DURACION = '005-duracion-cero-meses';
/** Los textos de los contratos de corregir-datos.js están limpios: la 006 no modifica ninguno */
const ID_LIMPIEZA = '006-limpieza-textos';
/** Los contratos de corregir-datos.js no llevan lotes ni importes: la 007 y la 008 no modifican ninguno */
const ID_SUMA_LOTES = '007-importe-suma-de-lotes';
const ID_IVA = '008-importe-iva-incoherente';
/** Los contratos de corregir-datos.js no llevan número de publicación: la 009 no modifica ninguno */
const ID_RELECTURA = '009-relectura-ted';
/** Los contratos de corregir-datos.js no llevan NIF: la 010 no modifica ninguno */
const ID_NIF_PERSONA = '010-nif-persona-fuente';
/** Los contratos de corregir-datos.js no llevan CPV: la 011 no modifica ninguno */
const ID_CPV = '011-cpv-cero-inicial';
/** Los contratos de corregir-datos.js de TED no llevan expediente del DOUE: la 012 no modifica ninguno */
const ID_EXPEDIENTE_TED = '012-expediente-ted';
/** Los contratos de corregir-datos.js no llevan lotes: la 013 no modifica ninguno */
const ID_LOTES_REPETIDOS = '013-lotes-repetidos';
/** Los contratos de corregir-datos.js no llevan lotes: la 014 no modifica ninguno */
const ID_LOTES_SIN_NUMERO = '014-lotes-sin-numero';
/** Los contratos de corregir-datos.js no llevan lotes: la 015 no modifica ninguno */
const ID_UTE_REPETIDAS = '015-ute-repetidas';
/** Los contratos de corregir-datos.js no llevan lotes: la 016 no modifica ninguno */
const ID_ADJUDICATARIO_LOTE = '016-adjudicatario-primer-lote';

/** Valor de estado_xml que corrige la 003 */
const ESTADO_XML_PRE_ANTIGUO = 'pre_adjudicacion';
const ESTADO_XML_PRE = ESTADOS_XML[CODIGO_ESTADO_XML.PRE];

const correccion = id => CORRECCIONES.find(c => c.id === id);

/**
 * Contrato almacenado de prueba.
 * @param {string|null} procedimiento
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

const deTed = (procedimiento, cambios = {}) => almacenado(procedimiento, { fuente: FUENTE.TED, fuentes: [FUENTE.TED], ...cambios });

// ─────────────────────────────────────────────────────────────────────────────
// Tests: el registro de correcciones
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: registro de correcciones');

{
  const ids = CORRECCIONES.map(c => c.id);
  assert('todo id sigue el patrón NNN-nombre', ids.every(id => PATRON_CORRECCION.test(`${id}.js`)), true);
  assertDeep('se aplican en el orden de su número', ids, [...ids].sort());
  assertDeep('las tres primeras son 001 a 003', ids.slice(0, 3), [ID_PLACSP, ID_TED, ID_ESTADO_XML]);
  assert('todas tienen motivo y sus tres funciones', CORRECCIONES.every(c => typeof c.motivo === 'string' && c.motivo.length > 0
    && [c.corregir, c.cambio, c.describir].every(f => typeof f === 'function')), true);
  assert('cada una tiene un motivo distinto', new Set(CORRECCIONES.map(c => c.motivo)).size, CORRECCIONES.length);
  assert('cada motivo anterior es el de la corrección a la que apunta',
    Object.entries(ID_POR_MOTIVO_ANTERIOR).every(([motivo, id]) => correccion(id)?.motivo === motivo), true);
  assertDeep('los motivos anteriores son los de procedimientos y la limpieza de textos',
    Object.values(ID_POR_MOTIVO_ANTERIOR), [ID_PLACSP, ID_TED, ID_LIMPIEZA]);
}

console.log('\n📋 Tests: idsAplicados()');

{
  const [motivoPlacsp] = Object.keys(ID_POR_MOTIVO_ANTERIOR);
  const carga = (cambios) => ({ tipo: TIPO_CARGA.CORRECCION, fecha: '2026-10-01', ...cambios });
  assertDeep('reconoce una carga por su id', [...idsAplicados([carga({ [CAMPO_ID]: ID_ESTADO_XML })])], [[ID_ESTADO_XML, '2026-10-01']]);
  assertDeep('reconoce una carga anterior por su motivo', [...idsAplicados([carga({ motivo: motivoPlacsp })])], [[ID_PLACSP, '2026-10-01']]);
  assertDeep('reconoce como 006 la carga anterior de la limpieza de textos',
    [...idsAplicados([carga({ motivo: correccion(ID_LIMPIEZA).motivo })])], [[ID_LIMPIEZA, '2026-10-01']]);
  assertDeep('ignora otras correcciones y otros tipos de carga', [...idsAplicados([
    carga({ motivo: 'Limpieza de textos' }),
    { tipo: TIPO_CARGA.INTEGRACION, fecha: '2026-10-01', motivo: motivoPlacsp },
  ])], []);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: cómo se aplica cada corrección
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: aplicarCorreccion() con los procedimientos de PLACSP');

{
  const placsp = correccion(ID_PLACSP);
  const contratos = ['negociado_sin_publicidad', 'negociado', 'negociado', 'abierto', null].map((p, i) => almacenado(p, { id: `qa-${i}` }));
  const primera = aplicarCorreccion(contratos, placsp);
  assert('corrige todos los que lo necesitan', primera.modificados, 4);
  assertDeep('…con el recuento por etiqueta antigua',
    primera.cambios.map(c => [c.antes, c.codigo, c.despues, c.total]),
    [['negociado_sin_publicidad', '9', PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, 1], ['negociado', '3', PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, 2], ['abierto', '1', PROCEDIMIENTO.ABIERTO, 1]]);
  assert('conserva todos los contratos, en el mismo orden', primera.contratos.map(c => c.id).join(','), contratos.map(c => c.id).join(','));
  assert('no modifica los contratos que recibe', contratos[0].procedimiento, 'negociado_sin_publicidad');
  const segunda = aplicarCorreccion(primera.contratos, placsp);
  assert('una segunda pasada no cambia nada', segunda.modificados, 0);
  assertDeep('…y deja los contratos igual', segunda.contratos, primera.contratos);
  assertDeep('describe cada fila', primera.cambios.map(placsp.describir), [
    `negociado_sin_publicidad (código 9) → ${PROCEDIMIENTO.ABIERTO_SIMPLIFICADO}`,
    `negociado (código 3) → ${PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD}`,
    'abierto (código 1) solo se añade el código',
  ]);
}

console.log('\n📋 Tests: aplicarCorreccion() con los procedimientos de TED');

{
  const ted = correccion(ID_TED);
  const contratos = [PROCEDIMIENTO.ABIERTO, PROCEDIMIENTO.ABIERTO, 'negociado', PROCEDIMIENTO.RESTRINGIDO].map((p, i) => deTed(p, { id: `qa-ted-${i}` }));
  const primera = aplicarCorreccion(contratos, ted);
  assert('corrige todos los que lo necesitan', primera.modificados, 3);
  assertDeep('…con el recuento por etiqueta antigua y sus códigos de TED',
    primera.cambios.map(c => [c.antes, c.codigo, c.despues, c.total]),
    [['abierto', 'TED 1/A/B/C/E/F/G/T/V/Z', null, 2], ['negociado', 'TED 3/4', null, 1]]);
  assert('no modifica los contratos que recibe', contratos[0].procedimiento, PROCEDIMIENTO.ABIERTO);
  assert('una segunda pasada no cambia lo ya corregido', aplicarCorreccion(primera.contratos, ted).modificados, 0);
  assert('describe la fila sin procedimiento', ted.describir(primera.cambios[1]), 'negociado (código TED 3/4) → sin procedimiento');
}

console.log('\n📋 Tests: corrección del estado XML pre adjudicado');

{
  const estadoXml = correccion(ID_ESTADO_XML);
  const antiguo = almacenado(null, { estado_xml: ESTADO_XML_PRE_ANTIGUO });
  const corregido = estadoXml.corregir(antiguo);
  assert('pasa al valor vigente del código PRE', corregido.estado_xml, ESTADO_XML_PRE);
  assert('conserva el orden de los campos', Object.keys(corregido).join(), Object.keys(antiguo).join());
  assert('no modifica el contrato que recibe', antiguo.estado_xml, ESTADO_XML_PRE_ANTIGUO);
  assert('no toca el valor vigente', estadoXml.corregir(corregido), null);
  assert('no toca un contrato sin estado_xml', estadoXml.corregir(almacenado(null)), null);
  assertDeep('…con el recuento', aplicarCorreccion([antiguo, antiguo, corregido], estadoXml).cambios,
    [{ antes: ESTADO_XML_PRE_ANTIGUO, despues: ESTADO_XML_PRE, total: 2 }]);
}

console.log('\n📋 Tests: corrección de la duración de 0 meses');

{
  const duracion = correccion(ID_DURACION);
  const cero = almacenado(null, { duracion_meses: 0, num_lotes: null });
  const corregido = duracion.corregir(cero);
  assert('0 meses pasa a no constar', corregido.duracion_meses, null);
  assert('no añade campos ni cambia su orden', Object.keys(corregido).join(), Object.keys(cero).join());
  assert('no modifica el contrato que recibe', cero.duracion_meses, 0);
  assert('una segunda pasada no lo cambia', duracion.corregir(corregido), null);
  assert('no toca una duración de 1 mes', duracion.corregir(almacenado(null, { duracion_meses: 1 })), null);
  assert('no toca un contrato sin el campo', duracion.corregir(almacenado(null)), null);
  const pasada = aplicarCorreccion([cero, cero, corregido], duracion);
  assert('cuenta los que cambian', pasada.modificados, 2);
  assertDeep('…con el recuento', pasada.cambios, [{ antes: 0, despues: null, total: 2 }]);
  assert('describe la fila', duracion.describir(pasada.cambios[0]), '0 meses → sin duración');
}

console.log('\n📋 Tests: corrección del importe que era solo el del primer lote');

{
  const sumaLotes = correccion(ID_SUMA_LOTES);
  const lote = (numero, importe, importe_iva) => ({ lote: numero, importe, importe_iva });
  const conLotes = (lotes, cambios = {}) => almacenado(null, { importe: 100, importe_iva: 121, lotes, ...cambios });
  const lotes = [lote('1', 100, 121), lote('2', 50, 60.5)];
  const primerLote = conLotes(lotes);
  const corregido = sumaLotes.corregir(primerLote);
  assertDeep('pasa a la suma de los lotes, también con IVA', [corregido.importe, corregido.importe_iva], [150, 181.5]);
  assert('no añade campos ni cambia su orden', Object.keys(corregido).join(), Object.keys(primerLote).join());
  assert('no modifica el contrato que recibe', primerLote.importe, 100);
  assert('una segunda pasada no lo cambia', sumaLotes.corregir(corregido), null);
  assert('el IVA no consta si falta el de algún lote',
    sumaLotes.corregir(conLotes([lote('1', 100, 121), lote('2', 50, null)])).importe_iva, null);
  assert('no toca un IVA que no era el del primer lote', sumaLotes.corregir(conLotes(lotes, { importe_iva: 200 })).importe_iva, 200);
  const sinCambios = [
    ['sin importe', conLotes(lotes, { importe: null })],
    ['sin lotes', conLotes(null)],
    ['con un solo lote', conLotes([lotes[0]])],
    ['con un lote sin número', conLotes([lotes[0], lote(null, 50, 60.5)])],
    ['con números repetidos', conLotes([lotes[0], lote('1', 50, 60.5)])],
    ['cuyo importe no es el del primer lote', conLotes(lotes, { importe: 90 })],
    ['cuya suma no pasa del margen de redondeo', conLotes([lotes[0], lote('2', 1, 1.21)])],
  ];
  for (const [caso, contrato] of sinCambios) {
    assert(`no toca un contrato ${caso}`, sumaLotes.corregir(contrato), null);
  }
  const pasada = aplicarCorreccion([primerLote, primerLote, corregido], sumaLotes);
  assert('cuenta los que cambian', pasada.modificados, 2);
  assert('describe la fila', sumaLotes.describir(pasada.cambios[0]),
    'importe → suma de los lotes; el importe con IVA pasa a la suma de los lotes');
}

console.log('\n📋 Tests: corrección del importe con IVA menor que el importe');

{
  const iva = correccion(ID_IVA);
  const incoherente = almacenado(null, { importe: 1000, importe_iva: 20 });
  const corregido = iva.corregir(incoherente);
  assert('el importe con IVA pasa a no constar', corregido.importe_iva, null);
  assert('conserva el importe', corregido.importe, 1000);
  assert('no añade campos ni cambia su orden', Object.keys(corregido).join(), Object.keys(incoherente).join());
  assert('no modifica el contrato que recibe', incoherente.importe_iva, 20);
  assert('una segunda pasada no lo cambia', iva.corregir(corregido), null);
  assert('admite el margen de redondeo', iva.corregir(almacenado(null, { importe: 1000, importe_iva: 900 })), null);
  assert('no toca un contrato sin importe', iva.corregir(almacenado(null, { importe: null, importe_iva: 20 })), null);
  assert('describe la fila', iva.describir(iva.cambio(incoherente)), 'importe con IVA 20 → sin importe con IVA');
}

console.log('\n📋 Tests: corrección de los anuncios de TED releídos');

{
  const relectura = correccion(ID_RELECTURA);
  const anuncios = Object.entries(JSON.parse(fs.readFileSync(FICHERO_DATOS, 'utf-8')));
  const [numero, releido] = anuncios.find(([, valores]) => valores.adjudicatario && valores.organismo);
  const guardado = deTed(null, {
    ted_publication_number: numero,
    objeto: `Contrato TED ${numero}`,
    organismo: 'Organismo ya normalizado',
    criterios_adjudicacion: null,
    adjudicatario: null,
    fecha_adjudicacion: '2016-01-01',
  });
  const corregido = relectura.corregir(guardado);
  assertDeep('sustituye el título, el adjudicatario y la fecha por los releídos',
    [corregido.objeto, corregido.adjudicatario, corregido.fecha_adjudicacion],
    [releido.objeto, releido.adjudicatario, releido.fecha_adjudicacion]);
  assert('rellena un hueco', corregido.criterios_adjudicacion, releido.criterios_adjudicacion);
  assert('no pisa un organismo ya guardado', corregido.organismo, guardado.organismo);
  assert('no modifica el contrato que recibe', guardado.adjudicatario, null);
  assert('una segunda pasada no lo cambia', relectura.corregir(corregido), null);
  assert('no toca un contrato de PLACSP', relectura.corregir({ ...guardado, fuente: FUENTE.PLACSP }), null);
  assert('no toca un anuncio que no se ha releído', relectura.corregir({ ...guardado, ted_publication_number: 'qa' }), null);
  assert('describe la fila', relectura.describir(relectura.cambio(guardado)),
    'valores releídos del anuncio; el adjudicatario se rellena');

  const normalizado = { ...guardado, adjudicatario: 'Nombre ya normalizado', adjudicatario_original: releido.adjudicatario_original };
  assert('conserva el nombre normalizado si el original no cambia',
    relectura.corregir(normalizado).adjudicatario, normalizado.adjudicatario);
  assert('…y lo cuenta como que no cambia', relectura.describir(relectura.cambio(normalizado)),
    'valores releídos del anuncio; el adjudicatario no cambia');
  const otroOriginal = { ...normalizado, adjudicatario_original: 'Otro original' };
  assert('lo sustituye si el original cambia', relectura.corregir(otroOriginal).adjudicatario, releido.adjudicatario);
  const [sinAdjudicatario] = anuncios.find(([, valores]) => valores.adjudicatario_original === null && valores.adjudicatario === null);
  const vaciado = relectura.corregir({ ...otroOriginal, ted_publication_number: sinAdjudicatario });
  assertDeep('lo vacía si el original releído es null y el guardado no',
    [vaciado.adjudicatario, vaciado.adjudicatario_original], [null, null]);
}

console.log('\n📋 Tests: corrección de los CPV sin el cero inicial');

{
  const cpv = correccion(ID_CPV);
  const origenObjeto = { fuente: FUENTE.PLACSP, fecha_actualizacion: '2026-01-01' };
  const sinCero = almacenado(null, {
    cpv: '9134000',
    cpv_descripcion: 'Productos químicos',
    origen_campos: { cpv_descripcion: origenObjeto, objeto: origenObjeto },
  });
  const corregido = cpv.corregir(sinCero);
  assertDeep('completa el código a 8 cifras y pone la descripción de su división',
    [corregido.cpv, corregido.cpv_descripcion], ['09134000', 'Productos petrolíferos y combustibles']);
  assertDeep('…que deja de venir de otra versión', corregido.origen_campos, { objeto: origenObjeto });
  assert('sin más campos de otra versión, se quita origen_campos',
    'origen_campos' in cpv.corregir({ ...sinCero, origen_campos: { cpv_descripcion: origenObjeto } }), false);
  assert('no modifica el contrato que recibe', sinCero.cpv, '9134000');
  assert('una segunda pasada no lo cambia', cpv.corregir(corregido), null);
  assert('no toca un contrato sin CPV', cpv.corregir(almacenado(null)), null);
}

console.log('\n📋 Tests: corrección de los expedientes de TED que eran la referencia del DOUE');

{
  const expediente = correccion(ID_EXPEDIENTE_TED);
  const conReferencia = almacenado(null, {
    fuente: FUENTE.TED, expediente: '2016/S 094-169487', ted_publication_number: '239313-2016',
  });
  const corregido = expediente.corregir(conReferencia);
  assertDeep('la referencia pasa a su campo y el expediente es el número de publicación',
    [corregido.expediente, corregido.ted_referencia_anuncio_anterior], ['239313-2016', '2016/S 094-169487']);
  assert('no modifica el contrato que recibe', conReferencia.expediente, '2016/S 094-169487');
  assert('una segunda pasada no lo cambia', expediente.corregir(corregido), null);
  assert('no toca un expediente del comprador', expediente.corregir({ ...conReferencia, expediente: '300/2018/01370' }), null);
  assert('no toca un contrato de PLACSP', expediente.corregir({ ...conReferencia, fuente: FUENTE.PLACSP }), null);
}

console.log('\n📋 Tests: corrección de los NIF de persona física publicados por la fuente');

{
  const nifPersona = correccion(ID_NIF_PERSONA);
  // DNI inventado, con un cero de más y tapado en parte con X
  const conCero = '012345678Z';
  const tapado = 'XXX4567XX';
  const sucio = almacenado(null, {
    nif_adjudicatario: conCero,
    entity_id: tapado,
    lotes: [{ nif_adjudicatario: tapado }, { nif_adjudicatario: 'B78949799' }],
  });
  const corregido = nifPersona.corregir(sucio);
  assertDeep('enmascara el NIF con cero y el entity_id, y vacía el tapado por la fuente',
    [corregido.nif_adjudicatario, corregido.entity_id, corregido.lotes.map(l => l.nif_adjudicatario)],
    ['***4567**', '***4567**', [null, 'B78949799']]);
  assert('no modifica el contrato que recibe', sucio.nif_adjudicatario, conCero);
  assert('una segunda pasada no lo cambia', nifPersona.corregir(corregido), null);
  assert('no toca un contrato sin esos campos', nifPersona.corregir(almacenado(null)), null);
  assert('describe la fila sin mostrar ningún valor', nifPersona.describir(nifPersona.cambio(sucio)),
    'nif_adjudicatario, entity_id, lotes[].nif_adjudicatario');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: scripts/corregir-datos.js
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Copia de los scripts en una carpeta temporal con unos contratos publicados.
 * @param {object[]} contratos
 * @param {object[]} [cargas]
 */
async function crearEntorno(contratos, cargas) {
  const raiz = crearEntornoTemporal();
  const publicado = path.join(raiz, 'data/processed/contratos');
  const trabajo = path.join(raiz, 'data/trabajo/contratos');
  await publicarEnEntorno(raiz, contratos, cargas);
  const leer = (dir, archivo) => JSON.parse(fs.readFileSync(path.join(dir, archivo), 'utf-8'));
  return {
    raiz,
    trabajo,
    ejecutar: (args = []) => ejecutarEnEntorno(raiz, 'corregir-datos.js', args),
    publicados: () => leer(publicado, '2026.json'),
    corregidos: () => leer(trabajo, '2026.json'),
    cargas: () => leer(trabajo, 'indice.json').cargas,
  };
}

console.log('\n📋 Tests: corrección de los lotes repetidos');

{
  const repetidos = correccion(ID_LOTES_REPETIDOS);
  const lote = (numero, importe, importeIva, cambios = {}) => (
    { lote: numero, adjudicatario: 'Empresa SL', importe, importe_iva: importeIva, ...cambios });
  const conLotes = (lotes, importe, importeIva) => almacenado(null, { importe, importe_iva: importeIva, lotes });

  const inflado = conLotes([lote('1', 100, 121), lote('2', 50, 60.5), lote('2', 50, 60.5, { adjudicatario: 'EMPRESA, S.L.' })], 200, 242);
  const corregido = repetidos.corregir(inflado);
  assertDeep('quita la repetida y deja de sumarla, también con IVA',
    [corregido.lotes.length, corregido.importe, corregido.importe_iva], [2, 150, 181.5]);
  assert('no modifica el contrato que recibe', inflado.lotes.length, 3);
  assert('una segunda pasada no cambia nada', repetidos.corregir(corregido), null);
  assert('describe la fila', repetidos.describir(repetidos.cambio(inflado)),
    'placsp: se quitan las adjudicaciones repetidas; el importe pasa a la suma sin repeticiones');

  const unico = repetidos.corregir(conLotes([lote('1', 100, 121), lote('1', 100, 121)], 200, 242));
  assertDeep('con una sola adjudicación no quedan lotes', [unico.lotes, unico.importe], [null, 100]);

  const soloPrimero = repetidos.corregir(conLotes([lote('1', 100, 121), lote('2', 50, 60.5), lote('2', 50, 60.5)], 100, 121));
  assertDeep('si el importe era solo el del primer lote, pasa a ser la suma', [soloPrimero.importe, soloPrimero.importe_iva], [150, 181.5]);

  const sinImporte = repetidos.corregir(conLotes([lote('1', 100, 121), lote('1', 100, 121), lote('2', null, null)], 200, 242));
  assert('un lote sin importe no impide corregir la suma', sinImporte.importe, 100);

  assert('no toca un importe que no sale de los lotes',
    repetidos.corregir(conLotes([lote('1', 100, 121), lote('1', 100, 121)], 900, null)).importe, 900);
  for (const [caso, lotes] of [
    ['sin lotes', null],
    ['sin número de lote', [lote(null, 100, 121), lote(null, 100, 121)]],
    ['con otro importe', [lote('1', 100, 121), lote('1', 90, 108.9)]],
    ['con otra empresa', [lote('1', 100, 121), lote('1', 100, 121, { adjudicatario: 'Otra SL' })]],
  ]) {
    assert(`no cambia un contrato ${caso}`, repetidos.corregir(conLotes(lotes, 200, 242)), null);
  }
}

console.log('\n📋 Tests: corrección de las adjudicaciones repetidas sin número de lote');

{
  const sinNumero = correccion(ID_LOTES_SIN_NUMERO);
  const adjudicacion = (cambios = {}) => (
    { lote: null, adjudicatario: 'Empresa SL', importe: 100, importe_iva: 121, fecha_adjudicacion: '2026-09-01', ...cambios });
  const repetido = (cambios = {}, lotes = [adjudicacion(), adjudicacion({ adjudicatario: 'EMPRESA, S.L.' })]) => (
    almacenado(null, { importe: 200, importe_iva: 242, valor_estimado: 150, num_lotes: null, lotes, ...cambios }));

  const corregido = sinNumero.corregir(repetido());
  assertDeep('si no caben en el valor estimado, queda una, también con IVA',
    [corregido.lotes, corregido.importe, corregido.importe_iva], [null, 100, 121]);
  assert('una segunda pasada no cambia nada', sinNumero.corregir(corregido), null);
  assert('describe la fila', sinNumero.describir(sinNumero.cambio(repetido())),
    'placsp: se quitan las adjudicaciones repetidas; el importe pasa a la suma sin repeticiones');

  for (const [caso, contrato] of [
    ['cuya suma cabe en el valor estimado', repetido({ valor_estimado: 200 })],
    ['cuya adjudicación sola no cabe en el valor estimado', repetido({ valor_estimado: 50 })],
    ['sin valor estimado', repetido({ valor_estimado: null })],
    ['con lotes declarados', repetido({ num_lotes: 2 })],
    ['con número de lote', repetido({}, [adjudicacion({ lote: '1' }), adjudicacion({ lote: '1' })])],
    ['con otra fecha', repetido({}, [adjudicacion(), adjudicacion({ fecha_adjudicacion: '2026-09-02' })])],
    ['con alguna adjudicación distinta', repetido({}, [adjudicacion(), adjudicacion(), adjudicacion({ importe: 90 })])],
  ]) {
    assert(`no cambia un contrato ${caso}`, sinNumero.corregir(contrato), null);
  }

  const [contrastado] = JSON.parse(fs.readFileSync(FICHERO_CONTRASTADOS, 'utf8'));
  const lotesContrastados = [adjudicacion({ importe: contrastado.importe }), adjudicacion({ importe: contrastado.importe })];
  const enTed = id => repetido({ id, valor_estimado: null }, lotesContrastados);
  assert('quita la repetida de un contrato contrastado en TED', sinNumero.corregir(enTed(contrastado.id)).lotes, null);
  assert('…pero no de otro con las mismas adjudicaciones', sinNumero.corregir(enTed('qa-otro')), null);
  assert('…ni de él si su importe ya no es el contrastado',
    sinNumero.corregir(repetido({ id: contrastado.id, valor_estimado: null })), null);
}

console.log('\n📋 Tests: corrección de las UTE publicadas dos veces');

{
  const utes = correccion(ID_UTE_REPETIDAS);
  // Nombres reales: 132/2024/00205, 300/2023/00719 y 300/2022/00034
  const SUELTA = 'FERROVIAL CONSTRUCCIÓN, S.A. y FCC CONSTRUCCION, S.A.';
  const FORMAL = 'FCC CONSTRUCCION S.A. Y FERROVIAL CONSTRUCCION S.A., UNIÓN TEMPORAL DE EMPRESAS, abreviadamente UTE PASEO VERDE DEL SUROESTE LOTE 1';
  const adjudicacion = (adjudicatario, cambios = {}) => (
    { lote: null, adjudicatario, nif_adjudicatario: null, importe: 100, importe_iva: 121, ...cambios });
  const conLotes = (lotes, cambios = {}) => almacenado(null, {
    adjudicatario: lotes[0].adjudicatario, importe: 100 * lotes.length, importe_iva: 121 * lotes.length,
    num_lotes: null, lotes, ...cambios,
  });

  const repetido = conLotes([adjudicacion(SUELTA), adjudicacion(FORMAL)]);
  const corregido = utes.corregir(repetido);
  assertDeep('queda la formal, también como adjudicatario, y se suma una vez',
    [corregido.adjudicatario, corregido.lotes, corregido.importe, corregido.importe_iva], [FORMAL, null, 100, 121]);
  assert('no modifica el contrato que recibe', repetido.adjudicatario, SUELTA);
  assert('una segunda pasada no cambia nada', utes.corregir(corregido), null);

  const porLote = utes.corregir(conLotes([
    adjudicacion('MATINSA - INDITEC', { lote: '6' }),
    adjudicacion('UTE MATINSA -INDITEC (UTE PARQUES MADRID LOTE 6)', { lote: '6' }),
    adjudicacion('GRUPORAGA, S.A.', { lote: '7' }),
  ], { num_lotes: 7 }));
  assertDeep('con número de lote, aunque el contrato declare lotes',
    [porLote.lotes.map(l => l.lote), porLote.importe], [['6', '7'], 200]);

  const [deLaUte, conY, conGuion] = ['UTE ACME - BETA', 'ACME, S.A. y BETA, S.L.', 'ACME, S.A. - BETA, S.L.'];
  assert('de tres copias sin lote queda la formal',
    utes.corregir(conLotes([deLaUte, conY, conGuion].map(nombre => adjudicacion(nombre)))).adjudicatario, deLaUte);
  assertDeep('…y sola',
    utes.corregir(conLotes([conY, conGuion, deLaUte].map(nombre => adjudicacion(nombre)))).importe, 100);

  // Reales: 644f961f15d0 (lote 2) y c2b93257dbf3 (lote 1)
  for (const [caso, formal, suelta] of [
    ['con texto tras la forma jurídica', 'UTE DRAGADOS SA- ACCIONA CONSTRUCCION SA SOTERRAMIENTO A-5',
      'DRAGADOS, S.A. Y ACCIONA CONSTRUCCIÓN, S.A., UNIÓN TEMPORAL DE EMPRESAS, abreviadamente UTE SOTERRAMIENTO A-5 LOTE 2'],
    ['con «conjunta y solidariamente»', 'UTE PREZERO - GYOCIVIL - TEDAGUA (UTE JARDINES DEL RETIRO)',
      'UTE PREZERO - GYOCIVIL - TEDAGUA CONJUNTA Y SOLIDARIAMENTE'],
  ]) {
    assert(`reconoce a los mismos socios ${caso}`,
      utes.corregir(conLotes([formal, suelta].map(nombre => adjudicacion(nombre, { lote: '1' })))).importe, 100);
  }

  for (const [caso, contrato] of [
    ['con un socio más en la UTE', conLotes([adjudicacion('UTE ACME, S.A. - BETA, S.L. - GAMMA, S.L.'), adjudicacion(conY)])],
    ['con empresas que solo comparten palabras', conLotes([
      adjudicacion('UTE OBRAS Y SERVICIOS TAGA, S.A. - MADRID OBRAS, S.L.'), adjudicacion('OBRAS, S.A. y MADRID, S.L.')])],
    ['con otro importe', conLotes([adjudicacion(SUELTA), adjudicacion(FORMAL, { importe: 90 })])],
    ['en lotes distintos', conLotes([adjudicacion(SUELTA, { lote: '1' }), adjudicacion(FORMAL, { lote: '2' })])],
    ['sin número y con lotes declarados', conLotes([adjudicacion(SUELTA), adjudicacion(FORMAL)], { num_lotes: 2 })],
    ['sin número y con el mismo nombre', conLotes([adjudicacion(FORMAL), adjudicacion(FORMAL)])],
    ['sin que ningún nombre diga UTE', conLotes([adjudicacion(SUELTA), adjudicacion('FCC CONSTRUCCION SA - FERROVIAL CONSTRUCCION SA')])],
    ['de empresas distintas', conLotes([adjudicacion(SUELTA), adjudicacion('UTE DRAGADOS, S.A. - ACCIONA CONSTRUCCIÓN, S.A.')])],
    ['con un apodo que no nombra a las empresas', conLotes([adjudicacion(SUELTA), adjudicacion('UTE PUENTE VENTAS')])],
  ]) {
    assert(`no cambia un contrato ${caso}`, utes.corregir(contrato), null);
  }
}

console.log('\n📋 Tests: corrección del adjudicatario cuando el primer lote está sin adjudicar');

{
  const adjudicatarioLote = correccion(ID_ADJUDICATARIO_LOTE);
  const desierto = { lote: '1', adjudicatario: null, nif_adjudicatario: null, fecha_adjudicacion: '2026-08-01' };
  const conEmpresa = {
    lote: '2', adjudicatario: 'ACME, S.L.', nif_adjudicatario: 'B00000000', fecha_adjudicacion: '2026-09-10', pyme: true,
  };
  const conLotes = (lotes, cambios = {}) => almacenado(null, {
    estado: ESTADO.EN_EVALUACION, estado_xml: ESTADO.EN_EVALUACION, adjudicatario: null, nif_adjudicatario: null,
    fecha_adjudicacion: desierto.fecha_adjudicacion, importe: 100, lotes, ...cambios,
  });

  const sinAdjudicatario = conLotes([desierto, conEmpresa]);
  const corregido = adjudicatarioLote.corregir(sinAdjudicatario);
  assertDeep('copia la adjudicación del primer lote con empresa',
    [corregido.adjudicatario, corregido.adjudicatario_original, corregido.nif_adjudicatario,
      corregido.fecha_adjudicacion, corregido.adjudicatario_pyme],
    ['ACME, S.L.', 'ACME, S.L.', 'B00000000', '2026-09-10', true]);
  assertDeep('recalcula el estado y no toca el importe ni los lotes',
    [corregido.estado, corregido.importe, corregido.lotes], [ESTADO.ADJUDICADO, 100, sinAdjudicatario.lotes]);
  assert('no modifica el contrato que recibe', sinAdjudicatario.adjudicatario, null);
  assert('una segunda pasada no cambia nada', adjudicatarioLote.corregir(corregido), null);
  assert('pide resolver las entidades', adjudicatarioLote.requiereResolver, true);
  assert('describe el cambio de estado', adjudicatarioLote.describir(adjudicatarioLote.cambio(sinAdjudicatario)),
    `${FUENTE.PLACSP}: gana el adjudicatario de su primer lote con empresa; `
    + `el estado pasa de ${ESTADO.EN_EVALUACION} a ${ESTADO.ADJUDICADO}`);

  for (const [caso, cambios, estado] of [
    ['resuelto y sin estado_codigo', { estado: ESTADO.RESUELTO, estado_xml: ESTADO.RESUELTO }, ESTADO.RESUELTO],
    ['anulado', { estado: ESTADO.ANULADO, estado_xml: ESTADO.ANULADO }, ESTADO.ANULADO],
    ['formalizado', { fecha_formalizacion: '2026-09-20' }, ESTADO.FORMALIZADO],
  ]) {
    assert(`un contrato ${caso} queda con el estado de una carga nueva`,
      adjudicatarioLote.corregir(conLotes([desierto, conEmpresa], cambios)).estado, estado);
  }

  // Sin fecha de adjudicación, el estado depende del código que se recupere
  const sinFecha = { ...conEmpresa, fecha_adjudicacion: null };
  const comoTransform = (contrato, estadoXml) => derivarEstado({
    estadoXml, adjudicatario: sinFecha.adjudicatario, fechaPublicacion: contrato.fecha_publicacion,
  });

  // En TED, estado_codigo es el tipo de documento y el estado sale de ESTADOS_TED
  for (const tipoDocumento of ['3', '7']) {
    const codigo = ESTADOS_TED[tipoDocumento];
    const deTedConLotes = conLotes([desierto, sinFecha], {
      fuente: FUENTE.TED, fuentes: [FUENTE.TED], estado_xml: ESTADOS_XML[codigo], estado_codigo: tipoDocumento,
    });
    assert(`un contrato de TED ${ESTADOS_XML[codigo]} queda con el estado de una carga nueva`,
      adjudicatarioLote.corregir(deTedConLotes).estado, comoTransform(deTedConLotes, codigo));
  }

  const desconocido = conLotes([desierto, sinFecha], {
    estado_xml: 'XYZ', estado_codigo: 'XYZ', fecha_publicacion: '2020-01-01',
  });
  assertDeep('un estado_xml desconocido, guardado tal cual, se trata como en una carga nueva',
    [adjudicatarioLote.corregir(desconocido).estado, adjudicatarioLote.corregir(desconocido).estado_xml],
    [comoTransform(desconocido, 'XYZ'), 'XYZ']);

  for (const [caso, contrato] of [
    ['con adjudicatario', conLotes([desierto, conEmpresa], { adjudicatario: 'BETA, S.L.' })],
    ['sin lotes', conLotes(null)],
    ['sin ningún lote con empresa', conLotes([desierto, { ...desierto, lote: '2' }])],
  ]) {
    assert(`no cambia un contrato ${caso}`, adjudicatarioLote.corregir(contrato), null);
  }
}

console.log('\n📋 Tests: corrección de la limpieza de textos');

{
  const limpieza = correccion(ID_LIMPIEZA);
  const sucio = almacenado(null, { objeto: 'Uno&#xD;dos', lotes: [{ adjudicatario: 'A  B' }, { adjudicatario: 'C  D' }] });
  const limpio = almacenado(null, { objeto: 'Uno dos' });
  const pasada = aplicarCorreccion([sucio, sucio, limpio], limpieza);
  assert('cuenta los que cambian', pasada.modificados, 2);
  assertDeep('…con el recuento por campos, sin repetir los de varios lotes', pasada.cambios,
    [{ campos: ['objeto', 'lotes[].adjudicatario'], total: 2 }]);
  assert('describe la fila', limpieza.describir(pasada.cambios[0]), 'objeto, lotes[].adjudicatario');
  assert('no modifica el contrato que recibe', sucio.objeto, 'Uno&#xD;dos');
  assert('una segunda pasada no cambia nada', aplicarCorreccion(pasada.contratos, limpieza).modificados, 0);
}

console.log('\n📋 Tests: corregir-datos.js con --solo');

{
  const entorno = await crearEntorno([
    almacenado('negociado_sin_publicidad', { id: 'qa-1' }),
    almacenado('negociado', { id: 'qa-2' }),
    deTed('negociado', { id: 'qa-3' }),
  ]);
  const { ejecutar, trabajo } = entorno;
  const soloPlacsp = `--solo=${ID_PLACSP}`;
  const soloTed = `--solo=${ID_TED}`;

  const simulacion = ejecutar([soloPlacsp]);
  assert('sin --confirmar termina sin errores', simulacion.status, 0);
  assert('…dice cuántos contratos cambian', simulacion.stdout.includes('A modificar: 2'), true);
  assert('…solo de la corrección elegida', simulacion.stdout.includes(ID_TED), false);
  assert('…y no escribe nada', fs.existsSync(trabajo), false);
  assert('con --dry-run tampoco escribe', [ejecutar([soloPlacsp, '--dry-run', '--confirmar=2']).status, fs.existsSync(trabajo)].join(), '0,false');
  assert('un número que no coincide se rechaza', ejecutar([soloPlacsp, '--confirmar=3']).status, 1);
  assert('…sin escribir nada', fs.existsSync(trabajo), false);

  assert('con el número exacto termina sin errores', ejecutar([soloPlacsp, '--confirmar=2']).status, 0);
  assertDeep('corrige en la copia de trabajo los de PLACSP y deja el de TED',
    entorno.corregidos().map(c => [c.procedimiento, c.procedimiento_codigo ?? null]),
    [[PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, '9'], [PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, '3'], ['negociado', null]]);
  const carga = entorno.cargas().at(-1);
  assertDeep('anota la corrección en el registro de cargas',
    [carga.tipo, carga[CAMPO_ID], carga.modificados], [TIPO_CARGA.CORRECCION, ID_PLACSP, 2]);
  assert('no toca lo publicado', entorno.publicados()[0].procedimiento, 'negociado_sin_publicidad');
  const repeticion = ejecutar([soloPlacsp, '--confirmar=2']);
  assertDeep('repetirla no cambia nada', [repeticion.status, repeticion.stdout.includes('ya se aplicó'), entorno.cargas().length], [0, true, 1]);

  assert('una --solo desconocida se rechaza', ejecutar(['--solo=otra']).status, 1);
  const simulacionTed = ejecutar([soloTed]);
  assertDeep('TED: dice cuántos cambian, sin escribir',
    [simulacionTed.status, simulacionTed.stdout.includes('A modificar: 1'), simulacionTed.stdout.includes('sin procedimiento: 1'), entorno.cargas().length],
    [0, true, true, 1]);
  assert('TED: con el número exacto termina sin errores', ejecutar([soloTed, '--confirmar=1']).status, 0);
  const corregidosTed = entorno.corregidos();
  assertDeep('TED: anula el de TED y deja los de PLACSP',
    corregidosTed.map(c => c.procedimiento), [PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, null]);

  // Lo que integre después la tabla vigente no se distingue de lo antiguo
  corregidosTed[2].procedimiento = PROCEDIMIENTO.ABIERTO;
  fs.writeFileSync(path.join(trabajo, '2026.json'), JSON.stringify(corregidosTed), 'utf-8');
  const repeticionTed = ejecutar([soloTed, '--confirmar=1']);
  assertDeep('TED: no se aplica dos veces',
    [repeticionTed.status, repeticionTed.stdout.includes('ya se aplicó')], [0, true]);
  assert('…tampoco al aplicar todas las pendientes', ejecutar(['--confirmar=0']).status, 0);
  assert('…y no toca lo integrado después', entorno.corregidos()[2].procedimiento, PROCEDIMIENTO.ABIERTO);
}

console.log('\n📋 Tests: corregir-datos.js con --solo y correcciones anteriores pendientes');

{
  const entorno = await crearEntorno([deTed('negociado', { id: 'qa-1' })]);
  const rechazada = entorno.ejecutar([`--solo=${ID_ESTADO_XML}`, '--confirmar=0']);
  assert('se rechaza', rechazada.status, 1);
  assert('…nombra las pendientes anteriores', rechazada.stderr.includes(`${ID_PLACSP}, ${ID_TED}`), true);
  assert('…y no escribe nada', fs.existsSync(entorno.trabajo), false);
}

console.log('\n📋 Tests: corregir-datos.js con una corrección que pide resolver');

{
  const entorno = await crearEntorno([almacenado(null, { id: 'qa-1' })]);
  const ID_QA = '999-qa-resolver';
  fs.writeFileSync(path.join(entorno.raiz, 'scripts/correcciones', `${ID_QA}.js`),
    `export default { motivo: 'qa', requiereResolver: true, corregir: c => (c.objeto === 'qa' ? null : { ...c, objeto: 'qa' }),
      cambio: () => ({}), describir: () => 'qa' };`, 'utf-8');

  const aplicada = entorno.ejecutar(['--confirmar=1']);
  assert('termina sin errores', aplicada.status, 0);
  assert('…y avisa de que hay que ejecutar resolve antes de validar',
    aplicada.stdout.includes('npm run resolve && npm run validate') && aplicada.stdout.includes(ID_QA), true);
}

console.log('\n📋 Tests: corregir-datos.js con todas las pendientes');

{
  // qa-1 lo cambian dos correcciones
  const entorno = await crearEntorno([
    almacenado('negociado_sin_publicidad', { id: 'qa-1', estado_xml: ESTADO_XML_PRE_ANTIGUO }),
    almacenado('negociado', { id: 'qa-2' }),
    deTed(PROCEDIMIENTO.ABIERTO, { id: 'qa-3' }),
    almacenado(null, { id: 'qa-4', estado_xml: ESTADO_XML_PRE_ANTIGUO }),
  ]);
  const { ejecutar, trabajo } = entorno;

  const simulacion = ejecutar();
  assertDeep('simula sin escribir', [simulacion.status, fs.existsSync(trabajo)], [0, false]);
  assert('…con los contratos distintos que cambian', simulacion.stdout.includes('--confirmar=4'), true);
  assert('la suma por corrección no sirve como confirmación', ejecutar(['--confirmar=5']).status, 1);
  assert('…y no escribe nada', fs.existsSync(trabajo), false);

  assert('con el número de contratos distintos termina sin errores', ejecutar(['--confirmar=4']).status, 0);
  assertDeep('anota una carga por corrección, en orden',
    entorno.cargas().map(c => [c[CAMPO_ID], c.modificados]), [[ID_PLACSP, 2], [ID_TED, 1], [ID_ESTADO_XML, 2], [ID_TIPOS, 0], [ID_DURACION, 0], [ID_LIMPIEZA, 0], [ID_SUMA_LOTES, 0], [ID_IVA, 0], [ID_RELECTURA, 0], [ID_NIF_PERSONA, 0], [ID_CPV, 0], [ID_EXPEDIENTE_TED, 0], [ID_LOTES_REPETIDOS, 0], [ID_LOTES_SIN_NUMERO, 0], [ID_UTE_REPETIDAS, 0], [ID_ADJUDICATARIO_LOTE, 0]]);
  assertDeep('aplica todas a los contratos',
    entorno.corregidos().map(c => [c.procedimiento, c.estado_xml ?? null]), [
      [PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, ESTADO_XML_PRE],
      [PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, null],
      [null, null],
      [null, ESTADO_XML_PRE],
    ]);
  assert('no toca lo publicado', entorno.publicados()[0].estado_xml, ESTADO_XML_PRE_ANTIGUO);
  const repeticion = ejecutar(['--confirmar=4']);
  assertDeep('repetir no hace nada',
    [repeticion.status, repeticion.stdout.includes('No hay correcciones pendientes'), entorno.cargas().length], [0, true, CORRECCIONES.length]);
}

console.log('\n📋 Tests: corregir-datos.js con una pendiente que no modifica nada');

{
  const entorno = await crearEntorno([almacenado('negociado', { id: 'qa-1' })]);

  assert('se confirma con el número de las que sí modifican', entorno.ejecutar(['--confirmar=1']).status, 0);
  assertDeep('…y se anota también',
    entorno.cargas().map(c => [c[CAMPO_ID], c.modificados, c.cambios.length]),
    [[ID_PLACSP, 1, 1], [ID_TED, 0, 0], [ID_ESTADO_XML, 0, 0], [ID_TIPOS, 0, 0], [ID_DURACION, 0, 0], [ID_LIMPIEZA, 0, 0], [ID_SUMA_LOTES, 0, 0], [ID_IVA, 0, 0], [ID_RELECTURA, 0, 0], [ID_NIF_PERSONA, 0, 0], [ID_CPV, 0, 0], [ID_EXPEDIENTE_TED, 0, 0], [ID_LOTES_REPETIDOS, 0, 0], [ID_LOTES_SIN_NUMERO, 0, 0], [ID_UTE_REPETIDAS, 0, 0], [ID_ADJUDICATARIO_LOTE, 0, 0]]);
}

console.log('\n📋 Tests: corregir-datos.js cuando ninguna pendiente modifica contratos');

{
  const contratos = [almacenado(null, { id: 'qa-1' }), deTed(null, { id: 'qa-2' })];
  const entorno = await crearEntorno(contratos);
  const { ejecutar, trabajo } = entorno;
  const ids = CORRECCIONES.map(c => c.id);

  const simulacion = ejecutar();
  assertDeep('simula sin escribir', [simulacion.status, fs.existsSync(trabajo)], [0, false]);
  assert('…lista las pendientes', simulacion.stdout.includes(`(${ids.join(', ')})`), true);
  assert('…y pide --confirmar=0', simulacion.stdout.includes('--confirmar=0'), true);
  assert('…sin darlas por aplicadas', simulacion.stdout.includes('No hay correcciones pendientes'), false);
  assert('un número que no coincide se rechaza', ejecutar(['--confirmar=1']).status, 1);
  assert('…sin escribir nada', fs.existsSync(trabajo), false);

  assert('con --confirmar=0 termina sin errores', ejecutar(['--confirmar=0']).status, 0);
  assertDeep('anota una carga por corrección, sin cambios',
    entorno.cargas().map(c => [c.tipo, c[CAMPO_ID], c.modificados, c.cambios]),
    ids.map(id => [TIPO_CARGA.CORRECCION, id, 0, []]));
  assertDeep('…y no cambia los contratos', entorno.corregidos(), contratos);
  const repeticion = ejecutar(['--confirmar=0']);
  assertDeep('repetir dice que no hay pendientes',
    [repeticion.status, repeticion.stdout.includes('No hay correcciones pendientes'), entorno.cargas().length], [0, true, ids.length]);

  const integrados = [...contratos, deTed(PROCEDIMIENTO.ABIERTO, { id: 'qa-3' })];
  fs.writeFileSync(path.join(trabajo, '2026.json'), JSON.stringify(integrados), 'utf-8');
  assert('después no toca un abierto de TED integrado',
    [ejecutar([`--solo=${ID_TED}`, '--confirmar=1']).status, ejecutar(['--confirmar=1']).status, entorno.corregidos()[2].procedimiento].join(),
    `0,0,${PROCEDIMIENTO.ABIERTO}`);
}

console.log('\n📋 Tests: corregir-datos.js con la carga anterior de PLACSP');

{
  const [motivoPlacsp] = Object.keys(ID_POR_MOTIVO_ANTERIOR);
  const entorno = await crearEntorno([
    almacenado('negociado', { id: 'qa-1', estado_xml: ESTADO_XML_PRE_ANTIGUO }),
    deTed(PROCEDIMIENTO.ABIERTO, { id: 'qa-2' }),
  ], [{ tipo: TIPO_CARGA.CORRECCION, fecha: '2026-10-01', motivo: motivoPlacsp, modificados: 1 }]);

  const simulacion = entorno.ejecutar();
  assert('da la 001 por aplicada', simulacion.stdout.includes('aplicada el 2026-10-01 (reconocida por su motivo)'), true);
  assert('aplica las demás', entorno.ejecutar(['--confirmar=2']).status, 0);
  assertDeep('…sin tocar las etiquetas de PLACSP',
    entorno.corregidos().map(c => [c.procedimiento, c.estado_xml ?? null]), [['negociado', ESTADO_XML_PRE], [null, null]]);
  assertDeep('…y anota solo las que aplica', entorno.cargas().slice(1).map(c => c[CAMPO_ID]), [ID_TED, ID_ESTADO_XML, ID_TIPOS, ID_DURACION, ID_LIMPIEZA, ID_SUMA_LOTES, ID_IVA, ID_RELECTURA, ID_NIF_PERSONA, ID_CPV, ID_EXPEDIENTE_TED, ID_LOTES_REPETIDOS, ID_LOTES_SIN_NUMERO, ID_UTE_REPETIDAS, ID_ADJUDICATARIO_LOTE]);
}

console.log('\n📋 Tests: corregir-datos.js con la carga anterior de la limpieza de textos');

{
  const entorno = await crearEntorno([almacenado(null, { id: 'qa-1', objeto: 'Uno&#xD;dos' })],
    [{ tipo: TIPO_CARGA.CORRECCION, fecha: '2026-10-01', motivo: correccion(ID_LIMPIEZA).motivo, modificados: 1 }]);

  const simulacion = entorno.ejecutar([`--solo=${ID_LIMPIEZA}`]);
  assertDeep('da la 006 por aplicada y no la repite',
    [simulacion.status, simulacion.stdout.includes('ya se aplicó el 2026-10-01'), fs.existsSync(entorno.trabajo)], [0, true, false]);
}

terminar();
