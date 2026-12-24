/**
 * scripts/validate.js
 *
 * Valida la integridad y schema del JSON normalizado generado por el pipeline.
 * Verifica campos requeridos, tipos de datos, formatos y completitud.
 * Soporta múltiples fuentes: PLACSP, TED-UE, PLACE histórico.
 *
 * Valida la copia de trabajo (data/trabajo/contratos/) si hay cambios sin
 * publicar, y la compara con lo publicado: falla si se ha eliminado algún
 * contrato sin autorización (scripts/eliminar-contratos.js). Si la validación
 * pasa, deja constancia para que npm run publicar pueda publicarla.
 * Sin cambios pendientes, valida lo publicado (data/processed/contratos/).
 *
 * Salida:  Reporte en consola (exit code 0 = OK, 1 = errores)
 *
 * Uso: node scripts/validate.js
 */

import fs from 'fs';
import path from 'path';
import { claveContrato } from './lib/clave-contrato.js';
import { FUENTE, FUENTES_VALIDAS } from './lib/fuentes.js';
import { ESTADOS_VALIDOS } from './lib/estados.js';
import { PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { CAMPOS_FECHA, FECHA_SOLO_DIA, ANIO_MINIMO_FECHA, ANIO_MAXIMO_FECHA, fechasImposibles } from './lib/fechas.js';
import { calcularCompletitud, iconoCompletitud } from './lib/completitud.js';
import { ESTADO_NIF, estadoNif } from './lib/nif.js';
import { esNifEnmascarado, nifsSinEnmascarar } from './lib/enmascarar-nif.js';
import {
  dirVigente, leerIndice, leerContratosDe, hayContratosEn, compararConPublicado, mostrarCambios,
  leerEliminacionesAutorizadas, marcarTrabajoValidado, PUBLICADO_DIR, TRABAJO_DIR,
} from './lib/almacen-contratos.js';

// ─────────────────────────────────────────────────────────────────────────────
// Schema de validación
// ─────────────────────────────────────────────────────────────────────────────

const TIPOS_VALIDOS = ['obras', 'servicios', 'suministros', 'administrativo_especial', 'privado', 'concesion_obras', 'concesion_servicios', 'patrimonial', 'otros'];

const URL_REGEX = /^https?:\/\/.+/;
const NIF_REGEX = /^[A-Z0-9]{8,10}$/;
const TED_PUB_REGEX = /^\d+-\d{4}$/; // Formato: 239313-2016

/**
 * Estados de NIF que se avisan en el informe (no bloquean la publicación):
 * el contrato no se puede agrupar por su NIF.
 */
const AVISOS_NIF = Object.freeze([
  { estado: ESTADO_NIF.CONTROL_ERRONEO, texto: 'con NIF de control incorrecto' },
  { estado: ESTADO_NIF.RELLENO, texto: 'con NIF de relleno' },
  { estado: ESTADO_NIF.FORMATO_DESCONOCIDO, texto: 'con NIF de formato desconocido' },
]);

/** Tamaño a partir del cual se advierte de que un fichero de contratos es grande (MB) */
const UMBRAL_TAMANO_MB = 20;

/**
 * Porcentaje de contratos modificados de un año a partir del cual se advierte
 * en el informe de cambios (solo en años con al menos MIN_CONTRATOS_AVISO).
 */
const UMBRAL_MODIFICADOS_PCT = 50;
const MIN_CONTRATOS_AVISO = 100;

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de validación
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Prefijo con el que se identifica un contrato en los mensajes de error.
 * @param {object} contrato
 * @param {number} index
 * @returns {string}
 */
function prefijo(contrato, index) {
  return `[#${contrato.id || index}]`;
}

/**
 * Valida los campos de los que depende integrar cargas en el almacén
 * (ver lib/integrar-lote.js). Un error aquí impide siempre publicar.
 * Las fechas imposibles cuentan aquí porque fecha_publicacion decide el
 * fichero del almacén y la integración garantiza que no quedan. También los
 * NIF de persona física sin enmascarar, para que nunca se publiquen.
 * @param {object} contrato
 * @param {number} index
 * @returns {string[]} Array de errores encontrados
 */
function validarIntegridad(contrato, index) {
  const errores = [];
  const prefix = prefijo(contrato, index);

  if (typeof contrato.id !== 'string' || contrato.id === '') {
    errores.push(`${prefix} 'id' debe ser un texto no vacío, es ${JSON.stringify(contrato.id)}`);
  }
  if (!Array.isArray(contrato.fuentes) || contrato.fuentes.length === 0 ||
      !contrato.fuentes.every(f => FUENTES_VALIDAS.includes(f))) {
    errores.push(`${prefix} 'fuentes' debe ser una lista de fuentes válidas: ${JSON.stringify(contrato.fuentes)}`);
  }
  if (!contrato.fecha_actualizacion) {
    errores.push(`${prefix} Campo 'fecha_actualizacion' es requerido (decide qué versión gana al integrar)`);
  }
  for (const { ruta, valor } of fechasImposibles(contrato)) {
    errores.push(`${prefix} '${ruta}' es una fecha imposible: "${valor}" (años válidos: ${ANIO_MINIMO_FECHA}–${ANIO_MAXIMO_FECHA})`);
  }

  // El mensaje no lleva el NIF, para no escribirlo en ningún log
  for (const { ruta } of nifsSinEnmascarar(contrato)) {
    errores.push(`${prefix} NIF de persona física sin enmascarar en '${ruta.slice(1)}': ejecuta npm run resolve`);
  }

  return errores;
}

/**
 * Valida un contrato individual contra el schema.
 * @param {object} contrato
 * @param {number} index
 * @returns {string[]} Array de errores encontrados
 */
function validarContrato(contrato, index) {
  const errores = [];
  const prefix = prefijo(contrato, index);

  // Campos requeridos
  if (!contrato.objeto) {
    errores.push(`${prefix} Campo 'objeto' es requerido`);
  }
  // Organismo es requerido para PLACSP, advertencia para fuentes complementarias
  if (!contrato.organismo && contrato.fuente !== FUENTE.TED) {
    errores.push(`${prefix} Campo 'organismo' es requerido`);
  }

  // Tipos de datos
  if (contrato.importe != null && typeof contrato.importe !== 'number') {
    errores.push(`${prefix} 'importe' debe ser number, es ${typeof contrato.importe}`);
  }
  if (contrato.importe_iva != null && typeof contrato.importe_iva !== 'number') {
    errores.push(`${prefix} 'importe_iva' debe ser number, es ${typeof contrato.importe_iva}`);
  }

  // Valores permitidos
  if (contrato.tipo && !TIPOS_VALIDOS.includes(contrato.tipo)) {
    errores.push(`${prefix} 'tipo' inválido: "${contrato.tipo}"`);
  }
  if (contrato.procedimiento && !PROCEDIMIENTOS_VALIDOS.includes(contrato.procedimiento)) {
    errores.push(`${prefix} 'procedimiento' inválido: "${contrato.procedimiento}"`);
  }
  if (contrato.estado && !ESTADOS_VALIDOS.includes(contrato.estado)) {
    errores.push(`${prefix} 'estado' inválido: "${contrato.estado}"`);
  }
  if (contrato.fuente && !FUENTES_VALIDAS.includes(contrato.fuente)) {
    errores.push(`${prefix} 'fuente' inválida: "${contrato.fuente}"`);
  }

  // Formatos
  for (const campo of CAMPOS_FECHA) {
    if (contrato[campo] && !FECHA_SOLO_DIA.test(contrato[campo])) {
      errores.push(`${prefix} '${campo}' formato inválido: "${contrato[campo]}" (esperado: YYYY-MM-DD)`);
    }
  }

  // URLs seguras
  if (contrato.url_origen && !URL_REGEX.test(contrato.url_origen)) {
    errores.push(`${prefix} 'url_origen' no es una URL válida: "${contrato.url_origen}"`);
  }

  // NIF
  const nif = contrato.nif_adjudicatario;
  if (nif && !NIF_REGEX.test(nif) && !esNifEnmascarado(nif)) {
    errores.push(`${prefix} 'nif_adjudicatario' formato inválido: "${contrato.nif_adjudicatario}"`);
  }

  // Importes negativos
  if (contrato.importe != null && contrato.importe < 0) {
    errores.push(`${prefix} 'importe' es negativo: ${contrato.importe}`);
  }
  if (contrato.importe_iva != null && contrato.importe_iva < 0) {
    errores.push(`${prefix} 'importe_iva' es negativo: ${contrato.importe_iva}`);
  }

  // Coherencia: importe_iva >= importe (si ambos existen)
  if (contrato.importe != null && contrato.importe_iva != null) {
    if (contrato.importe_iva < contrato.importe * 0.9) { // Margen del 10% por redondeos
      errores.push(`${prefix} 'importe_iva' (${contrato.importe_iva}) es menor que 'importe' (${contrato.importe})`);
    }
  }

  // ─── Campos adicionales (Fase mejora calidad) ─────────────────────────────
  // CPV: código de 8 dígitos (puede tener sufijo -N)
  if (contrato.cpv != null && typeof contrato.cpv === 'string') {
    if (!/^\d{8}(-\d)?$/.test(contrato.cpv) && !/^\d+$/.test(contrato.cpv)) {
      // Solo advertencia, no error bloqueante — CPV puede tener formatos variados
    }
  }

  // duracion_meses: debe ser entero positivo si existe
  if (contrato.duracion_meses != null) {
    if (typeof contrato.duracion_meses !== 'number' || !Number.isInteger(contrato.duracion_meses)) {
      errores.push(`${prefix} 'duracion_meses' debe ser entero, es ${typeof contrato.duracion_meses}: ${contrato.duracion_meses}`);
    } else if (contrato.duracion_meses < 0) {
      errores.push(`${prefix} 'duracion_meses' debe ser >= 0, es ${contrato.duracion_meses}`);
    }
  }

  // num_lotes: debe ser entero positivo si existe
  if (contrato.num_lotes != null) {
    if (typeof contrato.num_lotes !== 'number' || !Number.isInteger(contrato.num_lotes)) {
      errores.push(`${prefix} 'num_lotes' debe ser entero, es ${typeof contrato.num_lotes}: ${contrato.num_lotes}`);
    } else if (contrato.num_lotes < 0) {
      errores.push(`${prefix} 'num_lotes' debe ser >= 0, es ${contrato.num_lotes}`);
    }
  }

  // lotes: detalle de las adjudicaciones, solo si hay varias (ver transform.js)
  if (contrato.lotes != null) {
    if (!Array.isArray(contrato.lotes) || contrato.lotes.length < 2) {
      errores.push(`${prefix} 'lotes' debe ser una lista de al menos 2 adjudicaciones`);
    } else if (contrato.lotes.some(l => l.importe != null && typeof l.importe !== 'number')) {
      errores.push(`${prefix} 'lotes' tiene importes que no son números`);
    }
  }

  // valor_estimado: debe ser número positivo si existe
  if (contrato.valor_estimado != null && typeof contrato.valor_estimado !== 'number') {
    errores.push(`${prefix} 'valor_estimado' debe ser number, es ${typeof contrato.valor_estimado}`);
  }
  if (contrato.valor_estimado != null && contrato.valor_estimado < 0) {
    errores.push(`${prefix} 'valor_estimado' es negativo: ${contrato.valor_estimado}`);
  }

  // ─── Campos enriquecidos (TED) ──────────────────────────────────────────
  // num_ofertas: entero no negativo (PLACSP o TED); 0 es un contrato desierto
  if (contrato.num_ofertas != null) {
    if (typeof contrato.num_ofertas !== 'number' || !Number.isInteger(contrato.num_ofertas)) {
      errores.push(`${prefix} 'num_ofertas' debe ser entero, es ${typeof contrato.num_ofertas}: ${contrato.num_ofertas}`);
    } else if (contrato.num_ofertas < 0) {
      errores.push(`${prefix} 'num_ofertas' debe ser >= 0, es ${contrato.num_ofertas}`);
    }
  }

  // ted_publication_number: formato NNNNNN-YYYY
  if (contrato.ted_publication_number != null && !TED_PUB_REGEX.test(contrato.ted_publication_number)) {
    errores.push(`${prefix} 'ted_publication_number' formato inválido: "${contrato.ted_publication_number}" (esperado: NNNNNN-YYYY)`);
  }

  // criterios_adjudicacion: debe ser string si existe
  if (contrato.criterios_adjudicacion != null && typeof contrato.criterios_adjudicacion !== 'string') {
    errores.push(`${prefix} 'criterios_adjudicacion' debe ser string, es ${typeof contrato.criterios_adjudicacion}`);
  }

  // Coherencia fuente ↔ campos TED
  if (contrato.fuente === FUENTE.TED && !contrato.ted_publication_number) {
    errores.push(`${prefix} Fuente '${FUENTE.TED}' pero falta 'ted_publication_number'`);
  }
  if (contrato.fuente !== FUENTE.TED && contrato.ted_publication_number) {
    // Solo advertencia: puede ser un contrato PLACSP enriquecido con TED
    // No es un error bloqueante
  }

  return errores;
}

/**
 * Muestra el informe de cambios y comprueba que no se ha perdido ningún
 * contrato sin autorización.
 * @param {object[]} publicados
 * @param {object[]} trabajo
 * @returns {boolean} true si no hay eliminaciones sin autorizar
 */
function revisarCambios(publicados, trabajo) {
  const { porAnio, eliminados } = compararConPublicado(publicados, trabajo);

  mostrarCambios(porAnio);
  for (const [anio, f] of porAnio) {
    if (f.total >= MIN_CONTRATOS_AVISO && (f.modificados / f.total) * 100 > UMBRAL_MODIFICADOS_PCT) {
      console.warn(`   ⚠️  ${anio}: se ha modificado más del ${UMBRAL_MODIFICADOS_PCT} % de los contratos; revisa que sea lo esperado`);
    }
  }

  const autorizadas = leerEliminacionesAutorizadas();
  const sinAutorizar = eliminados.filter(c => !autorizadas.has(c.id));
  if (sinAutorizar.length > 0) {
    console.error(`\n❌ Se han eliminado ${sinAutorizar.length} contratos sin autorización. Ejemplos:`);
    sinAutorizar.slice(0, 5).forEach(c => console.error(`   • ${c.id} ${c.expediente || ''} ${(c.objeto || '').substring(0, 60)}`));
    console.error('   Si es intencionado, usa scripts/eliminar-contratos.js; si no, revisa el pipeline antes de publicar.');
    return false;
  }
  if (eliminados.length > 0) {
    console.log(`\n🗑️  ${eliminados.length} contratos eliminados con autorización`);
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('✅ ContratosCAM — Validación de datos');
  console.log('═'.repeat(60));

  // Validar la copia de trabajo si hay cambios sin publicar; si no, lo publicado
  const dir = dirVigente();
  if (!dir) {
    console.error(`❌ No se encontraron contratos en: ${PUBLICADO_DIR}`);
    console.error('   Ejecuta primero: npm run transform');
    process.exit(1);
  }
  const esTrabajo = dir === TRABAJO_DIR;

  // Leer ficheros (uno por año)
  let indice, datos;
  try {
    indice = leerIndice(dir);
    datos = leerContratosDe(dir);
  } catch (err) {
    console.error(`\n❌ Error leyendo los ficheros de contratos: ${err.message}`);
    process.exit(1);
  }

  console.log(`📁 Carpeta: ${dir}${esTrabajo ? ' (cambios sin publicar)' : ' (publicado)'}`);
  let tamanoMB = 0;
  for (const { archivo, total } of indice.archivos) {
    const tamanoArchivoMB = fs.statSync(path.join(dir, archivo)).size / 1024 / 1024;
    tamanoMB += tamanoArchivoMB;
    console.log(`   📄 ${archivo}: ${total} contratos, ${tamanoArchivoMB.toFixed(2)} MB`);
    if (tamanoArchivoMB > UMBRAL_TAMANO_MB) {
      console.warn(`   ⚠️  ADVERTENCIA: ${archivo} supera ${UMBRAL_TAMANO_MB} MB.`);
    }
  }

  // El índice debe coincidir con el contenido de los ficheros
  if (indice.total !== datos.length) {
    console.error(`\n❌ El índice declara ${indice.total} contratos, pero los ficheros contienen ${datos.length}`);
    process.exit(1);
  }

  // Ningún contrato publicado puede desaparecer sin autorización
  if (esTrabajo && hayContratosEn(PUBLICADO_DIR) && !revisarCambios(leerContratosDe(PUBLICADO_DIR), datos)) {
    process.exit(1);
  }

  console.log(`📝 Contratos: ${datos.length}`);

  if (datos.length === 0) {
    console.warn('\n⚠️  ADVERTENCIA: El archivo está vacío (0 contratos).');
    console.warn('   Verifica que el pipeline ETL se ejecutó correctamente.');
    process.exit(0);
  }

  // Validar cada contrato
  console.log('\n🔍 Validando schema...');
  const todosErrores = [];
  const erroresIntegridad = [];
  let contratosConErrores = 0;

  for (let i = 0; i < datos.length; i++) {
    const integridad = validarIntegridad(datos[i], i);
    erroresIntegridad.push(...integridad);
    const errores = [...integridad, ...validarContrato(datos[i], i)];
    if (errores.length > 0) {
      contratosConErrores++;
      todosErrores.push(...errores);
    }
  }

  // Calcular completitud
  console.log('\n📊 Completitud de campos:');
  const completitud = calcularCompletitud(datos);
  for (const [campo, { count, pct }] of Object.entries(completitud)) {
    const bar = '█'.repeat(Math.round(pct / 5)) + '░'.repeat(20 - Math.round(pct / 5));
    console.log(`  ${iconoCompletitud(pct)} ${campo.padEnd(24)} ${bar} ${pct.toFixed(1)}% (${count}/${datos.length})`);
  }

  // Estadísticas por fuente
  console.log('\n🗂️  Distribución por fuente:');
  const porFuente = {};
  datos.forEach(c => {
    const f = c.fuente || '(sin fuente)';
    porFuente[f] = (porFuente[f] || 0) + 1;
  });
  for (const [fuente, count] of Object.entries(porFuente).sort((a, b) => b[1] - a[1])) {
    const pct = ((count / datos.length) * 100).toFixed(1);
    console.log(`  • ${fuente.padEnd(20)} ${count} contratos (${pct}%)`);
  }

  // Verificar IDs únicos
  console.log('\n🔑 Verificando IDs únicos...');
  const ids = datos.map(c => c.id);
  const idsUnicos = new Set(ids);
  if (idsUnicos.size !== datos.length) {
    const error = `IDs no son únicos: ${datos.length} contratos pero solo ${idsUnicos.size} IDs distintos`;
    todosErrores.push(error);
    erroresIntegridad.push(error);
    console.log('  ❌ IDs duplicados encontrados');
  } else {
    console.log('  ✅ Todos los IDs son únicos');
  }

  // Verificar duplicados por clave de identidad del contrato
  console.log('\n🔍 Verificando duplicados...');
  const claves = datos.map(claveContrato);
  const clavesUnicas = new Set(claves);
  const duplicados = datos.length - clavesUnicas.size;
  if (duplicados > 0) {
    console.log(`  ⚠️  ${duplicados} posibles duplicados (misma clave de contrato)`);
  } else {
    console.log('  ✅ No se encontraron duplicados');
  }

  // Avisar de los NIF que no identifican a una empresa
  console.log('\n🪪 Comprobando NIF...');
  // Los enmascarados (personas físicas) ya no se pueden comprobar: se cuentan aparte
  const nifs = datos.map(c => c.nif_adjudicatario).filter(Boolean);
  const estadosNif = nifs.filter(nif => !esNifEnmascarado(nif)).map(estadoNif);
  const avisosNif = AVISOS_NIF
    .map(({ estado, texto }) => ({ texto, total: estadosNif.filter(e => e === estado).length }))
    .filter(({ total }) => total > 0);
  if (avisosNif.length > 0) {
    avisosNif.forEach(({ texto, total }) => console.log(`  ⚠️  ${total} contratos ${texto}`));
  } else {
    console.log('  ✅ Todos los NIF son fiables');
  }

  const enmascarados = nifs.filter(esNifEnmascarado).length;
  if (enmascarados > 0) console.log(`  ℹ️  ${enmascarados} contratos con NIF enmascarado (persona física)`);

  // Resumen
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE VALIDACIÓN');
  console.log('─'.repeat(60));
  console.log(`  📝 Contratos validados: ${datos.length}`);
  console.log(`  ❌ Contratos con errores: ${contratosConErrores}`);
  console.log(`  📋 Total errores: ${todosErrores.length}`);
  console.log(`  💾 Tamaño: ${tamanoMB.toFixed(2)} MB`);

  // Campos críticos (deben estar por encima del 80%)
  const camposCriticos = ['objeto', 'organismo', 'fuente'];
  const camposCriticosFallidos = camposCriticos.filter(c => completitud[c] && completitud[c].pct < 80);

  if (camposCriticosFallidos.length > 0) {
    console.log(`\n  ⚠️  Campos críticos con baja completitud:`);
    camposCriticosFallidos.forEach(c => {
      console.log(`     • ${c}: ${completitud[c].pct}%`);
    });
  }

  console.log('─'.repeat(60));

  // Mostrar primeros errores (máximo 20)
  if (todosErrores.length > 0) {
    console.log(`\n❌ Primeros errores (máx. 20 de ${todosErrores.length}):`);
    todosErrores.slice(0, 20).forEach(e => console.log(`   • ${e}`));
    if (todosErrores.length > 20) {
      console.log(`   ... y ${todosErrores.length - 20} más`);
    }
  }

  console.log('\n' + '═'.repeat(60));

  // Resultado final
  if (erroresIntegridad.length > 0) {
    console.log(`❌ VALIDACIÓN FALLIDA — ${erroresIntegridad.length} errores de integridad (id, fuentes, fecha de versión, fechas imposibles o NIF sin enmascarar). No se puede publicar`);
    process.exit(1);
  } else if (todosErrores.length === 0 && camposCriticosFallidos.length === 0) {
    console.log('🎉 VALIDACIÓN EXITOSA — Todos los contratos son válidos');
  } else if (todosErrores.length <= 10 && camposCriticosFallidos.length === 0) {
    console.log('⚠️  VALIDACIÓN CON ADVERTENCIAS — Errores menores encontrados');
    // No bloquear el pipeline por errores menores
  } else {
    console.log('❌ VALIDACIÓN FALLIDA — Revisar errores antes de publicar');
    process.exit(1);
  }

  if (esTrabajo) {
    marcarTrabajoValidado();
    console.log('💡 Copia de trabajo validada. Para publicarla: npm run publicar');
  }
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
