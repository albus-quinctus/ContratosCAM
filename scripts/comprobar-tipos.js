/**
 * scripts/comprobar-tipos.js
 *
 * Comprueba los tipos de los JSDoc con TypeScript (jsconfig.json), que solo
 * analiza el código y no genera nada. Las carpetas ya tipadas no admiten
 * ningún error ni directivas que los silencien; el resto del proyecto no puede
 * superar el tope actual, que se va bajando según se corrige.
 *
 * Uso: node scripts/comprobar-tipos.js
 */

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { RAIZ, terminarComprobacion } from './lib/comprobaciones.js';

// Carpetas sin ningún error permitido. Al tipar otra, se añade aquí y se baja
// TOPE_RESTO
const CARPETAS_A_CERO = ['scripts/lib/'];
// Errores admitidos fuera de CARPETAS_A_CERO. Medido el 02-01-2027 sobre
// af4fc2e con el paso 1 (scripts/lib a cero). Solo se baja, en el mismo PR que
// corrige los errores
const TOPE_RESTO = 1211;

const TSC = path.join(RAIZ, 'node_modules/typescript/bin/tsc');
const CONFIGURACION = 'jsconfig.json';
// Zonas del resumen; lo que no está en ninguna se cuenta en OTRA_ZONA
const ZONAS = ['scripts/', 'tests/', 'src/web/js/'];
const OTRA_ZONA = 'otros';
const NOMBRE_RESTO = 'resto del proyecto';
const FICHEROS_EN_DETALLE = 10;
const SALIDA_MAXIMA_BYTES = 64 * 1024 * 1024;

const PATRON_ERROR_FICHERO = /^(.+?)\(\d+,\d+\): error TS\d+:/;
const PATRON_ERROR = /error TS\d+:/;
const PATRON_CONTINUACION = /^\s+\S/;
const PATRON_DIRECTIVA = /@ts-(ignore|nocheck|expect-error)\b/;
const EXTENSION_CODIGO = '.js';

/**
 * Ruta con «/» en cualquier sistema, para compararla con las carpetas.
 * @param {string} ruta
 */
const normalizarRuta = ruta => ruta.replaceAll('\\', '/');

/**
 * Separa la salida de tsc en errores de un fichero (con sus líneas de detalle,
 * que van sangradas) y errores generales: los que no nombran un fichero o son
 * de la propia configuración.
 * @param {string} salida
 */
function leerErrores(salida) {
  /** @type {{ fichero: string, lineas: string[] }[]} */
  const errores = [];
  /** @type {string[]} */
  const generales = [];
  for (const linea of salida.split(/\r?\n/)) {
    if (PATRON_CONTINUACION.test(linea)) {
      errores.at(-1)?.lineas.push(linea);
      continue;
    }
    const fichero = PATRON_ERROR_FICHERO.exec(linea)?.[1];
    if (fichero && fichero !== CONFIGURACION) errores.push({ fichero: normalizarRuta(fichero), lineas: [linea] });
    else if (PATRON_ERROR.test(linea)) generales.push(linea);
  }
  return { errores, generales };
}

/**
 * Líneas de una carpeta con una directiva que silencia errores de tipos.
 * @param {string} carpeta
 * @returns {string[]} Cada una como «fichero:línea»
 */
function buscarDirectivas(carpeta) {
  return fs.readdirSync(path.join(RAIZ, carpeta), { recursive: true, encoding: 'utf8' })
    .filter(nombre => nombre.endsWith(EXTENSION_CODIGO))
    .sort()
    .flatMap(nombre => fs.readFileSync(path.join(RAIZ, carpeta, nombre), 'utf8')
      .split(/\r?\n/)
      .flatMap((linea, i) => (PATRON_DIRECTIVA.test(linea)
        ? [`${carpeta}${normalizarRuta(nombre)}:${i + 1}`]
        : [])));
}

/**
 * Ficheros con más errores, de mayor a menor.
 * @param {{ fichero: string }[]} errores
 */
function ficherosConMasErrores(errores) {
  /** @type {Map<string, number>} */
  const cuentas = new Map();
  for (const { fichero } of errores) cuentas.set(fichero, (cuentas.get(fichero) ?? 0) + 1);
  return [...cuentas].sort(([, a], [, b]) => b - a).slice(0, FICHEROS_EN_DETALLE);
}

console.log('🔎 ContratosCAM — Tipos');
const proceso = spawnSync(process.execPath, [TSC, '-p', CONFIGURACION, '--pretty', 'false'], {
  cwd: RAIZ,
  encoding: 'utf8',
  maxBuffer: SALIDA_MAXIMA_BYTES,
});
const { errores, generales } = leerErrores(proceso.stdout ?? '');

// Si tsc no ha podido comprobar el proyecto, las cuentas no valen
const sinResultado = proceso.status === null || (proceso.status !== 0 && errores.length === 0);
if (proceso.error || sinResultado || generales.length > 0 || proceso.stderr) {
  console.error('❌ tsc no ha podido comprobar los tipos');
  console.error([proceso.error?.message, proceso.stdout, proceso.stderr].filter(Boolean).join('\n'));
  process.exit(1);
}

const fallidas = [];

for (const carpeta of CARPETAS_A_CERO) {
  const propios = errores.filter(e => e.fichero.startsWith(carpeta));
  console.log(`\n${carpeta}: ${propios.length} errores (no admite ninguno)`);
  if (propios.length > 0) console.log(propios.flatMap(e => e.lineas).join('\n'));
  const directivas = buscarDirectivas(carpeta);
  if (directivas.length > 0) console.log(`Directivas prohibidas:\n${directivas.join('\n')}`);
  if (propios.length > 0 || directivas.length > 0) fallidas.push(carpeta);
}

const resto = errores.filter(e => !CARPETAS_A_CERO.some(c => e.fichero.startsWith(c)));
console.log(`\n${NOMBRE_RESTO}: ${resto.length} errores (tope ${TOPE_RESTO})`);
for (const zona of [...ZONAS, OTRA_ZONA]) {
  const cuenta = resto.filter(e => (ZONAS.find(z => e.fichero.startsWith(z)) ?? OTRA_ZONA) === zona).length;
  console.log(`   ${zona}: ${cuenta}`);
}

if (resto.length > TOPE_RESTO) {
  console.log(`\nHay ${resto.length - TOPE_RESTO} errores por encima del tope. Ficheros con más errores:`);
  ficherosConMasErrores(resto).forEach(([fichero, cuenta]) => console.log(`   ${cuenta}  ${fichero}`));
  fallidas.push(NOMBRE_RESTO);
} else if (resto.length < TOPE_RESTO) {
  console.log(`\n⚠️  Baja TOPE_RESTO a ${resto.length} en este mismo PR`);
}

terminarComprobacion(
  'Comprobaciones de tipos',
  CARPETAS_A_CERO.length + 1,
  fallidas.map(nombre => path.join(RAIZ, nombre)),
);
