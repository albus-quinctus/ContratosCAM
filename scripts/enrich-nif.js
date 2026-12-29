/**
 * scripts/enrich-nif.js
 *
 * Enriquece los contratos adjudicados que carecen de NIF del adjudicatario.
 * Usa múltiples fuentes gratuitas en cascada:
 *
 *   1. Caché local (data/processed/nif-cache.json)
 *   2. Scraping de la ficha PLACSP (url_origen del contrato)
 *   3. OpenCorporates API (500 req/día gratis)
 *
 * Un NIF solo se acepta si es el de una empresa (con el control correcto, no
 * de un organismo público) y la fuente lo asocia al nombre del adjudicatario;
 * ante la duda, el contrato se queda sin NIF. Un nombre solo se anota como no
 * encontrado cuando todas las fuentes han respondido, y se vuelve a buscar
 * pasado DIAS_REINTENTO_NO_ENCONTRADO.
 *
 * El script es idempotente: puede interrumpirse y reanudarse sin duplicar consultas.
 * Respeta rate limits y añade delays entre peticiones.
 *
 * Entrada:  data/trabajo/contratos/ si hay cambios sin publicar, si no data/processed/contratos/
 * Salida:   data/trabajo/contratos/ (se publica con npm run validate && npm run publicar)
 *           data/processed/nif-cache.json (caché persistente)
 *
 * Uso:
 *   node scripts/enrich-nif.js                → muestra cuántos contratos y consultas serían
 *   node scripts/enrich-nif.js --dry-run      → consulta las fuentes sin escribir nada
 *   node scripts/enrich-nif.js --confirmar=N  → consulta y guarda; N debe coincidir con los contratos a procesar
 *
 * Opciones: --max=N y --source=placsp|opencorporates|all
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirVigente, leerContratos, guardarContratos } from './lib/almacen-contratos.js';
import { claveEmpresa } from './lib/entity-resolver.js';
import { nifFiable, tipoDeNif, TIPO_NIF } from './lib/nif.js';
import { normalizarNif } from './lib/nif-adjudicatario.js';
import { opcion, enteroDeOpcion, leerConfirmacion, CONFIRMACION } from './lib/argumentos.js';
import { esFichaPlacsp, textosDeHTML } from './lib/ficha-placsp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(__dirname, '../data/processed/nif-cache.json');

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

/** Delay entre peticiones a PLACSP (ms) */
const DELAY_PLACSP_MS = 2_000;

/** Delay entre peticiones a OpenCorporates (ms) */
const DELAY_OPENCORPORATES_MS = 3_000;

/** Timeout por petición HTTP (ms) */
const TIMEOUT_MS = 15_000;

/** Máximo de consultas a OpenCorporates por ejecución (margen de seguridad sobre 500/día) */
const MAX_OPENCORPORATES_POR_EJECUCION = 400;

/** User-Agent identificativo del proyecto */
const USER_AGENT = 'ContratosCAM/0.1 (https://github.com/albus-quinctus/ContratosCAM; transparencia ciudadana)';

/** Longitud mínima de un nombre para buscarlo en OpenCorporates */
const LONGITUD_MINIMA_NOMBRE = 3;

/** Letras iniciales del NIF de las administraciones y organismos públicos */
const LETRAS_NIF_ORGANISMO = Object.freeze(['P', 'Q', 'S']);

/** Caracteres que como máximo separan el nombre del adjudicatario de su NIF en la ficha */
const DISTANCIA_MAXIMA_NOMBRE_NIF = 150;

/** Días que se respeta un «no encontrado» de la caché antes de volver a buscar */
const DIAS_REINTENTO_NO_ENCONTRADO = 30;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

const FLAG_DRY_RUN = '--dry-run';

/** Fuentes de NIF que se pueden elegir con --source (TODAS las consulta en cascada) */
const FUENTE_NIF = Object.freeze({
  TODAS: 'all',
  PLACSP: 'placsp',
  OPENCORPORATES: 'opencorporates',
});

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pausa la ejecución.
 * @param {number} ms
 */
function esperar(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Fetch con timeout.
 * @param {string} url
 * @param {object} options
 * @returns {Promise<Response>}
 */
async function fetchConTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': USER_AGENT,
        ...options.headers,
      },
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Caché de NIFs
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Indica si un NIF es el de una empresa: de persona jurídica, con el control
 * correcto y que no sea de una administración u organismo público.
 * @param {string|null} nif - Normalizado
 * @returns {boolean}
 */
function esNifDeEmpresa(nif) {
  return nifFiable(nif)
    && tipoDeNif(nif).tipo === TIPO_NIF.PERSONA_JURIDICA
    && !LETRAS_NIF_ORGANISMO.includes(nif[0]);
}

/**
 * Indica si una entrada de la caché sigue valiendo: un NIF de empresa, o un
 * «no encontrado» reciente.
 * @param {{ nif: string|null, no_encontrado?: boolean, fecha: string }} entrada
 * @param {Date} ahora
 * @returns {boolean}
 */
function entradaVigente(entrada, ahora) {
  if (entrada.nif) return esNifDeEmpresa(entrada.nif);
  return Boolean(entrada.no_encontrado)
    && (ahora - new Date(entrada.fecha)) / MS_POR_DIA < DIAS_REINTENTO_NO_ENCONTRADO;
}

/**
 * Carga la caché de NIFs desde disco, sin las entradas que ya no valen.
 * @param {string} [ruta]
 * @param {Date} [ahora]
 * @returns {Map<string, {nif: string|null, fuente?: string, no_encontrado?: boolean, fecha: string}>}
 *   Indexada por claveEmpresa del nombre
 * @throws {Error} Si el fichero existe y no se puede leer como caché
 */
export function cargarCache(ruta = CACHE_FILE, ahora = new Date()) {
  if (!fs.existsSync(ruta)) return new Map();
  let datos;
  try {
    datos = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
  } catch (error) {
    throw new Error(`Caché de NIF corrupta (${ruta}): ${error.message}`, { cause: error });
  }
  if (datos === null || typeof datos !== 'object' || Array.isArray(datos)) {
    throw new Error(`Caché de NIF corrupta (${ruta}): no es un objeto`);
  }
  return new Map(Object.entries(datos).filter(([, entrada]) => entradaVigente(entrada, ahora)));
}

/**
 * Guarda la caché de NIFs a disco.
 * @param {Map<string, object>} cache
 */
function guardarCache(cache) {
  const obj = Object.fromEntries(cache);
  fs.writeFileSync(CACHE_FILE, JSON.stringify(obj, null, 2), 'utf-8');
}

// ─────────────────────────────────────────────────────────────────────────────
// Fuente 1: Scraping de ficha PLACSP
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Posiciones (inicio y fin) de un nombre, como palabras completas, en un texto
 * ya reducido con claveEmpresa.
 * @param {string} texto
 * @param {string|null} nombre
 * @returns {Array<[number, number]>}
 */
function posicionesDe(texto, nombre) {
  const clave = nombre ? claveEmpresa(nombre) : '';
  if (!clave) return [];
  const patron = new RegExp(`(?<![a-z0-9])${clave.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g');
  return [...texto.matchAll(patron)].map(m => [m.index, m.index + m[0].length]);
}

/**
 * Caracteres que separan un tramo del más cercano de una lista.
 * @param {[number, number]} tramo
 * @param {Array<[number, number]>} otros
 * @returns {number} Infinity si la lista está vacía
 */
function distancia([inicio, fin], otros) {
  return Math.min(Infinity, ...otros.map(([desde, hasta]) => Math.max(0, desde - fin, inicio - hasta)));
}

/**
 * NIF del adjudicatario en una ficha: el único NIF de empresa que está junto a
 * su nombre y más cerca de él que del nombre del órgano.
 * @param {string} html
 * @param {{ adjudicatario: string, organismo?: string|null }} contrato
 * @returns {string|null} null si no hay ninguno o hay varios
 */
export function extraerNifDeFicha(html, { adjudicatario, organismo }) {
  const texto = claveEmpresa(textosDeHTML(html).join(' '));
  const nombres = posicionesDe(texto, adjudicatario);
  const organos = posicionesDe(texto, organismo);
  const candidatos = new Set();
  for (const hallazgo of texto.matchAll(/[a-z0-9-]+/g)) {
    const nif = normalizarNif(hallazgo[0]);
    if (!esNifDeEmpresa(nif)) continue;
    const tramo = [hallazgo.index, hallazgo.index + hallazgo[0].length];
    const alNombre = distancia(tramo, nombres);
    if (alNombre <= DISTANCIA_MAXIMA_NOMBRE_NIF && alNombre < distancia(tramo, organos)) candidatos.add(nif);
  }
  return candidatos.size === 1 ? [...candidatos][0] : null;
}

/**
 * Intenta extraer el NIF del adjudicatario de la ficha web de PLACSP.
 * La página del contrato a veces muestra el NIF aunque no esté en el feed Atom.
 *
 * @param {object} contrato
 * @returns {Promise<{ nif: string|null, respondio: boolean }>} `respondio` es
 *   false si la consulta ha fallado (red, tiempo agotado o respuesta de error)
 */
async function buscarNifEnPLACSP(contrato) {
  try {
    const response = await fetchConTimeout(contrato.url_origen, {
      headers: {
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
    });
    if (!response.ok) return { nif: null, respondio: false };
    return { nif: extraerNifDeFicha(await response.text(), contrato), respondio: true };
  } catch {
    return { nif: null, respondio: false };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Fuente 2: OpenCorporates API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Busca el NIF/CIF de una empresa en OpenCorporates, entre las que se llaman
 * igual. API gratuita con límite de 500 req/día.
 *
 * @param {object} contrato
 * @returns {Promise<{ nif: string|null, respondio: boolean, limitada?: boolean }>}
 *   `limitada` si la API ha rechazado la consulta por exceso de peticiones
 */
async function buscarNifEnOpenCorporates({ adjudicatario }) {
  const query = encodeURIComponent(adjudicatario);
  const url = `https://api.opencorporates.com/v0.4/companies/search?q=${query}&jurisdiction_code=es&per_page=5&order=score`;

  try {
    const response = await fetchConTimeout(url, {
      headers: { 'Accept': 'application/json' },
    });
    if (!response.ok) return { nif: null, respondio: false, limitada: response.status === 429 };

    const data = await response.json();
    const clave = claveEmpresa(adjudicatario);
    // En España, company_number es el CIF/NIF
    const nifs = new Set((data?.results?.companies || [])
      .filter(({ company }) => company?.name && claveEmpresa(company.name) === clave)
      .map(({ company }) => normalizarNif(company.company_number))
      .filter(esNifDeEmpresa));
    return { nif: nifs.size === 1 ? [...nifs][0] : null, respondio: true };
  } catch {
    return { nif: null, respondio: false };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Cascada de fuentes
// ─────────────────────────────────────────────────────────────────────────────

/** Fuentes de NIF, en el orden en que se consultan */
const FUENTES = Object.freeze([
  {
    id: FUENTE_NIF.PLACSP,
    origenCache: 'placsp_scraping',
    pausaMs: DELAY_PLACSP_MS,
    maximoConsultas: Infinity,
    aplica: contrato => esFichaPlacsp(contrato.url_origen),
    buscar: buscarNifEnPLACSP,
  },
  {
    id: FUENTE_NIF.OPENCORPORATES,
    origenCache: 'opencorporates',
    pausaMs: DELAY_OPENCORPORATES_MS,
    maximoConsultas: MAX_OPENCORPORATES_POR_EJECUCION,
    aplica: contrato => contrato.adjudicatario.length >= LONGITUD_MINIMA_NOMBRE,
    buscar: buscarNifEnOpenCorporates,
  },
]);

/**
 * Indica si hay que consultar una fuente de NIF con la opción --source elegida.
 * @param {string} elegida - Valor de --source
 * @param {string} fuente - Fuente de FUENTE_NIF
 * @returns {boolean}
 */
function consultarFuente(elegida, fuente) {
  return elegida === FUENTE_NIF.TODAS || elegida === fuente;
}

/**
 * Consultas que haría como máximo una ejecución, sin contar lo que ya está en caché.
 * @param {object[]} contratos
 * @param {Map<string, object>} cache
 * @param {string} elegida - Valor de --source
 * @returns {Array<{ fuente: string, consultas: number }>}
 */
export function consultasPrevistas(contratos, cache, elegida) {
  const pendientes = contratos.filter(c => !cache.has(claveEmpresa(c.adjudicatario)));
  return FUENTES
    .filter(({ id }) => consultarFuente(elegida, id))
    .map(({ id, aplica, maximoConsultas }) => ({ fuente: id, consultas: Math.min(pendientes.filter(aplica).length, maximoConsultas) }));
}

/**
 * Busca el NIF de cada contrato en la caché y en las fuentes, y lo anota en el
 * propio contrato y en la caché.
 *
 * @param {object[]} contratos - Adjudicados sin NIF (se modifican)
 * @param {Map<string, object>} cache - Se modifica
 * @param {object} opciones
 * @param {string} opciones.fuente - Valor de --source
 * @param {string} opciones.hoy - Fecha de las entradas nuevas de la caché
 * @param {(fuente: object) => Promise<void>} [opciones.pausar] - Espera antes de cada consulta
 * @param {(procesados: number) => void} [opciones.alProgresar] - Cada 50 contratos
 * @returns {Promise<{ desdeCache: number, noEncontrados: number, errores: number,
 *   encontrados: Record<string, number>, consultas: Record<string, number> }>}
 */
export async function enriquecer(contratos, cache, { fuente, hoy, pausar = ({ pausaMs }) => esperar(pausaMs), alProgresar }) {
  const porFuente = () => Object.fromEntries(FUENTES.map(({ id }) => [id, 0]));
  const stats = { desdeCache: 0, noEncontrados: 0, errores: 0, encontrados: porFuente(), consultas: porFuente() };
  const agotadas = new Set();

  for (let i = 0; i < contratos.length; i++) {
    const contrato = contratos[i];
    const clave = claveEmpresa(contrato.adjudicatario);
    if (i > 0 && i % 50 === 0) alProgresar?.(i);

    const enCache = cache.get(clave);
    if (enCache) {
      if (enCache.nif) {
        contrato.nif_adjudicatario = enCache.nif;
        stats.desdeCache++;
      } else {
        stats.noEncontrados++;
      }
      continue;
    }

    // Solo es «no encontrado» si todas las fuentes que aplican han respondido
    let todasRespondieron = true;
    let hallado = null;
    for (const config of FUENTES) {
      if (!config.aplica(contrato)) continue;
      if (stats.consultas[config.id] >= config.maximoConsultas && !agotadas.has(config.id)) {
        console.log(`  ⚠️  Límite de ${config.id} alcanzado (${config.maximoConsultas} consultas)`);
        agotadas.add(config.id);
      }
      if (!consultarFuente(fuente, config.id) || agotadas.has(config.id)) {
        todasRespondieron = false;
        continue;
      }

      await pausar(config);
      stats.consultas[config.id]++;
      const { nif, respondio, limitada } = await config.buscar(contrato);
      if (limitada) {
        console.log(`  ⚠️  Rate limit alcanzado en ${config.id}`);
        agotadas.add(config.id);
      }
      if (!respondio) {
        stats.errores++;
        todasRespondieron = false;
      }
      if (nif) {
        hallado = { nif, fuente: config.origenCache };
        stats.encontrados[config.id]++;
        break;
      }
    }

    if (hallado) {
      contrato.nif_adjudicatario = hallado.nif;
      cache.set(clave, { ...hallado, fecha: hoy, nombre_original: contrato.adjudicatario });
      continue;
    }
    stats.noEncontrados++;
    if (todasRespondieron) {
      cache.set(clave, { nif: null, no_encontrado: true, fecha: hoy, nombre_original: contrato.adjudicatario });
    }
  }

  return stats;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🔍 ContratosCAM — Enriquecimiento de NIFs');
  console.log('═'.repeat(60));

  // Parsear argumentos
  const args = process.argv.slice(2);
  const dryRun = args.includes(FLAG_DRY_RUN);
  const maxContratos = enteroDeOpcion(args, 'max', Infinity);
  const source = opcion(args, 'source') ?? FUENTE_NIF.TODAS;
  if (!Object.values(FUENTE_NIF).includes(source)) {
    throw new Error(`--source debe ser ${Object.values(FUENTE_NIF).join(', ')}: «${source}»`);
  }

  console.log(`📋 Configuración:`);
  console.log(`   Máximo contratos: ${maxContratos === Infinity ? 'sin límite' : maxContratos}`);
  console.log(`   Fuentes: ${source}`);
  console.log('');

  // Verificar que existe el archivo de contratos
  if (!dirVigente()) {
    console.error('❌ No se encontraron contratos en data/processed/contratos/');
    console.error('   Ejecuta primero: npm run transform');
    process.exit(1);
  }

  // Cargar contratos
  const contratos = leerContratos();
  console.log(`📥 Contratos cargados: ${contratos.length}`);

  // Identificar contratos que necesitan NIF
  const sinNif = contratos.filter(c => c.adjudicatario && !c.nif_adjudicatario);
  console.log(`🔍 Contratos adjudicados sin NIF: ${sinNif.length}`);

  if (sinNif.length === 0) {
    console.log('\n✅ Todos los contratos adjudicados ya tienen NIF. Nada que hacer.');
    return;
  }

  // Cargar caché
  const cache = cargarCache();
  console.log(`💾 Caché cargada: ${cache.size} entradas vigentes`);

  // Limitar el número de contratos a procesar
  const aProcesar = sinNif.slice(0, maxContratos);
  console.log(`\n📌 Contratos afectados: ${aProcesar.length}`);
  for (const { fuente, consultas } of consultasPrevistas(aProcesar, cache, source)) {
    console.log(`   Consultas previstas a ${fuente}: hasta ${consultas}`);
  }

  if (!dryRun) {
    const confirmacion = leerConfirmacion(args, aProcesar.length);
    if (confirmacion === CONFIRMACION.SIMULAR) {
      console.log(`\n🔍 Sin cambios. Para consultar y guardar: npm run enrich:nif -- --confirmar=${aProcesar.length}`);
      return;
    }
    if (confirmacion === CONFIRMACION.NO_COINCIDE) {
      throw new Error(`--confirmar=${opcion(args, 'confirmar')} no coincide con los ${aProcesar.length} contratos a procesar. No se ha hecho nada.`);
    }
  }

  console.log(`\n🚀 Procesando ${aProcesar.length} contratos...`);
  console.log('─'.repeat(60));

  const stats = await enriquecer(aProcesar, cache, {
    fuente: source,
    hoy: new Date().toISOString().split('T')[0],
    alProgresar: procesados => {
      console.log(`  📊 Progreso: ${procesados}/${aProcesar.length}`);
      if (!dryRun) guardarCache(cache);
    },
  });

  // ─── Guardar resultados ─────────────────────────────────────────────────
  // aProcesar tiene los mismos objetos que contratos: ya llevan su NIF
  if (!dryRun) {
    console.log('\n💾 Guardando resultados...');
    guardarContratos(contratos);
    guardarCache(cache);
  }

  // ─── Resumen ────────────────────────────────────────────────────────────
  const totalEncontrados = stats.desdeCache + Object.values(stats.encontrados).reduce((a, b) => a + b, 0);

  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE ENRIQUECIMIENTO DE NIFs');
  console.log('─'.repeat(60));
  console.log(`  🔍 Contratos procesados: ${aProcesar.length}`);
  console.log(`  ✅ NIFs encontrados: ${totalEncontrados} (${(totalEncontrados / Math.max(1, aProcesar.length) * 100).toFixed(1)}%)`);
  console.log(`     • Desde caché: ${stats.desdeCache}`);
  for (const [fuente, n] of Object.entries(stats.encontrados)) console.log(`     • Desde ${fuente}: ${n}`);
  console.log(`  ❌ No encontrados: ${stats.noEncontrados}`);
  console.log(`  📡 Consultas realizadas (fallidas: ${stats.errores}):`);
  for (const [fuente, n] of Object.entries(stats.consultas)) console.log(`     • ${fuente}: ${n}`);
  console.log('═'.repeat(60));

  // Completitud final
  const totalConNif = contratos.filter(c => c.nif_adjudicatario).length;
  const totalAdjudicados = contratos.filter(c => c.adjudicatario).length;
  console.log(`\n📈 Completitud NIF: ${totalConNif}/${totalAdjudicados} adjudicados (${(totalConNif / totalAdjudicados * 100).toFixed(1)}%)`);

  console.log(dryRun ? '\n✅ Simulación completada: no se ha escrito nada.' : '\n✅ Enriquecimiento completado.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('❌ Error fatal:', err.message);
    process.exit(1);
  });
}
