/**
 * scripts/parse.js
 *
 * Parsea los archivos Atom XML descargados de PLACSP y los convierte
 * a un formato JSON intermedio (un array de objetos con campos crudos).
 *
 * Solo conserva los contratos de la Comunidad de Madrid (lib/filtro-cam.js).
 *
 * Entrada: data/raw/<prefijoSemanal>-*.atom (feeds semanales de lib/feeds-placsp.js)
 *          data/raw/historico/<feed>/<periodo>.zip (con --historico; los
 *          .atom se leen de dentro del ZIP sin descomprimirlo a disco)
 * Salida:  data/raw/parsed-licitaciones.json
 *          data/raw/parsed-bajas.json (bajas de entradas, at:deleted-entry, de
 *          todas las administraciones: solo traen el id de la entrada)
 *
 * Los errores de lectura se muestran con su fichero y el id de la entrada
 * (hasta MAX_ERRORES_MOSTRADOS, en lib/xml.js). Con algún error se guarda lo leído, pero termina con código 1 para que el
 * pipeline no siga con contratos de menos.
 *
 * Uso: node scripts/parse.js [--historico]
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { XMLParser } from 'fast-xml-parser';
import { esDeCAM } from './lib/filtro-cam.js';
import { EXTENSION_ZIP, FEEDS_HISTORICO, HISTORICO_DIR, feedDeFicheroSemanal } from './lib/feeds-placsp.js';
import { atomsDeZip, leerDeZip } from './lib/zip.js';
import { avisarErrorLectura, avisarErroresNoMostrados, entero, get, texto } from './lib/xml.js';
import { esFechaImposible } from './lib/fechas.js';
import { sumarImportes } from './lib/importes.js';
import { primeraConAdjudicatario, sinAdjudicacionesRepetidas, sinUtesRepetidas } from './lib/lotes.js';
import { codigoResultadoDelContrato } from './lib/resultados.js';
import { avisarUnidadesDesconocidas, duracionDe } from './lib/duracion.js';
import { ESQUEMA_NIF, nifDeIdentificadores } from './lib/nif-adjudicatario.js';
import { OPCION_HISTORICO } from './lib/argumentos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.join(__dirname, '../data/raw');
const OUTPUT_FILE = path.join(RAW_DIR, 'parsed-licitaciones.json');
const OUTPUT_BAJAS_FILE = path.join(RAW_DIR, 'parsed-bajas.json');

// ─────────────────────────────────────────────────────────────────────────────
// Configuración del parser XML
// ─────────────────────────────────────────────────────────────────────────────

/** Baja de una entrada del feed (especificación de sindicación, §3.1.2) */
const ELEMENTO_BAJA = 'at:deleted-entry';

/** Elementos que pueden repetirse: se leen siempre como array */
const ELEMENTOS_REPETIBLES = new Set([
  'entry',
  ELEMENTO_BAJA,
  'cac:PartyIdentification',
  'cac:TechnicalEvaluationCriteria',
  'cac:FinancialEvaluationCriteria',
  'cac:SpecificTendererRequirement',
  'cac:RequiredFinancialGuarantee',
  'cac:RequiredCommodityClassification',
  'cbc:ActivityCode',
  'cac:TenderResult',
  'cac:AwardedTenderedProject',
  'cac:ProcurementProjectLot',
  'cac-place-ext:ValidNoticeInfo',
  'cac-place-ext:AdditionalPublicationStatus',
  'cac-place-ext:AdditionalPublicationDocumentReference',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: false,
  isArray: name => ELEMENTOS_REPETIBLES.has(name),
  textNodeName: '#text',
  parseTagValue: false,
  trimValues: true,
});

/** Esquema del identificador DIR3 (directorio común de órganos y oficinas) */
const ESQUEMA_DIR3 = 'DIR3';

/**
 * Esquemas de los identificadores que son un código de órgano: DIR3 en los
 * perfiles alojados en PLACSP e ID_OC_PLAT en las plataformas agregadas.
 */
const ESQUEMAS_CODIGO_ORGANO = [ESQUEMA_DIR3, 'ID_OC_PLAT'];

/** Textos de un indicador booleano */
const INDICADORES = new Map([['true', true], ['false', false]]);

/** Campos que se leen de <cac:TenderingProcess> */
const CAMPOS_TENDERING_PROCESS = Object.freeze([
  { campo: 'fecha_fin_plazo', ruta: ['cac:TenderSubmissionDeadlinePeriod', 'cbc:EndDate'], conversor: texto },
  { campo: 'tramitacion_code', ruta: ['cbc:UrgencyCode'], conversor: texto },
]);

/** Campos que se leen de cada <cac:TenderResult> */
const CAMPOS_RESULTADO = Object.freeze([
  { campo: 'resultado_code', ruta: ['cbc:ResultCode'], conversor: texto },
  { campo: 'pyme', ruta: ['cbc:SMEAwardedIndicator'], conversor: indicador },
  { campo: 'oferta_minima', ruta: ['cbc:LowerTenderAmount'], conversor: importe },
  { campo: 'oferta_maxima', ruta: ['cbc:HigherTenderAmount'], conversor: importe },
]);

/** Campos que se leen de cada <at:deleted-entry> */
const CAMPOS_BAJA = Object.freeze([
  { campo: 'ref', ruta: ['@_ref'], conversor: texto },
  { campo: 'when', ruta: ['@_when'], conversor: texto },
  { campo: 'motivo', ruta: ['at:comment', '@_type'], conversor: texto },
]);

/**
 * Datos del contrato que se calculan a partir de todas sus adjudicaciones: las
 * ofertas extremas de todos los lotes.
 */
const AGREGADOS_ADJUDICACION = Object.freeze([
  { campo: 'oferta_minima', de: 'oferta_minima', agregar: minimo },
  { campo: 'oferta_maxima', de: 'oferta_maxima', agregar: maximo },
]);

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de extracción
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Extrae un importe numérico de un nodo XML.
 * @param {*} node
 * @returns {number|null}
 */
function importe(node) {
  const val = texto(node);
  if (val == null) return null;
  const num = parseFloat(val);
  return isNaN(num) ? null : num;
}

/**
 * Lee un indicador booleano («true» o «false»).
 * @param {*} node
 * @returns {boolean|null}
 */
function indicador(node) {
  const val = texto(node);
  return INDICADORES.has(val) ? INDICADORES.get(val) : null;
}

/**
 * Extremo de los valores conocidos de una lista.
 * @param {(number|null)[]} valores
 * @param {(...n: number[]) => number} elegir - Math.min o Math.max
 * @returns {number|null} null si no hay ningún valor conocido
 */
function extremo(valores, elegir) {
  const conocidos = valores.filter(v => v != null);
  if (conocidos.length === 0) return null;
  return elegir(...conocidos);
}

function minimo(valores) {
  return extremo(valores, Math.min);
}

function maximo(valores) {
  return extremo(valores, Math.max);
}

/**
 * Lee de un nodo los campos de una lista de configuración.
 * @param {object} nodo
 * @param {{campo: string, ruta: string[], conversor: (node: *) => *}[]} campos
 * @returns {object}
 */
function leerCampos(nodo, campos) {
  return Object.fromEntries(campos.map(({ campo, ruta, conversor }) => [campo, conversor(get(nodo, ...ruta))]));
}

/**
 * Fecha más temprana de una lista (las fechas ISO se ordenan como texto), sin
 * contar las imposibles: una errata como 0003-03-30 no gana por orden de texto.
 * @param {(string|null)[]} fechas
 * @returns {string|null} null si no hay ninguna fecha
 */
function fechaMasTemprana(fechas) {
  const ordenadas = fechas.filter(f => f && !esFechaImposible(f)).sort();
  return ordenadas[0] ?? null;
}

/**
 * Extrae los datos de un resultado de adjudicación (<cac:TenderResult>).
 * En los contratos con lotes hay un resultado por lote adjudicado.
 * num_ofertas es cbc:ReceivedTenderQuantity (0 = desierto) y fecha_formalizacion
 * la cbc:IssueDate de cac:Contract (no la de los anuncios publicados).
 * @param {object} result - Objeto parseado de un <cac:TenderResult>
 * @returns {object}
 */
function extraerAdjudicacion(result) {
  // Adjudicatario
  const identificadores = (get(result, 'cac:WinningParty', 'cac:PartyIdentification') || [])
    .map(id => ({ esquema: get(id, 'cbc:ID', '@_schemeName'), valor: texto(get(id, 'cbc:ID')) }));
  const adjudicatario = texto(get(result, 'cac:WinningParty', 'cac:PartyName', 'cbc:Name'));

  // Lote e importe de adjudicación
  const awardedProject = get(result, 'cac:AwardedTenderedProject');
  const awarded = Array.isArray(awardedProject) ? awardedProject[0] : awardedProject;
  const legalTotal = get(awarded, 'cac:LegalMonetaryTotal');

  // Contrato formalizado
  const contract = get(result, 'cac:Contract');
  const contrato = Array.isArray(contract) ? contract[0] : contract;

  return {
    lote: texto(get(awarded, 'cbc:ProcurementProjectLotID')),
    adjudicatario,
    nif_adjudicatario: nifDeIdentificadores(identificadores),
    importe_adjudicacion: importe(get(legalTotal, 'cbc:TaxExclusiveAmount')),
    importe_adjudicacion_iva: importe(get(legalTotal, 'cbc:PayableAmount')),
    fecha_adjudicacion: texto(get(result, 'cbc:AwardDate')),
    num_ofertas: entero(get(result, 'cbc:ReceivedTenderQuantity')),
    fecha_formalizacion: texto(get(contrato, 'cbc:IssueDate')),
    ...leerCampos(result, CAMPOS_RESULTADO),
  };
}

/**
 * Fecha de publicación de un contrato: la del primer anuncio publicado
 * (previo, licitación, adjudicación, formalización…) en cualquier medio.
 * A diferencia de <updated>, no cambia cuando se modifica el expediente.
 * @param {object} contractFolder - Objeto parseado de un <cac-place-ext:ContractFolderStatus>
 * @returns {string|null} null si el contrato no trae anuncios
 */
function extraerFechaPublicacion(contractFolder) {
  const fechas = (get(contractFolder, 'cac-place-ext:ValidNoticeInfo') || [])
    .flatMap(anuncio => get(anuncio, 'cac-place-ext:AdditionalPublicationStatus') || [])
    .flatMap(publicacion => get(publicacion, 'cac-place-ext:AdditionalPublicationDocumentReference') || [])
    .map(documento => texto(get(documento, 'cbc:IssueDate')));
  return fechaMasTemprana(fechas);
}

/**
 * Extrae la baja de una entrada (<at:deleted-entry>, especificación de
 * sindicación §3.1.2): `ref` es el <id> de la entrada, `when` cuándo se dio de
 * baja y `motivo` el tipo de su <at:comment>, todos tal como vienen.
 * @param {object} nodo - Objeto parseado de un <at:deleted-entry>
 * @param {string} fuente - Fuente del feed (FUENTE en lib/fuentes.js)
 * @returns {{ ref: string|null, when: string|null, motivo: string|null, fuente: string }}
 */
function extraerBaja(nodo, fuente) {
  return { ...leerCampos(nodo, CAMPOS_BAJA), fuente };
}

/**
 * Extrae los datos relevantes de una entrada del feed Atom.
 * @param {object} entry - Objeto parseado de un <entry>
 * @param {string} fuente - Fuente del feed (FUENTE en lib/fuentes.js)
 * @returns {object|null} Datos extraídos o null si no es válido
 */
function extraerContrato(entry, fuente) {
  const contractFolder = get(entry, 'cac-place-ext:ContractFolderStatus');
  if (!contractFolder) return null;

  // Expediente
  const expediente = texto(get(contractFolder, 'cbc:ContractFolderID'));

  // Estado (PUB, ADJ, RES, etc.)
  const estadoNode = get(contractFolder, 'cbc-place-ext:ContractFolderStatusCode');
  const estado = texto(estadoNode);

  // Organismo contratante
  const locatedParty = get(contractFolder, 'cac-place-ext:LocatedContractingParty');
  const party = get(locatedParty, 'cac:Party');
  const organismoNombre = texto(get(party, 'cac:PartyName', 'cbc:Name'));

  // NIF del organismo
  let nifOrganismo = null;
  const partyIds = get(party, 'cac:PartyIdentification');
  if (Array.isArray(partyIds)) {
    const nifEntry = partyIds.find(p => {
      const id = get(p, 'cbc:ID');
      return id && id['@_schemeName'] === ESQUEMA_NIF;
    });
    if (nifEntry) nifOrganismo = texto(get(nifEntry, 'cbc:ID'));
  }

  // Códigos de órgano del organismo (para filtrar por CAM)
  const codigosOrgano = (partyIds || [])
    .filter(p => ESQUEMAS_CODIGO_ORGANO.includes(get(p, 'cbc:ID', '@_schemeName')))
    .map(p => texto(get(p, 'cbc:ID')))
    .filter(Boolean);

  const dir3Organismo = texto(get(
    (partyIds || []).find(p => get(p, 'cbc:ID', '@_schemeName') === ESQUEMA_DIR3), 'cbc:ID'));

  // Jerarquía de organismos padre (para filtrar por CAM)
  const jerarquia = extraerJerarquia(locatedParty);

  // Proyecto de contratación
  const project = get(contractFolder, 'cac:ProcurementProject');
  const objeto = texto(get(project, 'cbc:Name')) || texto(get(entry, 'title'));

  // Tipo de contrato (código numérico PLACSP)
  const tipoCode = texto(get(project, 'cbc:TypeCode'));

  // Subtipo
  const subtipoCode = texto(get(project, 'cbc:SubTypeCode'));

  // Importes del presupuesto
  const budget = get(project, 'cac:BudgetAmount');
  const importeSinIva = importe(get(budget, 'cbc:TaxExclusiveAmount'));
  const importeTotal = importe(get(budget, 'cbc:TotalAmount'));
  const importeEstimado = importe(get(budget, 'cbc:EstimatedOverallContractAmount'));

  // CPV (código de producto/servicio)
  const cpvClassifications = get(project, 'cac:RequiredCommodityClassification');
  let cpv = null;
  let cpvDescripcion = null;
  if (cpvClassifications) {
    const cpvArr = Array.isArray(cpvClassifications) ? cpvClassifications : [cpvClassifications];
    const cpvPrincipal = cpvArr[0];
    if (cpvPrincipal) {
      const cpvNode = get(cpvPrincipal, 'cbc:ItemClassificationCode');
      cpv = texto(cpvNode);
      if (cpvNode && typeof cpvNode === 'object') {
        cpvDescripcion = cpvNode['@_name'] || null;
      }
    }
  }

  // Duración del contrato, tal como se publica y en meses
  const duracionMedida = get(project, 'cac:PlannedPeriod', 'cbc:DurationMeasure');
  const duracion = duracionDe(texto(duracionMedida), duracionMedida?.['@_unitCode']);

  // Número de lotes
  const lotes = get(contractFolder, 'cac:ProcurementProjectLot');
  let numLotes = null;
  if (lotes) {
    numLotes = Array.isArray(lotes) ? lotes.length : 1;
  }

  // Ubicación
  const location = get(project, 'cac:RealizedLocation');
  const provincia = texto(get(location, 'cbc:CountrySubentity'));
  const nutsCode = texto(get(location, 'cbc:CountrySubentityCode'));

  // Procedimiento
  const tenderingProcess = get(contractFolder, 'cac:TenderingProcess');
  const procedimientoCode = texto(get(tenderingProcess, 'cbc:ProcedureCode'));

  // Resultados de adjudicación (uno por lote adjudicado, si existen)
  const tenderResults = get(contractFolder, 'cac:TenderResult') || [];
  // PLACSP repite a veces el mismo resultado, o una UTE con dos nombres: contaría dos veces en el importe
  const adjudicaciones = sinUtesRepetidas(
    sinAdjudicacionesRepetidas(tenderResults.map(extraerAdjudicacion), 'importe_adjudicacion',
      { valorEstimado: importeEstimado, numLotes }),
    'importe_adjudicacion', numLotes);

  // Datos generales del contrato: el adjudicatario, la fecha y la PYME del
  // primer lote con empresa (si ninguno la tiene, del primer resultado), y como
  // importe la suma de todos los lotes adjudicados
  const principal = primeraConAdjudicatario(adjudicaciones) ?? adjudicaciones[0] ?? {};
  const adjudicatario = principal.adjudicatario ?? null;
  const nifAdjudicatario = principal.nif_adjudicatario ?? null;
  const fechaAdjudicacion = principal.fecha_adjudicacion ?? null;
  const importeAdjudicacion = sumarImportes(adjudicaciones.map(a => a.importe_adjudicacion));
  const importeAdjudicacionIva = sumarImportes(adjudicaciones.map(a => a.importe_adjudicacion_iva));
  // Ofertas: el máximo de los lotes; formalización: la fecha más antigua
  const numOfertas = maximo(adjudicaciones.map(a => a.num_ofertas));
  const fechaFormalizacion = fechaMasTemprana(adjudicaciones.map(a => a.fecha_formalizacion));

  const agregados = Object.fromEntries(AGREGADOS_ADJUDICACION.map(
    ({ campo, de, agregar }) => [campo, agregar(adjudicaciones.map(a => a[de]))]));

  // Identificador de la entrada: con él casan sus bajas
  const idEntrada = texto(get(entry, 'id'));

  // URL del anuncio
  const urlOrigen = texto(get(entry, 'link', '@_href'));

  // Fecha de actualización
  const fechaActualizacion = texto(get(entry, 'updated'));
  const fechaPublicacion = extraerFechaPublicacion(contractFolder);

  return {
    expediente,
    objeto,
    estado,
    tipo_code: tipoCode,
    subtipo_code: subtipoCode,
    procedimiento_code: procedimientoCode,
    organismo: organismoNombre,
    nif_organismo: nifOrganismo,
    codigos_organo: codigosOrgano,
    dir3_organismo: dir3Organismo,
    jerarquia,
    importe_sin_iva: importeSinIva,
    importe_total: importeTotal,
    importe_estimado: importeEstimado,
    importe_adjudicacion: importeAdjudicacion,
    importe_adjudicacion_iva: importeAdjudicacionIva,
    adjudicatario,
    nif_adjudicatario: nifAdjudicatario,
    fecha_adjudicacion: fechaAdjudicacion,
    fecha_formalizacion: fechaFormalizacion,
    num_ofertas: numOfertas,
    adjudicatario_pyme: principal.pyme ?? null,
    resultado_code: codigoResultadoDelContrato(adjudicaciones),
    ...agregados,
    ...leerCampos(tenderingProcess, CAMPOS_TENDERING_PROCESS),
    fecha_publicacion: fechaPublicacion,
    fecha_actualizacion: fechaActualizacion,
    provincia,
    nuts_code: nutsCode,
    url_origen: urlOrigen,
    id_entrada: idEntrada,
    fuente,
    // Campos adicionales (Fase mejora calidad)
    cpv,
    cpv_descripcion: cpvDescripcion,
    ...duracion,
    num_lotes: numLotes,
    adjudicaciones,
  };
}

/**
 * Extrae la jerarquía de organismos padre de un LocatedContractingParty.
 * Devuelve un array con los nombres de la jerarquía de arriba a abajo.
 * @param {object} locatedParty
 * @returns {string[]}
 */
function extraerJerarquia(locatedParty) {
  const jerarquia = [];

  function recorrer(node) {
    if (!node) return;
    const nombre = texto(get(node, 'cac:PartyName', 'cbc:Name'));
    if (nombre) jerarquia.push(nombre);
    recorrer(get(node, 'cac-place-ext:ParentLocatedParty'));
  }

  recorrer(get(locatedParty, 'cac-place-ext:ParentLocatedParty'));
  return jerarquia.reverse(); // De arriba (Estado) a abajo (organismo concreto)
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Ficheros Atom que hay que parsear, con la fuente de cada uno y cómo leerlo:
 * los feeds semanales de data/raw/ y, con --historico, los que hay dentro de los
 * ZIP que guarda download-historico.js en data/raw/historico/<feed>/<periodo>.zip.
 * @param {boolean} conHistorico
 * @returns {{nombre: string, fuente: string, leer: () => string}[]}
 */
function listarFicheros(conHistorico) {
  const ficheros = fs.readdirSync(RAW_DIR)
    .sort()
    .map(f => ({ nombre: f, feed: feedDeFicheroSemanal(f) }))
    .filter(({ feed }) => feed)
    .map(({ nombre, feed }) => ({ nombre, fuente: feed.fuente, leer: () => fs.readFileSync(path.join(RAW_DIR, nombre), 'utf-8') }));

  if (!conHistorico) return ficheros;

  for (const feed of FEEDS_HISTORICO) {
    const dirFeed = path.join(HISTORICO_DIR, feed.clave);
    if (!fs.existsSync(dirFeed)) continue;
    for (const archivoZip of fs.readdirSync(dirFeed).filter(f => f.endsWith(EXTENSION_ZIP)).sort()) {
      const zip = path.join(dirFeed, archivoZip);
      const periodo = path.basename(archivoZip, EXTENSION_ZIP);
      for (const atom of atomsDeZip(zip)) {
        ficheros.push({ nombre: `${feed.clave}/${periodo}/${atom}`, fuente: feed.fuente, leer: () => leerDeZip(zip, atom) });
      }
    }
  }
  return ficheros;
}

async function main() {
  const conHistorico = process.argv.includes(OPCION_HISTORICO);

  console.log('📄 ContratosCAM — Parseo de feeds Atom');
  console.log('═'.repeat(60));

  const archivos = listarFicheros(conHistorico);

  if (archivos.length === 0) {
    console.error('❌ No se encontraron archivos .atom en data/raw/');
    console.error(`   Ejecuta primero: ${conHistorico ? 'node scripts/download-historico.js' : 'npm run download'}`);
    process.exit(1);
  }

  console.log(`📁 Archivos encontrados: ${archivos.length}${conHistorico ? ' (incluido el histórico)' : ''}`);
  console.log('');

  // Solo se guardan los contratos de la Comunidad de Madrid: el histórico
  // contiene los de toda España y no cabría en memoria.
  const todosLosContratos = [];
  const todasLasBajas = [];
  let totalEntradas = 0;
  let entradasParseadas = 0;
  let descartadosOtrasCCAA = 0;
  let descartadasSinObjeto = 0;
  let errores = 0;

  for (const archivo of archivos) {
    const contenido = archivo.leer();

    let parsed;
    try {
      parsed = parser.parse(contenido);
    } catch (err) {
      errores++;
      avisarErrorLectura(errores, archivo.nombre, null, err);
      continue;
    }

    const feed = parsed.feed || parsed;
    let entries = feed.entry || [];
    if (!Array.isArray(entries)) entries = [entries];

    totalEntradas += entries.length;
    let deCAM = 0;

    const bajas = (feed[ELEMENTO_BAJA] || []).map(nodo => extraerBaja(nodo, archivo.fuente)).filter(baja => baja.ref);
    // Copiadas por la misma razón que los contratos: no retener el XML completo
    todasLasBajas.push(...bajas.map(baja => structuredClone(baja)));

    for (const entry of entries) {
      try {
        const contrato = extraerContrato(entry, archivo.fuente);
        if (!contrato?.objeto) {
          descartadasSinObjeto++;
          continue;
        }
        entradasParseadas++;
        if (!esDeCAM(contrato)) {
          descartadosOtrasCCAA++;
          continue;
        }
        // Los textos del contrato son trozos del XML del fichero: copiarlo suelta
        // el XML completo y no se acumula en memoria (con el histórico no cabría)
        todosLosContratos.push(structuredClone(contrato));
        deCAM++;
      } catch (err) {
        errores++;
        avisarErrorLectura(errores, archivo.nombre, texto(get(entry, 'id')), err);
      }
    }
    console.log(`  🔍 ${archivo.nombre}: ${entries.length} entradas, ${deCAM} de la CAM, ${bajas.length} bajas`);
  }

  avisarErroresNoMostrados(errores);

  // Guardar resultado
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE PARSEO');
  console.log('─'.repeat(60));
  console.log(`  📄 Archivos procesados: ${archivos.length}`);
  console.log(`  📝 Total entradas en feeds: ${totalEntradas}`);
  console.log(`  ✅ Contratos parseados: ${entradasParseadas}`);
  console.log(`  🚫 Descartadas (sin objeto): ${descartadasSinObjeto}`);
  console.log(`  🏛️  De la Comunidad de Madrid: ${todosLosContratos.length}`);
  console.log(`  🚫 Descartados (otras administraciones): ${descartadosOtrasCCAA}`);
  console.log(`  🗑️  Bajas del feed (todas las administraciones): ${todasLasBajas.length}`);
  console.log(`  ❌ Errores: ${errores}`);
  console.log('─'.repeat(60));
  avisarUnidadesDesconocidas(todosLosContratos);

  // Guardar JSON intermedio
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(todosLosContratos, null, 2), 'utf-8');
  const tamano = (fs.statSync(OUTPUT_FILE).size / 1024).toFixed(1);
  console.log(`\n💾 Guardado: ${path.basename(OUTPUT_FILE)} (${tamano} KB)`);
  console.log(`   ${todosLosContratos.length} contratos en formato JSON intermedio`);
  // Siempre se escribe, aunque no haya bajas: si no, quedarían las de otra carga
  fs.writeFileSync(OUTPUT_BAJAS_FILE, JSON.stringify(todasLasBajas, null, 2), 'utf-8');
  console.log(`💾 Guardado: ${path.basename(OUTPUT_BAJAS_FILE)} (${todasLasBajas.length} bajas)`);
  if (errores > 0) {
    console.error(`\n❌ Parseo con ${errores} errores de lectura: revisa los avisos antes de seguir.`);
    process.exitCode = 1;
    return;
  }
  console.log('\n✅ Parseo completado.');
  console.log('💡 Siguiente paso: npm run transform');
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
