/**
 * scripts/validate.js
 *
 * Valida la integridad y schema del JSON normalizado generado por el pipeline.
 * Verifica campos requeridos, tipos de datos, formatos (según
 * lib/esquema-contrato.js) y completitud.
 * Soporta múltiples fuentes: PLACSP, TED-UE, PLACE histórico.
 *
 * Valida la copia de trabajo (data/trabajo/contratos/) si hay cambios sin
 * publicar, y la compara con lo publicado: falla si se ha eliminado algún
 * contrato sin autorización (scripts/eliminar-contratos.js) o si el total cae
 * más de lo permitido sin contar los eliminados con autorización. Si la
 * validación pasa, deja constancia para que npm run publicar pueda publicarla.
 * Sin cambios pendientes, valida lo publicado (data/processed/contratos/).
 *
 * Salida:  Reporte en consola (exit code 0 = OK, 1 = errores)
 *
 * Uso: node scripts/validate.js
 */

import fs from 'fs';
import path from 'path';
import { CAMPOS_CLAVE_DUPLICADO } from './lib/clave-contrato.js';
import { CASO_DUPLICADO, CASOS_DUPLICADO, gruposDuplicados, clasificarDuplicados } from './lib/duplicados.js';
import { ESQUEMA_CONTRATO, ESQUEMA_BAJA_EN_ORIGEN, erroresDelEsquema, codigosFueraDeTabla } from './lib/esquema-contrato.js';
import { ESTADO_DE_BAJA } from './lib/estados.js';
import { compararFechas } from './lib/integrar-lote.js';
import { CAMPO_BAJA_EN_ORIGEN } from './lib/origen-campos.js';
import { ANIO_MINIMO_FECHA, ANIO_MAXIMO_FECHA, fechasImposibles } from './lib/fechas.js';
import { calcularCompletitud, iconoCompletitud } from './lib/completitud.js';
import { ivaMenorQueImporte } from './lib/importes.js';
import { ESTADO_NIF, estadoNif } from './lib/nif.js';
import { esNifEnmascarado, nifsSinEnmascarar } from './lib/enmascarar-nif.js';
import {
  dirVigente, leerIndice, leerContratosDe, hayContratosEn, compararConPublicado, mostrarCambios,
  leerEliminacionesAutorizadas, marcarTrabajoValidado, PUBLICADO_DIR, TRABAJO_DIR,
} from './lib/almacen-contratos.js';

// ─────────────────────────────────────────────────────────────────────────────
// Avisos y umbrales
// ─────────────────────────────────────────────────────────────────────────────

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

/**
 * Caída máxima del total de contratos respecto a lo publicado, en porcentaje y
 * sin contar los eliminados con autorización. Por encima no se puede publicar.
 */
const UMBRAL_CAIDA_TOTAL_PCT = 2;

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
 * @param {Array<{ mensaje: string, integridad: boolean }>} delEsquema - Errores de erroresDelEsquema
 * @returns {string[]} Array de errores encontrados
 */
function validarIntegridad(contrato, index, delEsquema) {
  const prefix = prefijo(contrato, index);
  const errores = delEsquema.filter(e => e.integridad).map(e => `${prefix} ${e.mensaje}`);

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
 * Errores de la baja en origen de un contrato: su forma y que la que cambia el
 * estado no sea posterior a la versión guardada.
 * @param {object} contrato
 * @param {string} prefix
 * @returns {string[]}
 */
function validarBaja(contrato, prefix) {
  const baja = contrato[CAMPO_BAJA_EN_ORIGEN];
  if (!baja || typeof baja !== 'object') return [];
  const deForma = erroresDelEsquema(baja, ESQUEMA_BAJA_EN_ORIGEN)
    .map(({ mensaje }) => `${prefix} ${CAMPO_BAJA_EN_ORIGEN}: ${mensaje}`);
  if (deForma.length > 0) return deForma;
  if (ESTADO_DE_BAJA[baja.motivo] && compararFechas(baja.fecha, contrato.fecha_actualizacion || '') > 0) {
    return [`${prefix} baja ${baja.motivo} del ${baja.fecha} posterior a la versión guardada (${contrato.fecha_actualizacion}) sin aplicar`];
  }
  return [];
}

/**
 * Errores de un contrato que no son de integridad: los del esquema y las
 * reglas que relacionan varios valores.
 * @param {object} contrato
 * @param {number} index
 * @param {Array<{ mensaje: string, integridad: boolean }>} delEsquema - Errores de erroresDelEsquema
 * @returns {string[]} Array de errores encontrados
 */
function validarContrato(contrato, index, delEsquema) {
  const prefix = prefijo(contrato, index);
  const errores = delEsquema.filter(e => !e.integridad).map(e => `${prefix} ${e.mensaje}`);

  // Coherencia: importe_iva >= importe (si ambos existen)
  if (ivaMenorQueImporte(contrato)) {
    errores.push(`${prefix} 'importe_iva' (${contrato.importe_iva}) es menor que 'importe' (${contrato.importe})`);
  }

  // lotes: detalle de las adjudicaciones, solo si hay varias (ver transform.js)
  if (Array.isArray(contrato.lotes)) {
    if (contrato.lotes.length < 2) {
      errores.push(`${prefix} 'lotes' debe ser una lista de al menos 2 adjudicaciones`);
    } else if (contrato.lotes.some(l => l.importe != null && typeof l.importe !== 'number')) {
      errores.push(`${prefix} 'lotes' tiene importes que no son números`);
    }
  }

  errores.push(...validarBaja(contrato, prefix));

  return errores;
}

/**
 * Cuántas veces aparece cada elemento distinto.
 * @param {Array<*>} elementos - Valores que se comparan por su JSON
 * @returns {Array<{ elemento: *, total: number }>} De más a menos
 */
function recontar(elementos) {
  const recuento = new Map();
  for (const elemento of elementos) {
    const clave = JSON.stringify(elemento);
    recuento.set(clave, { elemento, total: (recuento.get(clave)?.total || 0) + 1 });
  }
  return [...recuento.values()].sort((a, b) => b.total - a.total);
}

/**
 * Recuento de los valores de `estado_xml` que no salen de un código conocido.
 * @param {object[]} contratos
 * @returns {Array<{ elemento: string, total: number }>}
 */
function estadosXmlDesconocidos(contratos) {
  const { conocidos } = ESQUEMA_CONTRATO.estado_xml;
  return recontar(contratos.map(c => c.estado_xml).filter(valor => valor && !conocidos.includes(valor)));
}

/**
 * Comprueba que el total de contratos no ha caído más de lo permitido, y lo
 * explica si no es así.
 * @param {number} totalPublicado
 * @param {number} totalTrabajo
 * @param {number} autorizadas - Contratos publicados eliminados con autorización
 * @returns {boolean} true si la caída está dentro del umbral
 */
function revisarCaidaTotal(totalPublicado, totalTrabajo, autorizadas) {
  const esperados = totalPublicado - autorizadas;
  const caida = esperados - totalTrabajo;
  if (caida <= 0) return true;
  const pct = (caida / esperados) * 100;
  if (pct <= UMBRAL_CAIDA_TOTAL_PCT) return true;

  console.error(`\n❌ El total de contratos cae un ${pct.toFixed(1)} % respecto a lo publicado (máximo permitido: ${UMBRAL_CAIDA_TOTAL_PCT} %).`);
  console.error(`   Publicados: ${totalPublicado} · eliminados con autorización: ${autorizadas} · esperados: ${esperados} · copia de trabajo: ${totalTrabajo} (${caida} menos)`);
  console.error('   Revisa la descarga y el pipeline antes de publicar.');
  return false;
}

/**
 * Muestra el informe de cambios y comprueba que no se ha perdido ningún
 * contrato sin autorización y que el total no ha caído más de lo permitido.
 * @param {object[]} publicados
 * @param {object[]} trabajo
 * @returns {boolean} true si la copia de trabajo se puede publicar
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
  const caidaOk = revisarCaidaTotal(publicados.length, trabajo.length, eliminados.length - sinAutorizar.length);
  if (sinAutorizar.length > 0) {
    console.error(`\n❌ Se han eliminado ${sinAutorizar.length} contratos sin autorización. Ejemplos:`);
    sinAutorizar.slice(0, 5).forEach(c => console.error(`   • ${c.id} ${c.expediente || ''} ${(c.objeto || '').substring(0, 60)}`));
    console.error('   Si es intencionado, usa scripts/eliminar-contratos.js; si no, revisa el pipeline antes de publicar.');
    return false;
  }
  if (eliminados.length > 0) {
    console.log(`\n🗑️  ${eliminados.length} contratos eliminados con autorización`);
  }
  return caidaOk;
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
    const delEsquema = erroresDelEsquema(datos[i]);
    const integridad = validarIntegridad(datos[i], i, delEsquema);
    erroresIntegridad.push(...integridad);
    const errores = [...integridad, ...validarContrato(datos[i], i, delEsquema)];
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

  // Avisar de posibles duplicados: distinto id, mismo organismo, expediente y objeto
  console.log('\n🔍 Verificando duplicados...');
  const duplicados = gruposDuplicados(datos);
  if (duplicados.length > 0) {
    const total = duplicados.reduce((suma, grupo) => suma + grupo.length, 0);
    console.log(`  ⚠️  ${duplicados.length} grupos de posibles duplicados (${total} contratos con el mismo ${CAMPOS_CLAVE_DUPLICADO.join(', ')}). No se fusionan; copias por caso:`);
    const copias = [...clasificarDuplicados(datos)];
    for (const { caso, cuentaEnTotales } of CASOS_DUPLICADO) {
      const delCaso = copias.filter(([, copia]) => copia.caso === caso).length;
      console.log(`     • ${caso}: ${delCaso} (${cuentaEnTotales ? 'suman' : 'no suman'} en la web)`);
    }
    const aRevisar = copias.filter(([, copia]) => copia.caso === CASO_DUPLICADO.REVISAR);
    if (aRevisar.length > 0) {
      console.log(`  ⚠️  Copias a revisar: ${aRevisar.map(([id, copia]) => `${id} (de ${copia.duplicado_de})`).join(', ')}`);
    }
  } else {
    console.log('  ✅ No se encontraron duplicados');
  }

  // Avisar de los estados del XML que no están en la lista de CODICE
  console.log('\n🚦 Comprobando estados del XML...');
  const estadosDesconocidos = estadosXmlDesconocidos(datos);
  if (estadosDesconocidos.length > 0) {
    estadosDesconocidos.forEach(({ elemento: valor, total }) => {
      console.log(`  ⚠️  ${total} contratos con estado XML desconocido "${valor}": no sale de ningún código de la lista de CODICE (revisa CODIGO_ESTADO_XML y ESTADOS_XML en lib/estados.js)`);
    });
  } else {
    console.log('  ✅ Todos los estados del XML son conocidos');
  }

  const bajas = datos.map(c => c[CAMPO_BAJA_EN_ORIGEN]?.motivo).filter(Boolean);
  if (bajas.length > 0) {
    const porMotivo = recontar(bajas).map(({ elemento, total }) => `${elemento} ${total}`).join(', ');
    console.log(`\n🗑️  Bajas en origen: ${bajas.length} contratos (${porMotivo})`);
  }

  // Avisar de los códigos de origen que no están en la tabla de su fuente
  console.log('\n🔢 Comprobando códigos de origen...');
  const fueraDeTabla = recontar(datos.flatMap(codigosFueraDeTabla));
  if (fueraDeTabla.length > 0) {
    fueraDeTabla.forEach(({ elemento: { campoCodigo, codigo, fuente, nombreTabla, modulo }, total }) => {
      console.log(`  ⚠️  ${total} contratos con ${campoCodigo} "${codigo}" de ${fuente} que no está en ${nombreTabla} (${modulo})`);
    });
  } else {
    console.log('  ✅ Todos los códigos de origen están en la tabla de su fuente');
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
