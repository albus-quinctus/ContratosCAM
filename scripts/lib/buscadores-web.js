/**
 * scripts/lib/buscadores-web.js
 *
 * Lo que build-web.js escribe para los buscadores y para las direcciones que no
 * existen:
 *
 *   sitemap.xml   ← páginas y fichas de organismo y de ayuntamiento de cada idioma, con sus alternativas
 *   robots.txt    ← permite todo menos las descargas masivas y anuncia el sitemap
 *   404.html      ← a partir de src/web/404.html (GitHub Pages la sirve en
 *                   cualquier ruta que no exista)
 *
 * El sitemap no lleva fichas de empresa (ventanas del ranking, sin título ni
 * descripción propios y con una clave que puede cambiar de una carga a otra),
 * ni de contrato, ni nada de personas físicas. Dos builds con los mismos datos
 * dan ficheros idénticos.
 *
 * GitHub Pages solo tiene en cuenta el robots.txt de la raíz del dominio: en un
 * sitio de proyecto (usuario.github.io/proyecto/) los buscadores no lo leen y
 * el sitemap hay que darlo de alta a mano (p. ej. en Search Console).
 */

import { escaparXml } from './feeds-web.js';
import { EstadoUrl } from './calculos-web.js';

export const ARCHIVO_SITEMAP = 'sitemap.xml';
export const ARCHIVO_ROBOTS = 'robots.txt';
/** Página de error, con el mismo nombre en src/web/ y en el sitio */
export const PAGINA_ERROR = '404.html';

/**
 * Páginas que ya no existen y redirigen a otra para no romper los enlaces
 * publicados. No van en el sitemap ni se indexan.
 */
export const PAGINAS_REDIRIGIDAS = Object.freeze(['sobre.html']);

/** Página que se publica con la URL de su directorio */
export const PAGINA_INDICE = 'index.html';
/** hreflang de la página para quien no tiene versión en su idioma */
export const HREFLANG_DEFECTO = 'x-default';

/** Límites de un sitemap (sitemaps.org); si se superan hay que partirlo en varios */
export const MAX_URLS_SITEMAP = 50_000;
export const MAX_BYTES_SITEMAP = 50 * 1024 * 1024;

// Ficheros grandes que las páginas no piden para pintarse. El resto de data/
// debe poder rastrearse: sin él los buscadores verían las páginas vacías
const RUTAS_SIN_RASTREO = Object.freeze(['data/processed/contratos/', 'data/descargas/*.csv']);

// Lo que se sustituye en src/web/404.html por la ruta del sitio en su dominio
const MARCA_RAIZ = '{raiz}';

// Longitud de AAAA-MM-DD en una fecha ISO
const LARGO_FECHA = 10;

/** URL pública de una página en un idioma. */
export function urlPagina(urlSitio, idioma, pagina) {
  return urlSitio + idioma.ruta + (pagina === PAGINA_INDICE ? '' : pagina);
}

/**
 * @param {Array<{ codigo: string }>} idiomas - El primero es el de por defecto
 * @param {(idioma: object) => string} urlEn - URL del contenido en un idioma
 * @returns {Array<{ hreflang: string, url: string }>} Versiones de un contenido
 */
export function alternativas(idiomas, urlEn) {
  return [
    ...idiomas.map(idioma => ({ hreflang: idioma.codigo, url: urlEn(idioma) })),
    { hreflang: HREFLANG_DEFECTO, url: urlEn(idiomas[0]) },
  ];
}

/** URL de la ficha de un organismo o un ayuntamiento, escrita como los enlaces de la web. */
function urlFicha(urlSitio, idioma, parametro, nombre) {
  const url = new URL(urlPagina(urlSitio, idioma, EstadoUrl.PAGINA.ORGANISMO));
  url.searchParams.set(parametro, nombre);
  return url.href;
}

/** @returns {string[]} Las entradas <url> de un contenido, una por idioma */
function entradasUrl(idiomas, urlEn, fecha) {
  const enlaces = alternativas(idiomas, urlEn).map(({ hreflang, url }) =>
    `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escaparXml(url)}"/>`);
  return idiomas.map(idioma => [
    '  <url>',
    `    <loc>${escaparXml(urlEn(idioma))}</loc>`,
    ...(fecha ? [`    <lastmod>${fecha}</lastmod>`] : []),
    ...enlaces,
    '  </url>',
  ].join('\n'));
}

/**
 * @param {object} sitio
 * @param {string} sitio.urlSitio - Con barra final
 * @param {Array<{ codigo: string, ruta: string }>} sitio.idiomas
 * @param {string[]} sitio.paginas - Ficheros .html de cada idioma
 * @param {string[]} sitio.organismos - Nombres, como en el índice de sus fichas
 * @param {string[]} [sitio.ayuntamientos] - Municipios, como en el índice de sus fichas
 * @param {string|null} sitio.generadoEn - meta.generado_en: fecha de los datos
 * @returns {{ contenido: string, numUrls: number, bytes: number }}
 * @throws {Error} Si supera los límites de un sitemap
 */
export function sitemapWeb({ urlSitio, idiomas, paginas, organismos, ayuntamientos = [], generadoEn }) {
  const fecha = generadoEn?.slice(0, LARGO_FECHA);
  const contenidos = [
    ...paginas.filter(pagina => !PAGINAS_REDIRIGIDAS.includes(pagina))
      .map(pagina => idioma => urlPagina(urlSitio, idioma, pagina)),
    .../** @type {Array<[string, string[]]>} */ ([
      [EstadoUrl.PARAMETRO.ORGANISMO, organismos],
      [EstadoUrl.PARAMETRO.AYUNTAMIENTO, ayuntamientos],
    ]).flatMap(([parametro, nombres]) =>
      nombres.map(nombre => idioma => urlFicha(urlSitio, idioma, parametro, nombre))),
  ];
  const entradas = contenidos.flatMap(urlEn => entradasUrl(idiomas, urlEn, fecha));
  const contenido = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entradas,
    '</urlset>',
    '',
  ].join('\n');
  const bytes = Buffer.byteLength(contenido);
  if (entradas.length > MAX_URLS_SITEMAP || bytes > MAX_BYTES_SITEMAP) {
    throw new Error(`${ARCHIVO_SITEMAP}: ${entradas.length} URLs y ${bytes} bytes superan los límites; hay que partirlo`);
  }
  return { contenido, numUrls: entradas.length, bytes };
}

/** Ruta del sitio dentro de su dominio, con barra inicial y final. */
const rutaRaiz = urlSitio => new URL(urlSitio).pathname;

/**
 * @param {string} urlSitio - Con barra final
 * @returns {string} Contenido de robots.txt
 */
export function robotsWeb(urlSitio) {
  return [
    'User-agent: *',
    'Allow: /',
    ...RUTAS_SIN_RASTREO.map(ruta => `Disallow: ${rutaRaiz(urlSitio)}${ruta}`),
    '',
    `Sitemap: ${urlSitio}${ARCHIVO_SITEMAP}`,
    '',
  ].join('\n');
}

/**
 * La página de error se sirve desde cualquier ruta: sus enlaces y recursos
 * tienen que partir de la raíz del sitio.
 * @param {string} plantilla - src/web/404.html
 * @param {string} urlSitio - Con barra final
 * @returns {string}
 */
export function paginaError(plantilla, urlSitio) {
  if (!plantilla.includes(MARCA_RAIZ)) throw new Error(`${PAGINA_ERROR}: no se encontró "${MARCA_RAIZ}"`);
  return plantilla.replaceAll(MARCA_RAIZ, rutaRaiz(urlSitio));
}
