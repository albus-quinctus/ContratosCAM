/**
 * scripts/build-web.js
 *
 * Genera el sitio estático que se publica en GitHub Pages.
 *
 * - Copia el frontend (src/web/) y los JSON procesados (data/processed/,
 *   incluidos los contratos por año de data/processed/contratos/), salvo los
 *   de FICHEROS_NO_PUBLICADOS.
 * - Genera los datos que lee la web (_site/data/web/): el listado de cada año
 *   y sus objetos, su detalle en trozos, y los resúmenes con los que se pintan la
 *   portada y el ranking antes de bajar los listados (ver
 *   scripts/lib/datos-web.js). También el resumen de la pestaña de
 *   administraciones del ranking y el municipio de cada órgano municipal, que se
 *   piden al usarlos. Solo escribe en _site/; los datos de data/ no se
 *   modifican.
 * - Pide por adelantado, desde la cabecera de la portada y del ranking, los
 *   listados de los años por defecto.
 * - Genera los indicadores de competencia (indicadores.json, ver
 *   scripts/lib/indicadores.js) junto a los datos de la web.
 * - Genera la completitud de los datos (completitud.json), que muestra
 *   datos.html.
 * - Genera las cifras de cada organismo (organismos/, un fichero por organismo
 *   más su índice), que muestra organismo.html.
 * - Genera las cifras de cada ayuntamiento (ayuntamientos/, igual), sumando sus
 *   órganos (ver scripts/lib/municipios.js). También las muestra organismo.html.
 * - Genera el CSV de los contratos de cada organismo y ayuntamiento
 *   (_site/data/descargas/organismos/ y ayuntamientos/), que enlaza su ficha.
 * - Genera los feeds Atom de los contratos nuevos (_site/data/feeds/, ver
 *   scripts/lib/feeds-web.js).
 * - Genera las descargas de datos.html (_site/data/descargas/): un CSV por año
 *   y su índice. Los JSON de cada año son los ya copiados.
 * - Genera las páginas de cada idioma (la raíz y p. ej. _site/en/) a partir de
 *   las páginas en español: mismo HTML con su `lang`, las rutas a los recursos
 *   compartidos relativas a su directorio y, para buscadores y redes sociales,
 *   su og:url, og:locale y los enlaces hreflang a cada idioma. La URL pública
 *   del sitio es la og:url de src/web/index.html. Los textos se traducen en el
 *   navegador (src/web/js/i18n.js + src/web/locales/).
 *   Todas menos la ficha de organismo llevan además su <link rel="canonical">.
 *   Las que solo redirigen (PAGINAS_REDIRIGIDAS) tampoco: llevan noindex.
 * - Genera sitemap.xml, robots.txt y 404.html (ver scripts/lib/buscadores-web.js).
 * - Comprueba que el sitio no lleva ningún NIF de persona física sin
 *   enmascarar (lib/privacidad.js). Si encuentra alguno, falla.
 *
 * Entrada: src/web/, data/processed/ (JSON, también en subcarpetas)
 * Salida:  _site/ (se borra y se regenera entera)
 *
 * Uso: node scripts/build-web.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PUBLICADO_DIR, INDICE_ARCHIVO, leerIndice, leerArchivoContratos } from './lib/almacen-contratos.js';
import {
  RUTA_DATOS_WEB, ARCHIVO_RESUMEN, ARCHIVO_RESUMEN_RANKING, ARCHIVO_COMPLETITUD, datosWebDeArchivo, indiceWeb,
  resumenPortada, resumenRankingWeb, completitudWeb, primeraFechaMenor,
  DIR_ORGANISMOS, ARCHIVO_INDICE_ORGANISMOS, resumenOrganismosWeb,
  ARCHIVO_INDICE_AYUNTAMIENTOS, DIR_AYUNTAMIENTOS, resumenAyuntamientosWeb, anotarEmpresasDeLotes,
  ARCHIVO_RESUMEN_ADMINISTRACIONES, resumenAdministracionesWeb, ARCHIVO_MUNICIPIOS_ORGANOS, municipiosDeOrganosWeb,
  RUTA_DESCARGAS, ARCHIVO_INDICE_DESCARGAS, csvDeArchivo, indiceDescargas,
  DIR_CSV_ORGANISMOS, DIR_CSV_AYUNTAMIENTOS, csvDeContratos, nombreCsvFicha,
} from './lib/datos-web.js';
import { ayuntamientoDeOrgano } from './lib/municipios.js';
import { CalculosCAM, RankingCAM, AdministracionesCAM, Comun, EstadoUrl } from './lib/calculos-web.js';
import { anotarDuplicados } from './lib/duplicados.js';
import { EntityResolver } from './lib/entity-resolver.js';
import { RUTA_FEEDS, ARCHIVO_INDICE_FEEDS, feedsWeb } from './lib/feeds-web.js';
import { CAMPO_FECHA_ALTA } from './lib/origen-campos.js';
import { ARCHIVO_INDICADORES, calcularIndicadores, indicadoresPorGrupo } from './lib/indicadores.js';
import { buscarNifsEnCarpeta } from './lib/privacidad.js';
import {
  ARCHIVO_SITEMAP, ARCHIVO_ROBOTS, PAGINA_ERROR, PAGINA_INDICE,
  PAGINAS_REDIRIGIDAS, urlPagina, alternativas, sitemapWeb, robotsWeb, paginaError,
} from './lib/buscadores-web.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(__dirname, '..');
const WEB_DIR = path.join(RAIZ, 'src/web');
const DATA_DIR = path.join(RAIZ, 'data/processed');
const SALIDA_DIR = path.join(RAIZ, '_site');
const SALIDA_DATA_DIR = path.join(SALIDA_DIR, 'data/processed');
const SALIDA_DATOS_WEB_DIR = path.join(SALIDA_DIR, RUTA_DATOS_WEB);
const SALIDA_DESCARGAS_DIR = path.join(SALIDA_DIR, RUTA_DESCARGAS);
const SALIDA_FEEDS_DIR = path.join(SALIDA_DIR, RUTA_FEEDS);
const SALIDA_CONTRATOS_DIR = path.join(SALIDA_DATA_DIR, path.relative(DATA_DIR, PUBLICADO_DIR));

const BYTES_POR_KB = 1024;
const BYTES_POR_MB = BYTES_POR_KB * BYTES_POR_KB;

/** Ruta de un fichero de _site/ tal como se pide desde la raíz del sitio */
const rutaEnSitio = fichero => path.relative(SALIDA_DIR, fichero).split(path.sep).join('/');

// Metadatos de la última actualización, dentro de data/processed/
const ARCHIVO_META = 'meta.json';

// Registro de empresas de resolve-entities.js, dentro de data/processed/
const ARCHIVO_ENTIDADES = 'entities.json';

// Ficheros de data/processed/ que no lee la web y no se publican en el sitio
const FICHEROS_NO_PUBLICADOS = ['nif-cache.json'];

// NIF sin enmascarar que se muestran como máximo si el sitio lleva alguno
const MAX_NIFS_MOSTRADOS = 10;

// Idiomas del sitio. El primero es el de las páginas de src/web/ (raíz de
// _site/). Mismos codigo, ruta y locale que IDIOMAS de src/web/js/i18n.js (el
// test tests/idiomas-web.spec.js comprueba que coinciden). `raizRelativa` sube
// desde el directorio del idioma a los recursos compartidos.
const IDIOMAS = [
  { codigo: 'es', ruta: '',    locale: 'es-ES', raizRelativa: '' },
  { codigo: 'en', ruta: 'en/', locale: 'en-GB', raizRelativa: '../' },
];
const IDIOMA_ORIGEN = IDIOMAS[0];

// Páginas sin <link rel="canonical">: la ficha de organismo cambia con su
// parámetro, y la URL sin él daría por copias todas las fichas
const PAGINAS_SIN_CANONICAL = Object.freeze([EstadoUrl.PAGINA.ORGANISMO]);
// Comentario de las páginas que se sustituye por el preload de los listados por
// defecto. Con prioridad baja: no deben retrasar lo que pinta la página. El HTML
// es estático: con ?anios= de otros años, los de por defecto se bajan igual
const MARCA_PRELOAD_LISTADOS = '<!-- preload:listados -->';
const etiquetaPreload = ruta =>
  `<link rel="preload" as="fetch" crossorigin fetchpriority="low" href="${RUTA_DATOS_WEB}/${ruta}" />`;
// Línea de la og:url de una página: captura la sangría y la URL
const PATRON_OG_URL = /^([ \t]*)<meta property="og:url" content="([^"]+)"\s*\/?>$/m;

/**
 * Cambios que convierten una página de src/web/ en su versión de un idioma (en
 * el de origen no cambian nada). Todos los patrones deben aparecer en cada
 * página: si falta alguno el build falla, para no publicar una página con rutas
 * rotas.
 */
function transformaciones(idioma) {
  return [
    ...transformacionesComunes(idioma),
    // Datos que las páginas piden por adelantado (preload)
    { buscar: 'href="data/', reemplazar: `href="${idioma.raizRelativa}data/` },
  ];
}

/** Las que también necesitan las páginas que solo redirigen, que no piden datos. */
function transformacionesComunes(idioma) {
  return [
    { buscar: `<html lang="${IDIOMA_ORIGEN.codigo}">`, reemplazar: `<html lang="${idioma.codigo}">` },
    { buscar: 'href="css/', reemplazar: `href="${idioma.raizRelativa}css/` },
    { buscar: 'src="js/',   reemplazar: `src="${idioma.raizRelativa}js/` },
  ];
}

/** @throws {Error} Si la página no tiene alguno de los textos que hay que cambiar */
function aplicarCambios(html, cambios, idioma, nombrePagina) {
  return cambios.reduce((resultado, { buscar, reemplazar }) => {
    if (!resultado.includes(buscar)) {
      throw new Error(`${nombrePagina}: no se encontró "${buscar}" al generar /${idioma.ruta}`);
    }
    return resultado.replaceAll(buscar, reemplazar);
  }, html);
}

// ─────────────────────────────────────────────────────────────────────────────
// Build
// ─────────────────────────────────────────────────────────────────────────────

function copiarWebYDatos() {
  fs.rmSync(SALIDA_DIR, { recursive: true, force: true });
  fs.cpSync(WEB_DIR, SALIDA_DIR, { recursive: true });

  let numJsons = 0;
  fs.cpSync(DATA_DIR, SALIDA_DATA_DIR, {
    recursive: true,
    filter: origen => {
      if (fs.statSync(origen).isDirectory()) return true;
      if (!origen.endsWith('.json') || FICHEROS_NO_PUBLICADOS.includes(path.basename(origen))) return false;
      numJsons++;
      return true;
    },
  });
  return numJsons;
}

/**
 * Escribe un JSON minificado, creando las carpetas que falten.
 * @param {string} ruta
 * @param {*} datos
 * @returns {number} Bytes escritos
 */
function escribirJson(ruta, datos) {
  const texto = JSON.stringify(datos);
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, texto);
  return Buffer.byteLength(texto);
}

/**
 * Escribe las fichas de los organismos o de los ayuntamientos y su índice.
 * @param {{ indice: object, fichas: Array<{ ruta: string, contenido: object }> }} resumen
 * @param {string} carpeta - Dentro de los datos de la web
 * @param {string} archivoIndice
 * @returns {{ bytes: number, bytesIndice: number, bytesMayor: number }}
 */
function escribirFichas({ indice, fichas }, carpeta, archivoIndice) {
  const bytesIndice = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, carpeta, archivoIndice), indice);
  const tamanos = fichas.map(({ ruta, contenido }) => escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ruta), contenido));
  return {
    bytes: tamanos.reduce((suma, tamano) => suma + tamano, bytesIndice),
    bytesIndice,
    bytesMayor: Math.max(0, ...tamanos),
  };
}

/**
 * @returns {string|null} Fecha de los datos (generado_en de meta.json), o null
 *   si no hay metadatos
 */
function leerGeneradoEn() {
  const ruta = path.join(DATA_DIR, ARCHIVO_META);
  if (!fs.existsSync(ruta)) return null;
  return JSON.parse(fs.readFileSync(ruta, 'utf8')).generado_en ?? null;
}

/** @returns {object|undefined} Registro maestro de empresas; sin él, los lotes se agrupan por NIF o nombre */
function leerRegistroEmpresas() {
  const ruta = path.join(DATA_DIR, ARCHIVO_ENTIDADES);
  return fs.existsSync(ruta) ? JSON.parse(fs.readFileSync(ruta, 'utf8')) : undefined;
}

/**
 * Genera en _site/ los datos de la web (listados y trozos de detalle de cada
 * año, más su índice, los resúmenes de la portada y del ranking, los
 * indicadores y la completitud) a partir de los contratos publicados. Las copias de un
 * contrato pueden estar en años distintos, así que se leen todos antes.
 * @returns {{ generadoEn: string|null, fichasOrganismos: object[], fichasAyuntamientos: object[], porAnio: Array<{ entrada: object, contratos: object[] }>, filas: object[], porDefecto: string[], organismos: string[], numListados: number, numTrozos: number, bytes: number, bytesResumen: number, bytesResumenRanking: number, bytesAdministraciones: number, bytesMunicipios: number, bytesIndicadores: number, bytesCompletitud: number, numOrganismos: number, bytesIndiceOrganismos: number, bytesMayorOrganismo: number, ayuntamientos: string[], bytesAyuntamientos: number, bytesMayorAyuntamiento: number }}
 */
function generarDatosWeb() {
  let bytes = 0;
  let numTrozos = 0;
  const entradasIndice = [];
  const listados = new Map();
  const todos = [];
  const filasTodas = [];
  const porAnioAnotado = [];

  const porAnio = leerIndice(PUBLICADO_DIR).archivos
    .map(entrada => ({ entrada, contratos: leerArchivoContratos(PUBLICADO_DIR, entrada.archivo) }));
  const anotaciones = anotarDuplicados(porAnio.flatMap(({ contratos }) => contratos));
  const resolver = new EntityResolver(leerRegistroEmpresas());

  for (const { entrada, contratos } of porAnio) {
    const anotados = contratos.map(c => anotarEmpresasDeLotes({ ...c, ...anotaciones.get(c.id) }, resolver));
    todos.push(...anotados);
    porAnioAnotado.push({ entrada, contratos: anotados });
    const { entradaIndice, ficheros, filas } = datosWebDeArchivo(entrada, anotados);
    for (const { ruta, contenido } of ficheros) {
      bytes += escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ruta), contenido);
    }
    filasTodas.push(...filas);
    listados.set(entradaIndice.archivo, { archivo: entradaIndice.archivo, marca: entradaIndice.marca, contratos: filas });
    numTrozos += entradaIndice.detalle.length;
    entradasIndice.push(entradaIndice);
  }

  const indice = { ...indiceWeb(entradasIndice), menoresDesde: primeraFechaMenor(todos) };
  bytes += escribirJson(path.join(SALIDA_DATOS_WEB_DIR, INDICE_ARCHIVO), indice);
  const generadoEn = leerGeneradoEn();
  const porDefecto = indice.porDefecto.map(archivo => listados.get(archivo));
  const bytesResumen = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_RESUMEN),
    resumenPortada(porDefecto, generadoEn, CalculosCAM));
  bytes += bytesResumen;
  const bytesResumenRanking = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_RESUMEN_RANKING),
    resumenRankingWeb(porDefecto, generadoEn, RankingCAM));
  bytes += bytesResumenRanking;
  const bytesAdministraciones = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_RESUMEN_ADMINISTRACIONES),
    resumenAdministracionesWeb(porDefecto, generadoEn, AdministracionesCAM));
  const bytesMunicipios = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_MUNICIPIOS_ORGANOS),
    municipiosDeOrganosWeb(filasTodas));
  bytes += bytesAdministraciones + bytesMunicipios;
  const indicadores = calcularIndicadores(todos, generadoEn, CalculosCAM);
  const bytesIndicadores = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_INDICADORES), indicadores);
  bytes += bytesIndicadores;
  const bytesCompletitud = escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ARCHIVO_COMPLETITUD),
    completitudWeb(porAnio.map(({ entrada, contratos }) => ({ anio: entrada.anio, contratos })), generadoEn));
  bytes += bytesCompletitud;
  const organismos = resumenOrganismosWeb(filasTodas, generadoEn, { CalculosCAM, RankingCAM, Comun },
    indicadores.porOrganismo);
  const fichasOrganismos = escribirFichas(organismos, DIR_ORGANISMOS, ARCHIVO_INDICE_ORGANISMOS);
  bytes += fichasOrganismos.bytes;
  const ayuntamientos = resumenAyuntamientosWeb(filasTodas, generadoEn, { CalculosCAM, RankingCAM, Comun },
    municipioDe => indicadoresPorGrupo(todos, municipioDe, CalculosCAM));
  const fichasAyuntamientos = escribirFichas(ayuntamientos, DIR_AYUNTAMIENTOS, ARCHIVO_INDICE_AYUNTAMIENTOS);
  bytes += fichasAyuntamientos.bytes;
  return {
    generadoEn, porAnio: porAnioAnotado, filas: filasTodas,
    porDefecto: indice.porDefecto, numListados: entradasIndice.length, numTrozos, bytes,
    bytesResumen, bytesResumenRanking, bytesAdministraciones, bytesMunicipios, bytesIndicadores, bytesCompletitud,
    fichasOrganismos: organismos.indice.organismos,
    fichasAyuntamientos: ayuntamientos.indice.ayuntamientos,
    organismos: organismos.indice.organismos.map(o => o.nombre),
    numOrganismos: organismos.fichas.length,
    bytesIndiceOrganismos: fichasOrganismos.bytesIndice, bytesMayorOrganismo: fichasOrganismos.bytesMayor,
    ayuntamientos: ayuntamientos.indice.ayuntamientos.map(a => a.nombre),
    bytesAyuntamientos: fichasAyuntamientos.bytes, bytesMayorAyuntamiento: fichasAyuntamientos.bytesMayor,
  };
}

/**
 * Escribe en _site/ el CSV de cada año y el índice de las descargas. El JSON de
 * cada año es el que ya se ha copiado.
 * @param {Array<{ entrada: { anio: string|null, archivo: string }, contratos: object[] }>} porAnio -
 *   Contratos anotados, en el orden del índice
 * @param {string|null} generadoEn - meta.generado_en
 * @returns {{ numCsv: number, bytes: number }}
 */
function generarDescargas(porAnio, generadoEn) {
  fs.mkdirSync(SALIDA_DESCARGAS_DIR, { recursive: true });
  let bytes = 0;
  const archivos = porAnio.map(({ entrada, contratos }) => {
    const { nombre, contenido } = csvDeArchivo(entrada.archivo, contratos, Comun);
    const rutaCsv = path.join(SALIDA_DESCARGAS_DIR, nombre);
    fs.writeFileSync(rutaCsv, contenido);
    const bytesCsv = Buffer.byteLength(contenido);
    bytes += bytesCsv;
    const rutaJson = path.join(SALIDA_CONTRATOS_DIR, entrada.archivo);
    return {
      anio: entrada.anio,
      filas: contratos.length,
      csv: { ruta: rutaEnSitio(rutaCsv), bytes: bytesCsv },
      json: { ruta: rutaEnSitio(rutaJson), bytes: fs.statSync(rutaJson).size },
    };
  });
  bytes += escribirJson(path.join(SALIDA_DESCARGAS_DIR, ARCHIVO_INDICE_DESCARGAS), indiceDescargas(archivos, generadoEn));
  return { numCsv: archivos.length, bytes };
}

/**
 * Escribe en _site/ el CSV de cada ficha: el de sus contratos.
 * @param {ReadonlyArray<{ nombre: string, archivo: string }>} fichas - Del índice de las fichas
 * @param {string} carpeta - Dentro de la de descargas
 * @param {object[]} contratos - Contratos completos anotados
 * @param {(contrato: object) => string|null|undefined} fichaDe - Nombre de la ficha de cada contrato
 * @returns {number} Bytes escritos
 */
function generarCsvDeFichas(fichas, carpeta, contratos, fichaDe) {
  const porFicha = new Map(fichas.map(({ nombre }) => [nombre, []]));
  for (const contrato of contratos) porFicha.get(fichaDe(contrato))?.push(contrato);
  const destino = path.join(SALIDA_DESCARGAS_DIR, carpeta);
  fs.mkdirSync(destino, { recursive: true });
  return fichas.reduce((bytes, { nombre, archivo }) => {
    const contenido = csvDeContratos(porFicha.get(nombre), Comun);
    fs.writeFileSync(path.join(destino, nombreCsvFicha(archivo)), contenido);
    return bytes + Buffer.byteLength(contenido);
  }, 0);
}

/**
 * Escribe en _site/ los feeds Atom y el índice de los de empresa.
 * @param {ReturnType<typeof generarDatosWeb>} datosWeb
 * @returns {{ numFeeds: number, numEmpresas: number, bytes: number, bytesIndice: number }}
 */
function generarFeeds({ filas, porAnio, generadoEn }) {
  const fechasAlta = new Map(porAnio.flatMap(({ contratos }) => contratos).map(c => [c.id, c[CAMPO_FECHA_ALTA]]));
  const { ficheros, indice } = feedsWeb(filas, fechasAlta, { urlSitio: leerUrlSitio(), generadoEn });
  let bytes = 0;
  for (const { ruta, contenido } of ficheros) {
    const destino = path.join(SALIDA_FEEDS_DIR, ruta);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, contenido);
    bytes += Buffer.byteLength(contenido);
  }
  const bytesIndice = escribirJson(path.join(SALIDA_FEEDS_DIR, ARCHIVO_INDICE_FEEDS), indice);
  return { numFeeds: ficheros.length, numEmpresas: Object.keys(indice.empresas).length, bytes, bytesIndice };
}

/**
 * @returns {RegExpMatchArray} Línea de la og:url, su sangría y la URL
 * @throws {Error} Si la página no la tiene
 */
function buscarOgUrl(html, nombrePagina) {
  const coincidencia = html.match(PATRON_OG_URL);
  if (!coincidencia) throw new Error(`${nombrePagina}: no se encontró <meta property="og:url">`);
  return coincidencia;
}

/** URL pública del sitio, con barra final: la og:url de la portada. */
function leerUrlSitio() {
  const html = fs.readFileSync(path.join(WEB_DIR, PAGINA_INDICE), 'utf8');
  const [, , url] = buscarOgUrl(html, PAGINA_INDICE);
  return url.replace(/\/*$/, '/');
}

/** Locale con el formato de Open Graph (p. ej. es_ES). */
const localeOg = idioma => idioma.locale.replace('-', '_');

/** Etiquetas de la cabecera que dependen del idioma de la página. */
function etiquetasIdioma(urlSitio, idioma, pagina) {
  const urlEn = otro => urlPagina(urlSitio, otro, pagina);
  return [
    `<meta property="og:url" content="${urlPagina(urlSitio, idioma, pagina)}" />`,
    `<meta property="og:locale" content="${localeOg(idioma)}" />`,
    ...IDIOMAS.filter(otro => otro !== idioma)
      .map(otro => `<meta property="og:locale:alternate" content="${localeOg(otro)}" />`),
    ...(PAGINAS_SIN_CANONICAL.includes(pagina) ? [] : [`<link rel="canonical" href="${urlEn(idioma)}" />`]),
    ...alternativas(IDIOMAS, urlEn)
      .map(({ hreflang, url }) => `<link rel="alternate" hreflang="${hreflang}" href="${url}" />`),
  ];
}

function generarPagina(html, idioma, nombrePagina, urlSitio, preloadListados) {
  // Antes de las transformaciones, que adaptan su ruta a cada idioma
  const resultado = aplicarCambios(html.replace(MARCA_PRELOAD_LISTADOS, preloadListados),
    transformaciones(idioma), idioma, nombrePagina);
  const [lineaOgUrl, sangria] = buscarOgUrl(resultado, nombrePagina);
  const etiquetas = etiquetasIdioma(urlSitio, idioma, nombrePagina).map(etiqueta => sangria + etiqueta);
  return resultado.replace(lineaOgUrl, etiquetas.join('\n'));
}

/** Versión de un idioma de una página que solo redirige. */
function generarRedireccion(html, idioma, nombrePagina) {
  return aplicarCambios(html, transformacionesComunes(idioma), idioma, nombrePagina);
}

/** @param {string[]} porDefecto - Listados que se cargan al abrir la página */
function generarIdiomas(porDefecto) {
  const preloadListados = porDefecto.map(etiquetaPreload).join('\n  ');
  // La de error no tiene versión por idioma (ver generarBuscadores)
  const paginas = fs.readdirSync(WEB_DIR).filter(f => f.endsWith('.html') && f !== PAGINA_ERROR);
  const urlSitio = leerUrlSitio();
  for (const idioma of IDIOMAS) {
    const dirIdioma = path.join(SALIDA_DIR, idioma.ruta);
    fs.mkdirSync(dirIdioma, { recursive: true });
    for (const pagina of paginas) {
      const html = fs.readFileSync(path.join(WEB_DIR, pagina), 'utf8');
      const generada = PAGINAS_REDIRIGIDAS.includes(pagina)
        ? generarRedireccion(html, idioma, pagina)
        : generarPagina(html, idioma, pagina, urlSitio, preloadListados);
      fs.writeFileSync(path.join(dirIdioma, pagina), generada);
    }
  }
  return paginas;
}

/**
 * Escribe en _site/ el sitemap, robots.txt y la página de error.
 * @param {string[]} paginas - Ficheros .html de cada idioma
 * @param {ReturnType<typeof generarDatosWeb>} datosWeb
 * @returns {{ numUrls: number, bytes: number }} Del sitemap
 */
function generarBuscadores(paginas, { organismos, ayuntamientos, generadoEn }) {
  const urlSitio = leerUrlSitio();
  const { contenido, numUrls, bytes } = sitemapWeb({
    urlSitio, idiomas: IDIOMAS, paginas, organismos, ayuntamientos, generadoEn,
  });
  fs.writeFileSync(path.join(SALIDA_DIR, ARCHIVO_SITEMAP), contenido);
  fs.writeFileSync(path.join(SALIDA_DIR, ARCHIVO_ROBOTS), robotsWeb(urlSitio));
  const plantillaError = fs.readFileSync(path.join(WEB_DIR, PAGINA_ERROR), 'utf8');
  fs.writeFileSync(path.join(SALIDA_DIR, PAGINA_ERROR), paginaError(plantillaError, urlSitio));
  return { numUrls, bytes };
}

/**
 * Comprueba que el sitio generado no lleva NIF de persona física sin
 * enmascarar. Muestra los primeros, ya enmascarados.
 * @returns {number} Ficheros revisados
 * @throws {Error} Si encuentra alguno
 */
function comprobarPrivacidad() {
  const { ficheros, hallazgos } = buscarNifsEnCarpeta(SALIDA_DIR);
  if (hallazgos.length === 0) return ficheros;
  for (const { fichero, ruta, enmascarado } of hallazgos.slice(0, MAX_NIFS_MOSTRADOS)) {
    console.error(`   ${fichero}${ruta}: ${enmascarado}`);
  }
  throw new Error(`${path.relative(RAIZ, SALIDA_DIR)}/ lleva ${hallazgos.length} NIF de persona física sin enmascarar: ejecuta npm run resolve`);
}

function main() {
  const numJsons = copiarWebYDatos();
  const datosWeb = generarDatosWeb();
  const descargas = generarDescargas(datosWeb.porAnio, datosWeb.generadoEn);
  const contratos = datosWeb.porAnio.flatMap(anio => anio.contratos);
  const bytesCsvFichas =
    generarCsvDeFichas(datosWeb.fichasOrganismos, DIR_CSV_ORGANISMOS, contratos, c => c.organismo)
    + generarCsvDeFichas(datosWeb.fichasAyuntamientos, DIR_CSV_AYUNTAMIENTOS, contratos,
      c => ayuntamientoDeOrgano(c.organismo ?? ''));
  const feeds = generarFeeds(datosWeb);
  const paginas = generarIdiomas(datosWeb.porDefecto);
  const sitemap = generarBuscadores(paginas, datosWeb);
  const numRevisados = comprobarPrivacidad();

  console.log(`✅ Sitio generado en ${path.relative(RAIZ, SALIDA_DIR)}/`);
  console.log(`   Datos: ${numJsons} JSON copiados`);
  console.log(`   Datos web: ${datosWeb.numListados} listados, ${datosWeb.numTrozos} trozos de detalle (${(datosWeb.bytes / BYTES_POR_MB).toFixed(1)} MB)`);
  console.log(`   Resumen de la portada: ${(datosWeb.bytesResumen / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Resumen del ranking: ${(datosWeb.bytesResumenRanking / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Resumen de administraciones: ${(datosWeb.bytesAdministraciones / BYTES_POR_KB).toFixed(1)} KB; ` +
    `municipios de los órganos ${(datosWeb.bytesMunicipios / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Indicadores: ${(datosWeb.bytesIndicadores / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Completitud: ${(datosWeb.bytesCompletitud / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Organismos: ${datosWeb.numOrganismos} fichas; índice ${(datosWeb.bytesIndiceOrganismos / BYTES_POR_KB).toFixed(1)} KB, ` +
    `la mayor ${(datosWeb.bytesMayorOrganismo / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Ayuntamientos: ${datosWeb.ayuntamientos.length} fichas, ` +
    `${(datosWeb.bytesAyuntamientos / BYTES_POR_KB).toFixed(1)} KB; la mayor ${(datosWeb.bytesMayorAyuntamiento / BYTES_POR_KB).toFixed(1)} KB`);
  console.log(`   Descargas: ${descargas.numCsv} CSV y su índice, ${(descargas.bytes / BYTES_POR_MB).toFixed(1)} MB añadidos`);
  console.log(`   CSV de cada ficha: ${(bytesCsvFichas / BYTES_POR_MB).toFixed(1)} MB`);
  console.log(`   Feeds Atom: ${feeds.numFeeds} (${feeds.numEmpresas} de empresa), ` +
    `${(feeds.bytes / BYTES_POR_MB).toFixed(1)} MB; índice ${(feeds.bytesIndice / BYTES_POR_KB).toFixed(1)} KB`);
  for (const idioma of IDIOMAS) {
    console.log(`   /${idioma.ruta}: ${paginas.join(', ')}`);
  }
  console.log(`   Sitemap: ${sitemap.numUrls} URLs, ${(sitemap.bytes / BYTES_POR_KB).toFixed(1)} KB; robots.txt y 404.html`);
  console.log(`   Privacidad: ningún NIF de persona física sin enmascarar en ${numRevisados} ficheros`);
}

main();
