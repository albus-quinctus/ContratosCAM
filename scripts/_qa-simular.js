/**
 * scripts/_qa-simular.js
 *
 * Suite de tests de scripts/simular-etl.js. Prepara con las fixtures de PLACSP
 * un proyecto de prueba en una carpeta temporal, con su data/processed, le
 * introduce cambios conocidos y ejecuta allí el simulador de verdad. No usa la
 * red ni toca los datos del proyecto.
 *
 * Uso: node scripts/_qa-simular.js
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { crearEntorno, ejecutarScript, camposDistintos } from './simular-etl.js';
import { CAMPO_FECHA_ALTA } from './lib/origen-campos.js';
import { ejecutarEnEntorno, rutaEnEntorno } from './lib/entorno-temporal.js';
import { DIR_FIXTURES } from './recortar-fixtures.js';
import { FEEDS_HISTORICO, EXTENSION_ATOM } from './lib/feeds-placsp.js';
import { PUBLICADO_DIR, TRABAJO_RAIZ, TRABAJO_DIR, INDICE_ARCHIVO, anioDe, leerContratosDe, leerIndice } from './lib/almacen-contratos.js';
import { CODIGO_ESTADO_XML, ESTADOS_XML } from './lib/estados.js';
import { FUENTE } from './lib/fuentes.js';
import { idDeContrato } from './lib/integrar-lote.js';
import { RAIZ } from './lib/comprobaciones.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Valor de estado_xml que corrige la corrección 003 */
const ESTADO_XML_PRE_ANTIGUO = 'pre_adjudicacion';
const ESTADO_XML_PRE = ESTADOS_XML[CODIGO_ESTADO_XML.PRE];

const PREFIJO_CARPETA = 'contratoscam-qa-';

/** Nombre de la fixture de cada feed */
const FIXTURES = FEEDS_HISTORICO.map(feed => `${feed.clave}${EXTENSION_ATOM}`);

const leerJson = ruta => JSON.parse(fs.readFileSync(ruta, 'utf-8'));
const escribirJson = (ruta, valor) => fs.writeFileSync(ruta, JSON.stringify(valor, null, 2), 'utf-8');

/**
 * Huella de todos los ficheros de una carpeta.
 * @param {string} dir
 * @returns {string}
 */
function huella(dir) {
  const hash = crypto.createHash('sha256');
  for (const nombre of fs.readdirSync(dir, { recursive: true }).sort()) {
    const ruta = path.join(dir, nombre);
    hash.update(nombre);
    if (fs.statSync(ruta).isFile()) hash.update(fs.readFileSync(ruta));
  }
  return hash.digest('hex');
}

/**
 * Sustituye los contratos de una carpeta y ajusta los totales de su índice.
 * @param {string} dir
 * @param {object[]} contratos
 */
function reescribirContratos(dir, contratos) {
  const indice = leerIndice(dir);
  const archivos = indice.archivos.map(entrada => {
    const delAnio = contratos.filter(c => anioDe(c) === entrada.anio);
    escribirJson(path.join(dir, entrada.archivo), delAnio);
    return { ...entrada, total: delAnio.length };
  });
  escribirJson(path.join(dir, INDICE_ARCHIVO), { ...indice, total: contratos.length, archivos });
}

/**
 * Proyecto de prueba cuyo data/processed es el resultado de cargar las
 * fixtures, con un contrato sin objeto (A), otro con el estado XML antiguo (B),
 * otro quitado (C) y uno añadido que no está en las fixtures (D).
 * @returns {{ raiz: string, a: object, b: object, c: object, d: object }}
 */
function prepararProyecto() {
  const raiz = crearEntorno({
    prefijo: PREFIJO_CARPETA,
    entradas: FEEDS_HISTORICO.map(feed => ({
      origen: path.join(DIR_FIXTURES, `${feed.clave}${EXTENSION_ATOM}`),
      destino: `${feed.prefijoSemanal}-fixture${EXTENSION_ATOM}`,
    })),
  });
  fs.cpSync(DIR_FIXTURES, rutaEnEntorno(raiz, DIR_FIXTURES), { recursive: true });

  for (const script of ['parse.js', 'transform.js', 'resolve-entities.js']) {
    const paso = ejecutarScript(raiz, script);
    assert(`preparación: ${script} termina sin errores`, paso.codigo, 0);
    if (paso.codigo !== 0) {
      console.error(paso.salida);
      terminar();
    }
  }
  const publicado = rutaEnEntorno(raiz, PUBLICADO_DIR);
  fs.cpSync(rutaEnEntorno(raiz, TRABAJO_DIR), publicado, { recursive: true });
  fs.rmSync(rutaEnEntorno(raiz, TRABAJO_RAIZ), { recursive: true });
  fs.rmSync(rutaEnEntorno(raiz, path.join(RAIZ, 'data/raw')), { recursive: true });

  const contratos = leerContratosDe(publicado);
  const [a, b, c, modelo] = contratos;
  const otro = { ...modelo, expediente: 'QA-D', url_origen: 'https://example.org/qa-d' };
  const d = { ...otro, id: idDeContrato(otro) };
  reescribirContratos(publicado, [
    ...contratos.filter(x => x !== c).map(x => {
      if (x === a) return { ...x, objeto: null };
      if (x === b) return { ...x, estado_xml: ESTADO_XML_PRE_ANTIGUO };
      return x;
    }),
    d,
  ]);
  return { raiz, a, b, c, d };
}

console.log('🧪 Test de la simulación local del ETL');

console.log('\n📋 camposDistintos()');
assertDeep('iguales', camposDistintos({ a: 1, b: [1] }, { a: 1, b: [1] }), []);
assertDeep('distintos, nuevos y quitados', camposDistintos({ a: 1, b: 2 }, { a: null, c: 3 }), ['a', 'b', 'c']);

console.log('\n📋 Preparación');
const { raiz, a, b, c, d } = prepararProyecto();
const procesado = rutaEnEntorno(raiz, path.dirname(PUBLICADO_DIR));
const trabajo = rutaEnEntorno(raiz, TRABAJO_RAIZ);
const dirTemporal = path.join(raiz, 'temporal');
fs.mkdirSync(dirTemporal);
const huellaInicial = huella(procesado);
const rutaInforme = path.join(raiz, 'informe.json');
// El simulador parte de ficheros Atom: los anuncios de TED de esperado.json no entran
const esperado = Object.values(leerJson(path.join(DIR_FIXTURES, 'esperado.json')).transform)
  .filter(contrato => contrato.fuente !== FUENTE.TED);

/**
 * Ejecuta el simulador del proyecto de prueba, con sus carpetas temporales
 * dentro de dirTemporal.
 * @param {string[]} args
 * @returns {{ codigo: number|null, salida: string, informe: object|null }}
 */
function simular(args) {
  fs.rmSync(rutaInforme, { force: true });
  const r = ejecutarEnEntorno(raiz, 'simular-etl.js', args, {
    env: { ...process.env, TMPDIR: dirTemporal, TEMP: dirTemporal, TMP: dirTemporal },
  });
  return {
    codigo: r.status,
    salida: r.stdout + r.stderr,
    informe: fs.existsSync(rutaInforme) ? leerJson(rutaInforme) : null,
  };
}

/** Comprueba que el simulador no ha dejado nada en el proyecto de prueba */
function comprobarSinRastro() {
  assert('data/processed no cambia', huella(procesado), huellaInicial);
  assert('no se crea data/trabajo', fs.existsSync(trabajo), false);
  assertDeep('no quedan carpetas temporales', fs.readdirSync(dirTemporal), []);
}

/** Campos que cambian y cuántos contratos, en orden alfabético */
const recuento = campos => Object.keys(campos).sort().map(campo => [campo, campos[campo].total]);

console.log('\n📋 Modo normal');
{
  const { codigo, salida, informe } = simular([`--informe=${rutaInforme}`]);
  assert('termina sin errores', codigo, 0);
  if (codigo !== 0) console.error(salida);
  assert('la muestra son los contratos de las fixtures', informe.muestra.total, esperado.length);
  assertDeep('añadido: el quitado de la base', informe.muestra.anadidos, [c.id]);
  assertDeep('no desaparece ninguno', informe.muestra.desaparecidos, []);
  assert('cambian dos', informe.muestra.cambiados, 2);
  assert('el resto no tiene cambios', informe.muestra.sin_cambios, esperado.length - 3);
  assert('no se descarta ninguno', informe.muestra.descartados, 0);
  assertDeep('campos que cambian', recuento(informe.muestra.campos), [['estado_xml', 1], ['objeto', 1]]);
  assertDeep('ejemplo de la corrección de estado_xml', informe.muestra.campos.estado_xml.ejemplos,
    [{ id: b.id, antes: ESTADO_XML_PRE_ANTIGUO, despues: ESTADO_XML_PRE }]);
  const [ejemploObjeto] = informe.muestra.campos.objeto.ejemplos;
  assertDeep('ejemplo del objeto rellenado', [ejemploObjeto.id, ejemploObjeto.antes], [a.id, null]);
  assertDeep('fuera de la muestra no cambia nada', informe.resto, { cambiados: 0, campos: {} });
  assert('el contrato ajeno a la muestra no aparece', JSON.stringify(informe).includes(d.id), false);
  assert('la validación pasa', informe.validacion.estado, 0);
  assert('la carpeta temporal se borra', fs.existsSync(informe.carpeta), false);
  comprobarSinRastro();
}

console.log('\n📋 Desde cero');
{
  const { codigo, informe } = simular(['--desde-cero', `--informe=${rutaInforme}`]);
  assert('termina sin errores', codigo, 0);
  assertDeep('sigue añadido el quitado de la base', informe.muestra.anadidos, [c.id]);
  // Desde cero todos entran de nuevo: los que ya estaban, sin fecha de alta, la estrenan
  assertDeep('siguen cambiando los otros dos campos, y se anota la fecha de alta', recuento(informe.muestra.campos),
    [['estado_xml', 1], [CAMPO_FECHA_ALTA, esperado.length - 1], ['objeto', 1]]);
  assert('no compara el resto', informe.resto, null);
  comprobarSinRastro();
}

console.log('\n📋 Un solo fichero de entrada');
{
  const [perfiles] = FIXTURES;
  const { codigo, informe } = simular([`--entrada=${path.join(rutaEnEntorno(raiz, DIR_FIXTURES), perfiles)}`, `--informe=${rutaInforme}`]);
  assert('termina sin errores', codigo, 0);
  assert('la muestra son los contratos de ese feed', informe.muestra.total,
    esperado.filter(x => x.fuente === FUENTE.PLACSP).length);
  comprobarSinRastro();
}

console.log('\n📋 Opciones no válidas');
{
  const otroNombre = path.join(raiz, `otro${EXTENSION_ATOM}`);
  fs.copyFileSync(path.join(DIR_FIXTURES, FIXTURES[0]), otroNombre);
  const casos = [
    { descripcion: 'un nombre de fichero no admitido', args: [`--entrada=${otroNombre}`] },
    { descripcion: 'una entrada que no existe', args: [`--entrada=${path.join(raiz, 'no-existe')}`] },
    { descripcion: 'un informe dentro de data/', args: [`--informe=${path.join(procesado, 'informe.json')}`] },
  ];
  for (const { descripcion, args } of casos) {
    const { codigo, salida } = simular(args);
    assert(`${descripcion}: termina con código 1`, codigo, 1);
    assert(`${descripcion}: no llega a ejecutar nada`, salida.includes('▶️'), false);
    comprobarSinRastro();
  }
}

terminar();
