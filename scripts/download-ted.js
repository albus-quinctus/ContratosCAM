/**
 * scripts/download-ted.js
 *
 * Descarga datos de contratos de la Comunidad de Madrid desde
 * TED (Tenders Electronic Daily) — el diario oficial de licitaciones de la UE.
 *
 * Los contratos que superan los umbrales europeos (~221.000€ servicios,
 * ~5,5M€ obras) se publican obligatoriamente en TED.
 *
 * Estrategia:
 * 1. Buscar notices de España con buyer-city=Madrid via API v3
 * 2. Descargar el XML de cada notice
 * 3. Guardar los XMLs en data/raw/ted/
 *
 * API: POST https://api.ted.europa.eu/v3/notices/search
 * Docs: https://docs.ted.europa.eu
 *
 * No forma parte del ETL semanal: TED es una fuente histórica (avisos de
 * 2016-2017). La búsqueda no pide orden y se queda en MAX_PAGINAS, así que
 * cada ejecución traía los mismos avisos, los más antiguos de la API, y los
 * posteriores en eForms (desde 2023) no se leen. Ver docs/fuentes-datos.md.
 *
 * Uso: node scripts/download-ted.js (solo manual)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pedir, esperar, escribirAtomico } from './lib/red.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.join(__dirname, '../data/raw/ted');

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

/** Timeout máximo por petición (ms) */
const TIMEOUT_MS = 30_000;

/** Pausa entre descargas de XMLs individuales (ms) */
const DELAY_ENTRE_DESCARGAS_MS = 1_000;

/** Pausa entre páginas de búsqueda (ms) */
const DELAY_ENTRE_PAGINAS_MS = 2_000;

/** Número máximo de páginas de búsqueda */
const MAX_PAGINAS = 20;

/** Resultados por página de búsqueda */
const RESULTADOS_POR_PAGINA = 100;

/** Marcas de las que debe contener al menos una el XML de un anuncio */
const MARCAS_XML_TED = Object.freeze(['<TED_EXPORT', '<?xml']);

// ─────────────────────────────────────────────────────────────────────────────
// API de TED
// ─────────────────────────────────────────────────────────────────────────────

const TED_SEARCH_URL = 'https://api.ted.europa.eu/v3/notices/search';

/**
 * Query de búsqueda para TED.
 * - buyer-country=ESP: contratos de España
 * - buyer-city=Madrid: compradores en Madrid (incluye CAM y Ayuntamiento)
 *
 * Nota: No existe un campo "buyer-nuts-code" en la API v3.
 * El filtrado fino por NUTS ES300 se hace en el parser al leer el XML.
 */
const SEARCH_QUERY = 'buyer-country=ESP AND buyer-city=Madrid';

/**
 * Campos que pedimos en la búsqueda (solo para que la API acepte la petición).
 * Los datos reales se extraen del XML de cada notice.
 */
const SEARCH_FIELDS = ['BT-01-notice'];

// ─────────────────────────────────────────────────────────────────────────────
// Funciones
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Busca notices en la API de TED.
 * @param {number} page - Número de página (1-based)
 * @returns {Promise<{notices: Array<{publication-number: string, links: object}>}>}
 */
function buscarNotices(page) {
  return pedir(TED_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: SEARCH_QUERY,
      fields: SEARCH_FIELDS,
      limit: RESULTADOS_POR_PAGINA,
      page: page,
    }),
    timeoutMs: TIMEOUT_MS,
    leer: response => response.json(),
  });
}

/**
 * Descarga el XML de un notice de TED.
 * @param {string} xmlUrl - URL del XML
 * @returns {Promise<string>} Contenido XML
 */
function descargarNoticeXml(xmlUrl) {
  return pedir(xmlUrl, {
    timeoutMs: TIMEOUT_MS,
    leer: async response => {
      const xml = await response.text();
      if (!MARCAS_XML_TED.some(marca => xml.includes(marca))) {
        throw new Error('Respuesta no parece XML válido');
      }
      return xml;
    },
  });
}

/**
 * Función principal: busca y descarga notices de TED para la CAM.
 */
async function main() {
  console.log('🇪🇺 ContratosCAM — Descarga de datos de TED (UE)');
  console.log('═'.repeat(60));
  console.log(`📡 API: ${TED_SEARCH_URL}`);
  console.log(`🔍 Query: ${SEARCH_QUERY}`);
  console.log(`📑 Máximo de páginas: ${MAX_PAGINAS} (${MAX_PAGINAS * RESULTADOS_POR_PAGINA} notices max)`);
  console.log('');

  // Crear directorio si no existe
  if (!fs.existsSync(RAW_DIR)) {
    fs.mkdirSync(RAW_DIR, { recursive: true });
  }

  // Fase 1: Buscar todos los publication-numbers
  console.log('📋 Fase 1: Buscando notices en TED...');
  console.log('─'.repeat(60));

  const todosLosNotices = [];
  let pagina = 1;
  let hayMasResultados = true;
  let busquedaIncompleta = false;

  while (hayMasResultados && pagina <= MAX_PAGINAS) {
    console.log(`  📥 Página ${pagina}/${MAX_PAGINAS}...`);

    try {
      const resultado = await buscarNotices(pagina);
      const notices = resultado.notices || [];

      if (notices.length === 0) {
        console.log(`  🏁 No hay más resultados`);
        hayMasResultados = false;
      } else {
        todosLosNotices.push(...notices);
        console.log(`  ✅ ${notices.length} notices encontrados (total: ${todosLosNotices.length})`);

        if (notices.length < RESULTADOS_POR_PAGINA) {
          hayMasResultados = false;
        }
      }
    } catch (error) {
      console.error(`  ❌ Error en búsqueda: ${error.message}`);

      if (pagina === 1) {
        console.error('\n❌ Error en la primera página. Abortando.');
        process.exit(1);
      }
      busquedaIncompleta = true;
      break;
    }

    pagina++;

    if (hayMasResultados) {
      await esperar(DELAY_ENTRE_PAGINAS_MS);
    }
  }

  console.log(`\n📊 Total notices encontrados: ${todosLosNotices.length}`);

  if (todosLosNotices.length === 0) {
    console.log('⚠️  No se encontraron notices. Finalizando.');
    return;
  }

  // Fase 2: Descargar XMLs de cada notice
  console.log('\n📥 Fase 2: Descargando XMLs de notices...');
  console.log('─'.repeat(60));

  let descargados = 0;
  let omitidos = 0;
  let erroresDescarga = 0;

  for (const notice of todosLosNotices) {
    const pubNumber = notice['publication-number'];
    const xmlUrl = notice.links?.xml?.MUL;

    if (!xmlUrl) {
      console.log(`  ⚠️  ${pubNumber}: sin URL de XML`);
      erroresDescarga++;
      continue;
    }

    // Nombre del archivo: ted-{publication-number}.xml
    const nombreArchivo = `ted-${pubNumber}.xml`;
    const rutaDestino = path.join(RAW_DIR, nombreArchivo);

    // No volver a descargar si ya existe
    if (fs.existsSync(rutaDestino)) {
      omitidos++;
      continue;
    }

    try {
      escribirAtomico(rutaDestino, await descargarNoticeXml(xmlUrl));
      descargados++;

      if (descargados % 50 === 0) {
        console.log(`  📊 Progreso: ${descargados} descargados, ${omitidos} omitidos, ${erroresDescarga} errores`);
      }
    } catch (error) {
      erroresDescarga++;
      if (erroresDescarga <= 5) {
        console.error(`  ❌ ${pubNumber}: ${error.message}`);
      }
    }

    // Pausa entre peticiones, hayan salido bien o no
    await esperar(DELAY_ENTRE_DESCARGAS_MS);
  }

  // Resumen
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE DESCARGA TED');
  console.log('─'.repeat(60));
  console.log(`  🔍 Notices encontrados: ${todosLosNotices.length}`);
  console.log(`  📥 XMLs descargados: ${descargados}`);
  console.log(`  ⏭️  Omitidos (ya existían): ${omitidos}`);
  console.log(`  ❌ Errores: ${erroresDescarga}`);
  console.log(`  📁 Directorio: ${RAW_DIR}`);
  console.log('═'.repeat(60));

  if (busquedaIncompleta) {
    console.error('\n❌ La búsqueda falló antes de terminar: faltan anuncios. Repite la orden.');
    process.exit(1);
  }

  console.log('\n✅ Descarga TED completada.');
  console.log('💡 Siguiente paso: npm run parse');
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
