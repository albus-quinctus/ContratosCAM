/**
 * src/web/js/datos.js
 *
 * Carga de los datos estáticos de ContratosCAM, compartida por index.html
 * (app.js) y ranking.html (ranking.js). Los contratos se cargan por años:
 * al abrir la página, los más recientes, y el resto al marcarlos en el
 * selector de años. De cada año se carga el listado (lo que necesitan la
 * tabla, los filtros y el ranking), que viene por columnas y sin el objeto de
 * los contratos; los objetos son un fichero aparte, que se pide cuando hacen
 * falta (ver cargarObjetos). El resto de campos de un contrato (detalle) se
 * pide en trozos solo al abrir su ficha o exportar el CSV.
 *
 * Los cálculos sobre los contratos (importes, periodo, concentración) están en
 * js/calculos.js, que la página carga antes que este archivo.
 *
 * Si los contratos no se pueden cargar, no se inventan datos: la página
 * muestra un mensaje de error en la tabla (ver mostrarErrorCarga).
 */

;(function () {
'use strict';

// Cálculos que se exponen también en DatosCAM
const {
  importeSumable, resumenImportes, claveEntidad, participaciones, concentracionAdjudicado, periodoReciente,
  filasDeColumnas, completarFilas, VISTAS_IMPORTE, plazoAbierto,
} = window.CalculosCAM;

// Rutas posibles a cada JSON (se prueban en orden)
// - Producción (GitHub Pages): data/ está en la raíz del sitio (también desde /en/)
// - Desarrollo local (serve desde raíz): data/ está en la raíz del proyecto
//
// Los datos de los contratos los genera scripts/build-web.js (formato en
// scripts/lib/datos-web.js); indice.json dice qué listados y trozos de detalle
// hay. Esta ruta debe coincidir con RUTA_DATOS_WEB de esa librería (lo
// comprueba scripts/_qa-datos-web.js).
const RUTA_DATOS_WEB = 'data/web/';
const DATOS_WEB_DIRS = Object.freeze([
  window.I18n.urlRaiz + RUTA_DATOS_WEB,
  '/' + RUTA_DATOS_WEB,
]);
const INDICE_ARCHIVO = 'indice.json';
// Versión del formato de los listados y sus objetos, y resúmenes de la portada
// y del ranking, junto al índice. Nombres y versiones deben coincidir con los de
// scripts/lib/datos-web.js (lo comprueba scripts/_qa-datos-web.js).
const VERSION_LISTADO = 2;
const ARCHIVO_RESUMEN = 'resumen.json';
const VERSION_RESUMEN = 3;
const ARCHIVO_RESUMEN_RANKING = 'resumen-ranking.json';
const VERSION_RESUMEN_RANKING = 2;
// Resumen de las administraciones y municipio de cada órgano municipal, junto
// al índice. Nombres y versiones deben coincidir con los de
// scripts/lib/datos-web.js (lo comprueba scripts/_qa-administraciones.js).
const ARCHIVO_RESUMEN_ADMINISTRACIONES = 'resumen-administraciones.json';
const VERSION_RESUMEN_ADMINISTRACIONES = 1;
const ARCHIVO_MUNICIPIOS_ORGANOS = 'municipios-organos.json';
const VERSION_MUNICIPIOS_ORGANOS = 1;
// Completitud de los datos, junto al índice. Nombre y versión deben coincidir
// con ARCHIVO_COMPLETITUD y VERSION_COMPLETITUD de scripts/lib/datos-web.js (lo
// comprueba scripts/_qa-datos-web.js).
const ARCHIVO_COMPLETITUD = 'completitud.json';
const VERSION_COMPLETITUD = 1;
// Fichas de los organismos, en su carpeta junto al índice. Carpeta, índice y
// versión deben coincidir con DIR_ORGANISMOS, ARCHIVO_INDICE_ORGANISMOS y
// VERSION_ORGANISMOS de scripts/lib/datos-web.js (lo comprueba
// scripts/_qa-datos-web.js).
const DIR_ORGANISMOS = 'organismos/';
const ARCHIVO_INDICE_ORGANISMOS = 'indice.json';
const VERSION_ORGANISMOS = 6;
// Fichas de los ayuntamientos, como las de los organismos (mismas constantes en
// scripts/lib/datos-web.js)
const DIR_AYUNTAMIENTOS = 'ayuntamientos/';
const ARCHIVO_INDICE_AYUNTAMIENTOS = 'indice.json';
const VERSION_AYUNTAMIENTOS = 2;
// Descargas de la página de datos, fuera de la carpeta de los datos de la web.
// Carpeta, índice y versión deben coincidir con RUTA_DESCARGAS,
// ARCHIVO_INDICE_DESCARGAS y VERSION_DESCARGAS de scripts/lib/datos-web.js (lo
// comprueba scripts/_qa-datos-web.js).
const RUTA_DESCARGAS = 'data/descargas/';
const ARCHIVO_INDICE_DESCARGAS = 'indice.json';
const VERSION_DESCARGAS = 1;
const INDICE_DESCARGAS_URLS = Object.freeze([
  window.I18n.urlRaiz + RUTA_DESCARGAS + ARCHIVO_INDICE_DESCARGAS,
  '/' + RUTA_DESCARGAS + ARCHIVO_INDICE_DESCARGAS,
]);
// Carpetas, dentro de la de descargas, de los CSV de cada ficha. Las mismas que
// DIR_CSV_ORGANISMOS y DIR_CSV_AYUNTAMIENTOS de scripts/lib/datos-web.js (lo
// comprueba scripts/_qa-datos-web.js)
const DIR_CSV_ORGANISMOS = 'organismos/';
const DIR_CSV_AYUNTAMIENTOS = 'ayuntamientos/';
const EXTENSION_CSV = '.csv';
// Feeds Atom de los contratos nuevos. Carpeta, ficheros, índice y versión deben
// coincidir con los de scripts/lib/feeds-web.js (lo comprueba
// scripts/_qa-datos-web.js).
const RUTA_FEEDS = 'data/feeds/';
const DIR_FEEDS_ORGANISMOS = 'organismos/';
const DIR_FEEDS_EMPRESAS = 'empresas/';
const DIR_FEEDS_AYUNTAMIENTOS = 'ayuntamientos/';
const ARCHIVO_INDICE_FEEDS = 'indice.json';
const ARCHIVO_FEED_GLOBAL = 'contratos.xml';
const VERSION_FEEDS = 1;
const INDICE_FEEDS_URLS = Object.freeze([
  window.I18n.urlRaiz + RUTA_FEEDS + ARCHIVO_INDICE_FEEDS,
  '/' + RUTA_FEEDS + ARCHIVO_INDICE_FEEDS,
]);
// El id de un organismo es el nombre de su fichero de cifras, sin la extensión
const EXTENSION_DATOS = /\.json$/;
const EXTENSION_FEED = '.xml';
const META_URLS = Object.freeze([
  window.I18n.urlRaiz + 'data/processed/meta.json',
  '/data/processed/meta.json',
]);

/**
 * Devuelve el primer JSON que cumpla `esValido` de entre las URLs dadas.
 * @param {string[]} urls
 * @param {(json: *) => boolean} esValido
 * @returns {Promise<{url: string, json: *}|null>} URL que ha respondido y su JSON, o null si ninguna responde
 */
async function cargarPrimeraUrl(urls, esValido) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      if (esValido(json)) return { url, json };
    } catch {
      // Intentar la siguiente URL
    }
  }
  return null;
}

// Índice de contratos ya pedido (se pide una sola vez por página)
let indicePedido = null;

// Listados y trozos de detalle ya pedidos (su promesa), por ruta
const peticionesPorArchivo = new Map();

// De dónde salió cada contrato del listado: su entrada del índice y su
// posición en el listado de ese año (ver cargarDetalle)
const ubicaciones = new WeakMap();

// Marca de cada listado cargado y listados cuyos contratos ya tienen objeto,
// por la ruta del listado
const marcas = new Map();
const conObjetos = new Set();

// Contratos completos a los que les falta el objeto porque no se ha podido cargar
const completosSinObjeto = new WeakSet();

/**
 * Busca el índice de los datos de la web en las rutas posibles.
 * @returns {Promise<{dir: string, indice: object}>} Carpeta donde está y su contenido
 * @throws {Error} Si no se encuentra el índice o no tiene ficheros
 */
function cargarIndice() {
  if (!indicePedido) {
    indicePedido = cargarPrimeraUrl(
      DATOS_WEB_DIRS.map(dir => dir + INDICE_ARCHIVO),
      json => Array.isArray(json && json.archivos) && json.archivos.length > 0
        && Array.isArray(json.porDefecto) && Number.isInteger(json.tamanoTrozo))
      .then(encontrado => {
        if (!encontrado) throw new Error('No se encontró el índice de contratos');
        return { dir: encontrado.url.slice(0, -INDICE_ARCHIVO.length), indice: encontrado.json };
      });
  }
  return indicePedido;
}

/**
 * Ficheros del índice que se cargan por defecto (los de `indice.porDefecto`,
 * ver scripts/lib/datos-web.js).
 * @param {object} indice
 * @returns {Array<{anio: string|null, archivo: string, total: number}>}
 */
function archivosPorDefecto(indice) {
  const porDefecto = new Set(indice.porDefecto);
  return indice.archivos.filter(a => porDefecto.has(a.archivo));
}

/**
 * Carga un resumen precalculado: lo que se pinta para los años por defecto
 * sin filtros, antes de bajar sus listados.
 * @param {string} archivo
 * @param {number} version
 * @param {(json: object) => boolean} completo - Si trae lo que se va a pintar
 * @returns {Promise<object|null>} null si no está disponible o no tiene el formato esperado
 */
async function cargarResumenDe(archivo, version, completo) {
  let dir;
  try {
    ({ dir } = await cargarIndice());
  } catch {
    // Sin índice no hay resumen; el error lo muestra la carga de los contratos
    return null;
  }
  const encontrado = await cargarPrimeraUrl([dir + archivo],
    json => Boolean(json) && json.version === version && Array.isArray(json.marcas) && completo(json));
  return encontrado && encontrado.json;
}

/** @returns {Promise<object|null>} Resumen de la portada */
function cargarResumen() {
  return cargarResumenDe(ARCHIVO_RESUMEN, VERSION_RESUMEN,
    json => Boolean(json.cifras && json.graficas) && Array.isArray(json.primeraPagina));
}

/** @returns {Promise<object|null>} Resumen del ranking */
function cargarResumenRanking() {
  return cargarResumenDe(ARCHIVO_RESUMEN_RANKING, VERSION_RESUMEN_RANKING,
    json => Boolean(json.totales && json.nota) && Array.isArray(json.filas));
}

/** @returns {Promise<object|null>} Resumen de las administraciones */
function cargarResumenAdministraciones() {
  return cargarResumenDe(ARCHIVO_RESUMEN_ADMINISTRACIONES, VERSION_RESUMEN_ADMINISTRACIONES,
    json => Array.isArray(json.bloques));
}

/**
 * @returns {Promise<Object<string, string>>} Municipio de cada órgano municipal, por su nombre
 * @throws {Error} Si no se puede cargar o no tiene el formato esperado
 */
async function cargarMunicipiosDeOrganos() {
  const { dir } = await cargarIndice();
  const encontrado = await cargarPrimeraUrl([dir + ARCHIVO_MUNICIPIOS_ORGANOS],
    json => Boolean(json) && json.version === VERSION_MUNICIPIOS_ORGANOS && Boolean(json.organos));
  if (!encontrado) throw new Error('No se pudo cargar el municipio de cada órgano');
  return encontrado.json.organos;
}

// Dónde están las fichas de cada clase, sus feeds y su índice (`lista` es la
// clave del índice con sus nombres)
const FICHAS = Object.freeze({
  organismo: Object.freeze({
    dir: DIR_ORGANISMOS, indice: ARCHIVO_INDICE_ORGANISMOS, version: VERSION_ORGANISMOS,
    lista: 'organismos', dirFeeds: DIR_FEEDS_ORGANISMOS, dirCsv: DIR_CSV_ORGANISMOS,
  }),
  ayuntamiento: Object.freeze({
    dir: DIR_AYUNTAMIENTOS, indice: ARCHIVO_INDICE_AYUNTAMIENTOS, version: VERSION_AYUNTAMIENTOS,
    lista: 'ayuntamientos', dirFeeds: DIR_FEEDS_AYUNTAMIENTOS, dirCsv: DIR_CSV_AYUNTAMIENTOS,
  }),
});

/**
 * @param {(typeof FICHAS)[keyof typeof FICHAS]} clase
 * @param {string} archivo
 * @param {(json: object) => boolean} completo - Si trae lo que se va a pintar
 * @returns {Promise<object>}
 * @throws {Error} Si no se puede cargar o no tiene el formato esperado
 */
async function pedirFicha(clase, archivo, completo) {
  const { dir } = await cargarIndice();
  const encontrado = await cargarPrimeraUrl([dir + clase.dir + archivo],
    json => Boolean(json) && json.version === clase.version && completo(json));
  if (!encontrado) throw new Error(`No se pudieron cargar las cifras de ${clase.lista}`);
  return encontrado.json;
}

/**
 * @param {(typeof FICHAS)[keyof typeof FICHAS]} clase
 * @returns {Promise<Array<{ nombre: string, archivo: string }>>} Las fichas que hay
 */
async function cargarIndiceFichas(clase) {
  const indice = await pedirFicha(clase, clase.indice, json => Array.isArray(json[clase.lista]));
  return indice[clase.lista];
}

/**
 * Carga las cifras de una ficha (ver resumenOrganismosWeb y
 * resumenAyuntamientosWeb en scripts/lib/datos-web.js): busca su fichero en el
 * índice.
 * @param {(typeof FICHAS)[keyof typeof FICHAS]} clase
 * @param {string} nombre
 * @returns {Promise<object|null>} Sus cifras, con la URL de su feed en `feed` y
 *   la de su CSV en `csv`; null si no hay ninguna con ese nombre
 * @throws {Error} Si no se puede cargar o no tiene el formato esperado
 */
async function cargarFicha(clase, nombre) {
  const entrada = (await cargarIndiceFichas(clase)).find(e => e.nombre === nombre);
  if (!entrada) return null;
  const cifras = await pedirFicha(clase, entrada.archivo, json => Boolean(json.importes));
  const feed = entrada.archivo.replace(EXTENSION_DATOS, EXTENSION_FEED);
  const csv = entrada.archivo.replace(EXTENSION_DATOS, EXTENSION_CSV);
  return {
    ...cifras,
    feed: window.I18n.urlRaiz + RUTA_FEEDS + clase.dirFeeds + feed,
    csv: window.I18n.urlRaiz + RUTA_DESCARGAS + clase.dirCsv + csv,
  };
}

/** Ver cargarFicha */
const cargarOrganismo = nombre => cargarFicha(FICHAS.organismo, nombre);
/** Ver cargarFicha */
const cargarAyuntamiento = municipio => cargarFicha(FICHAS.ayuntamiento, municipio);

/** @returns {Promise<string[]>} Los municipios con ficha, por orden alfabético */
async function cargarMunicipios() {
  return (await cargarIndiceFichas(FICHAS.ayuntamiento)).map(entrada => entrada.nombre);
}

// Índice de los feeds de empresa ya pedido (una sola vez por página)
let indiceFeedsPedido = null;

/**
 * @param {string} clave - La de la empresa en el ranking
 * @returns {Promise<string|null>} URL de su feed; null si no tiene o no se puede saber
 */
async function cargarFeedEmpresa(clave) {
  indiceFeedsPedido ??= cargarPrimeraUrl(INDICE_FEEDS_URLS,
    json => Boolean(json) && json.version === VERSION_FEEDS && Boolean(json.empresas));
  const encontrado = await indiceFeedsPedido;
  if (!encontrado || !Object.hasOwn(encontrado.json.empresas, clave)) return null;
  return window.I18n.urlRaiz + RUTA_FEEDS + DIR_FEEDS_EMPRESAS + encontrado.json.empresas[clave];
}

/**
 * @param {{archivos: string[], marcas: string[], generadoEn: string|null}} resumen
 * @param {Array<{archivo: string, marca: string}>} marcadas - Entradas del índice marcadas
 * @param {string} [generadoEn] - meta.generado_en; sin él no se compara la fecha
 * @returns {boolean} true si resume justo esos listados (los cargados o, si aún
 *   no han llegado, los del índice) con la misma fecha de datos
 */
function resumeListados(resumen, marcadas, generadoEn) {
  return (!generadoEn || resumen.generadoEn === generadoEn)
    && resumen.archivos.length === marcadas.length
    && marcadas.every((entrada, i) => entrada.archivo === resumen.archivos[i]
      && (marcaDe(entrada) ?? entrada.marca) === resumen.marcas[i]);
}

/**
 * Carga la completitud de los datos (ver completitudWeb en
 * scripts/lib/datos-web.js).
 * @returns {Promise<object|null>} null si no está disponible o no tiene el formato esperado
 */
async function cargarCompletitud() {
  let dir;
  try {
    ({ dir } = await cargarIndice());
  } catch {
    return null;
  }
  const encontrado = await cargarPrimeraUrl([dir + ARCHIVO_COMPLETITUD],
    json => Boolean(json) && json.version === VERSION_COMPLETITUD
      && Boolean(json.total) && Array.isArray(json.tabla) && Array.isArray(json.porAnio));
  return encontrado && encontrado.json;
}

/**
 * Carga el índice de las descargas (ver indiceDescargas en
 * scripts/lib/datos-web.js).
 * @returns {Promise<object|null>} null si no está disponible o no tiene el formato esperado
 */
async function cargarDescargas() {
  const encontrado = await cargarPrimeraUrl(INDICE_DESCARGAS_URLS,
    json => Boolean(json) && json.version === VERSION_DESCARGAS && Array.isArray(json.archivos));
  return encontrado && encontrado.json;
}

/**
 * @param {string} url
 * @param {RequestInit} [opciones]
 * @returns {Promise<*>} El JSON
 * @throws {Error} Si falla la descarga
 */
async function descargarJson(url, opciones) {
  const res = await fetch(url, opciones);
  if (!res.ok) throw new Error(`No se pudo cargar ${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Pide un fichero de datos. Cada fichero se pide una sola vez: se guarda su
 * promesa, así que pedirlo de nuevo (o a la vez) no lo descarga otra vez.
 * @param {string} dir - Carpeta de los datos (la del índice)
 * @param {string} archivo - Ruta del fichero dentro de esa carpeta
 * @param {(json: *) => *} [alLlegar] - Transforma el JSON recibido (se guarda ya transformado)
 * @returns {Promise<*>}
 * @throws {Error} Si falla la descarga
 */
function pedirArchivo(dir, archivo, alLlegar = json => json) {
  if (!peticionesPorArchivo.has(archivo)) {
    const pedido = descargarJson(dir + archivo).then(alLlegar);
    // Si falla, se podrá volver a pedir
    pedido.catch(() => peticionesPorArchivo.delete(archivo));
    peticionesPorArchivo.set(archivo, pedido);
  }
  return peticionesPorArchivo.get(archivo);
}

/**
 * @param {object} datos - Fichero del listado o de sus objetos
 * @param {string} archivo
 * @throws {Error} Si no tiene el formato esperado
 */
function comprobarFormato(datos, archivo) {
  if (datos.version !== VERSION_LISTADO) throw new Error(`${archivo}: formato no esperado`);
}

/**
 * Un fichero de otra publicación que la esperada puede ser una copia anterior
 * que guarda el navegador: se vuelve a pedir una vez sin usarla.
 * @param {string} url
 * @param {{marca: string}} recibidos
 * @param {string} marca - La esperada
 * @returns {Promise<object>} Lo recibido o lo que responda la nueva petición
 */
async function deLaPublicacion(url, recibidos, marca) {
  return recibidos.marca === marca ? recibidos : descargarJson(url, { cache: 'reload' });
}

/**
 * Carga el listado de un año y anota de dónde sale cada contrato para poder
 * pedir luego su objeto y su detalle. Si no es de la publicación del índice, se
 * vuelve a pedir: con una copia anterior no casaría con sus objetos. Vale lo que
 * responda, porque el anticuado puede ser el índice.
 * @param {{archivo: string, marca: string}} entrada - Entrada del índice
 * @returns {Promise<object[]>}
 */
async function cargarListado(entrada) {
  const { dir } = await cargarIndice();
  return pedirArchivo(dir, entrada.archivo, async recibidos => {
    const datos = await deLaPublicacion(dir + entrada.archivo, recibidos, entrada.marca);
    comprobarFormato(datos, entrada.archivo);
    const filas = filasDeColumnas(datos);
    filas.forEach((contrato, posicion) => ubicaciones.set(contrato, { entrada, posicion }));
    marcas.set(entrada.archivo, datos.marca);
    return filas;
  });
}

/**
 * Carga los listados de contratos de los ficheros del índice indicados.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice
 * @returns {Promise<Array>}
 * @throws {Error} Si falla algún fichero
 */
async function cargarContratos(archivos) {
  const porArchivo = await Promise.all(archivos.map(cargarListado));
  return porArchivo.flat();
}

/**
 * @param {{archivo: string}} entrada - Entrada del índice
 * @returns {string|undefined} Marca del listado cargado
 */
function marcaDe(entrada) {
  return marcas.get(entrada.archivo);
}

/**
 * Pone el objeto a los contratos del listado de un año. Las posiciones de los
 * dos ficheros solo se corresponden si son de la misma publicación (la misma
 * marca); si el navegador tiene guardado uno anterior, se vuelve a pedir.
 * @param {{archivo: string, objeto: string}} entrada - Entrada del índice
 * @returns {Promise<void>}
 */
async function cargarObjetosDe(entrada) {
  const filas = await cargarListado(entrada);
  const { dir } = await cargarIndice();
  await pedirArchivo(dir, entrada.objeto, async recibidos => {
    const datos = await deLaPublicacion(dir + entrada.objeto, recibidos, marcaDe(entrada));
    comprobarFormato(datos, entrada.objeto);
    if (datos.marca !== marcaDe(entrada)) throw new Error(`${entrada.objeto} no es de la misma publicación que su listado`);
    completarFilas(filas, datos);
    conObjetos.add(entrada.archivo);
  });
}

/**
 * Pone el objeto (contrato.objeto) a los contratos de unos años. Se pide una
 * sola vez por año.
 * @param {Array<{archivo: string, objeto: string}>} archivos - Entradas del índice
 * @returns {Promise<void>}
 * @throws {Error} Si falla algún fichero
 */
async function cargarObjetos(archivos) {
  await Promise.all(archivos.map(cargarObjetosDe));
}

/**
 * @param {Array<{archivo: string}>} archivos - Entradas del índice
 * @returns {boolean} Si los contratos de esos años ya tienen su objeto
 */
function hayObjetos(archivos) {
  return archivos.every(entrada => conObjetos.has(entrada.archivo));
}

/**
 * Carga el contrato completo: su listado, su objeto y los campos del detalle,
 * que se piden en el trozo donde está (un trozo se pide una sola vez aunque lo
 * necesiten varios contratos). Si solo falla el objeto, el contrato llega sin
 * él (ver faltaObjeto).
 * @param {object} contrato - Contrato del listado devuelto por cargarSeleccion
 * @returns {Promise<object>}
 * @throws {Error} Si el contrato no viene del listado, o no se puede cargar su trozo o no está en él
 */
async function cargarDetalle(contrato) {
  const ubicacion = ubicaciones.get(contrato);
  if (!ubicacion) throw new Error(`El contrato ${contrato.id} no viene de un listado cargado`);
  const { dir, indice } = await cargarIndice();
  const trozo = ubicacion.entrada.detalle[Math.floor(ubicacion.posicion / indice.tamanoTrozo)];
  if (!trozo) throw new Error(`No hay trozo de detalle para ${contrato.id} en ${ubicacion.entrada.archivo}`);
  const [detalle, objetos] = await Promise.allSettled(
    [pedirArchivo(dir, trozo), cargarObjetos([ubicacion.entrada])]);
  if (detalle.status === 'rejected') throw detalle.reason;
  const detalles = detalle.value;
  if (!Object.hasOwn(detalles, contrato.id)) throw new Error(`${trozo} no tiene el contrato ${contrato.id}`);
  const completo = { ...contrato, ...detalles[contrato.id] };
  if (objetos.status === 'fulfilled') return completo;
  console.error(objetos.reason);
  completosSinObjeto.add(completo);
  return completo;
}

/**
 * @param {object} completo - Contrato devuelto por cargarDetalle
 * @returns {boolean} Si su objeto no se ha podido cargar
 */
function faltaObjeto(completo) {
  return completosSinObjeto.has(completo);
}

/**
 * Entrada del índice de la que salió un contrato del listado.
 * @param {object} contrato - Contrato del listado devuelto por cargarSeleccion
 * @returns {object|null} null si no viene de un listado cargado
 */
function entradaDe(contrato) {
  return ubicaciones.get(contrato)?.entrada ?? null;
}

/**
 * Carga los contratos completos de varios contratos del listado.
 * @param {object[]} contratos
 * @returns {Promise<object[]>} Los contratos completos, en el mismo orden
 * @throws {Error} Si falla alguno (ver cargarDetalle)
 */
function cargarDetalles(contratos) {
  return Promise.all(contratos.map(cargarDetalle));
}

// Número de la última selección de años pedida (ver cargarSeleccion)
let ultimaSeleccion = 0;

/**
 * Carga los contratos de una selección de años. Si mientras se descargan se
 * pide otra selección, esta ya no vale y devuelve null.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice
 * @returns {Promise<Array|null>}
 * @throws {Error} Si falla algún fichero
 */
async function cargarSeleccion(archivos) {
  const seleccion = ++ultimaSeleccion;
  const contratos = await cargarContratos(archivos);
  return seleccion === ultimaSeleccion ? contratos : null;
}

/**
 * Pide los listados en cuanto llega el índice, sin esperar al resto de la
 * página; cargarSeleccion reutiliza después esas peticiones.
 * @param {(indice: object) => Array<{archivo: string}>} elegir - Entradas del índice que se van a cargar
 */
function adelantarListados(elegir) {
  cargarIndice()
    .then(({ indice }) => cargarContratos(elegir(indice)))
    // El error lo muestra cargarSeleccion, que vuelve a pedir lo que haya fallado
    .catch(() => {});
}

/**
 * Carga los metadatos de la última actualización.
 * @returns {Promise<object|null>} Metadatos o null si no están disponibles
 */
async function cargarMeta() {
  const encontrado = await cargarPrimeraUrl(META_URLS, () => true);
  return encontrado && encontrado.json;
}

/**
 * Número de columnas de una tabla, según su cabecera (para los colspan).
 * @param {HTMLTableSectionElement} tbody
 * @returns {number}
 */
function columnasTabla(tbody) {
  return tbody.closest('table').tHead.rows[0].cells.length;
}

/**
 * Sustituye el contenido de la tabla por un mensaje de error de carga.
 * Requiere las traducciones cargadas (window.I18n.listo).
 */
function mostrarErrorCarga() {
  const { t } = window.I18n;
  document.getElementById('results-count').textContent = t('comun.datosNoDisponibles');
  const tbody = document.getElementById('tabla-body');
  tbody.innerHTML =
    '<tr><td colspan="' + columnasTabla(tbody) + '"><div class="empty-state">' +
    '<p></p>' +
    '</div></td></tr>';
  tbody.querySelector('.empty-state p').textContent = t('comun.errorCargaDatos');
}

/**
 * Carga los contratos de los años marcados en el selector de años, mostrando
 * que se están cargando o, si falla, el error de carga.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice marcadas
 * @param {(contratos: Array, marcadas: Array<object>) => void} alCargar - Recibe los contratos
 *   cargados y las entradas marcadas
 * @param {{ alEmpezar?: () => void, alFallar?: () => void }} avisos - Ver montarSelectorAnios
 */
async function cargarAniosMarcados(archivos, alCargar, { alEmpezar, alFallar }) {
  document.getElementById('results-count').textContent = window.I18n.t('comun.cargandoDatos');
  alEmpezar?.();
  let contratos;
  try {
    contratos = await cargarSeleccion(archivos);
  } catch (err) {
    console.error(err);
    mostrarErrorCarga();
    alFallar?.();
    return;
  }
  // Si se ha marcado otra selección mientras tanto, se descarta esta
  if (contratos) alCargar(contratos, archivos);
}

/**
 * Monta el selector de años: una casilla por fichero del índice (marcadas las
 * de archivosPorDefecto) y el botón "Todos". No deja desmarcar el último año.
 * Al cambiar los años marcados, carga sus contratos y se los pasa a alCargar.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} indice
 * @param {(contratos: Array, marcadas: Array<object>) => void} alCargar - Recibe los contratos
 *   de los años marcados y sus entradas del índice
 * @param {{ alEmpezar?: () => void, alFallar?: () => void }} [avisos] - Al empezar a cargar otra
 *   selección y si falla
 * @returns {Array} Entradas del índice marcadas al empezar
 */
function montarSelectorAnios(indice, alCargar, avisos = {}) {
  const { t } = window.I18n;
  const contenedor = document.getElementById('selector-anios-casillas');
  const porDefecto = new Set(archivosPorDefecto(indice).map(a => a.archivo));

  contenedor.innerHTML = '';
  const casillas = indice.archivos.map(entrada => {
    const casilla = document.createElement('input');
    casilla.type = 'checkbox';
    casilla.checked = porDefecto.has(entrada.archivo);
    const etiqueta = document.createElement('label');
    etiqueta.className = 'anio-chip';
    etiqueta.title = t('anios.contratos', { count: entrada.total });
    etiqueta.append(casilla, entrada.anio || t('anios.sinFecha'));
    contenedor.appendChild(etiqueta);
    return casilla;
  });
  const marcadas = () => indice.archivos.filter((_, i) => casillas[i].checked);

  casillas.forEach(casilla => casilla.addEventListener('change', () => {
    if (marcadas().length === 0) {
      casilla.checked = true;
      return;
    }
    cargarAniosMarcados(marcadas(), alCargar, avisos);
  }));
  document.getElementById('btn-todos-anios').addEventListener('click', () => {
    if (casillas.every(c => c.checked)) return;
    casillas.forEach(c => { c.checked = true; });
    cargarAniosMarcados(marcadas(), alCargar, avisos);
  });

  return marcadas();
}

/**
 * Indica en la metodología el periodo que cubren los datos publicados.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} indice
 */
function mostrarPeriodo(indice) {
  const el = document.getElementById('sobre-periodo');
  const anios = indice.archivos.map(a => a.anio).filter(Boolean).sort();
  if (!el || anios.length === 0) return;
  el.textContent = window.I18n.t('sobre.periodo', { desde: anios[0], hasta: anios[anios.length - 1] });
}

// Primer año desde el que la Comunidad (consejerías y SERMAS) tiene una
// presencia comparable en los datos; antes casi no aparece
const ANIO_COBERTURA_COMUNIDAD = 2024;

// Hasta cuántos años se enumeran en un texto; con más, se indica el intervalo
const MAX_ANIOS_ENUMERADOS = 3;

// Textos del periodo al que se refieren unas cifras (ver textoAnios)
const CLAVES_PERIODO = Object.freeze({
  sinAnio: 'cobertura.periodoSinFecha',
  lista: 'cobertura.periodo',
  intervalo: 'cobertura.periodoIntervalo',
});

/**
 * Texto sobre los años de unas cifras, con los años enumerados o, si son
 * muchos, como intervalo.
 * @param {Array<string|null>} anios - null: contratos sin fecha, que no se nombran
 * @param {{ sinAnio: string, lista: string, intervalo: string }} claves - Textos de cada caso
 * @returns {string}
 */
function textoAnios(anios, claves) {
  const conAnio = anios.filter(Boolean).sort();
  if (conAnio.length === 0) return window.I18n.t(claves.sinAnio);
  if (conAnio.length > MAX_ANIOS_ENUMERADOS) {
    return window.I18n.t(claves.intervalo, { desde: conAnio[0], hasta: conAnio[conAnio.length - 1] });
  }
  const lista = new Intl.ListFormat(window.I18n.locale, { type: 'conjunction' }).format(conAnio);
  return window.I18n.t(claves.lista, { anios: lista });
}

/**
 * Aviso de lo que casi no está en los datos.
 * @param {string|null} menoresDesde - Del índice: primera fecha de un contrato menor
 * @returns {string}
 */
function textoAvisoCobertura(menoresDesde) {
  const anio = ANIO_COBERTURA_COMUNIDAD;
  if (!menoresDesde) return window.I18n.t('cobertura.avisoSinMenores', { anio });
  const mes = new Intl.DateTimeFormat(window.I18n.locale, { month: 'long', year: 'numeric' })
    .format(new Date(menoresDesde + 'T00:00:00'));
  return window.I18n.t('cobertura.aviso', { anio, mes });
}

/**
 * Escribe, junto a unas cifras, el periodo al que se refieren y el aviso de
 * cobertura.
 * @param {Array<string|null>} anios - Los de las cifras
 * @param {string|null} menoresDesde - Ver textoAvisoCobertura
 */
function mostrarCobertura(anios, menoresDesde) {
  document.getElementById('cobertura-texto').textContent =
    textoAnios(anios, CLAVES_PERIODO) + ' ' + textoAvisoCobertura(menoresDesde);
}

/**
 * Opciones del filtro de UTEs, compartidas por index.html y ranking.html. La
 * primera es la de por defecto; el valor '' significa "sin filtrar", como en
 * el resto de filtros.
 * @type {ReadonlyArray<{ valor: string, clave: string, admite: (esUte: boolean) => boolean }>}
 */
const OPCIONES_FILTRO_UTE = Object.freeze([
  { valor: '', clave: 'filtros.uteIncluir', admite: () => true },
  { valor: 'solo', clave: 'filtros.uteSolo', admite: esUte => esUte },
  { valor: 'excluir', clave: 'filtros.uteExcluir', admite: esUte => !esUte },
]);

// Valor del filtro de UTEs cuando no se ha elegido nada
const FILTRO_UTE_POR_DEFECTO = OPCIONES_FILTRO_UTE[0].valor;

/**
 * Opciones del filtro por plazo de presentación de ofertas (portada). La
 * primera es la de por defecto, sin filtrar.
 * @type {ReadonlyArray<{ valor: string, clave: string, admite: (c: object, hoy: string) => boolean }>}
 */
const OPCIONES_FILTRO_PLAZO = Object.freeze([
  { valor: '', clave: 'filtros.plazoTodos', admite: () => true },
  { valor: 'abierto', clave: 'filtros.plazoAbierto', admite: plazoAbierto },
]);

// Valor del filtro que deja las licitaciones abiertas
const FILTRO_PLAZO_ABIERTO = OPCIONES_FILTRO_PLAZO[1].valor;

/**
 * @param {string} valor - Valor elegido en el selector
 * @param {object} c - Contrato del listado
 * @param {string} hoy - AAAA-MM-DD
 * @returns {boolean} Si el contrato pasa el filtro por plazo
 */
function admiteFiltroPlazo(valor, c, hoy) {
  return OPCIONES_FILTRO_PLAZO.find(opcion => opcion.valor === valor).admite(c, hoy);
}

/**
 * Rellena un selector con unas opciones traducidas.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {string} id - Id del <select>
 * @param {ReadonlyArray<{ valor: string, clave: string }>} opciones
 */
function poblarOpciones(id, opciones) {
  const select = document.getElementById(id);
  select.innerHTML = '';
  for (const { valor, clave } of opciones) {
    const opt = document.createElement('option');
    opt.value = valor;
    opt.textContent = window.I18n.t(clave);
    select.appendChild(opt);
  }
}

/**
 * Rellena el selector del filtro de UTEs con sus opciones traducidas.
 * @param {string} id - Id del <select>
 */
function poblarFiltroUte(id) {
  poblarOpciones(id, OPCIONES_FILTRO_UTE);
}

/**
 * Rellena el selector del filtro por plazo con sus opciones traducidas.
 * @param {string} id - Id del <select>
 */
function poblarFiltroPlazo(id) {
  poblarOpciones(id, OPCIONES_FILTRO_PLAZO);
}

/**
 * Indica si una entrada pasa el filtro de UTEs.
 * @param {string} valor - Valor elegido en el selector
 * @param {boolean} esUte - Si la entrada es una UTE
 * @returns {boolean}
 */
function admiteFiltroUte(valor, esUte) {
  return OPCIONES_FILTRO_UTE.find(opcion => opcion.valor === valor).admite(Boolean(esUte));
}

// ─────────────────────────────────────────────────────────────────────────────
// Importes: marcas y vista (ver scripts/lib/marcas-importe.js y datos.html)
// ─────────────────────────────────────────────────────────────────────────────

// Apartado de datos.html que explica cómo leer las cifras, y prefijo del ancla
// de cada aviso de importe dentro de él
const PAGINA_CIFRAS = 'datos.html';
const ANCLA_COMO_LEER_CIFRAS = 'como-leer-cifras';
const URL_COMO_LEER_CIFRAS = PAGINA_CIFRAS + '#' + ANCLA_COMO_LEER_CIFRAS;
const ANCLA_ACUERDO_MARCO = 'acuerdo-marco';
const PREFIJO_ANCLA_AVISO = 'aviso-';
const ANCLA_DUPLICADOS = 'duplicados';
// Prefijo de la traducción del nombre de cada aviso (locales: avisosImporte)
const PREFIJO_CLAVE_AVISO = 'avisosImporte.';
// Apartado de datos.html sobre la fecha de publicación y prefijo de la
// traducción de cada aviso de fecha (locales: avisosFecha)
const ANCLA_FECHA_PUBLICACION = 'fecha-publicacion';
const PREFIJO_CLAVE_AVISO_FECHA = 'avisosFecha.';

// Textos de cada vista de importes del ranking (ver CalculosCAM.VISTAS_IMPORTE).
// `etiqueta`: cómo se llama su suma
const TEXTOS_VISTA_IMPORTE = Object.freeze({
  adjudicado: { clave: 'filtros.vistaAdjudicado', etiqueta: 'comun.importeAdjudicado' },
  techo: { clave: 'filtros.vistaTecho', etiqueta: 'comun.techoAcuerdosMarco' },
});

/**
 * Importes que puede sumar el ranking, con sus textos.
 * @type {ReadonlyArray<{ valor: string, clave: string, etiqueta: string, admite: (c: object) => boolean }>}
 */
const OPCIONES_VISTA_IMPORTE = Object.freeze(
  VISTAS_IMPORTE.map(vista => Object.freeze({ ...vista, ...TEXTOS_VISTA_IMPORTE[vista.valor] })));

// Vista de importes cuando no se ha elegido nada
const VISTA_IMPORTE_POR_DEFECTO = OPCIONES_VISTA_IMPORTE[0].valor;

/**
 * Rellena el selector de la vista de importes con sus opciones traducidas.
 * @param {string} id - Id del <select>
 */
function poblarVistaImporte(id) {
  poblarOpciones(id, OPCIONES_VISTA_IMPORTE);
}

/**
 * Opción de la vista de importes con un valor.
 * @param {string} valor - Valor elegido en el selector
 * @returns {{ valor: string, clave: string, etiqueta: string, admite: (c: object) => boolean }}
 */
function vistaImporte(valor) {
  return OPCIONES_VISTA_IMPORTE.find(opcion => opcion.valor === valor);
}

/**
 * @param {string} ancla
 * @returns {string} Enlace a un apartado de datos.html
 */
function urlSobre(ancla) {
  return PAGINA_CIFRAS + '#' + ancla;
}

/**
 * Marcas del importe de un contrato, con su texto y el ancla de datos.html que
 * las explica: primero si es un acuerdo marco, después sus avisos y si es una
 * copia de otra publicación.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} c - Contrato del listado
 * @returns {Array<{ texto: string, url: string }>}
 */
function marcasImporte(c) {
  const { t } = window.I18n;
  return [
    ...(c.acuerdo_marco ? [{ texto: t('comun.acuerdoMarco'), url: PAGINA_CIFRAS + '#' + ANCLA_ACUERDO_MARCO }] : []),
    ...(c.avisos_importe || []).map(aviso => ({
      texto: t(PREFIJO_CLAVE_AVISO + aviso),
      url: PAGINA_CIFRAS + '#' + PREFIJO_ANCLA_AVISO + aviso,
    })),
    ...(c.duplicado_de ? [{ texto: t('comun.copiaPublicacion'), url: PAGINA_CIFRAS + '#' + ANCLA_DUPLICADOS }] : []),
  ];
}

/**
 * Marcas de las fechas de un contrato, con su texto y el ancla de datos.html
 * que las explica.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} c - Contrato completo
 * @returns {Array<{ texto: string, url: string }>}
 */
function marcasFecha(c) {
  return (c.avisos_fecha || []).map(aviso => ({
    texto: window.I18n.t(PREFIJO_CLAVE_AVISO_FECHA + aviso),
    url: PAGINA_CIFRAS + '#' + ANCLA_FECHA_PUBLICACION,
  }));
}

/**
 * Valores elegidos en unos selectores, con el texto de la opción elegida.
 * @param {string[]} ids - Ids de los <select>
 * @returns {Map<string, {valor: string, texto: string}>} Elección de cada selector, por id
 */
function leerValores(ids) {
  return new Map(ids.map(id => {
    const select = document.getElementById(id);
    const opcion = select.selectedOptions[0];
    return [id, { valor: select.value, texto: opcion ? opcion.textContent : '' }];
  }));
}

/**
 * Vuelve a elegir en cada selector el valor guardado con leerValores, si sigue
 * entre sus opciones; si no, la primera opción ("todos").
 * @param {Map<string, {valor: string, texto: string}>} valores
 * @returns {Array<{id: string, texto: string}>} Selectores con una elección que ya no existe
 */
function restaurarValores(valores) {
  const perdidos = [];
  for (const [id, { valor, texto }] of valores) {
    const select = document.getElementById(id);
    select.value = valor;
    if (select.value !== valor) {
      select.selectedIndex = 0;
      perdidos.push({ id, texto });
    }
  }
  return perdidos;
}

window.DatosCAM = Object.freeze({
  cargarIndice,
  adelantarListados,
  cargarSeleccion,
  cargarDetalle,
  cargarDetalles,
  faltaObjeto,
  cargarObjetos,
  hayObjetos,
  entradaDe,
  cargarMeta,
  cargarResumen,
  cargarResumenRanking,
  cargarResumenAdministraciones,
  cargarMunicipiosDeOrganos,
  resumeListados,
  cargarCompletitud,
  cargarOrganismo,
  cargarAyuntamiento,
  cargarMunicipios,
  cargarFeedEmpresa,
  URL_FEED_GLOBAL: window.I18n.urlRaiz + RUTA_FEEDS + ARCHIVO_FEED_GLOBAL,
  cargarDescargas,
  montarSelectorAnios,
  mostrarPeriodo,
  CLAVES_PERIODO,
  textoAnios,
  textoAvisoCobertura,
  mostrarCobertura,
  periodoReciente,
  columnasTabla,
  mostrarErrorCarga,
  leerValores,
  restaurarValores,
  FILTRO_UTE_POR_DEFECTO,
  poblarFiltroUte,
  FILTRO_PLAZO_ABIERTO,
  poblarFiltroPlazo,
  admiteFiltroPlazo,
  admiteFiltroUte,
  URL_COMO_LEER_CIFRAS,
  urlSobre,
  VISTA_IMPORTE_POR_DEFECTO,
  poblarVistaImporte,
  vistaImporte,
  importeSumable,
  resumenImportes,
  claveEntidad,
  participaciones,
  concentracionAdjudicado,
  marcasImporte,
  marcasFecha,
});

})();
