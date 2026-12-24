/**
 * scripts/comprobar-listas.js
 *
 * Comprueba que las copias de las listas oficiales de códigos (tests/fixtures/,
 * registradas en lib/listas-oficiales.js) siguen siendo las publicadas: mismos
 * códigos y nombres y, en CODICE, que la única versión vigente es la de la
 * copia. No escribe nada: informa y termina con código 1 si hay diferencias o
 * alguna lista no se puede comprobar.
 *
 * Uso:
 *   node scripts/comprobar-listas.js                    Contra las listas publicadas
 *   node scripts/comprobar-listas.js --directorio=RUTA  Sin red: lee de RUTA cada fichero (con el
 *                                                       nombre de la copia) y el índice, codice-latest.html
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { opcion } from './lib/argumentos.js';
import {
  LISTAS_OFICIALES, INDICE_POR_FORMATO, leerLista, leerCopia, compararListas, hayDiferencias, versionesEnIndice,
} from './lib/listas-oficiales.js';
import { leerDeZip } from './lib/zip.js';

/** Timeout máximo por petición (ms) */
const TIMEOUT_MS = 60_000;

/** Intentos por petición: PLACSP corta conexiones de vez en cuando */
const INTENTOS = 5;

/** Espera tras el primer intento fallido (ms); crece con cada intento */
const PAUSA_REINTENTO_MS = 3_000;

/** User-Agent identificativo del proyecto */
const USER_AGENT = 'ContratosCAM/0.1 (https://github.com/albus-quinctus/ContratosCAM)';

/** Nombre del índice de CODICE en la carpeta de --directorio */
const FICHERO_INDICE = 'codice-latest.html';

/**
 * Descarga una URL, reintentando si falla.
 * @param {string} url
 * @returns {Promise<Buffer>}
 * @throws {Error} Si fallan todos los intentos
 */
async function descargar(url) {
  for (let intento = 1; ; intento++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (intento === INTENTOS) {
        throw new Error(`No se pudo descargar ${url}: ${error.cause?.message ?? error.message}`, { cause: error });
      }
      await new Promise(resolve => setTimeout(resolve, PAUSA_REINTENTO_MS * intento));
    }
  }
}

/**
 * Contenido de un fichero de dentro de un ZIP que está en memoria.
 * @param {Buffer} zip
 * @param {string} entrada
 * @returns {Buffer}
 */
function extraer(zip, entrada) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-listas-'));
  try {
    const ruta = path.join(carpeta, 'lista.zip');
    fs.writeFileSync(ruta, zip);
    return Buffer.from(leerDeZip(ruta, entrada), 'utf-8');
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
}

/** Lectura de las listas publicadas: cada URL se descarga una sola vez */
function origenEnLinea() {
  const descargas = new Map();
  const pedir = (url) => {
    if (!descargas.has(url)) descargas.set(url, descargar(url));
    return descargas.get(url);
  };
  return {
    lista: async lista => (lista.entradaZip ? extraer(await pedir(lista.url), lista.entradaZip) : pedir(lista.url)),
    indice: async url => (await pedir(url)).toString('utf-8'),
  };
}

/**
 * Lectura de las listas de una carpeta, sin red.
 * @param {string} directorio
 */
function origenLocal(directorio) {
  return {
    lista: async lista => fs.readFileSync(path.join(directorio, path.basename(lista.fichero))),
    indice: async () => fs.readFileSync(path.join(directorio, FICHERO_INDICE), 'utf-8'),
  };
}

/**
 * Motivos por los que la copia de una lista no coincide con la publicada.
 * @param {object} lista - Entrada de LISTAS_OFICIALES
 * @param {ReturnType<typeof origenEnLinea>} origen
 * @returns {Promise<string[]>} Vacío si coincide
 */
async function comprobarLista(lista, origen) {
  const diferencias = compararListas(leerCopia(lista.id), leerLista(await origen.lista(lista), lista));
  const motivos = hayDiferencias(diferencias) ? [
    ...diferencias.nuevos.map(c => `código nuevo ${c.codigo}: «${c.nombre}»`),
    ...diferencias.retirados.map(c => `código retirado ${c.codigo}: «${c.nombre}»`),
    ...diferencias.renombrados.map(c => `código ${c.codigo} renombrado: «${c.antes}» → «${c.despues}»`),
  ] : [];
  const indice = INDICE_POR_FORMATO[lista.formato];
  if (indice) {
    const versiones = versionesEnIndice(await origen.indice(indice), lista.nombre);
    if (versiones.join() !== lista.version) {
      motivos.push(`versión de la copia: ${lista.version}; en el índice: ${versiones.join(', ') || 'ninguna'}`);
    }
  }
  return motivos;
}

/**
 * Función principal: comprueba todas las listas, aunque falle alguna.
 */
async function main() {
  const directorio = opcion(process.argv.slice(2), 'directorio');
  const origen = directorio === null ? origenEnLinea() : origenLocal(directorio);

  console.log('📋 ContratosCAM — Listas oficiales de códigos');
  console.log('═'.repeat(60));

  let conProblemas = 0;
  for (const lista of LISTAS_OFICIALES) {
    const titulo = `${lista.nombre} ${lista.version}`;
    let motivos;
    try {
      motivos = await comprobarLista(lista, origen);
    } catch (error) {
      motivos = [`no se pudo comprobar: ${error.message}`];
    }
    if (motivos.length === 0) {
      console.log(`✅ ${titulo}`);
      continue;
    }
    conProblemas++;
    console.log(`❌ ${titulo}`);
    motivos.forEach(motivo => console.log(`   ${motivo}`));
  }

  console.log('═'.repeat(60));
  console.log(`📊 Listas que coinciden: ${LISTAS_OFICIALES.length - conProblemas}/${LISTAS_OFICIALES.length}`);
  if (conProblemas > 0) process.exitCode = 1;
}

await main();
