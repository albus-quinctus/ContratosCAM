/**
 * scripts/parse-ted.js
 *
 * Parsea los archivos XML descargados de TED (Tenders Electronic Daily)
 * y los convierte a un formato JSON intermedio compatible con el pipeline.
 *
 * Entrada: data/raw/ted/ted-*.xml
 * Salida:  data/raw/parsed-ted.json
 *
 * Formato XML de TED: TED_EXPORT (esquemas R2.0.9 y R2.0.8)
 * Contiene: CODED_DATA_SECTION (metadatos) + FORM_SECTION (datos del formulario)
 * - R2.0.9: formularios de 2014 (FORM_SECTION > F03_2014…)
 * - R2.0.8: formularios antiguos (FORM_SECTION > CONTRACT_AWARD > FD_CONTRACT_AWARD…)
 *
 * El adjudicatario, las ofertas, la fecha y el importe de adjudicación solo se
 * leen en los avisos de adjudicación. Los tres primeros son los del primer
 * contrato adjudicado; el importe es el total del anuncio o, si no lo da, la
 * suma de todos los contratos adjudicados.
 *
 * Los anuncios de compradores del Estado (lib/filtro-cam.js) se descartan
 * aunque se ejecuten en Madrid.
 *
 * Los errores de lectura se muestran con su fichero y número de publicación
 * (hasta MAX_ERRORES_MOSTRADOS, en lib/xml.js). Con algún error se guarda lo leído, pero termina con código 1.
 *
 * Uso: node scripts/parse-ted.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { XMLParser } from 'fast-xml-parser';
import { FUENTE } from './lib/fuentes.js';
import { compradorDelEstado } from './lib/filtro-cam.js';
import { avisarErrorLectura, avisarErroresNoMostrados, entero, get, numero, texto } from './lib/xml.js';
import { CODIGO_ESTADO_XML, ESTADOS_TED } from './lib/estados.js';
import { FECHA_SOLO_DIA, esFechaImposible } from './lib/fechas.js';
import { sumarImportes } from './lib/importes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAW_DIR = path.join(__dirname, '../data/raw/ted');
const OUTPUT_FILE = path.join(__dirname, '../data/raw/parsed-ted.json');

// ─────────────────────────────────────────────────────────────────────────────
// Configuración del parser XML
// ─────────────────────────────────────────────────────────────────────────────

/** Elementos que pueden repetirse: se leen siempre como array */
const ELEMENTOS_REPETIBLES = new Set([
  'ORIGINAL_CPV',
  'ORIGINAL_NUTS',
  'CA_CE_NUTS',
  'TENDERER_NUTS',
  'OBJECT_CONTRACT',
  'AWARD_CONTRACT',
  'AWARDED_CONTRACT',
  'CONTRACTOR',
  'ADDRESS_CONTRACTOR',
  'NO_DOC_OJS',
  'VALUES',
  'VALUE',
  'OBJECT_DESCR',
  'SHORT_DESCR',
  'P',
  'AC_QUALITY',
  'AC_COST',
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

// ─────────────────────────────────────────────────────────────────────────────
// Filtros y valores de CODED_DATA_SECTION
// ─────────────────────────────────────────────────────────────────────────────

const PAIS_ESPANA = 'ES';
/** Los códigos NUTS de la Comunidad de Madrid (ES30, ES300) empiezan así */
const PREFIJO_NUTS_MADRID = 'ES30';
const MONEDA_EURO = 'EUR';
/** Tipos de VALUE que dan el importe total del anuncio */
const TIPOS_VALOR_TOTAL = new Set(['PROCUREMENT_TOTAL', 'CONTRACT_TOTAL']);

/**
 * Elementos del formulario con el número de expediente del comprador, en orden
 * de preferencia: el de R2.0.9 y el de R2.0.8.
 */
const ELEMENTOS_EXPEDIENTE = Object.freeze(['REFERENCE_NUMBER', 'FILE_REFERENCE_NUMBER']);

// ─────────────────────────────────────────────────────────────────────────────
// Mapeo de códigos de criterio de adjudicación (AC_AWARD_CRIT en CODIF_DATA)
// ─────────────────────────────────────────────────────────────────────────────

const CRITERIOS_ADJUDICACION_CODES = {
  '1': 'Precio más bajo',
  '2': 'Mejor relación calidad-precio',
  '8': 'No especificado',
};

// ─────────────────────────────────────────────────────────────────────────────
// Formatos de los bloques de adjudicación
// ─────────────────────────────────────────────────────────────────────────────

/** Marca de IVA de un coste de R2.0.8 y el campo en el que se guarda su importe */
const MARCAS_IVA = Object.freeze([
  { marca: 'EXCLUDING_VAT', campo: 'importe_sin_iva' },
  { marca: 'INCLUDING_VAT', campo: 'importe_total' },
]);

/** Partes de una fecha de R2.0.8, en el orden de AAAA-MM-DD */
const PARTES_FECHA = Object.freeze(['YEAR', 'MONTH', 'DAY']);

/** Coste con su marca de IVA en R2.0.8 */
const COSTE_R208 = 'COSTS_RANGE_AND_CURRENCY_WITH_VAT_RATE';

/**
 * Dónde está cada dato de adjudicación en cada formato. `bloques` es la ruta a
 * los contratos adjudicados y `total`, las del valor total final del anuncio,
 * que parten del formulario; las demás parten de cada bloque. Las rutas se
 * prueban en orden.
 */
const FORMATOS_ADJUDICACION = Object.freeze([
  // R2.0.9: un lote sin adjudicar no tiene AWARDED_CONTRACT
  {
    bloques: ['AWARD_CONTRACT', 'AWARDED_CONTRACT'],
    total: [['OBJECT_CONTRACT', 'VAL_TOTAL']],
    adjudicatario: [
      ['CONTRACTOR', 'ADDRESS_CONTRACTOR', 'OFFICIALNAME'],
      ['CONTRACTOR', 'OFFICIALNAME'],
      // F06 (sectores especiales)
      ['CONTRACTORS', 'CONTRACTOR', 'ADDRESS_CONTRACTOR', 'OFFICIALNAME'],
    ],
    ofertas: [['NB_TENDERS_RECEIVED'], ['TENDERS', 'NB_TENDERS_RECEIVED']],
    fecha: { rutas: [['DATE_CONCLUSION_CONTRACT']], leer: fechaValida },
    // En R2.0.9 el importe adjudicado es siempre sin IVA
    importe: {
      rutas: [['VAL_TOTAL'], ['VALUE', 'VAL_TOTAL'], ['VALUES', 'VALUE']],
      leer: importeSinIva,
    },
  },
  // R2.0.8: FD_CONTRACT_AWARD
  {
    bloques: ['AWARD_OF_CONTRACT'],
    total: [['OBJECT_CONTRACT_INFORMATION_CONTRACT_AWARD_NOTICE', 'TOTAL_FINAL_VALUE', COSTE_R208]],
    adjudicatario: [
      ['ECONOMIC_OPERATOR_NAME_ADDRESS', 'CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME', 'ORGANISATION', 'OFFICIALNAME'],
    ],
    ofertas: [['OFFERS_RECEIVED_NUMBER']],
    fecha: { rutas: [['CONTRACT_AWARD_DATE']], leer: fechaPorPartes },
    importe: { rutas: [['CONTRACT_VALUE_INFORMATION', COSTE_R208]], leer: importeConMarcaIva },
  },
  // R2.0.8: FD_CONTRACT_AWARD_UTILITIES (sectores especiales)
  {
    bloques: ['AWARD_CONTRACT_CONTRACT_AWARD_UTILITIES', 'AWARD_AND_CONTRACT_VALUE'],
    total: [['OBJECT_CONTRACT_AWARD_UTILITIES', COSTE_R208]],
    adjudicatario: [['CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME_CHP', 'ORGANISATION', 'OFFICIALNAME']],
    ofertas: [['OFFERS_RECEIVED_NUMBER']],
    fecha: { rutas: [['DATE_OF_CONTRACT_AWARD']], leer: fechaPorPartes },
    importe: { rutas: [['INFORMATION_VALUE_CONTRACT', COSTE_R208]], leer: importeConMarcaIva },
  },
]);

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de extracción
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Nodos que hay al final de una ruta, recorriendo todos los repetidos.
 */
function nodos(obj, ruta) {
  return ruta.reduce((actuales, clave) => actuales.flatMap(nodo => get(nodo, clave) ?? []), [obj]);
}

/**
 * Primer valor legible que hay en alguna de las rutas, probadas en orden.
 * @param {object} obj
 * @param {string[][]} rutas
 * @param {(nodo: *) => *} leer - Devuelve null si el nodo no tiene el dato
 */
function primerValor(obj, rutas, leer) {
  return rutas.flatMap(ruta => nodos(obj, ruta)).map(leer).find(valor => valor != null) ?? null;
}

/**
 * @returns {string|null} La fecha (AAAA-MM-DD) del nodo, o null si no es válida
 */
function fechaValida(nodo) {
  const fecha = texto(nodo);
  return fecha && FECHA_SOLO_DIA.test(fecha) && !esFechaImposible(fecha) ? fecha : null;
}

/**
 * Fecha de R2.0.8, con el día, el mes y el año en elementos separados.
 * @returns {string|null}
 */
function fechaPorPartes(nodo) {
  const partes = PARTES_FECHA.map(parte => texto(get(nodo, parte))?.padStart(2, '0'));
  return fechaValida(partes.join('-'));
}

/**
 * Importe en los campos del contrato. El que no se conoce queda a null.
 * @param {string} campo - importe_sin_iva o importe_total
 * @param {string|number|null|undefined} valor
 * @returns {{ importe_sin_iva: number|null, importe_total: number|null }|null}
 */
function importeEn(campo, valor) {
  const importe = parseFloat(valor);
  return Number.isNaN(importe) ? null : { importe_sin_iva: null, importe_total: null, [campo]: importe };
}

/** Importe de R2.0.9 */
function importeSinIva(nodo) {
  return importeEn('importe_sin_iva', texto(nodo));
}

/**
 * Importe de R2.0.8: el texto lleva espacios y coma decimal, así que se lee de
 * FMTVAL. Sin marca de IVA no se sabe qué es y no se guarda.
 */
function importeConMarcaIva(coste) {
  const iva = MARCAS_IVA.find(({ marca }) => Object.hasOwn(coste, marca));
  return iva ? importeEn(iva.campo, get(coste, 'VALUE_COST', '@_FMTVAL')) : null;
}

/**
 * Suma de los importes de todos los contratos adjudicados. Solo se conoce si
 * todos lo traen y con la misma marca de IVA.
 * @param {object[]} bloques - Contratos adjudicados
 * @param {object} formato - Elemento de FORMATOS_ADJUDICACION
 * @returns {{ importe_sin_iva: number|null, importe_total: number|null }|null}
 */
function sumaDeAdjudicados(bloques, { importe }) {
  const importes = bloques.map(bloque => primerValor(bloque, importe.rutas, importe.leer));
  const iva = MARCAS_IVA.find(({ campo }) => importes.every(i => i?.[campo] != null));
  return iva ? importeEn(iva.campo, sumarImportes(importes.map(i => i[iva.campo]))) : null;
}

/**
 * Datos de un aviso de adjudicación: los del primer contrato adjudicado y el
 * importe de todo el anuncio.
 * @param {object} form - Formulario parseado
 * @returns {{ adjudicatario: string|null, numOfertas: number|null, fechaAdjudicacion: string|null, importe: object|null }|null}
 */
function extraerAdjudicacion(form) {
  for (const formato of FORMATOS_ADJUDICACION) {
    const bloques = nodos(form, formato.bloques);
    const total = primerValor(form, formato.total, formato.importe.leer);
    // Un anuncio puede dar el total sin detallar ningún contrato
    if (bloques.length === 0 && !total) continue;
    const [bloque] = bloques;
    return {
      adjudicatario: primerValor(bloque, formato.adjudicatario, texto),
      numOfertas: primerValor(bloque, formato.ofertas, entero),
      fechaAdjudicacion: primerValor(bloque, formato.fecha.rutas, formato.fecha.leer),
      importe: total ?? sumaDeAdjudicados(bloques, formato),
    };
  }
  return null;
}

/**
 * Texto de un título, con o sin párrafos.
 */
function textoTitulo(title) {
  return textoParrafos(get(title, 'P')) || textoParrafos(title);
}

/**
 * Extrae un array de textos de nodos <P> (párrafos en TED).
 */
function textoParrafos(node) {
  if (node == null) return null;
  if (typeof node === 'string') return node.trim() || null;
  if (Array.isArray(node)) {
    return node.map(p => texto(p)).filter(Boolean).join(' ');
  }
  return texto(node);
}

/**
 * Ponderación de un criterio. Si es un número, sin los ceros decimales que
 * trae el anuncio («40.00» → «40»).
 * @returns {string|number|null}
 */
function ponderacion(nodo) {
  return numero(nodo) ?? texto(nodo);
}

/**
 * Extrae los criterios de adjudicación del formulario TED.
 *
 * Los criterios pueden estar en:
 * - OBJECT_DESCR > DIRECTIVE_2014_24_EU > AC_QUALITY / AC_COST / AC_PRICE
 * - CODIF_DATA > AC_AWARD_CRIT (código resumen: 1=precio, 2=calidad-precio)
 *
 * Devuelve un string legible con los criterios y ponderaciones.
 * Ejemplo: "Calidad técnica (25%), Precio (43%), Mejoras (12%)"
 *
 * @param {object} form - Formulario parseado (F02, F03, etc.)
 * @param {object} codifData - Sección CODIF_DATA del XML
 * @returns {string|null} Criterios formateados o null
 */
function extraerCriteriosAdjudicacion(form, codifData) {
  const criterios = [];

  // Intentar extraer criterios detallados del formulario
  if (form) {
    const objectContract = get(form, 'OBJECT_CONTRACT');
    const oc = objectContract
      ? (Array.isArray(objectContract) ? objectContract[0] : objectContract)
      : null;

    // Buscar en OBJECT_DESCR (puede haber varios lotes)
    const objectDescrs = get(oc, 'OBJECT_DESCR') || [];
    const descrs = Array.isArray(objectDescrs) ? objectDescrs : [objectDescrs];

    for (const descr of descrs) {
      if (!descr || typeof descr !== 'object') continue;

      // Buscar dentro de DIRECTIVE_2014_24_EU o directamente en OBJECT_DESCR
      const directive = get(descr, 'DIRECTIVE_2014_24_EU') || descr;

      // Criterios de calidad (AC_QUALITY)
      const acQuality = get(directive, 'AC_QUALITY');
      if (acQuality) {
        const qualityArr = Array.isArray(acQuality) ? acQuality : [acQuality];
        for (const q of qualityArr) {
          const criterio = texto(get(q, 'AC_CRITERION'));
          const peso = ponderacion(get(q, 'AC_WEIGHTING'));
          if (criterio) {
            criterios.push(peso != null ? `${criterio} (${peso}%)` : criterio);
          }
        }
      }

      // Criterios de coste (AC_COST)
      const acCost = get(directive, 'AC_COST');
      if (acCost) {
        const costArr = Array.isArray(acCost) ? acCost : [acCost];
        for (const c of costArr) {
          const criterio = texto(get(c, 'AC_CRITERION'));
          const peso = ponderacion(get(c, 'AC_WEIGHTING'));
          if (criterio) {
            criterios.push(peso != null ? `${criterio} (${peso}%)` : criterio);
          }
        }
      }

      // Solo precio (AC_PRICE) — indica que el único criterio es el precio
      if (get(directive, 'AC_PRICE') != null && criterios.length === 0) {
        criterios.push('Precio (100%)');
      }

      // Si encontramos criterios en el primer OBJECT_DESCR, no seguir buscando
      if (criterios.length > 0) break;
    }
  }

  // Si no se encontraron criterios detallados, usar el código resumen de CODIF_DATA
  if (criterios.length === 0 && codifData) {
    const acCode = get(codifData, 'AC_AWARD_CRIT', '@_CODE');
    if (acCode && CRITERIOS_ADJUDICACION_CODES[acCode]) {
      return CRITERIOS_ADJUDICACION_CODES[acCode];
    }
  }

  return criterios.length > 0 ? criterios.join('; ') : null;
}

/**
 * Extrae los datos relevantes de un XML de TED.
 * @param {object} parsed - Objeto parseado del XML
 * @param {string} publicationNumber - Número de publicación TED
 * @returns {object|null} Datos extraídos o null si no es relevante
 */
function extraerContratoTED(parsed, publicationNumber) {
  const tedExport = parsed.TED_EXPORT || parsed['TED_EXPORT'];
  if (!tedExport) return null;

  const codedData = get(tedExport, 'CODED_DATA_SECTION');
  const noticeData = get(codedData, 'NOTICE_DATA');
  const codifData = get(codedData, 'CODIF_DATA');

  // Verificar que es de España
  const country = get(noticeData, 'ISO_COUNTRY', '@_VALUE');
  if (country !== PAIS_ESPANA) return null;

  // Verificar NUTS: solo la Comunidad de Madrid
  const nutsNodes = get(noticeData, 'ORIGINAL_NUTS') || [];
  const caNuts = get(noticeData, 'CA_CE_NUTS') || [];
  const allNuts = [...(Array.isArray(nutsNodes) ? nutsNodes : [nutsNodes]),
                   ...(Array.isArray(caNuts) ? caNuts : [caNuts])];

  const nutsCodes = allNuts
    .map(n => n?.['@_CODE'] || texto(n))
    .filter(Boolean);

  const esMadrid = nutsCodes.some(code => code.startsWith(PREFIJO_NUTS_MADRID));

  if (!esMadrid) return null;

  // Tipo de documento del anuncio (transform.js lo traduce al estado)
  const tdCode = get(codifData, 'TD_DOCUMENT_TYPE', '@_CODE');

  // Tipo de contrato y procedimiento (transform.js los traduce al esquema normalizado)
  const ncCode = get(codifData, 'NC_CONTRACT_NATURE', '@_CODE');
  const prCode = get(codifData, 'PR_PROC', '@_CODE');

  // Valores
  const valuesNode = get(noticeData, 'VALUES');
  let importeTotal = null;
  if (valuesNode) {
    const values = Array.isArray(valuesNode) ? valuesNode : [valuesNode];
    for (const v of values) {
      const valueNodes = get(v, 'VALUE') || [];
      const vals = Array.isArray(valueNodes) ? valueNodes : [valueNodes];
      for (const val of vals) {
        const type = val?.['@_TYPE'];
        const currency = val?.['@_CURRENCY'];
        const amount = parseFloat(texto(val));
        if (!isNaN(amount) && currency === MONEDA_EURO) {
          if (TIPOS_VALOR_TOTAL.has(type)) {
            importeTotal = amount;
          }
        }
      }
    }
  }

  // Fecha de publicación
  const fechaPub = texto(get(get(codedData, 'REF_OJS'), 'DATE_PUB'));
  let fechaPublicacion = null;
  if (fechaPub && fechaPub.length === 8) {
    fechaPublicacion = `${fechaPub.substring(0, 4)}-${fechaPub.substring(4, 6)}-${fechaPub.substring(6, 8)}`;
  }

  // Extraer datos del formulario (FORM_SECTION)
  const formSection = get(tedExport, 'FORM_SECTION');
  let organismo = null;
  let objeto = null;
  let adjudicacion = null;
  let criteriosAdjudicacion = null;
  let expediente = null;

  if (formSection) {
    // Buscar el formulario principal (puede ser F02, F03, F06, CONTRACT_AWARD, etc.)
    const form = findForm(formSection);

    if (form) {
      // Organismo contratante — buscar en múltiples rutas posibles
      const ca = get(form, 'CONTRACTING_BODY')
        || get(form, 'CONTRACTING_AUTHORITY')
        || get(form, 'AUTHORITY_PRIOR_INFORMATION')
        || get(form, 'AUTHORITY_CONTRACT_UTILITIES')
        || get(form, 'AUTHORITY_CONTRACT');
      organismo = extraerNombreOrganismo(ca);

      // Fallback: buscar OFFICIALNAME recursivamente en el formulario
      if (!organismo) {
        organismo = buscarPrimero(form, 'OFFICIALNAME');
      }

      // Objeto del contrato
      const objectContract = get(form, 'OBJECT_CONTRACT');
      if (objectContract) {
        const oc = Array.isArray(objectContract) ? objectContract[0] : objectContract;
        objeto = textoTitulo(get(oc, 'TITLE'));

        // Short description como fallback
        if (!objeto) {
          const shortDescr = get(oc, 'SHORT_DESCR');
          if (shortDescr) {
            const sd = Array.isArray(shortDescr) ? shortDescr[0] : shortDescr;
            objeto = textoParrafos(get(sd, 'P')) || textoParrafos(sd);
          }
        }
      }

      expediente = ELEMENTOS_EXPEDIENTE
        .map(elemento => buscarPrimero(form, elemento, textoTitulo))
        .find(Boolean) ?? null;

      // En R2.0.8 el objeto va en TITLE_CONTRACT, en una ruta distinta en cada formulario
      objeto ??= buscarPrimero(form, 'TITLE_CONTRACT', textoTitulo);

      // Criterios de adjudicación (nuevo — Fase 5c)
      criteriosAdjudicacion = extraerCriteriosAdjudicacion(form, codifData);

      if (ESTADOS_TED[tdCode] === CODIGO_ESTADO_XML.ADJ) {
        adjudicacion = extraerAdjudicacion(form);
      }
    }
  }

  // URL del notice en TED
  const urlOrigen = `https://ted.europa.eu/es/notice/${publicationNumber}/html`;

  return {
    expediente: expediente ?? publicationNumber,
    objeto: objeto || `Contrato TED ${publicationNumber}`,
    tipo_code: ncCode,
    procedimiento_code: prCode,
    organismo,
    // El importe adjudicado va sin o con IVA según lo que marque el anuncio. El
    // de CODED_DATA es el de reserva: no dice si lleva IVA y no se repite como
    // importe con IVA
    ...(adjudicacion?.importe ?? { importe_sin_iva: importeTotal, importe_total: null }),
    adjudicatario: adjudicacion?.adjudicatario ?? null,
    fecha_publicacion: fechaPublicacion,
    fecha_adjudicacion: adjudicacion?.fechaAdjudicacion ?? null,
    nuts_code: nutsCodes[0],
    url_origen: urlOrigen,
    fuente: FUENTE.TED,
    // Campos enriquecidos exclusivos de TED
    ted_publication_number: publicationNumber,
    // Referencia en el DOUE de un anuncio anterior: no es el expediente
    ted_referencia_anuncio_anterior: texto(get(noticeData, 'REF_NOTICE', 'NO_DOC_OJS')?.[0]),
    num_ofertas: adjudicacion?.numOfertas ?? null,
    criterios_adjudicacion: criteriosAdjudicacion,
    tipo_documento_ted: tdCode,
  };
}

/**
 * Busca el formulario principal dentro de FORM_SECTION.
 * TED usa diferentes formularios: F02 (contract notice), F03 (contract award),
 * F06 (corrigendum), etc.
 */
function findForm(formSection) {
  // Prioridad: F03 (award) > F06 > F02 (notice) > formularios legacy > cualquier otro
  const formNames = ['F03_2014', 'CONTRACT_AWARD_NOTICE', 'F03',
                     'F06_2014', 'F06',
                     'F02_2014', 'CONTRACT_NOTICE', 'F02',
                     'F01_2014', 'F01',
                     'F05_2014', 'F05',
                     'F21_2014', 'F21',
                     'F25_2014', 'F25',
                     // Formularios legacy (pre-2014) — nivel directo
                     'FD_CONTRACT_AWARD', 'FD_OTH_NOT',
                     'FD_PRIOR_INFORMATION', 'FD_CONTRACT',
                     'FD_UTILITIES_CONTRACT', 'FD_UTILITIES_CONTRACT_AWARD',
                     'FD_CONTRACT_UTILITIES', 'FD_CONTRACT_AWARD_UTILITIES',
                     'FD_VOLUNTARY_EX_ANTE_TRANSPARENCY_NOTICE'];

  // Buscar directamente en FORM_SECTION
  for (const name of formNames) {
    if (formSection[name]) return formSection[name];
  }

  // Buscar dentro de wrappers (PRIOR_INFORMATION, CONTRACT_AWARD, etc.)
  // TED legacy usa: FORM_SECTION > PRIOR_INFORMATION > FD_PRIOR_INFORMATION
  const wrapperNames = ['PRIOR_INFORMATION', 'CONTRACT_AWARD', 'CONTRACT',
                        'UTILITIES_CONTRACT', 'UTILITIES_CONTRACT_AWARD',
                        'CONTRACT_UTILITIES', 'CONTRACT_AWARD_UTILITIES',
                        'VOLUNTARY_EX_ANTE_TRANSPARENCY_NOTICE',
                        'OTH_NOT', 'DESIGN_CONTEST'];
  for (const wrapper of wrapperNames) {
    if (formSection[wrapper] && typeof formSection[wrapper] === 'object') {
      // Buscar formularios dentro del wrapper
      for (const name of formNames) {
        if (formSection[wrapper][name]) return formSection[wrapper][name];
      }
      // Si el wrapper mismo tiene datos útiles, devolverlo
      if (formSection[wrapper].CONTRACTING_BODY || formSection[wrapper].OBJECT_CONTRACT
          || formSection[wrapper].AUTHORITY_PRIOR_INFORMATION) {
        return formSection[wrapper];
      }
    }
  }

  // Fallback: buscar cualquier clave que empiece con F
  for (const key of Object.keys(formSection)) {
    if (key.startsWith('F') && typeof formSection[key] === 'object') {
      return formSection[key];
    }
  }

  return null;
}

/**
 * Extrae el nombre del organismo contratante.
 * Busca en múltiples rutas posibles según el tipo de formulario TED.
 */
function extraerNombreOrganismo(ca) {
  if (!ca) return null;

  // Intentar varias rutas posibles (formularios 2014 y legacy)
  const nombre = texto(get(ca, 'ADDRESS_CONTRACTING_BODY', 'OFFICIALNAME'))
    || texto(get(ca, 'ADDRESS_CONTRACTING_BODY_ADDITIONAL', 'OFFICIALNAME'))
    || texto(get(ca, 'OFFICIALNAME'))
    || texto(get(ca, 'CA_ACTIVITY', 'OFFICIALNAME'))
    // Formularios legacy (prior information, etc.)
    || texto(get(ca, 'NAME_ADDRESSES_CONTACT_PRIOR_INFORMATION', 'CA_CE_CONCESSIONAIRE_PROFILE', 'ORGANISATION', 'OFFICIALNAME'))
    || texto(get(ca, 'NAME_ADDRESSES_CONTACT_CONTRACT', 'CA_CE_CONCESSIONAIRE_PROFILE', 'ORGANISATION', 'OFFICIALNAME'))
    || texto(get(ca, 'NAME_ADDRESSES_CONTACT_CONTRACT_AWARD', 'CA_CE_CONCESSIONAIRE_PROFILE', 'ORGANISATION', 'OFFICIALNAME'))
    // Rutas genéricas
    || texto(get(ca, 'CA_CE_CONCESSIONAIRE_PROFILE', 'ORGANISATION', 'OFFICIALNAME'))
    || texto(get(ca, 'ORGANISATION', 'OFFICIALNAME'));

  return nombre;
}

/**
 * Busca recursivamente el primer elemento con un nombre que tenga valor.
 * Fallback cuando las rutas cambian según el formulario.
 * @param {object} obj - Objeto a buscar
 * @param {string} nombre - Elemento buscado
 * @param {(nodo: *) => string|null} [leer] - Cómo se lee su valor
 * @param {number} [depth] - Profundidad máxima de búsqueda
 * @returns {string|null}
 */
function buscarPrimero(obj, nombre, leer = texto, depth = 6) {
  if (!obj || typeof obj !== 'object' || depth <= 0) return null;

  // Buscar directamente
  if (obj[nombre]) {
    const result = leer(obj[nombre]);
    if (result) return result;
  }

  // Buscar en hijos
  for (const key of Object.keys(obj)) {
    if (key.startsWith('@_')) continue; // Saltar atributos XML
    const child = obj[key];
    if (child && typeof child === 'object') {
      const result = buscarPrimero(child, nombre, leer, depth - 1);
      if (result) return result;
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🇪🇺 ContratosCAM — Parseo de XMLs de TED');
  console.log('═'.repeat(60));

  // Verificar que existe el directorio
  if (!fs.existsSync(RAW_DIR)) {
    console.error('❌ No se encontró el directorio data/raw/ted/');
    console.error('   Ejecuta primero: node scripts/download-ted.js');
    process.exit(1);
  }

  // Buscar archivos XML de TED
  const archivos = fs.readdirSync(RAW_DIR)
    .filter(f => f.startsWith('ted-') && f.endsWith('.xml'))
    .sort();

  if (archivos.length === 0) {
    console.error('❌ No se encontraron archivos ted-*.xml en data/raw/ted/');
    console.error('   Ejecuta primero: node scripts/download-ted.js');
    process.exit(1);
  }

  console.log(`📁 Archivos XML encontrados: ${archivos.length}`);
  console.log('');

  const contratos = [];
  let parseados = 0;
  let filtrados = 0; // No son de Madrid
  const delEstado = {}; // Descartados por comprador del Estado
  let errores = 0;

  for (const archivo of archivos) {
    const pubNumber = archivo.replace('ted-', '').replace('.xml', '');
    const ruta = path.join(RAW_DIR, archivo);

    try {
      const contenido = fs.readFileSync(ruta, 'utf-8');
      const parsed = parser.parse(contenido);
      const contrato = extraerContratoTED(parsed, pubNumber);

      const comprador = compradorDelEstado(contrato?.organismo);
      if (!contrato) {
        filtrados++;
      } else if (comprador) {
        delEstado[comprador] = (delEstado[comprador] ?? 0) + 1;
      } else {
        contratos.push(contrato);
        parseados++;
      }
    } catch (err) {
      errores++;
      avisarErrorLectura(errores, archivo, pubNumber, err);
    }
  }

  avisarErroresNoMostrados(errores);

  // Resumen
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN DE PARSEO TED');
  console.log('─'.repeat(60));
  console.log(`  📄 Archivos procesados: ${archivos.length}`);
  console.log(`  ✅ Contratos de Madrid parseados: ${parseados}`);
  console.log(`  🚫 Filtrados (no Madrid): ${filtrados}`);
  console.log(`  🏛️  Filtrados (comprador del Estado): ${Object.values(delEstado).reduce((a, b) => a + b, 0)}`);
  Object.entries(delEstado).sort(([, a], [, b]) => b - a)
    .forEach(([comprador, total]) => console.log(`     • ${comprador}: ${total}`));
  console.log(`  ❌ Errores: ${errores}`);
  console.log('─'.repeat(60));

  // Guardar JSON intermedio
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(contratos, null, 2), 'utf-8');
  const tamano = (fs.statSync(OUTPUT_FILE).size / 1024).toFixed(1);
  console.log(`\n💾 Guardado: parsed-ted.json (${tamano} KB)`);
  console.log(`   ${contratos.length} contratos TED de la Comunidad de Madrid`);

  // Estadísticas
  if (contratos.length > 0) {
    const conAdjudicatario = contratos.filter(c => c.adjudicatario).length;
    const conOfertas = contratos.filter(c => c.num_ofertas != null).length;
    const conImporte = contratos.filter(c => c.importe_sin_iva || c.importe_total).length;
    const conCriterios = contratos.filter(c => c.criterios_adjudicacion).length;
    console.log(`\n📈 Estadísticas:`);
    console.log(`   Con adjudicatario: ${conAdjudicatario} (${(conAdjudicatario / contratos.length * 100).toFixed(0)}%)`);
    console.log(`   Con num_ofertas: ${conOfertas} (${(conOfertas / contratos.length * 100).toFixed(0)}%)`);
    console.log(`   Con importe: ${conImporte} (${(conImporte / contratos.length * 100).toFixed(0)}%)`);
    console.log(`   Con criterios_adjudicacion: ${conCriterios} (${(conCriterios / contratos.length * 100).toFixed(0)}%)`);
  }

  if (errores > 0) {
    console.error(`\n❌ Parseo TED con ${errores} errores de lectura: revisa los avisos antes de seguir.`);
    process.exitCode = 1;
    return;
  }
  console.log('\n✅ Parseo TED completado.');
  console.log('💡 Siguiente paso: npm run transform');
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
