/**
 * scripts/transform.js
 *
 * Transforma los datos parseados de PLACSP y TED:
 * 1. Filtra solo los contratos de la Comunidad de Madrid
 * 2. Normaliza campos (tipos, procedimientos, fechas, importes)
 * 3. Integra datos de TED-UE (campos enriquecidos: num_ofertas, etc.)
 * 4. Integra el lote resultante en el almacén (lib/integrar-lote.js): añade los
 *    contratos nuevos y fusiona los existentes, sin borrar nunca ninguno, y
 *    aplica las bajas de entradas del feed
 * 5. Guarda el resultado en la copia de trabajo (lib/almacen-contratos.js);
 *    se publica con npm run validate && npm run publicar
 *
 * La resolución de entidades (canonización de nombres) se ejecuta
 * como paso independiente: node scripts/resolve-entities.js
 *
 * Entradas:
 *   - data/raw/parsed-licitaciones.json (PLACSP)
 *   - data/raw/parsed-bajas.json (bajas del feed de PLACSP, opcional)
 *   - data/raw/parsed-ted.json (TED-UE, opcional)
 *
 * Salida:  data/trabajo/contratos/ (un fichero por año, ver lib/almacen-contratos.js)
 *
 * Uso: node scripts/transform.js [--historico]
 *   Con --historico (carga histórica) no anota fecha_alta en los contratos nuevos,
 *   para que no salgan como altas en los feeds Atom.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirVigente, leerContratos, leerIndice, guardarContratos, tamanoContratosKb, idsEliminados, TRABAJO_DIR, TIPO_CARGA } from './lib/almacen-contratos.js';
import { integrarLote, ordenarContratos, idDeContrato, normalizarFechaVersion } from './lib/integrar-lote.js';
import { OPCION_HISTORICO } from './lib/argumentos.js';
import { FUENTE } from './lib/fuentes.js';
import { esFechaImposible } from './lib/fechas.js';
import { ESTADOS_XML, ESTADOS_TED, ESTADO_DE_BAJA, MOTIVO_BAJA, MOTIVOS_BAJA, derivarEstado } from './lib/estados.js';
import { esDeCAM } from './lib/filtro-cam.js';
import { limpiarVacio, limpiarCampoTexto, normalizarOrganismo } from './lib/texto.js';
import { PROCEDIMIENTOS_PLACSP, PROCEDIMIENTOS_TED } from './lib/procedimientos.js';
import { TIPOS_PLACSP, TIPOS_TED } from './lib/tipos.js';
import { TRAMITACIONES_PLACSP } from './lib/tramitacion.js';
import { RESULTADOS_PLACSP } from './lib/resultados.js';
import { CAMPO_BAJA_EN_ORIGEN, ORIGEN_FECHA_PUBLICACION } from './lib/origen-campos.js';
import { traducirCodigo } from './lib/traducir-codigo.js';
import { nifDeAdjudicacion } from './lib/nif-adjudicatario.js';
import { AVISOS_LOTE_FILE, aportePorFuente, avisosDeLote } from './lib/salud-lote.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INPUT_FILE = path.join(__dirname, '../data/raw/parsed-licitaciones.json');
const INPUT_TED_FILE = path.join(__dirname, '../data/raw/parsed-ted.json');
const INPUT_BAJAS_FILE = path.join(__dirname, '../data/raw/parsed-bajas.json');

/** Cómo se nombran en el resumen las bajas de cada motivo */
const TEXTO_BAJAS = Object.freeze({
  [MOTIVO_BAJA.ANULADA]: 'anuladas aplicadas',
  [MOTIVO_BAJA.CERRADA]: 'cerradas anotadas',
});

// ─────────────────────────────────────────────────────────────────────────────
// Tablas de mapeo — Códigos PLACSP a valores legibles
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tablas con las que se traducen los códigos de cada fuente, con el recuento
 * de los que no conocen: se avisa al terminar de normalizarla.
 */
const CODIGOS_PLACSP = Object.freeze({
  procedimiento: Object.freeze({
    campo: 'procedimiento', tabla: PROCEDIMIENTOS_PLACSP,
    nombreTabla: 'PROCEDIMIENTOS_PLACSP', modulo: 'lib/procedimientos.js', desconocidos: {},
  }),
  tipo: Object.freeze({
    campo: 'tipo', tabla: TIPOS_PLACSP,
    nombreTabla: 'TIPOS_PLACSP', modulo: 'lib/tipos.js', desconocidos: {},
  }),
  tramitacion: Object.freeze({
    campo: 'tramitacion', tabla: TRAMITACIONES_PLACSP,
    nombreTabla: 'TRAMITACIONES_PLACSP', modulo: 'lib/tramitacion.js', desconocidos: {},
  }),
  resultado: Object.freeze({
    campo: 'resultado', tabla: RESULTADOS_PLACSP,
    nombreTabla: 'RESULTADOS_PLACSP', modulo: 'lib/resultados.js', desconocidos: {},
  }),
});

const CODIGOS_TED = Object.freeze({
  procedimiento: Object.freeze({
    campo: 'procedimiento', tabla: PROCEDIMIENTOS_TED,
    nombreTabla: 'PROCEDIMIENTOS_TED', modulo: 'lib/procedimientos.js', desconocidos: {},
  }),
  tipo: Object.freeze({
    campo: 'tipo', tabla: TIPOS_TED,
    nombreTabla: 'TIPOS_TED', modulo: 'lib/tipos.js', desconocidos: {},
  }),
  estado: Object.freeze({
    campo: 'estado_xml', tabla: ESTADOS_TED,
    nombreTabla: 'ESTADOS_TED', modulo: 'lib/estados.js', desconocidos: {},
  }),
});

/** Campos de los que puede salir la fecha de publicación, del preferido al que menos */
const FECHAS_PUBLICACION_PLACSP = Object.freeze([
  { campo: 'fecha_publicacion', origen: ORIGEN_FECHA_PUBLICACION.ANUNCIO },
  // Si no trae anuncios, la de la última modificación
  { campo: 'fecha_actualizacion', origen: ORIGEN_FECHA_PUBLICACION.RESPALDO },
]);
const FECHAS_PUBLICACION_TED = Object.freeze([
  { campo: 'fecha_publicacion', origen: ORIGEN_FECHA_PUBLICACION.ANUNCIO },
]);

// Nota: La normalización de organismos y la canonización de adjudicatarios
// se realizan en scripts/resolve-entities.js (paso separado del pipeline).
// transform.js solo se encarga de normalizar campos individuales.

/**
 * Tabla de divisiones CPV (2 primeros dígitos → descripción).
 * Fuente: Reglamento (CE) nº 213/2008 — Vocabulario Común de Contratos Públicos.
 */
const CPV_DIVISIONES = {
  '03': 'Productos agrícolas y ganaderos',
  '09': 'Productos petrolíferos y combustibles',
  '14': 'Productos de minería y canteras',
  '15': 'Alimentos y bebidas',
  '16': 'Maquinaria agrícola',
  '18': 'Prendas de vestir y accesorios',
  '19': 'Cuero y textiles',
  '22': 'Material impreso y productos relacionados',
  '24': 'Productos químicos',
  '30': 'Equipos informáticos y suministros',
  '31': 'Maquinaria y aparatos eléctricos',
  '32': 'Equipos de telecomunicaciones',
  '33': 'Equipamiento médico y farmacéutico',
  '34': 'Vehículos y equipos de transporte',
  '35': 'Equipos de seguridad y defensa',
  '37': 'Instrumentos musicales y deportivos',
  '38': 'Equipos de laboratorio y científicos',
  '39': 'Mobiliario y equipamiento',
  '42': 'Maquinaria industrial',
  '43': 'Maquinaria de minería y construcción',
  '44': 'Materiales de construcción',
  '45': 'Trabajos de construcción',
  '48': 'Software y sistemas informáticos',
  '50': 'Servicios de reparación y mantenimiento',
  '51': 'Servicios de instalación',
  '55': 'Servicios de hostelería y restauración',
  '60': 'Servicios de transporte',
  '63': 'Servicios auxiliares de transporte',
  '64': 'Servicios postales y telecomunicaciones',
  '65': 'Servicios públicos (agua, energía)',
  '66': 'Servicios financieros y de seguros',
  '70': 'Servicios inmobiliarios',
  '71': 'Servicios de arquitectura e ingeniería',
  '72': 'Servicios informáticos y TI',
  '73': 'Servicios de investigación y desarrollo',
  '75': 'Servicios de administración pública',
  '76': 'Servicios de petróleo y gas',
  '77': 'Servicios agrícolas y forestales',
  '79': 'Servicios empresariales y consultoría',
  '80': 'Servicios de educación y formación',
  '85': 'Servicios sanitarios y sociales',
  '90': 'Servicios medioambientales',
  '92': 'Servicios recreativos y culturales',
  '98': 'Otros servicios comunitarios',
};

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de transformación
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Da formato ISO 8601 (YYYY-MM-DD) a una fecha, sin juzgar si es posible.
 * Acepta formatos: YYYY-MM-DD, DD/MM/YYYY, YYYY-MM-DDTHH:mm:ss
 * @param {string|null} fecha
 * @returns {string|null}
 */
function formatearFecha(fecha) {
  if (!fecha) return null;

  // Ya es ISO 8601 con hora
  if (/^\d{4}-\d{2}-\d{2}T/.test(fecha)) {
    return fecha.split('T')[0];
  }

  // Ya es ISO 8601 solo fecha
  if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return fecha;
  }

  // Formato DD/MM/YYYY
  const match = fecha.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }

  return null;
}

/**
 * Normaliza una fecha a formato ISO 8601 (YYYY-MM-DD), descartando las
 * imposibles (años fuera de rango o días que no existen; ver lib/fechas.js).
 * @param {string|null} fecha
 * @returns {string|null}
 */
function normalizarFecha(fecha) {
  const dia = formatearFecha(fecha);
  return dia && !esFechaImposible(dia) ? dia : null;
}

/**
 * Normaliza un importe.
 * Maneja formatos: "45.000,00", "45000.00", "45000", "45.000,00 €"
 * @param {number|string|null} valor
 * @returns {number|null}
 */
function normalizarImporte(valor) {
  if (valor == null) return null;
  if (typeof valor === 'number') return valor > 0 ? valor : null;

  // Eliminar símbolo de moneda y espacios
  let str = String(valor).replace(/[€\s]/g, '');

  // Formato europeo: 45.000,00 → 45000.00
  if (str.includes(',') && str.includes('.')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',') && !str.includes('.')) {
    // Solo coma: 45000,00 → 45000.00
    str = str.replace(',', '.');
  }

  const num = parseFloat(str);
  return isNaN(num) || num <= 0 ? null : Math.round(num * 100) / 100;
}

/**
 * Traduce un código de la fuente, anotándolo si su tabla no lo conoce.
 * @param {{ tabla: object, desconocidos: Record<string, number> }} codigos - Entrada de CODIGOS_PLACSP o CODIGOS_TED
 * @param {string|null} codigo
 * @returns {string|null}
 */
function traducir({ tabla, desconocidos }, codigo) {
  return traducirCodigo(tabla, codigo, desconocidos);
}

/**
 * Avisa de los códigos que las tablas de una fuente no conocen.
 * @param {typeof CODIGOS_PLACSP} codigos
 */
function avisarCodigosDesconocidos(codigos) {
  for (const { campo, nombreTabla, modulo, desconocidos } of Object.values(codigos)) {
    for (const [codigo, total] of Object.entries(desconocidos)) {
      console.warn(`   ⚠️  Código de ${campo} desconocido "${codigo}" en ${total} contratos: quedan sin ${campo} (revisa ${nombreTabla} en ${modulo})`);
    }
  }
}

/**
 * Un número del parseo, o null si no lo es.
 * @param {*} valor
 * @returns {number|null}
 */
function numeroFinito(valor) {
  return Number.isFinite(valor) ? valor : null;
}

/**
 * Fecha de publicación de un contrato y de dónde sale: la primera posible de
 * las candidatas.
 * @param {object} crudo
 * @param {{ campo: string, origen: string }[]} candidatas
 * @returns {{ fecha: string|null, origen: string|null }}
 */
function fechaPublicacionDe(crudo, candidatas) {
  for (const { campo, origen } of candidatas) {
    const fecha = normalizarFecha(crudo[campo]);
    if (fecha) return { fecha, origen };
  }
  return { fecha: null, origen: null };
}

/**
 * Normaliza las adjudicaciones de un contrato con varios lotes adjudicados.
 * Los datos generales del contrato ya recogen el adjudicatario del primer lote
 * con empresa y la suma de los importes (ver parse.js); aquí se conserva el
 * detalle por lote.
 * @param {object[]|undefined} adjudicaciones - Resultados de adjudicación del parseo
 * @returns {object[]|null} null si hay un único resultado o ninguno
 */
function transformarLotes(adjudicaciones) {
  if (!adjudicaciones || adjudicaciones.length < 2) return null;
  return adjudicaciones.map(a => ({
    lote: limpiarVacio(a.lote),
    adjudicatario: limpiarCampoTexto(a.adjudicatario),
    nif_adjudicatario: nifDeAdjudicacion(a.nif_adjudicatario, limpiarCampoTexto(a.adjudicatario)),
    importe: normalizarImporte(a.importe_adjudicacion),
    importe_iva: normalizarImporte(a.importe_adjudicacion_iva),
    fecha_adjudicacion: normalizarFecha(a.fecha_adjudicacion),
    num_ofertas: a.num_ofertas ?? null,
    fecha_formalizacion: normalizarFecha(a.fecha_formalizacion),
    pyme: a.pyme ?? null,
    oferta_minima: normalizarImporte(a.oferta_minima),
    oferta_maxima: normalizarImporte(a.oferta_maxima),
    resultado_codigo: a.resultado_code || null,
  }));
}

/**
 * Transforma un contrato crudo de PLACSP a formato normalizado.
 * El id estable se asigna al integrarlo en el almacén (lib/integrar-lote.js).
 * @param {object} crudo - Contrato parseado del feed Atom
 * @returns {object} Contrato normalizado
 */
function transformarContrato(crudo) {
  // Determinar el importe principal (preferir adjudicación sobre presupuesto)
  const importeFinal = crudo.importe_adjudicacion || crudo.importe_sin_iva || null;
  const importeIvaFinal = crudo.importe_adjudicacion_iva || crudo.importe_total || null;

  const { fecha: fechaPub, origen: origenFechaPub } = fechaPublicacionDe(crudo, FECHAS_PUBLICACION_PLACSP);
  const fechaAdj = normalizarFecha(crudo.fecha_adjudicacion);
  const fechaForm = normalizarFecha(crudo.fecha_formalizacion);
  const adjudicatarioLimpio = limpiarCampoTexto(crudo.adjudicatario);

  // Derivar estado inteligente
  const estadoDerivado = derivarEstado({
    estadoXml: crudo.estado,
    adjudicatario: adjudicatarioLimpio,
    fechaAdjudicacion: fechaAdj,
    fechaFormalizacion: fechaForm,
    fechaPublicacion: fechaPub,
  });

  return {
    id: null,
    expediente: limpiarCampoTexto(crudo.expediente),
    objeto: limpiarCampoTexto(crudo.objeto),
    tipo: traducir(CODIGOS_PLACSP.tipo, crudo.tipo_code),
    // Los códigos tal como vienen permiten corregir una tabla sin volver a procesar
    tipo_codigo: crudo.tipo_code || null,
    subtipo: limpiarVacio(crudo.subtipo_code),
    procedimiento: traducir(CODIGOS_PLACSP.procedimiento, crudo.procedimiento_code),
    procedimiento_codigo: crudo.procedimiento_code || null,
    tramitacion: traducir(CODIGOS_PLACSP.tramitacion, crudo.tramitacion_code),
    tramitacion_codigo: crudo.tramitacion_code || null,
    resultado: traducir(CODIGOS_PLACSP.resultado, crudo.resultado_code),
    resultado_codigo: crudo.resultado_code || null,
    estado: estadoDerivado,
    estado_xml: ESTADOS_XML[crudo.estado] || crudo.estado || null,
    estado_codigo: crudo.estado || null,
    estado_verificado_en: null, // Hoy no lo rellena ningún proceso
    organismo: normalizarOrganismo(crudo.organismo),
    dir3_organismo: limpiarVacio(crudo.dir3_organismo),
    importe: normalizarImporte(importeFinal),
    importe_iva: normalizarImporte(importeIvaFinal),
    valor_estimado: normalizarImporte(crudo.importe_estimado),
    cpv: limpiarVacio(crudo.cpv),
    cpv_descripcion: limpiarVacio(crudo.cpv_descripcion) || (crudo.cpv ? (CPV_DIVISIONES[crudo.cpv.substring(0, 2)] || null) : null),
    duracion_valor: numeroFinito(crudo.duracion_valor),
    duracion_unidad: limpiarVacio(crudo.duracion_unidad) ?? null,
    duracion_meses: numeroFinito(crudo.duracion_meses),
    num_lotes: crudo.num_lotes || null,
    lotes: transformarLotes(crudo.adjudicaciones),
    adjudicatario: adjudicatarioLimpio,
    adjudicatario_original: adjudicatarioLimpio,
    nif_adjudicatario: nifDeAdjudicacion(crudo.nif_adjudicatario, adjudicatarioLimpio),
    adjudicatario_pyme: crudo.adjudicatario_pyme ?? null,
    fecha_publicacion: fechaPub,
    origen_fecha_publicacion: origenFechaPub,
    fecha_fin_plazo: normalizarFecha(crudo.fecha_fin_plazo),
    fecha_adjudicacion: fechaAdj,
    fecha_formalizacion: fechaForm,
    url_origen: limpiarVacio(crudo.url_origen),
    id_entrada: limpiarVacio(crudo.id_entrada),
    fuente: crudo.fuente,
    fuentes: [crudo.fuente],
    // Última modificación en origen: decide qué versión gana al integrar
    fecha_actualizacion: normalizarFechaVersion(crudo.fecha_actualizacion),
    // 0 es un dato real (contrato desierto): se conserva con ??
    num_ofertas: crudo.num_ofertas ?? null,
    oferta_minima: normalizarImporte(crudo.oferta_minima),
    oferta_maxima: normalizarImporte(crudo.oferta_maxima),
    // Campo enriquecido: se rellena si hay datos de TED
    ted_publication_number: null,
  };
}

/**
 * Transforma un contrato crudo de TED a formato normalizado.
 * Los datos de TED ya vienen filtrados por Madrid en el parser.
 * El id estable se asigna al integrarlo en el almacén (lib/integrar-lote.js).
 * @param {object} crudo - Contrato parseado de TED XML
 * @returns {object} Contrato normalizado
 */
function transformarContratoTED(crudo) {
  const { fecha: fechaPub, origen: origenFechaPub } = fechaPublicacionDe(crudo, FECHAS_PUBLICACION_TED);
  const fechaAdj = normalizarFecha(crudo.fecha_adjudicacion);
  const adjudicatarioLimpio = limpiarCampoTexto(crudo.adjudicatario);

  // TED no da estado: sale del tipo de documento del anuncio
  const estadoXml = traducir(CODIGOS_TED.estado, crudo.tipo_documento_ted);

  // Derivar estado inteligente
  const estadoDerivado = derivarEstado({
    estadoXml,
    adjudicatario: adjudicatarioLimpio,
    fechaAdjudicacion: fechaAdj,
    fechaFormalizacion: null,
    fechaPublicacion: fechaPub,
  });

  return {
    id: null,
    expediente: limpiarCampoTexto(crudo.expediente),
    objeto: limpiarCampoTexto(crudo.objeto),
    tipo: traducir(CODIGOS_TED.tipo, crudo.tipo_code),
    tipo_codigo: crudo.tipo_code || null,
    subtipo: null,
    procedimiento: traducir(CODIGOS_TED.procedimiento, crudo.procedimiento_code),
    // Código de las listas de TED: se interpreta según la fuente del campo (lib/origen-campos.js)
    procedimiento_codigo: crudo.procedimiento_code || null,
    tramitacion: null,
    tramitacion_codigo: null,
    resultado: null,
    resultado_codigo: null,
    estado: estadoDerivado,
    estado_xml: ESTADOS_XML[estadoXml] ?? null,
    estado_codigo: crudo.tipo_documento_ted || null,
    estado_verificado_en: null,
    organismo: normalizarOrganismo(crudo.organismo),
    dir3_organismo: null,
    // importe es siempre sin IVA: un importe de TED con IVA solo va a importe_iva
    importe: normalizarImporte(crudo.importe_sin_iva),
    importe_iva: normalizarImporte(crudo.importe_total),
    valor_estimado: null,
    cpv: null, // TED usa CPV pero con formato diferente; se puede mapear en el futuro
    cpv_descripcion: null,
    duracion_valor: null,
    duracion_unidad: null,
    duracion_meses: null,
    num_lotes: null,
    adjudicatario: adjudicatarioLimpio,
    adjudicatario_original: adjudicatarioLimpio,
    nif_adjudicatario: null, // TED no proporciona NIF español
    adjudicatario_pyme: null,
    fecha_publicacion: fechaPub,
    origen_fecha_publicacion: origenFechaPub,
    fecha_fin_plazo: null,
    fecha_adjudicacion: fechaAdj,
    fecha_formalizacion: null,
    url_origen: limpiarVacio(crudo.url_origen),
    fuente: FUENTE.TED,
    fuentes: [FUENTE.TED],
    // TED no da fecha de modificación: se usa la de publicación del anuncio,
    // aunque sea imposible, para que nunca quede vacía
    fecha_actualizacion: formatearFecha(crudo.fecha_publicacion),
    // Campos enriquecidos exclusivos de TED
    // 0 es un dato real (contrato desierto): se conserva con ??
    num_ofertas: crudo.num_ofertas ?? null,
    oferta_minima: null,
    oferta_maxima: null,
    ted_publication_number: crudo.ted_publication_number || null,
    ted_referencia_anuncio_anterior: limpiarCampoTexto(crudo.ted_referencia_anuncio_anterior ?? null),
    criterios_adjudicacion: limpiarVacio(crudo.criterios_adjudicacion) || null,
  };
}

/**
 * Transforma la baja de una entrada del feed. La que cambia el estado del
 * expediente (ESTADO_DE_BAJA) lleva además la versión que se integra.
 * @param {{ ref: string, when: string|null, motivo: string|null, fuente: string }} crudo - Baja del parseo
 * @param {{ motivos: Record<string, number>, fechasIlegibles: number }} descartadas - Se anotan las que no se aplican
 * @returns {object|null} null si el motivo no se conoce o la fecha no se puede leer
 */
function transformarBaja(crudo, descartadas) {
  if (!Object.hasOwn(ESTADO_DE_BAJA, crudo.motivo)) {
    descartadas.motivos[crudo.motivo] = (descartadas.motivos[crudo.motivo] || 0) + 1;
    return null;
  }
  const fecha = normalizarFechaVersion(crudo.when);
  if (!fecha) {
    descartadas.fechasIlegibles++;
    return null;
  }
  const codigo = ESTADO_DE_BAJA[crudo.motivo];
  return {
    id_entrada: crudo.ref,
    [CAMPO_BAJA_EN_ORIGEN]: { motivo: crudo.motivo, fecha },
    version: codigo && {
      fuente: crudo.fuente,
      fuentes: [crudo.fuente],
      fecha_actualizacion: fecha,
      estado: derivarEstado({ estadoXml: codigo }),
      estado_xml: ESTADOS_XML[codigo],
      estado_codigo: codigo,
    },
  };
}

/**
 * Transforma las bajas del parseo y avisa de las que no se aplican.
 * @param {object[]} crudas
 * @returns {object[]}
 */
function transformarBajas(crudas) {
  const descartadas = { motivos: {}, fechasIlegibles: 0 };
  const bajas = crudas.map(cruda => transformarBaja(cruda, descartadas)).filter(Boolean);
  for (const [motivo, total] of Object.entries(descartadas.motivos)) {
    console.warn(`   ⚠️  Motivo de baja desconocido "${motivo}" en ${total} bajas: no se aplican (revisa MOTIVO_BAJA en lib/estados.js)`);
  }
  if (descartadas.fechasIlegibles > 0) {
    console.warn(`   ⚠️  ${descartadas.fechasIlegibles} bajas con fecha ilegible: no se aplican`);
  }
  return bajas;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🔄 ContratosCAM — Transformación y normalización');
  console.log('═'.repeat(60));

  // Verificar que existe el archivo de entrada principal
  if (!fs.existsSync(INPUT_FILE)) {
    console.error(`❌ No se encontró: ${path.basename(INPUT_FILE)}`);
    console.error('   Ejecuta primero: npm run parse');
    process.exit(1);
  }

  // ─── Fuente 1: PLACSP ───────────────────────────────────────────────────
  const datos = JSON.parse(fs.readFileSync(INPUT_FILE, 'utf-8'));
  console.log(`📥 PLACSP: ${datos.length} contratos cargados`);

  // Paso 1: Filtrar por Comunidad de Madrid
  console.log('\n🏛️  Paso 1: Filtrar por Comunidad de Madrid...');
  const contratosCAM = datos.filter(esDeCAM);
  console.log(`   ${contratosCAM.length} contratos de la CAM (${((contratosCAM.length / datos.length) * 100).toFixed(1)}%)`);
  console.log(`   ${datos.length - contratosCAM.length} contratos descartados (otras CCAA)`);

  // Paso 2: Transformar y normalizar PLACSP
  console.log('\n🔧 Paso 2: Normalizar campos PLACSP...');
  const contratosNormalizados = contratosCAM.map(transformarContrato);
  avisarCodigosDesconocidos(CODIGOS_PLACSP);

  // ─── Fuente 2: TED-UE (opcional) ───────────────────────────────────────
  let contratosTED = [];
  if (fs.existsSync(INPUT_TED_FILE)) {
    console.log('\n🇪🇺 Paso 2b: Integrar datos de TED-UE...');
    const datosTED = JSON.parse(fs.readFileSync(INPUT_TED_FILE, 'utf-8'));
    console.log(`   📥 TED: ${datosTED.length} contratos de Madrid cargados`);

    contratosTED = datosTED.map(transformarContratoTED);
    avisarCodigosDesconocidos(CODIGOS_TED);
    console.log(`   ✅ ${contratosTED.length} contratos TED normalizados`);
  } else {
    console.log('\n🇪🇺 TED: No se encontró parsed-ted.json (omitiendo — ejecuta node scripts/download-ted.js + node scripts/parse-ted.js)');
  }

  // ─── Bajas del feed (opcional) ─────────────────────────────────────────
  let bajas = [];
  if (fs.existsSync(INPUT_BAJAS_FILE)) {
    console.log('\n🗑️  Paso 2c: Bajas del feed...');
    const datosBajas = JSON.parse(fs.readFileSync(INPUT_BAJAS_FILE, 'utf-8'));
    console.log(`   📥 ${datosBajas.length} bajas cargadas`);
    bajas = transformarBajas(datosBajas);
  } else {
    console.log('\n🗑️  Sin bajas: no se encontró parsed-bajas.json (ejecuta npm run parse)');
  }

  // Combinar ambas fuentes
  const todosLosContratos = [...contratosNormalizados, ...contratosTED];
  console.log(`\n📊 Total combinado: ${todosLosContratos.length} contratos (${contratosNormalizados.length} PLACSP + ${contratosTED.length} TED)`);

  // Estadísticas de normalización
  const stats = {
    con_objeto: todosLosContratos.filter(c => c.objeto).length,
    con_tipo: todosLosContratos.filter(c => c.tipo).length,
    con_procedimiento: todosLosContratos.filter(c => c.procedimiento).length,
    con_estado: todosLosContratos.filter(c => c.estado).length,
    con_importe: todosLosContratos.filter(c => c.importe).length,
    con_adjudicatario: todosLosContratos.filter(c => c.adjudicatario).length,
    con_nif: todosLosContratos.filter(c => c.nif_adjudicatario).length,
    con_fecha: todosLosContratos.filter(c => c.fecha_publicacion).length,
    con_url: todosLosContratos.filter(c => c.url_origen).length,
    con_cpv: todosLosContratos.filter(c => c.cpv).length,
    con_duracion: todosLosContratos.filter(c => c.duracion_meses).length,
    con_valor_estimado: todosLosContratos.filter(c => c.valor_estimado).length,
  };

  console.log('\n   Completitud de campos:');
  for (const [campo, count] of Object.entries(stats)) {
    const pct = ((count / todosLosContratos.length) * 100).toFixed(1);
    const bar = '█'.repeat(Math.round(pct / 5)) + '░'.repeat(20 - Math.round(pct / 5));
    console.log(`     ${campo.padEnd(20)} ${bar} ${pct}% (${count})`);
  }

  // Paso 3: Integrar el lote en el almacén
  console.log('\n📚 Paso 3: Integrar en el almacén...');
  // Si lo almacenado no se puede leer, leerContratos lanza un error y se
  // detiene: seguir sin ello podría acabar sustituyéndolo solo por lo nuevo.
  const almacenados = dirVigente() ? leerContratos() : [];
  console.log(`   📂 Almacenados: ${almacenados.length} contratos`);

  // Los contratos eliminados de forma explícita no se vuelven a incorporar
  const eliminados = idsEliminados();
  const lote = todosLosContratos.filter(c => !eliminados.has(idDeContrato(c)));
  if (lote.length < todosLosContratos.length) {
    console.log(`   🚫 Omitidos ${todosLosContratos.length - lote.length} contratos eliminados anteriormente`);
  }

  const fechaCarga = new Date().toISOString();
  const esCargaHistorica = process.argv.includes(OPCION_HISTORICO);
  const { contratos, resumen, bajas: recuentoBajas } =
    integrarLote(almacenados, lote, esCargaHistorica ? undefined : fechaCarga, bajas);
  console.log(`   ➕ Añadidos: ${resumen.anadidos}`);
  console.log(`   ✏️  Modificados: ${resumen.modificados}`);
  console.log(`   = Sin cambios: ${resumen.sin_cambios}`);
  const bajasPorMotivo = MOTIVOS_BAJA.map(motivo => `${recuentoBajas.por_motivo[motivo]} ${TEXTO_BAJAS[motivo]}`).join(', ');
  console.log(`   🗑️  Bajas del feed: ${recuentoBajas.recibidas} (${bajasPorMotivo}; ${recuentoBajas.sin_contrato} sin contrato en el almacén: de otras administraciones o guardados sin id_entrada)`);

  // Estadísticas por fuente tras integrar
  const porFuente = {};
  contratos.forEach(c => {
    porFuente[c.fuente] = (porFuente[c.fuente] || 0) + 1;
  });
  console.log('   Por fuente:');
  for (const [fuente, count] of Object.entries(porFuente)) {
    console.log(`     • ${fuente}: ${count}`);
  }

  // La salud se mira solo en las cargas semanales: un lote histórico no es comparable
  const aporte = esCargaHistorica ? undefined : aportePorFuente(almacenados, contratos, lote);
  if (aporte) {
    const vigente = dirVigente();
    const avisos = avisosDeLote(vigente ? leerIndice(vigente).cargas ?? [] : [], aporte);
    avisos.forEach(aviso => console.warn(`   ⚠️  ${aviso}`));
    fs.writeFileSync(AVISOS_LOTE_FILE, avisos.map(aviso => `${aviso}\n`).join(''), 'utf-8');
  }

  // Paso 4: Guardar en la copia de trabajo, con el registro de esta carga
  console.log('\n💾 Paso 4: Guardar en la copia de trabajo...');
  // Una carga que no cambia nada no se registra: lo publicado queda igual
  const hayCambios = resumen.anadidos + resumen.modificados > 0;
  const fechasOrigen = todosLosContratos.map(c => c.fecha_actualizacion).filter(Boolean).sort();
  const carga = hayCambios ? {
    tipo: TIPO_CARGA.INTEGRACION,
    fecha: fechaCarga,
    lote: { [FUENTE.PLACSP]: contratosNormalizados.length, [FUENTE.TED]: contratosTED.length },
    periodo_origen: { desde: fechasOrigen[0] || null, hasta: fechasOrigen[fechasOrigen.length - 1] || null },
    ...resumen,
    bajas: recuentoBajas,
    ...(aporte && { por_fuente: aporte }),
  } : undefined;
  const indice = guardarContratos(ordenarContratos(contratos), carga);
  const tamano = tamanoContratosKb();

  // Resumen final
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE TRANSFORMACIÓN');
  console.log('─'.repeat(60));
  console.log(`  📥 Entrada PLACSP: ${datos.length} contratos (todas las CCAA)`);
  console.log(`  🏛️  Filtrados CAM: ${contratosCAM.length}`);
  if (contratosTED.length > 0) {
    console.log(`  🇪🇺 Entrada TED: ${contratosTED.length} contratos (ya filtrados por Madrid)`);
  }
  console.log(`  📚 En el almacén: ${contratos.length} (${resumen.anadidos} añadidos, ${resumen.modificados} modificados)`);
  console.log(`  🗑️  Bajas del feed: ${recuentoBajas.recibidas} (${recuentoBajas.sin_contrato} sin contrato en el almacén)`);
  console.log(`  💾 Carpeta: ${path.relative(process.cwd(), TRABAJO_DIR)}/ (${indice.archivos.length} ficheros, ${tamano} KB)`);
  console.log('─'.repeat(60));

  // Estadísticas adicionales
  if (contratos.length > 0) {
    const tipos = {};
    const procedimientos = {};
    contratos.forEach(c => {
      if (c.tipo) tipos[c.tipo] = (tipos[c.tipo] || 0) + 1;
      if (c.procedimiento) procedimientos[c.procedimiento] = (procedimientos[c.procedimiento] || 0) + 1;
    });

    console.log('\n  📊 Distribución por tipo:');
    Object.entries(tipos).sort((a, b) => b[1] - a[1]).forEach(([tipo, count]) => {
      console.log(`     • ${tipo}: ${count}`);
    });

    console.log('\n  📊 Distribución por procedimiento:');
    Object.entries(procedimientos).sort((a, b) => b[1] - a[1]).forEach(([proc, count]) => {
      console.log(`     • ${proc}: ${count}`);
    });

    const estados = {};
    contratos.forEach(c => {
      if (c.estado) estados[c.estado] = (estados[c.estado] || 0) + 1;
    });

    console.log('\n  📊 Distribución por estado:');
    Object.entries(estados).sort((a, b) => b[1] - a[1]).forEach(([estado, count]) => {
      console.log(`     • ${estado}: ${count}`);
    });

    // Rango de importes
    const importes = contratos.filter(c => c.importe).map(c => c.importe);
    if (importes.length > 0) {
      console.log(`\n  💰 Importes:`);
      // Con reduce: Math.min(...importes) desborda la pila con cientos de miles de elementos
      console.log(`     • Mínimo: ${importes.reduce((a, b) => Math.min(a, b)).toLocaleString('es-ES')} €`);
      console.log(`     • Máximo: ${importes.reduce((a, b) => Math.max(a, b)).toLocaleString('es-ES')} €`);
      console.log(`     • Media: ${(importes.reduce((a, b) => a + b, 0) / importes.length).toLocaleString('es-ES', { maximumFractionDigits: 0 })} €`);
    }

    // Campos enriquecidos de TED
    const conOfertas = contratos.filter(c => c.num_ofertas != null).length;
    if (conOfertas > 0) {
      console.log(`\n  🇪🇺 Datos enriquecidos TED:`);
      console.log(`     • Con num_ofertas: ${conOfertas}`);
    }
  }

  console.log('\n' + '═'.repeat(60));
  console.log('\n✅ Transformación completada.');
  console.log('💡 Siguiente paso: npm run resolve && npm run import-db && npm run validate && npm run publicar');
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
