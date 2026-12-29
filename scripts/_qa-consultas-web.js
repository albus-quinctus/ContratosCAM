/**
 * scripts/_qa-consultas-web.js
 *
 * Suite de tests de los scripts que consultan fichas y APIs externas:
 * update-estados.js y enrich-nif.js. Usa un fetch falso: no hace peticiones.
 *
 * Uso: node scripts/_qa-consultas-web.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { actualizarEstados, extraerEstadoDeHTML } from './update-estados.js';
import { enteroDeOpcion } from './lib/argumentos.js';
import { cargarCache, consultasPrevistas, enriquecer, extraerNifDeFicha } from './enrich-nif.js';
import { ESTADO } from './lib/estados.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const HOY = '2026-12-27';
const URL_FICHA = 'https://contrataciondelestado.es/wps/poc?uri=ficha';

/** NIF de prueba con control correcto: dos empresas y un ayuntamiento */
const CIF = 'B78949799';
const OTRO_CIF = 'A28002335';
const CIF_ORGANISMO = 'P2807900B';

const campo = (rotulo, valor) => `<div><span>${rotulo}</span><span>${valor}</span></div>`;

/** Sustituye fetch por uno que responde lo que diga `responder` para cada URL */
function fingirFetch(responder) {
  globalThis.fetch = async url => responder(String(url));
}
const respuesta = (cuerpo, status = 200) => ({
  ok: status < 400, status, text: async () => cuerpo, json: async () => cuerpo,
});
const fallarRed = () => { throw new Error('sin red'); };

// ─────────────────────────────────────────────────────────────────────────────
// Estado de la ficha
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: extraerEstadoDeHTML()');

const CASOS_ESTADO = Object.freeze([
  ['valor en el elemento siguiente', campo('Estado', 'Adjudicada'), ESTADO.ADJUDICADO],
  ['rótulo largo y entidades HTML', campo('Estado de la Licitaci&oacute;n', 'En Evaluaci&oacute;n'), ESTADO.EN_EVALUACION],
  ['rótulo y valor juntos', '<p>Estado: Resuelta</p>', ESTADO.RESUELTO],
  ['un estado mencionado fuera del campo', '<p>Estado de la obra</p><p>La anterior fue anulada</p>', null],
  ['dos estados distintos', campo('Estado', 'Adjudicada') + campo('Estado', 'Anulada'), null],
  ['valor que no es un estado', campo('Estado', 'Pendiente de publicada'), null],
  ['sin campo de estado', '<p>Licitación publicada</p>', null],
]);
for (const [descripcion, html, esperado] of CASOS_ESTADO) {
  assert(descripcion, extraerEstadoDeHTML(html), esperado);
}

console.log('\n📋 Tests: actualizarEstados()');

{
  const contrato = id => ({ id, estado: ESTADO.EN_LICITACION, estado_verificado_en: null, url_origen: `${URL_FICHA}&id=${id}` });
  const contratos = ['cambia', 'igual', 'caida', 'error500', 'ilegible'].map(contrato);
  const fichas = {
    cambia: () => respuesta(campo('Estado', 'Adjudicada')),
    igual: () => respuesta(campo('Estado', 'Publicada')),
    caida: fallarRed,
    error500: () => respuesta('', 500),
    ilegible: () => respuesta('<p>Mantenimiento</p>'),
  };
  fingirFetch(url => fichas[url.split('&id=')[1]]());
  const stats = await actualizarEstados(contratos, { dryRun: false, hoy: HOY, pausaMs: 0 });
  assertDeep('Recuento', stats, { actualizados: 1, sinCambio: 1, noDetectado: 1, errores: 2 });
  assertDeep('Solo se marcan como verificados los estados leídos',
    contratos.map(c => c.estado_verificado_en), [HOY, HOY, null, null, null]);
  assert('Se actualiza el estado', contratos[0].estado, ESTADO.ADJUDICADO);

  const simulados = [contrato('cambia')];
  await actualizarEstados(simulados, { dryRun: true, hoy: HOY, pausaMs: 0 });
  assertDeep('Con dryRun no se modifica nada', simulados, [contrato('cambia')]);
}

assert('enteroDeOpcion lee el número', enteroDeOpcion(['--max=08'], 'max', 1), 8);
assert('enteroDeOpcion usa el valor por defecto', enteroDeOpcion([], 'max', 30), 30);
let errorOpcion = '';
try { enteroDeOpcion(['--max=diez'], 'max', 1); } catch (error) { errorOpcion = error.message; }
assert('enteroDeOpcion rechaza lo que no es un número', errorOpcion.includes('--max'), true);

// ─────────────────────────────────────────────────────────────────────────────
// NIF en la ficha
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: extraerNifDeFicha()');

const CONTRATO_ACME = Object.freeze({ adjudicatario: 'Acme Obras, S.L.', organismo: 'Ayuntamiento de Prueba' });
const RELLENO = '<p>Texto de la ficha sin relación.</p>'.repeat(10);

const CASOS_NIF = Object.freeze([
  ['NIF junto al nombre', campo('Adjudicatario', 'ACME OBRAS SL') + campo('NIF', CIF), CIF],
  ['un solo CIF, lejos del nombre', `${campo('Adjudicatario', 'ACME OBRAS SL')}${RELLENO}${campo('NIF', CIF)}`, null],
  ['un solo CIF sin el nombre', campo('NIF', CIF), null],
  ['el NIF de un organismo', campo('Adjudicatario', 'ACME OBRAS SL') + campo('NIF', CIF_ORGANISMO), null],
  ['el NIF del órgano de contratación', `${campo('Órgano', 'Ayuntamiento de Prueba')}${campo('NIF', OTRO_CIF)}${RELLENO}${campo('Adjudicatario', 'ACME OBRAS SL')}`, null],
  ['dos empresas junto al nombre', campo('Adjudicatario', 'ACME OBRAS SL') + campo('NIF', CIF) + campo('NIF', OTRO_CIF), null],
  ['control erróneo', campo('Adjudicatario', 'ACME OBRAS SL') + campo('NIF', 'B78949790'), null],
  ['el nombre de otra sociedad que empieza igual', campo('Adjudicatario', 'ACME OBRAS SLU') + campo('NIF', CIF), null],
]);
for (const [descripcion, html, esperado] of CASOS_NIF) {
  assert(descripcion, extraerNifDeFicha(html, CONTRATO_ACME), esperado);
}

// ─────────────────────────────────────────────────────────────────────────────
// Cascada y caché
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: enriquecer()');

const sinNif = (adjudicatario = 'Acme Obras, S.L.') => ({ adjudicatario, nif_adjudicatario: null, url_origen: URL_FICHA });
const empresas = (...lista) => respuesta({ results: { companies: lista.map(([name, numero]) => ({ company: { name, company_number: numero } })) } });
const esOpenCorporates = url => url.includes('opencorporates');

/**
 * Enriquece un contrato con las respuestas dadas de cada fuente.
 * @returns {Promise<{ contrato: object, cache: Map<string, object> }>}
 */
async function buscar({ placsp, opencorporates }, fuente = 'all') {
  fingirFetch(url => (esOpenCorporates(url) ? opencorporates() : placsp()));
  const contrato = sinNif();
  const cache = new Map();
  await enriquecer([contrato], cache, { fuente, hoy: HOY, pausar: async () => {} });
  return { contrato, cache };
}
const sinResultado = { placsp: () => respuesta(''), opencorporates: () => empresas() };

{
  const { contrato } = await buscar({ ...sinResultado, opencorporates: () => empresas(['OTRA EMPRESA SL', OTRO_CIF], ['ACME OBRAS SL', CIF]) });
  assert('OpenCorporates: toma la empresa que se llama igual', contrato.nif_adjudicatario, CIF);
}
{
  const { contrato } = await buscar({ ...sinResultado, opencorporates: () => empresas(['OTRA EMPRESA SL', OTRO_CIF]) });
  assert('OpenCorporates: con otro nombre, sin NIF', contrato.nif_adjudicatario, null);
}
{
  const { cache } = await buscar(sinResultado);
  assertDeep('Todas responden sin resultado: «no encontrado» con fecha y clave de claveEmpresa',
    [...cache].map(([clave, e]) => [clave, e.no_encontrado, e.fecha]), [['acme obras sl', true, HOY]]);
}

const CASOS_SIN_ANOTAR = Object.freeze([
  ['error de red', { ...sinResultado, placsp: fallarRed }],
  ['respuesta 429', { ...sinResultado, opencorporates: () => respuesta({}, 429) }],
  ['respuesta 500', { ...sinResultado, placsp: () => respuesta('', 500) }],
]);
for (const [descripcion, fuentes] of CASOS_SIN_ANOTAR) {
  assert(`${descripcion}: no se anota como no encontrado`, (await buscar(fuentes)).cache.size, 0);
}
assert('Con una fuente excluida no se anota como no encontrado', (await buscar(sinResultado, 'placsp')).cache.size, 0);

assertDeep('consultasPrevistas cuenta lo que no está en caché',
  consultasPrevistas([sinNif(), sinNif('Beta SA')], new Map([['beta sa', {}]]), 'all').map(c => c.consultas), [1, 1]);

console.log('\n📋 Tests: cargarCache()');

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-cache-'));
  const ruta = path.join(dir, 'nif-cache.json');
  fs.writeFileSync(ruta, JSON.stringify({
    reciente: { nif: null, no_encontrado: true, fecha: '2026-12-20' },
    caducada: { nif: null, no_encontrado: true, fecha: '2026-08-04' },
    empresa: { nif: CIF, fecha: '2026-08-04' },
    organismo: { nif: CIF_ORGANISMO, fecha: '2026-08-04' },
  }));
  assertDeep('Descarta los «no encontrado» caducados y los NIF que no son de empresa',
    [...cargarCache(ruta, new Date(HOY)).keys()], ['reciente', 'empresa']);
  fs.writeFileSync(ruta, '{ roto');
  let error = '';
  try { cargarCache(ruta); } catch (e) { error = e.message; }
  assert('Una caché corrupta es un error, no una caché vacía', error.includes('corrupta'), true);
  fs.rmSync(dir, { recursive: true });
}

terminar();
