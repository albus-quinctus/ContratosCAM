/**
 * scripts/update-estados.js
 *
 * Actualiza el estado de contratos "en_licitacion" o "en_evaluacion"
 * que llevan más de 30 días sin actualización, consultando la ficha
 * web de PLACSP para obtener el estado actual.
 *
 * Solo anota estado_verificado_en cuando la ficha responde y se lee en ella un
 * único estado: un fallo de red o una ficha en la que no se reconoce se
 * vuelven a intentar en la siguiente ejecución.
 *
 * El script es idempotente: puede interrumpirse y reanudarse.
 * Respeta rate limits con delays entre peticiones.
 *
 * Entrada:  data/trabajo/contratos/ si hay cambios sin publicar, si no data/processed/contratos/
 * Salida:   data/trabajo/contratos/ (se publica con npm run validate && npm run publicar)
 *
 * Uso: node scripts/update-estados.js [--max=N] [--dias=N]
 *
 * Opciones:
 *   --max=N    Máximo de contratos a procesar (por defecto: sin límite)
 *   --dias=N   Antigüedad mínima en días para considerar actualización (por defecto: 30)
 *   --dry-run  Mostrar qué se actualizaría sin guardar cambios
 */

import { fileURLToPath } from 'url';
import { dirVigente, leerContratos, guardarContratos, tamanoContratosKb } from './lib/almacen-contratos.js';
import { ESTADOS_HTML, ESTADOS_ACTIVOS } from './lib/estados.js';
import { enteroDeOpcion } from './lib/argumentos.js';
import { esFichaPlacsp, textosDeHTML } from './lib/ficha-placsp.js';

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

/** Delay entre peticiones a PLACSP (ms) */
const DELAY_MS = 2_000;

/** Timeout por petición HTTP (ms) */
const TIMEOUT_MS = 15_000;

/** Antigüedad mínima de un contrato para comprobar su estado, si no se indica --dias */
const DIAS_ANTIGUEDAD_POR_DEFECTO = 30;

/** Días durante los que no se vuelve a comprobar un estado ya verificado */
const DIAS_REVERIFICACION = 7;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

const FLAG_DRY_RUN = '--dry-run';

/** Rótulos del campo del estado en la ficha; el valor va detrás o en el elemento siguiente */
const PATRON_ROTULO_ESTADO = /^estado(?: del expediente| de la licitaci[oó]n)?\s*(?::\s*(.*))?$/;

/** User-Agent identificativo del proyecto */
const USER_AGENT = 'ContratosCAM/0.1 (https://github.com/albus-quinctus/ContratosCAM; transparencia ciudadana)';

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

function esperar(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Fetch con timeout y User-Agent.
 * @param {string} url
 * @returns {Promise<Response>}
 */
async function fetchConTimeout(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-ES,es;q=0.9',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Extrae el estado actual de la ficha HTML de PLACSP. Solo mira el campo del
 * estado (su rótulo y su valor) y exige que el valor sea exactamente uno de
 * ESTADOS_HTML: el resto de la página menciona otros estados.
 *
 * @param {string} html - Contenido HTML de la ficha
 * @returns {string|null} Estado normalizado, o null si no se reconoce o hay varios distintos
 */
export function extraerEstadoDeHTML(html) {
  const textos = textosDeHTML(html).map(texto => texto.toLowerCase());
  const estados = new Set();
  textos.forEach((texto, i) => {
    const rotulo = texto.match(PATRON_ROTULO_ESTADO);
    if (!rotulo) return;
    const valor = rotulo[1] || textos[i + 1];
    if (valor && Object.hasOwn(ESTADOS_HTML, valor)) estados.add(ESTADOS_HTML[valor]);
  });
  return estados.size === 1 ? [...estados][0] : null;
}

/**
 * Consulta la ficha web de PLACSP y extrae el estado actual del contrato.
 *
 * @param {string} url - URL de la ficha del contrato en PLACSP
 * @returns {Promise<{ respondio: boolean, estado: string|null }>} `respondio` es
 *   false si la consulta ha fallado (red, tiempo agotado o respuesta de error)
 */
async function consultarEstado(url) {
  if (!esFichaPlacsp(url)) return { respondio: true, estado: null };

  try {
    const response = await fetchConTimeout(url);
    if (!response.ok) return { respondio: false, estado: null };
    return { respondio: true, estado: extraerEstadoDeHTML(await response.text()) };
  } catch {
    return { respondio: false, estado: null };
  }
}

/**
 * Consulta el estado de cada candidato y lo anota en el propio contrato.
 *
 * @param {object[]} candidatos - Contratos a comprobar (se modifican salvo con dryRun)
 * @param {object} opciones
 * @param {boolean} opciones.dryRun - No modifica los contratos
 * @param {string} opciones.hoy - Fecha que se anota en estado_verificado_en
 * @param {number} [opciones.pausaMs] - Espera antes de cada consulta
 * @returns {Promise<{ actualizados: number, sinCambio: number, noDetectado: number, errores: number }>}
 */
export async function actualizarEstados(candidatos, { dryRun, hoy, pausaMs = DELAY_MS }) {
  const stats = { actualizados: 0, sinCambio: 0, noDetectado: 0, errores: 0 };

  for (let i = 0; i < candidatos.length; i++) {
    const contrato = candidatos[i];

    // Progreso cada 20 contratos
    if (i > 0 && i % 20 === 0) {
      console.log(`  📊 Progreso: ${i}/${candidatos.length} | Actualizados: ${stats.actualizados} | Sin cambio: ${stats.sinCambio} | No detectado: ${stats.noDetectado} | Errores: ${stats.errores}`);
    }

    await esperar(pausaMs);
    const { respondio, estado } = await consultarEstado(contrato.url_origen);

    if (!respondio) {
      stats.errores++;
      continue;
    }
    if (estado === null) {
      stats.noDetectado++;
      continue;
    }

    if (estado === contrato.estado) {
      stats.sinCambio++;
    } else {
      stats.actualizados++;
      console.log(`  ✅ #${contrato.id} "${(contrato.objeto || '').substring(0, 50)}..."`);
      console.log(`     ${contrato.estado} → ${estado}`);
    }

    if (!dryRun) {
      contrato.estado = estado;
      contrato.estado_verificado_en = hoy;
    }
  }

  return stats;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fecha ISO de hace un número de días.
 * @param {Date} ahora
 * @param {number} dias
 * @returns {string}
 */
function fechaHace(ahora, dias) {
  return new Date(ahora.getTime() - dias * MS_POR_DIA).toISOString().split('T')[0];
}

async function main() {
  console.log('🔄 ContratosCAM — Actualización de estados');
  console.log('═'.repeat(60));

  // Parsear argumentos
  const args = process.argv.slice(2);
  const dryRun = args.includes(FLAG_DRY_RUN);
  const maxContratos = enteroDeOpcion(args, 'max', Infinity);
  const diasMinimos = enteroDeOpcion(args, 'dias', DIAS_ANTIGUEDAD_POR_DEFECTO);

  console.log(`📋 Configuración:`);
  console.log(`   Máximo contratos: ${maxContratos === Infinity ? 'sin límite' : maxContratos}`);
  console.log(`   Antigüedad mínima: ${diasMinimos} días`);
  console.log(`   Modo: ${dryRun ? 'DRY-RUN (sin guardar cambios)' : 'REAL (guardará cambios)'}`);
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

  const ahora = new Date();
  const fechaLimiteStr = fechaHace(ahora, diasMinimos);
  const fechaReVerificacionStr = fechaHace(ahora, DIAS_REVERIFICACION);

  // Seleccionar contratos candidatos a actualización
  const candidatos = contratos.filter(c => {
    // Solo contratos en estados "activos" (no terminales)
    if (!ESTADOS_ACTIVOS.includes(c.estado)) return false;

    // Solo contratos con URL de origen (para poder consultar la ficha)
    if (!c.url_origen) return false;

    // Solo contratos con antigüedad suficiente
    if (!c.fecha_publicacion || c.fecha_publicacion > fechaLimiteStr) return false;

    // No re-verificar si se verificó recientemente
    if (c.estado_verificado_en && c.estado_verificado_en > fechaReVerificacionStr) return false;

    return true;
  });

  console.log(`🔍 Contratos candidatos a actualización: ${candidatos.length}`);
  console.log(`   (estado activo + publicados hace >${diasMinimos} días + no verificados recientemente)`);

  if (candidatos.length === 0) {
    console.log('\n✅ No hay contratos que necesiten actualización de estado.');
    return;
  }

  // Limitar el número de contratos a procesar
  const aActualizar = candidatos.slice(0, maxContratos);
  console.log(`\n🚀 Procesando ${aActualizar.length} contratos...`);
  console.log('─'.repeat(60));

  const { actualizados, sinCambio, noDetectado, errores } = await actualizarEstados(aActualizar, {
    dryRun,
    hoy: fechaHace(ahora, 0),
  });

  // ─── Guardar resultados ─────────────────────────────────────────────────
  if (!dryRun && (actualizados > 0 || sinCambio > 0)) {
    console.log('\n💾 Guardando contratos actualizados...');
    guardarContratos(contratos);
    console.log(`   ✅ Guardado: data/trabajo/contratos/ (${tamanoContratosKb()} KB)`);
    console.log('   💡 Para publicarlo: npm run validate && npm run publicar');
  }

  // ─── Resumen ────────────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE ACTUALIZACIÓN DE ESTADOS');
  console.log('─'.repeat(60));
  console.log(`  🔍 Contratos procesados: ${aActualizar.length}`);
  console.log(`  ✅ Estados actualizados: ${actualizados}`);
  console.log(`  ➡️  Sin cambio de estado: ${sinCambio}`);
  console.log(`  ❓ Estado no detectado: ${noDetectado}`);
  console.log(`  ❌ Errores de consulta: ${errores}`);
  if (dryRun) {
    console.log('\n  ⚠️  Modo DRY-RUN: no se guardaron cambios');
  }
  console.log('═'.repeat(60));

  if (actualizados > 0) {
    console.log(`\n✅ ${actualizados} contratos ${dryRun ? 'cambiarían' : 'actualizados correctamente'}.`);
  } else {
    console.log('\n✅ Verificación completada. No hubo cambios de estado.');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('❌ Error fatal:', err.message);
    process.exit(1);
  });
}
