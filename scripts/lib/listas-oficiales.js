/**
 * scripts/lib/listas-oficiales.js
 *
 * Registro de las listas oficiales de códigos (CODICE de PLACSP y tablas de
 * TED) de las que hay copia en tests/fixtures/, con lo necesario para leerlas
 * y compararlas. Lo usan las suites de tests, que comprueban las tablas de
 * mapeo contra la copia, y scripts/comprobar-listas.js, que comprueba la copia
 * contra la lista publicada.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { XMLParser } from 'fast-xml-parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, '../../tests/fixtures');

/** Formato del fichero de una lista */
export const FORMATO = Object.freeze({
  GENERICODE: 'genericode', // CODICE
  TED: 'ted',               // Tablas de codificación de TED
});

/** Identificadores de las listas */
export const LISTA = Object.freeze({
  PROCEDIMIENTOS_PLACSP: 'procedimientos-placsp',
  ESTADOS_PLACSP: 'estados-placsp',
  TIPOS_PLACSP: 'tipos-placsp',
  UNIDADES_DURACION: 'unidades-duracion',
  TRAMITACION_PLACSP: 'tramitacion-placsp',
  RESULTADOS_PLACSP: 'resultados-placsp',
  PROCEDIMIENTOS_TED: 'procedimientos-ted',
  TIPOS_TED: 'tipos-ted',
  ESTADOS_TED: 'estados-ted',
});

/** ZIP de TED con las tablas de codificación del esquema R2.0.9 */
const URL_CODIF_TED = 'https://docs.ted.europa.eu/ODS/latest/reuse/_attachments/XML_schema_2.0.9/Codif_Data_R209.zip';

/**
 * Entrada de LISTAS_OFICIALES.
 * @typedef {object} ListaOficial
 * @property {(typeof LISTA)[keyof typeof LISTA]} id
 * @property {string} nombre
 * @property {string} version
 * @property {(typeof FORMATO)[keyof typeof FORMATO]} formato
 * @property {string} url
 * @property {string} fichero
 * @property {string} [entradaZip]
 * @property {string[]} [filas]
 */

/**
 * Listas oficiales. `nombre` y `version` son los de la publicación, `fichero`
 * es la copia (relativa a tests/fixtures/) y, en las de TED, `entradaZip` es el
 * fichero dentro del ZIP y `filas` los elementos que llevan a cada código.
 * @type {ReadonlyArray<Readonly<ListaOficial>>}
 */
export const LISTAS_OFICIALES = Object.freeze([
  {
    id: LISTA.PROCEDIMIENTOS_PLACSP,
    nombre: 'SyndicationTenderingProcessCode',
    version: '2.13',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/2.13/SyndicationTenderingProcessCode-2.13.gc',
    fichero: 'codice/SyndicationTenderingProcessCode-2.13.gc',
  },
  {
    id: LISTA.ESTADOS_PLACSP,
    nombre: 'SyndicationContractFolderStatusCode',
    version: '2.04',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/2.04/SyndicationContractFolderStatusCode-2.04.gc',
    fichero: 'codice/SyndicationContractFolderStatusCode-2.04.gc',
  },
  {
    id: LISTA.TIPOS_PLACSP,
    nombre: 'SyndicationContractCode',
    version: '2.07',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/2.07/SyndicationContractCode-2.07.gc',
    fichero: 'codice/SyndicationContractCode-2.07.gc',
  },
  {
    id: LISTA.UNIDADES_DURACION,
    nombre: 'PeriodUnitCode',
    version: '1.04',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/1.04/PeriodUnitCode-1.04.gc',
    fichero: 'codice/PeriodUnitCode-1.04.gc',
  },
  {
    id: LISTA.TRAMITACION_PLACSP,
    nombre: 'DiligenceTypeCode',
    version: '1.04',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/1.04/DiligenceTypeCode-1.04.gc',
    fichero: 'codice/DiligenceTypeCode-1.04.gc',
  },
  {
    id: LISTA.RESULTADOS_PLACSP,
    nombre: 'TenderResultCode',
    version: '2.09',
    formato: FORMATO.GENERICODE,
    url: 'https://contrataciondelestado.es/codice/cl/2.09/TenderResultCode-2.09.gc',
    fichero: 'codice/TenderResultCode-2.09.gc',
  },
  {
    id: LISTA.PROCEDIMIENTOS_TED,
    nombre: 'PR_PROC',
    version: 'R2.0.9',
    formato: FORMATO.TED,
    url: URL_CODIF_TED,
    fichero: 'ted/code_proc-R2.0.9.xml',
    entradaZip: 'code_proc.xml',
    filas: ['PROCEDURE', 'PR'],
  },
  {
    id: LISTA.TIPOS_TED,
    nombre: 'NC_CONTRACT_NATURE',
    version: 'R2.0.9',
    formato: FORMATO.TED,
    url: URL_CODIF_TED,
    fichero: 'ted/code_market-R2.0.9.xml',
    entradaZip: 'code_market.xml',
    filas: ['MARKET', 'NC'],
  },
  {
    id: LISTA.ESTADOS_TED,
    nombre: 'TD_DOCUMENT_TYPE',
    version: 'R2.0.9',
    formato: FORMATO.TED,
    url: URL_CODIF_TED,
    fichero: 'ted/code_natnotice-R2.0.9.xml',
    entradaZip: 'code_natnotice.xml',
    filas: ['NAT_NOTICE', 'TD'],
  },
].map(lista => Object.freeze(lista)));

/** Página con la versión vigente de cada lista de CODICE */
const INDICE_CODICE = 'https://contrataciondelestado.es/codice/cl/latest/';

/** Índice donde se publica la versión vigente de las listas de cada formato (null: no hay) */
export const INDICE_POR_FORMATO = Object.freeze({
  [FORMATO.GENERICODE]: INDICE_CODICE,
  [FORMATO.TED]: null,
});

/** Codificaciones que puede declarar un XML, con su nombre en Node */
const CODIFICACIONES = Object.freeze({
  'UTF-8': 'utf-8',
  'ISO-8859-1': 'latin1',
});

/** Codificación de un XML que no declara ninguna */
const CODIFICACION_POR_DEFECTO = 'UTF-8';

const DECLARACION_CODIFICACION = /<\?xml[^>]*\sencoding\s*=\s*["']([^"']+)["']/;

/** Bytes del principio del fichero en los que se busca la declaración */
const BYTES_DECLARACION = 200;

/** Idioma de los nombres que se leen de las listas de TED */
const IDIOMA_TED = 'ES';

/** Elementos que se leen como array aunque solo haya uno */
const ELEMENTOS_REPETIBLES = Object.freeze(['Row', 'Value', 'elem', 'PR', 'NC', 'TD']);

const parser = new XMLParser({
  ignoreAttributes: false,
  parseTagValue: false,
  htmlEntities: true,
  isArray: nombre => ELEMENTOS_REPETIBLES.includes(nombre),
});

/** Cómo se sacan los pares código-nombre del XML de cada formato */
const LECTORES = Object.freeze({
  [FORMATO.GENERICODE]: (xml) => {
    const valor = (fila, columna) => fila.Value.find(v => v['@_ColumnRef'] === columna).SimpleValue;
    return Object.fromEntries(xml['gc:CodeList'].SimpleCodeList.Row.map(fila => [valor(fila, 'code'), valor(fila, 'nombre')]));
  },
  [FORMATO.TED]: (xml, /** @type {Readonly<ListaOficial>} */ { filas: [raiz, elemento] }) => Object.fromEntries(xml[raiz][elemento].map(fila => {
    const codigo = fila['@_code'];
    const nombre = fila.elem.find(e => e['@_lg'] === IDIOMA_TED)['#text'];
    // Cada nombre empieza por «código: »
    return [codigo, nombre.substring(`${codigo}: `.length)];
  })),
});

/**
 * Texto de un XML, leído con la codificación que declara.
 * @param {Buffer} buffer
 * @returns {string}
 * @throws {Error} Si declara una codificación que no se sabe leer
 */
export function decodificarXml(buffer) {
  const declarada = buffer.subarray(0, BYTES_DECLARACION).toString('latin1').match(DECLARACION_CODIFICACION)?.[1];
  const codificacion = (declarada ?? CODIFICACION_POR_DEFECTO).toUpperCase();
  if (!Object.hasOwn(CODIFICACIONES, codificacion)) throw new Error(`Codificación de XML no admitida: ${declarada}`);
  return buffer.toString(CODIFICACIONES[codificacion]);
}

/**
 * Códigos de una lista con su nombre en español.
 * @param {Buffer} buffer - Contenido del fichero de la lista
 * @param {Readonly<ListaOficial>} lista - Entrada de LISTAS_OFICIALES
 * @returns {Record<string, string>}
 */
export function leerLista(buffer, lista) {
  return LECTORES[lista.formato](parser.parse(decodificarXml(buffer)), lista);
}

/**
 * Ruta de la copia de una lista.
 * @param {Readonly<ListaOficial>} lista - Entrada de LISTAS_OFICIALES
 * @returns {string}
 */
export function rutaCopia(lista) {
  return path.join(FIXTURES_DIR, lista.fichero);
}

/**
 * Códigos y nombres de la copia de una lista.
 * @param {string} id - Un valor de LISTA
 * @returns {Record<string, string>}
 */
export function leerCopia(id) {
  const lista = LISTAS_OFICIALES.find(l => l.id === id);
  return leerLista(fs.readFileSync(rutaCopia(lista)), lista);
}

/**
 * Diferencias de la lista publicada respecto a la copia, ordenadas por código.
 * @param {Record<string, string>} copia
 * @param {Record<string, string>} enLinea
 * @returns {{nuevos: {codigo: string, nombre: string}[], retirados: {codigo: string, nombre: string}[],
 *   renombrados: {codigo: string, antes: string, despues: string}[]}}
 */
export function compararListas(copia, enLinea) {
  const codigos = lista => Object.keys(lista).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const soloEn = (lista, otra) => codigos(lista)
    .filter(codigo => !Object.hasOwn(otra, codigo))
    .map(codigo => ({ codigo, nombre: lista[codigo] }));
  return {
    nuevos: soloEn(enLinea, copia),
    retirados: soloEn(copia, enLinea),
    renombrados: codigos(copia)
      .filter(codigo => Object.hasOwn(enLinea, codigo) && enLinea[codigo] !== copia[codigo])
      .map(codigo => ({ codigo, antes: copia[codigo], despues: enLinea[codigo] })),
  };
}

/**
 * @param {ReturnType<typeof compararListas>} diferencias
 * @returns {boolean}
 */
export function hayDiferencias(diferencias) {
  return Object.values(diferencias).some(cambios => cambios.length > 0);
}

/**
 * Versiones de una lista de CODICE que enlaza el índice.
 * @param {string} html - Página de INDICE_POR_FORMATO
 * @param {string} nombre - Nombre de la lista
 * @returns {string[]}
 */
export function versionesEnIndice(html, nombre) {
  // Anclado al inicio del enlace: unos nombres terminan como otros (SyndicationTenderingProcessCode)
  const enlace = new RegExp(`href="${nombre}-(\\d+(?:\\.\\d+)*)\\.gc"`, 'g');
  return [...new Set([...html.matchAll(enlace)].map(coincidencia => coincidencia[1]))].sort();
}
