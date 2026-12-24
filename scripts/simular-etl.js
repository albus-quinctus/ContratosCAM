/**
 * scripts/simular-etl.js
 *
 * Simula en local una carga del ETL sobre una muestra de ficheros Atom y
 * muestra qué cambiaría en los contratos publicados. Copia los scripts y
 * data/processed a una carpeta temporal, ejecuta allí parse, transform,
 * resolve-entities, corregir-datos y validate, y compara el resultado con lo
 * publicado. No usa la red ni escribe nada en data/ (ver
 * docs/simulacion-local.md).
 *
 * Uso:
 *   node scripts/simular-etl.js [--entrada=RUTA] [--desde-cero] [--ejemplos=N]
 *                               [--informe=RUTA.json] [--detalle] [--conservar]
 *
 * Opciones:
 *   --entrada=RUTA       Fichero .atom o carpeta con ficheros .atom (por defecto, las fixtures)
 *   --desde-cero         Parte de un almacén vacío en vez de una copia del publicado
 *   --ejemplos=N         Ejemplos que se muestran de cada campo que cambia (por defecto, 3)
 *   --informe=RUTA.json  Además guarda el resultado en ese fichero (no puede estar dentro de data/)
 *   --detalle            Muestra la salida completa de cada paso
 *   --conservar          No borra la carpeta temporal al terminar
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { DIR_FIXTURES } from './recortar-fixtures.js';
import { FEEDS_HISTORICO, EXTENSION_ATOM, feedDeFicheroSemanal } from './lib/feeds-placsp.js';
import { PUBLICADO_DIR, TRABAJO_RAIZ, TRABAJO_DIR, hayContratosEn, leerContratosDe } from './lib/almacen-contratos.js';
import { idDeContrato } from './lib/integrar-lote.js';
import { opcion } from './lib/argumentos.js';
import { RAIZ } from './lib/comprobaciones.js';

const DATA_DIR = path.join(RAIZ, 'data');
const PROCESADO_DIR = path.dirname(PUBLICADO_DIR);
const RAW_DIR = path.join(DATA_DIR, 'raw');
const PARSEADO_FILE = path.join(RAW_DIR, 'parsed-licitaciones.json');

/** Opciones de línea de comandos */
const OPCION = Object.freeze({ ENTRADA: 'entrada', EJEMPLOS: 'ejemplos', INFORME: 'informe' });
const FLAG = Object.freeze({ DESDE_CERO: '--desde-cero', DETALLE: '--detalle', CONSERVAR: '--conservar' });

/** De qué almacén parte la simulación */
const MODO = Object.freeze({ NORMAL: 'normal', DESDE_CERO: 'desde-cero' });

/** Resultado de un paso */
const ESTADO_PASO = Object.freeze({ OK: 'ok', FALLO: 'fallo', OMITIDO: 'omitido' });

const EJEMPLOS_POR_CAMPO = 3;
/** Longitud máxima de un valor en los ejemplos */
const LONGITUD_MAXIMA_VALOR = 80;
/** Ids que se listan como máximo de los contratos añadidos o desaparecidos */
const MAX_IDS_LISTADOS = 10;
/** Marca de un campo que un contrato no tiene */
const SIN_CAMPO = '(sin campo)';
/** Salida máxima que se recoge de un paso, en bytes */
const MAX_SALIDA = 64 * 1024 * 1024;

const PREFIJO_CARPETA = 'contratoscam-simulacion-';

/** Forma en que corregir-datos.js pide que se confirmen las correcciones pendientes */
const PATRON_CONFIRMAR = /--confirmar=(\d+)/;

/**
 * Nombres de fichero Atom que se admiten: con qué nombre se copia a data/raw/
 * para que parse.js lo lea, o undefined si no casa.
 */
const NOMBRES_ENTRADA = Object.freeze([
  ...FEEDS_HISTORICO.map(feed => ({
    patron: `${feed.prefijoSemanal}-*${EXTENSION_ATOM}`,
    destino: nombre => (feedDeFicheroSemanal(nombre) === feed ? nombre : undefined),
  })),
  ...FEEDS_HISTORICO.map(feed => ({
    patron: `${feed.clave}${EXTENSION_ATOM}`,
    destino: nombre => (nombre === `${feed.clave}${EXTENSION_ATOM}` ? `${feed.prefijoSemanal}-${nombre}` : undefined),
  })),
]);

/** Marcas al principio de línea con las que validate.js señala errores y avisos */
const MARCAS_VALIDACION = Object.freeze([
  { clave: 'errores', marca: '❌' },
  { clave: 'avisos', marca: '⚠️' },
]);

/** Barras de la tabla de completitud: sus filas llevan una marca, pero no son errores ni avisos */
const PATRON_BARRA = /[█░]/;

/** Pasos del ETL, en orden. Si falla uno `bloqueante`, la simulación se detiene. */
const PASOS = Object.freeze([
  { script: 'parse.js', ejecutar: ejecutarScript, bloqueante: true },
  { script: 'transform.js', ejecutar: ejecutarScript, bloqueante: true },
  { script: 'resolve-entities.js', ejecutar: ejecutarScript, bloqueante: true },
  { script: 'corregir-datos.js', ejecutar: aplicarCorrecciones, bloqueante: true },
  { script: 'validate.js', ejecutar: ejecutarScript, bloqueante: false },
]);
const PASO_VALIDACION = 'validate.js';

/**
 * Ruta de la copia temporal que corresponde a una ruta del proyecto.
 * @param {string} raiz - Carpeta temporal
 * @param {string} ruta - Ruta dentro del proyecto
 * @returns {string}
 */
export function enEntorno(raiz, ruta) {
  return path.join(raiz, path.relative(RAIZ, ruta));
}

/**
 * Crea una copia de los scripts en una carpeta temporal, con la muestra en
 * data/raw/ y data/processed/: vacía o, si se indica, una copia.
 * @param {object} opciones
 * @param {string} opciones.prefijo - Prefijo de la carpeta temporal
 * @param {Array<{ origen: string, destino: string }>} opciones.entradas - Ficheros Atom y su nombre en data/raw/
 * @param {boolean} [opciones.procesado] - Copiar data/processed/
 * @param {boolean} [opciones.contratos] - Copiar también sus contratos
 * @returns {string} Ruta de la carpeta
 */
export function crearEntorno({ prefijo, entradas, procesado = false, contratos = false }) {
  // Ruta real: los scripts comparan la suya con la que se les pasa para saber si se ejecutan
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefijo)));
  fs.cpSync(path.join(RAIZ, 'scripts'), path.join(raiz, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, 'package.json'), path.join(raiz, 'package.json'));
  fs.symlinkSync(path.join(RAIZ, 'node_modules'), path.join(raiz, 'node_modules'), 'dir');

  const dirRaw = enEntorno(raiz, RAW_DIR);
  fs.mkdirSync(dirRaw, { recursive: true });
  for (const { origen, destino } of entradas) fs.copyFileSync(origen, path.join(dirRaw, destino));

  // resolve-entities.js escribe su registro aquí: la carpeta tiene que existir
  fs.mkdirSync(enEntorno(raiz, PROCESADO_DIR), { recursive: true });
  if (procesado && fs.existsSync(PROCESADO_DIR)) {
    fs.cpSync(PROCESADO_DIR, enEntorno(raiz, PROCESADO_DIR), {
      recursive: true,
      filter: origen => contratos || path.resolve(origen) !== PUBLICADO_DIR,
    });
  }
  return raiz;
}

/**
 * Ejecuta un script de la copia temporal.
 * @param {string} raiz
 * @param {string} script - Nombre del fichero en scripts/
 * @param {string[]} [args]
 * @returns {{ estado: string, codigo: number|null, salida: string }}
 */
export function ejecutarScript(raiz, script, args = []) {
  const r = spawnSync(process.execPath, [path.join(raiz, 'scripts', script), ...args],
    { cwd: raiz, encoding: 'utf-8', maxBuffer: MAX_SALIDA });
  return {
    estado: r.status === 0 ? ESTADO_PASO.OK : ESTADO_PASO.FALLO,
    codigo: r.status,
    salida: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`,
  };
}

/**
 * Aplica las correcciones pendientes: corregir-datos.js primero dice cuántos
 * contratos cambian y se repite confirmando ese número.
 * @param {string} raiz
 * @param {string} script
 * @returns {{ estado: string, codigo: number|null, salida: string }}
 */
function aplicarCorrecciones(raiz, script) {
  const simulacion = ejecutarScript(raiz, script);
  if (simulacion.estado === ESTADO_PASO.FALLO) return simulacion;
  const confirmar = simulacion.salida.match(PATRON_CONFIRMAR);
  if (!confirmar) return { ...simulacion, estado: ESTADO_PASO.OMITIDO };
  const aplicada = ejecutarScript(raiz, script, [confirmar[0]]);
  return { ...aplicada, salida: `${simulacion.salida}${aplicada.salida}` };
}

/**
 * Campos con distinto valor en dos versiones de un contrato.
 * @param {object} antes
 * @param {object} despues
 * @returns {string[]}
 */
export function camposDistintos(antes, despues) {
  return [...new Set([...Object.keys(antes), ...Object.keys(despues)])]
    .filter(campo => JSON.stringify(antes[campo]) !== JSON.stringify(despues[campo]));
}

/**
 * Valor de un campo para un ejemplo, recortado si es largo.
 * @param {*} valor
 * @returns {*}
 */
function recortar(valor) {
  if (valor === undefined) return SIN_CAMPO;
  const texto = typeof valor === 'string' ? valor : JSON.stringify(valor);
  return texto.length > LONGITUD_MAXIMA_VALOR ? `${texto.slice(0, LONGITUD_MAXIMA_VALOR)}…` : valor;
}

/**
 * Cambios de una lista de contratos presentes antes y después.
 * @param {Array<{ id: string, antes: object, despues: object }>} parejas
 * @param {number} maxEjemplos
 * @returns {{ cambiados: number, campos: Record<string, { total: number, ejemplos: object[] }> }}
 */
function resumirCambios(parejas, maxEjemplos) {
  const campos = {};
  let cambiados = 0;
  for (const { id, antes, despues } of parejas) {
    const distintos = camposDistintos(antes, despues);
    if (distintos.length > 0) cambiados++;
    for (const campo of distintos) {
      campos[campo] ??= { total: 0, ejemplos: [] };
      campos[campo].total++;
      if (campos[campo].ejemplos.length < maxEjemplos) {
        campos[campo].ejemplos.push({ id, antes: recortar(antes[campo]), despues: recortar(despues[campo]) });
      }
    }
  }
  return { cambiados, campos };
}

/**
 * Compara el resultado de la simulación con lo publicado, separando los
 * contratos de la muestra del resto.
 * @param {object} datos
 * @param {Set<string>} datos.muestra - Ids de los contratos de la muestra
 * @param {object[]} datos.base - Contratos publicados
 * @param {object[]} datos.resultado - Contratos tras la simulación
 * @param {string} datos.modo - Un valor de MODO
 * @param {number} datos.maxEjemplos
 * @returns {{ muestra: object, resto: object|null }} `resto` solo en modo normal
 */
function comparar({ muestra, base, resultado, modo, maxEjemplos }) {
  const antes = new Map(base.map(c => [c.id, c]));
  const despues = new Map(resultado.map(c => [c.id, c]));
  const pareja = id => ({ id, antes: antes.get(id), despues: despues.get(id) });
  const parejas = [...muestra].sort().map(pareja);

  const anadidos = parejas.filter(p => !p.antes && p.despues).map(p => p.id);
  const desaparecidos = parejas.filter(p => p.antes && !p.despues).map(p => p.id);
  const comunes = parejas.filter(p => p.antes && p.despues);
  const { cambiados, campos } = resumirCambios(comunes, maxEjemplos);

  const resto = modo === MODO.NORMAL
    ? resumirCambios([...antes.keys()].filter(id => !muestra.has(id) && despues.has(id)).map(pareja), maxEjemplos)
    : null;

  return {
    muestra: {
      total: muestra.size,
      descartados: parejas.filter(p => !p.antes && !p.despues).length,
      anadidos,
      desaparecidos,
      cambiados,
      sin_cambios: comunes.length - cambiados,
      campos,
    },
    resto,
  };
}

/**
 * Resultado de validate.js: su código de salida y las líneas marcadas, sin la
 * tabla de completitud.
 * @param {{ codigo: number|null, salida: string }} paso
 * @returns {{ estado: number|null, errores: string[], avisos: string[] }}
 */
function resumirValidacion({ codigo, salida }) {
  const lineas = salida.split('\n').filter(linea => !PATRON_BARRA.test(linea)).map(linea => linea.trim());
  return {
    estado: codigo,
    ...Object.fromEntries(MARCAS_VALIDACION.map(({ clave, marca }) => [clave, lineas.filter(l => l.startsWith(marca))])),
  };
}

/**
 * Ficheros Atom de la entrada y el nombre con el que se copian a data/raw/.
 * @param {string} ruta - Fichero o carpeta
 * @returns {Array<{ origen: string, destino: string }>}
 * @throws {Error} Si no existe, no tiene ficheros Atom o alguno tiene un nombre que no se admite
 */
function entradasDeRuta(ruta) {
  if (!fs.existsSync(ruta)) throw new Error(`No existe la entrada: ${ruta}`);
  const origenes = fs.statSync(ruta).isDirectory()
    ? fs.readdirSync(ruta).filter(f => f.endsWith(EXTENSION_ATOM)).sort().map(f => path.join(ruta, f))
    : [ruta];
  if (origenes.length === 0) throw new Error(`No hay ficheros ${EXTENSION_ATOM} en ${ruta}`);

  return origenes.map(origen => {
    const nombre = path.basename(origen);
    const destino = NOMBRES_ENTRADA.map(n => n.destino(nombre)).find(Boolean);
    if (!destino) {
      throw new Error(`Nombre de fichero no admitido: ${nombre}. Válidos: ${NOMBRES_ENTRADA.map(n => n.patron).join(', ')}`);
    }
    return { origen, destino };
  });
}

/**
 * Lee y comprueba las opciones.
 * @param {string[]} args
 * @returns {object}
 * @throws {Error} Si alguna no es válida
 */
function leerOpciones(args) {
  const ejemplos = opcion(args, OPCION.EJEMPLOS) ?? String(EJEMPLOS_POR_CAMPO);
  if (!/^\d+$/.test(ejemplos)) throw new Error(`--${OPCION.EJEMPLOS} debe ser un número: ${ejemplos}`);

  const informe = opcion(args, OPCION.INFORME);
  if (informe !== null) {
    const relativa = path.relative(DATA_DIR, path.resolve(informe));
    if (!relativa.startsWith('..') && !path.isAbsolute(relativa)) {
      throw new Error(`--${OPCION.INFORME} no puede apuntar dentro de data/: ${informe}`);
    }
  }

  const entrada = path.resolve(opcion(args, OPCION.ENTRADA) ?? DIR_FIXTURES);
  return {
    entrada,
    entradas: entradasDeRuta(entrada),
    modo: args.includes(FLAG.DESDE_CERO) ? MODO.DESDE_CERO : MODO.NORMAL,
    maxEjemplos: Number(ejemplos),
    informe,
    detalle: args.includes(FLAG.DETALLE),
    conservar: args.includes(FLAG.CONSERVAR),
  };
}

/**
 * Muestra el recuento y los ejemplos de los campos que cambian.
 * @param {Record<string, { total: number, ejemplos: object[] }>} campos
 */
function mostrarCampos(campos) {
  for (const [campo, { total, ejemplos }] of Object.entries(campos).sort((a, b) => b[1].total - a[1].total)) {
    console.log(`     • ${campo}: ${total}`);
    for (const { id, antes, despues } of ejemplos) {
      console.log(`         ${id}: ${JSON.stringify(antes)} → ${JSON.stringify(despues)}`);
    }
  }
}

/**
 * Muestra el recuento de una lista de ids y los primeros.
 * @param {string} titulo
 * @param {string[]} ids
 */
function mostrarIds(titulo, ids) {
  const listados = ids.slice(0, MAX_IDS_LISTADOS).join(', ');
  const resto = ids.length > MAX_IDS_LISTADOS ? ` … y ${ids.length - MAX_IDS_LISTADOS} más` : '';
  console.log(`  ${titulo}: ${ids.length}${ids.length > 0 ? ` (${listados}${resto})` : ''}`);
}

/**
 * Muestra la comparación y la validación.
 * @param {{ muestra: object, resto: object|null, validacion: object }} informe
 */
function mostrarResumen({ muestra, resto, validacion }) {
  console.log('\n' + '═'.repeat(60));
  console.log('📊 CONTRATOS DE LA MUESTRA frente a lo publicado');
  console.log('─'.repeat(60));
  console.log(`  📝 En la muestra: ${muestra.total}`);
  mostrarIds('➕ Añadidos', muestra.anadidos);
  mostrarIds('➖ Desaparecidos', muestra.desaparecidos);
  console.log(`  = Sin cambios: ${muestra.sin_cambios}`);
  console.log(`  🚫 Descartados (ni publicados ni en el resultado): ${muestra.descartados}`);
  console.log(`  ✏️  Cambiados: ${muestra.cambiados}`);
  mostrarCampos(muestra.campos);

  if (resto) {
    console.log('\n📊 RESTO DE CONTRATOS (fuera de la muestra)');
    console.log('─'.repeat(60));
    console.log(`  ✏️  Cambiados: ${resto.cambiados}`);
    mostrarCampos(resto.campos);
  }

  console.log('\n📊 VALIDACIÓN');
  console.log('─'.repeat(60));
  console.log(`  Código de salida de ${PASO_VALIDACION}: ${validacion.estado}`);
  for (const { clave } of MARCAS_VALIDACION) validacion[clave].forEach(linea => console.log(`  ${linea}`));
}

/**
 * Ejecuta la simulación.
 * @param {string[]} args
 * @returns {number} Código de salida
 */
function simular(args) {
  const { entrada, entradas, modo, maxEjemplos, informe: rutaInforme, detalle, conservar } = leerOpciones(args);

  console.log('🧪 ContratosCAM — Simulación local del ETL');
  console.log('═'.repeat(60));
  console.log(`📁 Entrada: ${entrada} (${entradas.length} ficheros ${EXTENSION_ATOM})`);
  console.log(`⚙️  Modo: ${modo}`);
  if (fs.existsSync(TRABAJO_RAIZ)) {
    console.warn('⚠️  Hay cambios sin publicar en data/trabajo: la simulación parte de data/processed y no los incluye');
  }

  const raiz = crearEntorno({
    prefijo: PREFIJO_CARPETA, entradas, procesado: true, contratos: modo === MODO.NORMAL,
  });
  if (conservar) console.log(`📂 Carpeta temporal: ${raiz}`);
  else process.on('exit', () => fs.rmSync(raiz, { recursive: true, force: true }));

  const informe = { carpeta: raiz, entrada, modo, pasos: [] };
  const guardarInforme = () => {
    if (rutaInforme === null) return;
    fs.writeFileSync(rutaInforme, JSON.stringify(informe, null, 2), 'utf-8');
    console.log(`💾 Informe guardado en ${rutaInforme}`);
  };

  const ejecutados = new Map();
  for (const { script, ejecutar, bloqueante } of PASOS) {
    console.log(`▶️  ${script}`);
    const paso = ejecutar(raiz, script);
    ejecutados.set(script, paso);
    informe.pasos.push({ script, estado: paso.estado });
    const interrumpe = bloqueante && paso.estado === ESTADO_PASO.FALLO;
    if (detalle || interrumpe) console.log(paso.salida);
    if (interrumpe) {
      console.error(`❌ ${script} ha fallado: la simulación se detiene`);
      guardarInforme();
      return 1;
    }
  }

  const parseados = JSON.parse(fs.readFileSync(enEntorno(raiz, PARSEADO_FILE), 'utf-8'));
  Object.assign(informe, comparar({
    muestra: new Set(parseados.map(idDeContrato)),
    base: hayContratosEn(PUBLICADO_DIR) ? leerContratosDe(PUBLICADO_DIR) : [],
    resultado: leerContratosDe(enEntorno(raiz, TRABAJO_DIR)),
    modo,
    maxEjemplos,
  }));
  informe.validacion = resumirValidacion(ejecutados.get(PASO_VALIDACION));

  mostrarResumen(informe);
  console.log('\n' + '═'.repeat(60));
  guardarInforme();
  console.log('💡 No se ha tocado data/processed ni se ha creado data/trabajo.');

  const fallidos = informe.pasos.filter(p => p.estado === ESTADO_PASO.FALLO);
  if (fallidos.length === 0) return 0;
  console.error(`❌ Ha fallado: ${fallidos.map(p => p.script).join(', ')} (usa ${FLAG.DETALLE} para ver su salida)`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = simular(process.argv.slice(2));
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exitCode = 1;
  }
}
