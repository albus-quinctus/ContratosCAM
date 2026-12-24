/**
 * scripts/_qa-dorado.js
 *
 * Test dorado del pipeline con entradas reales de PLACSP
 * (tests/fixtures/placsp/, ver su LEEME.md). Ejecuta de verdad parse.js y
 * transform.js sobre las fixtures, en una copia de los scripts en una carpeta
 * temporal, y compara el resultado campo a campo con esperado.json. Comprueba
 * también qué casos cubren las fixtures y que no llevan datos personales.
 *
 * Quien cambie parse.js o transform.js regenera esperado.json con --actualizar
 * y revisa el diff.
 *
 * Uso: node scripts/_qa-dorado.js [--actualizar]
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  DIR_FIXTURES, DNI_ESPECIMEN, ELEMENTOS_QUITADOS, elementos, entradasDe, idAtom, nifsDePersonaFisica, valores,
} from './recortar-fixtures.js';
import { FEEDS_HISTORICO, EXTENSION_ATOM } from './lib/feeds-placsp.js';
import { FUENTE } from './lib/fuentes.js';
import { ESTADO, ESTADO_LEGACY } from './lib/estados.js';
import { TIPO_NIF, tipoDeNif } from './lib/nif.js';
import { nifsSinEnmascarar } from './lib/enmascarar-nif.js';
import { limpiarTexto } from './lib/texto.js';
import { esNifDeUte } from './lib/entity-resolver.js';
import { INDICE_ARCHIVO } from './lib/almacen-contratos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ESPERADO_FILE = path.join(DIR_FIXTURES, 'esperado.json');
const ACTUALIZAR = process.argv.includes('--actualizar');

/** Marca que sustituye a los valores que dependen del día en que se ejecuta */
const MARCA_FECHA_ACTUAL = '(según la fecha de ejecución)';

/** Estados que derivarEstado elige según la antigüedad de un anuncio publicado */
const ESTADOS_SEGUN_ANTIGUEDAD = Object.freeze([ESTADO.EN_LICITACION, ESTADO.POSIBLEMENTE_RESUELTO]);

/** Valores del resultado que cambian con la fecha actual y no se comparan */
const CAMPOS_SEGUN_FECHA_ACTUAL = Object.freeze([
  {
    registros: resultado => Object.values(resultado.transform),
    campo: 'estado',
    depende: c => [ESTADO_LEGACY.PUBLICADO, null].includes(c.estado_xml) && ESTADOS_SEGUN_ANTIGUEDAD.includes(c.estado),
  },
  { registros: resultado => resultado.indice.cargas, campo: 'fecha', depende: () => true },
]);

/** Buzones de la plataforma que aparecen en los textos: no son de ninguna persona */
const BUZONES_INSTITUCIONALES = Object.freeze(['licitacionE@hacienda.gob.es']);

/** Dirección de correo dentro de un texto */
const PATRON_CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Casos que las fixtures tienen que seguir cubriendo */
const CASOS_CUBIERTOS = Object.freeze([
  { descripcion: 'un contrato con varios lotes', cumple: c => c.lotes?.length >= 2 },
  { descripcion: 'un contrato desierto (0 ofertas)', cumple: c => c.num_ofertas === 0 },
  { descripcion: 'un contrato con ofertas', cumple: c => c.num_ofertas >= 1 },
  { descripcion: 'una UTE', cumple: c => esNifDeUte(c.nif_adjudicatario) },
  { descripcion: 'un contrato de perfiles de PLACSP', cumple: c => c.fuente === FUENTE.PLACSP },
  { descripcion: 'un contrato de plataformas agregadas', cumple: c => c.fuente === FUENTE.PLACSP_AGREGADAS },
  { descripcion: 'un estado que depende de la fecha', cumple: c => c.estado === MARCA_FECHA_ACTUAL },
]);

/**
 * Copia de un valor con las claves de sus objetos ordenadas.
 * @param {*} valor
 * @returns {*}
 */
function ordenarClaves(valor) {
  if (Array.isArray(valor)) return valor.map(ordenarClaves);
  if (valor === null || typeof valor !== 'object') return valor;
  return Object.fromEntries(Object.keys(valor).sort().map(clave => [clave, ordenarClaves(valor[clave])]));
}

/**
 * Sustituye por la marca los valores de CAMPOS_SEGUN_FECHA_ACTUAL.
 * @param {object} resultado - Se modifica
 * @returns {object}
 */
function marcarSegunFecha(resultado) {
  for (const { registros, campo, depende } of CAMPOS_SEGUN_FECHA_ACTUAL) {
    for (const registro of registros(resultado).filter(depende)) registro[campo] = MARCA_FECHA_ACTUAL;
  }
  return resultado;
}

/**
 * Lee un JSON.
 * @param {string} ruta
 * @returns {*}
 */
function leerJson(ruta) {
  return JSON.parse(fs.readFileSync(ruta, 'utf-8'));
}

/**
 * Ejecuta parse.js y transform.js sobre las fixtures en una carpeta temporal.
 * @returns {{ parse: object, transform: object, indice: object }}
 */
function ejecutarPipeline() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(raiz, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(raiz, 'scripts'), { recursive: true });
  fs.symlinkSync(path.join(__dirname, '../node_modules'), path.join(raiz, 'node_modules'));
  const dirRaw = path.join(raiz, 'data/raw');
  fs.mkdirSync(dirRaw, { recursive: true });
  for (const feed of FEEDS_HISTORICO) {
    fs.copyFileSync(path.join(DIR_FIXTURES, `${feed.clave}${EXTENSION_ATOM}`), path.join(dirRaw, `${feed.prefijoSemanal}-fixture${EXTENSION_ATOM}`));
  }

  for (const script of ['parse.js', 'transform.js']) {
    const r = spawnSync(process.execPath, [path.join(raiz, 'scripts', script)], { cwd: raiz, encoding: 'utf-8' });
    assert(`${script} termina sin errores`, r.status, 0);
    if (r.status !== 0) {
      console.error(r.stdout + r.stderr);
      terminar();
    }
  }

  const dirTrabajo = path.join(raiz, 'data/trabajo/contratos');
  const indice = leerJson(path.join(dirTrabajo, INDICE_ARCHIVO));
  const contratos = indice.archivos.flatMap(({ archivo }) => leerJson(path.join(dirTrabajo, archivo)));
  const parseados = leerJson(path.join(dirRaw, 'parsed-licitaciones.json'));
  return ordenarClaves(marcarSegunFecha({
    parse: Object.fromEntries(parseados.map(c => [c.url_origen, c])),
    transform: Object.fromEntries(contratos.map(c => [c.id, c])),
    indice,
  }));
}

/**
 * Compara los contratos de una etapa con los esperados: los que sobran o
 * faltan y, en cada uno, los campos distintos.
 * @param {string} etapa
 * @param {Record<string, object>} obtenidos
 * @param {Record<string, object>} esperados
 */
function compararContratos(etapa, obtenidos, esperados) {
  assertDeep(`${etapa}: no sobra ningún contrato`, Object.keys(obtenidos).filter(clave => !(clave in esperados)), []);
  assertDeep(`${etapa}: no falta ningún contrato`, Object.keys(esperados).filter(clave => !(clave in obtenidos)), []);
  for (const clave of Object.keys(esperados).filter(c => c in obtenidos)) {
    const campos = [...new Set([...Object.keys(obtenidos[clave]), ...Object.keys(esperados[clave])])];
    const distintos = campos.filter(campo => JSON.stringify(obtenidos[clave][campo]) !== JSON.stringify(esperados[clave][campo]));
    assertDeep(`${etapa} ${clave}: campos distintos`, distintos, []);
  }
}

console.log('🧪 Test dorado con entradas reales de PLACSP');
const obtenido = ejecutarPipeline();

if (ACTUALIZAR) {
  fs.writeFileSync(ESPERADO_FILE, `${JSON.stringify(obtenido, null, 2)}\n`, 'utf-8');
  console.log(`💾 Regenerado ${path.relative(process.cwd(), ESPERADO_FILE)}: revisa el diff`);
}

const esperado = marcarSegunFecha(leerJson(ESPERADO_FILE));

if (!ACTUALIZAR) {
  console.log('\n📋 Comparación con esperado.json');
  compararContratos('parse', obtenido.parse, esperado.parse);
  compararContratos('transform', obtenido.transform, esperado.transform);
  assertDeep('índice de la copia de trabajo', obtenido.indice, esperado.indice);
}

console.log('\n📋 Casos cubiertos');
for (const { descripcion, cumple } of CASOS_CUBIERTOS) {
  assert(`Hay ${descripcion}`, Object.values(obtenido.transform).some(cumple), true);
}

const seleccion = leerJson(path.join(DIR_FIXTURES, 'seleccion.json'));
const fixtures = FEEDS_HISTORICO.map(feed => ({
  feed,
  xml: fs.readFileSync(path.join(DIR_FIXTURES, `${feed.clave}${EXTENSION_ATOM}`), 'utf-8'),
}));

const urlsDeCAM = [];
for (const { feed, xml } of fixtures) {
  const entradas = entradasDe(xml);
  assertDeep(`${feed.clave}: la fixture tiene las entradas de seleccion.json`,
    entradas.map(idAtom).sort(), seleccion[feed.clave].map(({ id }) => id).sort());
  const deCAM = new Set(seleccion[feed.clave].filter(e => e.deCAM).map(({ id }) => id));
  urlsDeCAM.push(...entradas.filter(e => deCAM.has(idAtom(e))).map(e => limpiarTexto(e.match(/<link href="([^"]*)"/)[1])));
}
assertDeep('parse conserva las entradas de la CAM y ninguna de fuera', Object.keys(obtenido.parse).sort(), urlsDeCAM.sort());

console.log('\n🔒 Privacidad');
for (const { feed, xml } of fixtures) {
  const entradas = entradasDe(xml);
  const otrosNifs = nifsDePersonaFisica(xml).filter(nif => nif !== DNI_ESPECIMEN);
  assert(`${feed.clave}: no hay más DNI ni NIE que el espécimen`, otrosNifs.length, 0);
  assertDeep(`${feed.clave}: no quedan contactos ni referencias a documentos`,
    ELEMENTOS_QUITADOS.filter(nombre => entradas.some(e => elementos(e, nombre).length > 0)), []);
  const adjudicatariosNoJuridicos = entradas
    .flatMap(e => elementos(e, 'cac:WinningParty'))
    .filter(parte => tipoDeNif(valores(parte, 'cbc:ID')[0])?.tipo !== TIPO_NIF.PERSONA_JURIDICA);
  assert(`${feed.clave}: todos los adjudicatarios son personas jurídicas`, adjudicatariosNoJuridicos.length, 0);
  const correos = entradas.flatMap(e => e.match(PATRON_CORREO) ?? []).filter(correo => !BUZONES_INSTITUCIONALES.includes(correo));
  assert(`${feed.clave}: las entradas no llevan correos de personas`, correos.length, 0);
}
const esperadoSinEspecimen = JSON.parse(JSON.stringify(esperado).replaceAll(DNI_ESPECIMEN, ''));
assert('esperado.json no lleva más DNI ni NIE que el espécimen', nifsSinEnmascarar(esperadoSinEspecimen).length, 0);

terminar();
