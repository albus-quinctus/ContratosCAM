/**
 * scripts/recortar-fixtures.js
 *
 * Recorta de páginas reales de los feeds de PLACSP las entradas elegidas en
 * tests/fixtures/placsp/seleccion.json y las guarda como fixtures del test
 * dorado (scripts/_qa-dorado.js). El repositorio es público: antes de
 * guardarlas quita los datos de contacto y las referencias a documentos, deja
 * del adjudicatario solo su identificador y su nombre, y sustituye cualquier
 * DNI o NIE por DNI_ESPECIMEN.
 *
 * Las entradas se copian como texto, sin volver a generar el XML. De cada feed
 * se puede pasar más de una página, separadas por comas y en orden: la cabecera
 * sale de la primera. Las bajas de entradas (clave `bajas` de la selección) se
 * buscan en todas las páginas y se copian sin cambios.
 *
 * Con --ted-paquete hace lo mismo con los anuncios de TED elegidos en
 * tests/fixtures/ted/avisos/seleccion.json: los extrae de un paquete mensual
 * ya descargado (AAAA-M.tar.gz, ver scripts/descargar-paquetes-ted.js), les
 * quita los datos de contacto y sustituye los DNI y NIE.
 *
 * Uso:
 *   node scripts/recortar-fixtures.js --ted-paquete=<AAAA-M.tar.gz>                     (simulación)
 *   node scripts/recortar-fixtures.js --ted-paquete=<AAAA-M.tar.gz> --confirmar=N
 *   node scripts/recortar-fixtures.js --perfiles=<atom> --agregadas=<atom> --candidatos
 *   node scripts/recortar-fixtures.js --perfiles=<atom> --agregadas=<atom>              (simulación)
 *   node scripts/recortar-fixtures.js --perfiles=<atom> --agregadas=<atom> --confirmar=N
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { FEEDS_HISTORICO, EXTENSION_ATOM, urlAtomSemanal } from './lib/feeds-placsp.js';
import { opcion, leerConfirmacion, CONFIRMACION } from './lib/argumentos.js';
import { esNifPersonaFisica, nifsEnTexto } from './lib/enmascarar-nif.js';
import { ESQUEMA_NIF, ESQUEMA_OTROS } from './lib/nif-adjudicatario.js';
import { detectarUTE } from './lib/entity-resolver.js';
import { esDeCAM } from './lib/filtro-cam.js';
import { crearCarpetaTemporal } from './lib/entorno-temporal.js';
import { extraerAnuncios, nombreXml } from './descargar-paquetes-ted.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Separador de las páginas de un mismo feed en su opción */
const SEPARADOR_PAGINAS = ',';

/** Carpeta de las fixtures y de la selección de entradas */
export const DIR_FIXTURES = path.join(__dirname, '../tests/fixtures/placsp');

/** Carpeta de los anuncios de TED y de su selección */
export const DIR_AVISOS_TED = path.join(__dirname, '../tests/fixtures/ted/avisos');

/** Fichero de cada carpeta de fixtures con lo elegido */
export const ARCHIVO_SELECCION = 'seleccion.json';

/** Opción con la ruta del paquete de TED */
const OPCION_PAQUETE_TED = 'ted-paquete';

/** Prefijo de la carpeta temporal donde se extraen los anuncios de TED */
const PREFIJO_EXTRACCION = 'contratoscam-fixtures-';

/** DNI de espécimen que sustituye a los DNI y NIE de las fixtures */
export const DNI_ESPECIMEN = '99999999R';

/** Elementos que se quitan de cada entrada: parse.js no lee ninguno */
export const ELEMENTOS_QUITADOS = Object.freeze([
  'cac:Contact',
  'cac:LegalDocumentReference',
  'cac:TechnicalDocumentReference',
  'cac:AdditionalDocumentReference',
  'cac-place-ext:GeneralDocument',
]);

/** Elementos de contacto que se quitan de cada anuncio de TED: parse-ted.js no lee ninguno */
export const ELEMENTOS_QUITADOS_TED = Object.freeze([
  'E_MAIL',
  'E_MAILS',
  'PHONE',
  'FAX',
  'CONTACT_POINT',
  'ATTENTION',
]);

/** Elementos que guardan un NIF, en los feeds de PLACSP y en los anuncios de TED */
const CAMPOS_NIF_XML = Object.freeze([
  { nombre: 'cbc:ID', esquema: ESQUEMA_NIF },
  { nombre: 'cbc:ID', esquema: ESQUEMA_OTROS },
  { nombre: 'NATIONALID' },
]);

/** Elemento del adjudicatario y los únicos hijos suyos que se conservan */
const ELEMENTO_ADJUDICATARIO = 'cac:WinningParty';
const PARTES_ADJUDICATARIO_CONSERVADAS = Object.freeze(['cac:PartyIdentification', 'cac:PartyName']);

/** Bajas de la cabecera: solo se conservan las elegidas en seleccion.json (clave `bajas`) */
const ELEMENTO_BORRADO = 'at:deleted-entry';

/**
 * Patrón de un elemento completo, con la sangría y el salto de línea que lo rodean.
 * @param {string} nombre
 * @returns {RegExp}
 */
function patronElemento(nombre) {
  return new RegExp(`[ \\t]*<${nombre}(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</${nombre}>)(?:\\r?\\n)?`, 'g');
}

/**
 * Elementos completos con un nombre dado.
 * @param {string} xml
 * @param {string} nombre
 * @returns {string[]}
 */
export function elementos(xml, nombre) {
  return xml.match(patronElemento(nombre)) ?? [];
}

/**
 * Entradas de un feed, como texto.
 * @param {string} xml
 * @returns {string[]}
 */
export function entradasDe(xml) {
  return xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
}

/**
 * Identificador Atom de una entrada.
 * @param {string} entrada
 * @returns {string}
 */
export function idAtom(entrada) {
  return entrada.match(/<id>([^<]*)<\/id>/)[1].trim();
}

/**
 * Valor de un atributo dentro de un XML.
 * @param {string} xml
 * @param {string} nombre
 * @returns {string|undefined}
 */
function valorDeAtributo(xml, nombre) {
  return xml.match(new RegExp(`\\s${nombre}="([^"]*)"`))?.[1];
}

/**
 * Identificador Atom de la entrada que da de baja un aviso.
 * @param {string} baja
 * @returns {string}
 */
export function refDeBaja(baja) {
  return valorDeAtributo(baja, 'ref');
}

/**
 * Bajas de entradas de un feed, como texto.
 * @param {string} xml
 * @returns {string[]}
 */
export function bajasDe(xml) {
  return elementos(xml, ELEMENTO_BORRADO);
}

/**
 * Valores de las etiquetas de texto con un nombre y, si se indica, un schemeName.
 * @param {string} xml
 * @param {string} nombre
 * @param {string} [esquema]
 * @returns {string[]}
 */
export function valores(xml, nombre, esquema) {
  const atributo = esquema ? `[^>]*schemeName="${esquema}"` : '';
  return [...xml.matchAll(new RegExp(`<${nombre}(?=[\\s>])${atributo}[^>]*>([^<]*)</${nombre}>`, 'g'))].map(m => m[1].trim());
}

/**
 * Indica si el valor de un campo de NIF es de una persona física.
 * @param {string} valor
 * @returns {boolean}
 */
function esCampoDePersonaFisica(valor) {
  return esNifPersonaFisica(valor.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
}

/**
 * DNI y NIE de un XML: los de los campos de NIF (con cualquier forma de
 * persona física) y los que aparecen en el texto.
 * @param {string} xml
 * @returns {string[]} Tal como están escritos
 */
export function nifsDePersonaFisica(xml) {
  const deCampos = CAMPOS_NIF_XML.flatMap(({ nombre, esquema }) => valores(xml, nombre, esquema));
  return [...deCampos.filter(esCampoDePersonaFisica), ...nifsEnTexto(xml)];
}

/**
 * Quita de un XML los elementos completos con esos nombres.
 * @param {string} xml
 * @param {ReadonlyArray<string>} nombres
 * @returns {string}
 */
function quitarElementos(xml, nombres) {
  return nombres.reduce((resto, nombre) => resto.replace(patronElemento(nombre), ''), xml);
}

/**
 * Sustituye los DNI y NIE de un XML por el de espécimen.
 * @param {string} xml
 * @returns {string}
 */
function sustituirNifs(xml) {
  return nifsDePersonaFisica(xml).reduce((resto, nif) => resto.replaceAll(nif, DNI_ESPECIMEN), xml);
}

/**
 * Quita de una entrada lo que no se publica y sustituye los DNI y NIE.
 * @param {string} entrada
 * @returns {string}
 */
function anonimizar(entrada) {
  const sinElementos = quitarElementos(entrada, ELEMENTOS_QUITADOS);
  const conAdjudicatarioMinimo = sinElementos.replace(
    new RegExp(`(<${ELEMENTO_ADJUDICATARIO}>)([\\s\\S]*?)(\\s*</${ELEMENTO_ADJUDICATARIO}>)`, 'g'),
    (bloque, apertura, interior, cierre) => {
      const conservadas = PARTES_ADJUDICATARIO_CONSERVADAS
        .flatMap(nombre => elementos(interior, nombre))
        .map(parte => parte.trimEnd());
      return `${apertura}\n${conservadas.join('\n')}${cierre}`;
    });
  return sustituirNifs(conAdjudicatarioMinimo);
}

/**
 * Indica si una entrada es de la Comunidad de Madrid, con el mismo filtro que
 * el pipeline aplicado a los nombres y códigos del órgano de contratación.
 * @param {string} entrada
 * @returns {boolean}
 */
export function esEntradaDeCAM(entrada) {
  const [organo = ''] = elementos(entrada, 'cac-place-ext:LocatedContractingParty');
  return esDeCAM({
    jerarquia: valores(organo, 'cbc:Name'),
    codigos_organo: [...valores(organo, 'cbc:ID', 'DIR3'), ...valores(organo, 'cbc:ID', 'ID_OC_PLAT')],
  });
}

/**
 * Casos que puede cubrir una entrada. Códigos de cbc:ContractingSystemCode
 * (ContractingSystemTypeCode-2.08): 1 establecimiento del acuerdo marco y 3
 * contrato basado en él.
 * @type {ReadonlyArray<{ caso: string, patron: { test: (entrada: string) => boolean } }>}
 */
const CASOS = Object.freeze([
  { caso: 'Comunidad de Madrid', patron: { test: esEntradaDeCAM } },
  { caso: 'varios lotes', patron: /<cac:ProcurementProjectLot>[\s\S]*<cac:ProcurementProjectLot>/ },
  { caso: 'UTE', patron: { test: entrada => elementos(entrada, ELEMENTO_ADJUDICATARIO)
    .some(parte => detectarUTE(valores(parte, 'cbc:Name')[0], valores(parte, 'cbc:ID', 'NIF')[0]).esUte) } },
  { caso: 'acuerdo marco', patron: /<cbc:ContractingSystemCode[^>]*>[13]</ },
  { caso: 'desierto (0 ofertas)', patron: /<cbc:ReceivedTenderQuantity>0</ },
  { caso: 'con ofertas', patron: /<cbc:ReceivedTenderQuantity>[1-9]/ },
  { caso: 'formalizado', patron: /<cac:Contract>/ },
  { caso: 'publicado sin resultados', patron: /^(?![\s\S]*<cac:TenderResult>)[\s\S]*<cbc-place-ext:ContractFolderStatusCode[^>]*>PUB</ },
  { caso: 'con anuncios (ValidNoticeInfo)', patron: /<cac-place-ext:ValidNoticeInfo>/ },
  { caso: 'adjudicatario persona física', patron: { test: entrada => elementos(entrada, ELEMENTO_ADJUDICATARIO)
    .some(parte => valores(parte, 'cbc:ID').some(esCampoDePersonaFisica)) } },
]);

/**
 * Contenido de la fixture de un feed: la cabecera original, sin el enlace a
 * la página siguiente ni más bajas que las elegidas, y las entradas elegidas.
 * @param {{ xml: string, fecha: string, paginas: number }} origen - Primera página, día de su descarga y páginas usadas
 * @param {object} feed - Elemento de FEEDS_HISTORICO
 * @param {string[]} entradas
 * @param {string[]} bajas
 * @returns {string}
 */
function componerFixture({ xml, fecha, paginas }, feed, entradas, bajas) {
  const comentario = `<!--
  Recorte de ${urlAtomSemanal(feed)}
  descargado el ${fecha} (páginas usadas: ${paginas}), generado con scripts/recortar-fixtures.js.
  Anonimizado: sin contactos ni documentos, y con los DNI y NIE sustituidos por ${DNI_ESPECIMEN}.
-->`;
  const cabecera = xml.slice(0, xml.indexOf('<entry>'))
    .replace(patronElemento(ELEMENTO_BORRADO), '')
    .replace(/[ \t]*<link [^>]*rel="next"[^>]*\/>\r?\n?/, '')
    .replace(/^<\?xml[^>]*\?>/, declaracion => `${declaracion}\n${comentario}`)
    .trimEnd();
  const avisosDeBaja = bajas.map(baja => `${baja.trimEnd()}\n`).join('');
  return `${cabecera}\n${avisosDeBaja}    ${entradas.map(anonimizar).join('\n    ')}\n</feed>\n`;
}

/**
 * Lista las entradas de cada página con los casos que cumplen, y sus bajas.
 * @param {Array<{ feed: object, entradas: string[], bajas: string[] }>} paginas
 */
function listarCandidatos(paginas) {
  for (const { feed, entradas, bajas } of paginas) {
    console.log(`\n📄 ${feed.clave}: ${entradas.length} entradas`);
    for (const entrada of entradas) {
      const casos = CASOS.filter(({ patron }) => patron.test(entrada)).map(({ caso }) => caso);
      console.log(`  ${idAtom(entrada)} [${valores(entrada, 'cbc:ContractFolderID')[0]}] ${casos.join(', ')}`);
    }
    console.log(`\n🗑️  ${feed.clave}: ${bajas.length} bajas`);
    for (const baja of bajas) {
      console.log(`  ${refDeBaja(baja)} ${valorDeAtributo(baja, 'type')} ${valorDeAtributo(baja, 'when')}`);
    }
  }
}

/**
 * Indica si hay que escribir las fixtures: exige --confirmar=N con el número
 * de lo que se va a escribir.
 * @param {string[]} args
 * @param {number} total
 * @param {{ articulo: string, nombre: string }} unidad - Qué se cuenta
 * @returns {boolean} false en una simulación
 * @throws {Error} Si el número no coincide
 */
function confirmarEscritura(args, total, { articulo, nombre }) {
  const confirmacion = leerConfirmacion(args, total);
  if (confirmacion === CONFIRMACION.NO_COINCIDE) {
    throw new Error(`La confirmación no coincide: son ${total} ${nombre} (--confirmar=${total})`);
  }
  if (confirmacion === CONFIRMACION.CONFIRMADA) return true;
  console.log(`\n🔎 Simulación: no se ha escrito nada. Para escribir ${articulo} ${total} ${nombre}: --confirmar=${total}`);
  return false;
}

/**
 * Extrae de un paquete mensual de TED los anuncios elegidos y los guarda como
 * fixtures, sin datos de contacto.
 * @param {string[]} args
 * @param {string} paquete - Ruta del tar.gz
 */
function recortarAvisosTed(args, paquete) {
  const seleccion = JSON.parse(fs.readFileSync(path.join(DIR_AVISOS_TED, ARCHIVO_SELECCION), 'utf-8'));
  const temporal = crearCarpetaTemporal({ prefijo: PREFIJO_EXTRACCION });
  const extraccion = path.join(temporal, 'avisos');
  const encontrados = extraerAnuncios(paquete, seleccion.map(({ numero }) => numero), temporal, extraccion);
  for (const { numero, caso } of seleccion) {
    if (!encontrados.includes(numero)) throw new Error(`El paquete no contiene el anuncio ${numero}`);
    console.log(`  • ${numero}: ${caso}`);
  }
  if (!confirmarEscritura(args, seleccion.length, { articulo: 'los', nombre: 'anuncios' })) return;

  for (const { numero } of seleccion) {
    const xml = fs.readFileSync(path.join(extraccion, nombreXml(numero)), 'utf-8');
    const destino = path.join(DIR_AVISOS_TED, nombreXml(numero));
    fs.writeFileSync(destino, sustituirNifs(quitarElementos(xml, ELEMENTOS_QUITADOS_TED)), 'utf-8');
    console.log(`💾 ${path.relative(process.cwd(), destino)}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  const paqueteTed = opcion(args, OPCION_PAQUETE_TED);
  console.log(`✂️  ContratosCAM — Fixtures reales de ${paqueteTed === null ? 'PLACSP' : 'TED'}`);
  console.log('═'.repeat(60));
  if (paqueteTed !== null) {
    recortarAvisosTed(args, paqueteTed);
    return;
  }

  const paginas = FEEDS_HISTORICO.map(feed => {
    const rutas = opcion(args, feed.clave)?.split(SEPARADOR_PAGINAS);
    if (!rutas) throw new Error(`Falta --${feed.clave}=<atom> con una página descargada de ese feed`);
    const descargas = rutas.map(ruta => fs.readFileSync(ruta, 'utf-8'));
    const fecha = fs.statSync(rutas[0]).mtime.toISOString().slice(0, 10);
    return {
      feed, xml: descargas[0], fecha, paginas: rutas.length,
      entradas: descargas.flatMap(entradasDe), bajas: descargas.flatMap(bajasDe),
    };
  });

  if (args.includes('--candidatos')) {
    listarCandidatos(paginas);
    return;
  }

  const seleccion = JSON.parse(fs.readFileSync(path.join(DIR_FIXTURES, ARCHIVO_SELECCION), 'utf-8'));
  const recortes = paginas.map(pagina => {
    const porId = new Map(pagina.entradas.map(entrada => [idAtom(entrada), entrada]));
    const elegidas = seleccion[pagina.feed.clave].map(({ id, caso }) => {
      const entrada = porId.get(id);
      if (!entrada) throw new Error(`La página de ${pagina.feed.clave} no contiene la entrada ${id}`);
      console.log(`  • ${pagina.feed.clave} ${id.split('/').at(-1)}: ${caso}`);
      return entrada;
    });
    const porRef = new Map(pagina.bajas.map(baja => [refDeBaja(baja), baja]));
    const bajasElegidas = (seleccion.bajas?.[pagina.feed.clave] ?? []).map(({ ref, caso }) => {
      const baja = porRef.get(ref);
      if (!baja) throw new Error(`La página de ${pagina.feed.clave} no contiene la baja ${ref}`);
      console.log(`  • ${pagina.feed.clave} baja ${ref.split('/').at(-1)}: ${caso}`);
      return baja;
    });
    return { ...pagina, elegidas, bajasElegidas };
  });

  const total = recortes.reduce((suma, { elegidas }) => suma + elegidas.length, 0);
  const totalBajas = recortes.reduce((suma, { bajasElegidas }) => suma + bajasElegidas.length, 0);
  console.log(`\n🗑️  Bajas elegidas: ${totalBajas}`);
  if (!confirmarEscritura(args, total, { articulo: 'las', nombre: 'entradas' })) return;

  for (const recorte of recortes) {
    const destino = path.join(DIR_FIXTURES, `${recorte.feed.clave}${EXTENSION_ATOM}`);
    fs.writeFileSync(destino, componerFixture(recorte, recorte.feed, recorte.elegidas, recorte.bajasElegidas), 'utf-8');
    console.log(`💾 ${path.relative(process.cwd(), destino)}: ${recorte.elegidas.length} entradas, ${recorte.bajasElegidas.length} bajas`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
}
