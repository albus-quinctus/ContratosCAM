/**
 * scripts/descargar-paquetes-ted.js
 *
 * Recupera de los paquetes mensuales oficiales de TED los XML de anuncios
 * antiguos, que la API de búsqueda que usa download-ted.js ya no alcanza, para
 * completar los contratos de TED almacenados a los que les falten datos.
 *
 * Cada paquete es un tar.gz con todos los anuncios de un mes (unos 150 MB), en
 * carpetas por día: 20160721_139/251100_2016.xml. El mes del paquete es el de
 * la fecha de publicación del contrato. Solo se extraen (con el comando tar del
 * sistema) los anuncios buscados, que quedan en data/raw/ted/ con el nombre que
 * espera parse-ted.js. No escribe en data/processed ni en data/trabajo.
 *
 * Documentación: https://docs.ted.europa.eu/ODS/latest/reuse/download-xml.html
 *
 * Por defecto no descarga nada: muestra los contratos, los meses y las URL.
 *
 * Uso:
 *   node scripts/descargar-paquetes-ted.js
 *   node scripts/descargar-paquetes-ted.js --descargar
 *
 * Opciones:
 *   --descargar         Descarga los paquetes y extrae los XML buscados
 *   --paquetes=CARPETA  Sin red: extrae de los AAAA-M.tar.gz ya descargados en CARPETA
 *   --todos             Todos los contratos de TED, no solo los incompletos
 *   --dry-run           Solo muestra lo que se haría, aunque se pasen las anteriores
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { setTimeout as esperar } from 'timers/promises';
import { fileURLToPath } from 'url';
import { USER_AGENT } from './download-ted.js';
import { leerContratos } from './lib/almacen-contratos.js';
import { opcion } from './lib/argumentos.js';
import { FUENTE } from './lib/fuentes.js';
import { esVacio } from './lib/integrar-lote.js';
import { CAMPO_CODIGO } from './lib/origen-campos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.join(__dirname, '../data/raw/ted');
const PARSED_PLACSP_FILE = path.join(__dirname, '../data/raw/parsed-licitaciones.json');

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Campos que, si le faltan a un contrato, justifican volver a leer su anuncio.
 * Si el campo está vacío pero su código de origen no, el anuncio ya se leyó y
 * no da el valor (p. ej. el código 9 de PR_PROC, «no procede»): no se repite.
 */
const CAMPOS_A_COMPLETAR = Object.freeze(['procedimiento', 'tipo']);

const URL_PAQUETES = 'https://ted.europa.eu/packages/monthly';

const EXTENSION_PAQUETE = '.tar.gz';

/** Tipo de contenido de un paquete: una respuesta de otro tipo no es un paquete */
const TIPO_PAQUETE = 'application/gzip';

/** Ruta de un anuncio dentro de un paquete: carpeta del día y NNNNNN_AAAA.xml */
const PATRON_ANUNCIO = /^(?:\.\/)?\w+\/(\d+_\d{4}\.xml)$/;

/** Timeout máximo por paquete (ms) */
const TIMEOUT_MS = 10 * 60_000;

/** Intentos por paquete */
const INTENTOS = 3;

/** Pausa antes de reintentar, que crece con cada intento (ms) */
const PAUSA_MS = 3_000;

/** Salida máxima de tar: la lista de un mes completo pasa del megabyte */
const MAX_SALIDA_TAR = 64 * 1024 * 1024;

// ─────────────────────────────────────────────────────────────────────────────
// Selección
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Contratos de TED cuyo anuncio hay que recuperar.
 * @param {object[]} contratos
 * @param {boolean} [todos] - También los que no tienen ningún campo por completar
 * @returns {object[]}
 */
export function seleccionarContratos(contratos, todos = false) {
  return contratos.filter(c => c.fuente === FUENTE.TED
    && !esVacio(c.ted_publication_number)
    && (todos || CAMPOS_A_COMPLETAR.some(campo => esVacio(c[campo]) && esVacio(c[CAMPO_CODIGO[campo]]))));
}

/**
 * Mes del paquete que contiene el anuncio de un contrato, sin ceros a la
 * izquierda (p. ej. "2016-7").
 * @param {object} contrato
 * @returns {string|null} null si no tiene fecha de publicación
 */
function mesDe(contrato) {
  if (esVacio(contrato.fecha_publicacion)) return null;
  const [anio, mes] = contrato.fecha_publicacion.split('-');
  return `${anio}-${Number(mes)}`;
}

/**
 * Agrupa por paquete los números de publicación, del mes más antiguo al más
 * reciente. Los contratos sin fecha no se pueden situar en ninguno.
 * @param {object[]} contratos
 * @returns {{ paquetes: Array<{mes: string, url: string, numeros: string[]}>, sinFecha: string[] }}
 */
export function agruparPorMes(contratos) {
  const porMes = new Map();
  const sinFecha = [];
  for (const contrato of contratos) {
    const mes = mesDe(contrato);
    if (!mes) {
      sinFecha.push(contrato.ted_publication_number);
      continue;
    }
    if (!porMes.has(mes)) porMes.set(mes, new Set());
    porMes.get(mes).add(contrato.ted_publication_number);
  }
  const paquetes = [...porMes.keys()]
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
    .map(mes => ({ mes, url: `${URL_PAQUETES}/${mes}`, numeros: [...porMes.get(mes)] }));
  return { paquetes, sinFecha };
}

/**
 * Cifras del número de anuncio en el nombre del fichero: los anuncios del
 * esquema de TED anterior a eForms llevan 6, con ceros a la izquierda
 * (p. ej. 004129_2017.xml)
 */
const CIFRAS_NUMERO_ANUNCIO = 6;

/**
 * Nombre de un anuncio dentro de un paquete.
 * @param {string} numero - Número de publicación (p. ej. "251100-2016" o "4129-2017")
 * @returns {string}
 */
export function nombreEnPaquete(numero) {
  const [anuncio, anio] = numero.split('-');
  return `${anuncio.padStart(CIFRAS_NUMERO_ANUNCIO, '0')}_${anio}.xml`;
}

/**
 * Nombre con el que parse-ted.js espera el XML de un anuncio.
 * @param {string} numero
 * @returns {string}
 */
export function nombreXml(numero) {
  return `ted-${numero}.xml`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Descarga y extracción
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Descarga un paquete en streaming, reintentando si falla.
 * @param {string} url
 * @param {string} destino
 * @throws {Error} Si fallan todos los intentos
 */
async function descargarPaquete(url, destino) {
  for (let intento = 1; ; intento++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const tipo = response.headers.get('content-type') ?? '';
      if (!response.ok || !tipo.startsWith(TIPO_PAQUETE)) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status} (${tipo || 'sin tipo'}): no es un paquete`);
      }
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destino));
      return;
    } catch (error) {
      if (intento === INTENTOS) {
        throw new Error(`No se pudo descargar: ${error.cause?.message ?? error.message}`, { cause: error });
      }
      await esperar(PAUSA_MS * intento);
    }
  }
}

/**
 * Ejecuta el comando tar del sistema, sin intérprete de órdenes.
 * @param {string[]} args
 * @returns {string} Su salida
 * @throws {Error} Si no se puede ejecutar o termina con error
 */
function tar(args) {
  const { status, stdout, stderr, error } = spawnSync('tar', args, { encoding: 'utf-8', maxBuffer: MAX_SALIDA_TAR });
  if (error) throw new Error(`No se pudo ejecutar tar: ${error.message}`, { cause: error });
  if (status !== 0) throw new Error(`tar terminó con error: ${stderr.trim().substring(0, 200)}`);
  return stdout;
}

/**
 * Extrae de un paquete los anuncios buscados y los copia con el nombre que
 * espera parse-ted.js.
 * @param {string} paquete - Ruta del tar.gz
 * @param {string[]} numeros - Números de publicación buscados
 * @param {string} temporal - Carpeta donde crear la de extracción
 * @param {string} destino - Carpeta de los XML
 * @returns {string[]} Números encontrados
 */
export function extraerAnuncios(paquete, numeros, temporal, destino) {
  const buscados = new Map(numeros.map(numero => [nombreEnPaquete(numero), numero]));
  const miembros = tar(['-tzf', paquete]).split(/\r?\n/)
    .map(miembro => ({ miembro, numero: buscados.get(miembro.match(PATRON_ANUNCIO)?.[1]) }))
    .filter(({ numero }) => numero);
  if (miembros.length === 0) return [];

  const extraccion = fs.mkdtempSync(path.join(temporal, 'extraccion-'));
  try {
    tar(['-xzf', paquete, '-C', extraccion, ...miembros.map(m => m.miembro)]);
    fs.mkdirSync(destino, { recursive: true });
    // Solo ficheros normales: un enlace dentro del paquete podría apuntar fuera
    const extraidos = miembros.filter(({ miembro }) => fs.lstatSync(path.join(extraccion, miembro)).isFile());
    for (const { miembro, numero } of extraidos) {
      fs.copyFileSync(path.join(extraccion, miembro), path.join(destino, nombreXml(numero)));
    }
    return extraidos.map(m => m.numero);
  } finally {
    fs.rmSync(extraccion, { recursive: true, force: true });
  }
}

/**
 * Obtiene cada paquete (descargado o de la carpeta indicada) y extrae sus
 * anuncios. Si uno falla, sigue con los demás.
 * @param {Array<{mes: string, url: string, numeros: string[]}>} paquetes
 * @param {string|null} carpeta - Paquetes ya descargados; null para descargarlos
 * @returns {Promise<{encontrados: Set<string>, fallidos: string[]}>}
 */
async function procesarPaquetes(paquetes, carpeta) {
  const temporal = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-ted-'));
  const encontrados = new Set();
  const fallidos = [];
  try {
    for (const { mes, url, numeros } of paquetes) {
      const archivo = `${mes}${EXTENSION_PAQUETE}`;
      const paquete = path.join(carpeta ?? temporal, archivo);
      try {
        if (carpeta === null) {
          console.log(`  ↓ ${mes}: ${url}`);
          await descargarPaquete(url, paquete);
        } else if (!fs.existsSync(paquete)) {
          throw new Error(`No está ${archivo} en ${carpeta}`);
        }
        const extraidos = extraerAnuncios(paquete, numeros, temporal, RAW_DIR);
        extraidos.forEach(numero => encontrados.add(numero));
        console.log(`  ✅ ${mes}: ${extraidos.length}/${numeros.length} anuncios`);
      } catch (error) {
        console.error(`  ❌ ${mes}: ${error.message}`);
        fallidos.push(mes);
      } finally {
        // Cada paquete descargado se borra antes de pedir el siguiente
        if (carpeta === null) fs.rmSync(paquete, { force: true });
      }
    }
  } finally {
    fs.rmSync(temporal, { recursive: true, force: true });
  }
  return { encontrados, fallidos };
}

/**
 * Muestra cómo integrar los XML extraídos. transform.js exige el fichero de
 * PLACSP: si no está, hay que crearlo vacío (lo almacenado no se pierde).
 */
function mostrarSiguientePaso() {
  const pasoPrevio = fs.existsSync(PARSED_PLACSP_FILE) ? '' : "echo '[]' > data/raw/parsed-licitaciones.json && ";
  console.log(`💡 Siguiente paso: ${pasoPrevio}npm run parse:ted && npm run transform`);
}

async function main() {
  const args = process.argv.slice(2);
  const carpeta = opcion(args, 'paquetes');
  const simular = args.includes('--dry-run') || (carpeta === null && !args.includes('--descargar'));

  console.log('🇪🇺 ContratosCAM — Paquetes mensuales de TED');
  console.log('═'.repeat(60));

  const contratos = seleccionarContratos(leerContratos(), args.includes('--todos'));
  const { paquetes, sinFecha } = agruparPorMes(contratos);
  const buscados = [...paquetes.flatMap(p => p.numeros), ...sinFecha];
  console.log(`📋 Anuncios buscados: ${buscados.length} (${paquetes.length} paquetes mensuales)`);
  paquetes.forEach(({ mes, url, numeros }) => console.log(`  📦 ${mes}: ${numeros.length} anuncios — ${url}`));

  if (buscados.length === 0) {
    console.log('\n✅ No hay contratos de TED por completar.');
    return;
  }
  if (simular) {
    console.log('\n🔍 Simulación: no se ha descargado ni extraído nada. Para hacerlo, repite con --descargar');
    return;
  }

  const { encontrados, fallidos } = await procesarPaquetes(paquetes, carpeta);
  const noEncontrados = buscados.filter(numero => !encontrados.has(numero));

  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN');
  console.log('─'.repeat(60));
  console.log(`  🔍 Buscados: ${buscados.length}`);
  console.log(`  ✅ Encontrados: ${encontrados.size}`);
  console.log(`  ❌ No encontrados: ${noEncontrados.length}`);
  if (noEncontrados.length > 0) console.log(`     ${noEncontrados.join(', ')}`);
  if (fallidos.length > 0) console.log(`  ⚠️  Paquetes que han fallado: ${fallidos.join(', ')}`);
  console.log(`  📁 Directorio: ${RAW_DIR}`);
  console.log('═'.repeat(60));

  if (encontrados.size > 0) mostrarSiguientePaso();
  if (noEncontrados.length > 0) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('❌ Error fatal:', err.message);
    process.exit(1);
  });
}
