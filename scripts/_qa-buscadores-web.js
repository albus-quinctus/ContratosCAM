/**
 * scripts/_qa-buscadores-web.js
 *
 * Suite de tests de lo que se genera para buscadores (scripts/lib/
 * buscadores-web.js): sitemap bien formado, con las URL dentro del sitio, sin
 * fichas de empresa, contrato ni persona, y determinista; robots.txt y la
 * página de error.
 *
 * Uso: node scripts/_qa-buscadores-web.js
 */

import fs from 'fs';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import {
  MAX_URLS_SITEMAP, PAGINA_ERROR, PAGINAS_REDIRIGIDAS, paginaError, robotsWeb, sitemapWeb,
} from './lib/buscadores-web.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const URL_SITIO = 'https://ejemplo.org/sitio/';
const IDIOMAS = [{ codigo: 'es', ruta: '' }, { codigo: 'en', ruta: 'en/' }];
const PAGINAS = ['index.html', 'ranking.html'];
const NOMBRE_RARO = 'Junta de "Obras" <1> & Servicios\' de Alcalá?#';
const ORGANISMOS = ['Ayuntamiento de Getafe', NOMBRE_RARO];
const SITIO = Object.freeze({
  urlSitio: URL_SITIO, idiomas: IDIOMAS, paginas: PAGINAS, organismos: ORGANISMOS,
  generadoEn: '2026-12-28T16:00:00.000Z',
});

console.log('\n📋 Tests: sitemap, robots.txt y página de error');

const { contenido, numUrls } = sitemapWeb(SITIO);
assert('el sitemap es XML bien formado', XMLValidator.validate(contenido), true);

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
const urls = parser.parse(contenido).urlset.url;
const direcciones = urls.map(u => u.loc);
assert('una URL por página y organismo en cada idioma', urls.length,
  (PAGINAS.length + ORGANISMOS.length) * IDIOMAS.length);
assert('el número de URL que se anuncia', numUrls, urls.length);
assert('sin URL repetidas', new Set(direcciones).size, direcciones.length);
assert('todas dentro del sitio', direcciones.every(u => u.startsWith(URL_SITIO)), true);
assert('la portada va con la URL de su directorio', direcciones.includes(`${URL_SITIO}en/`), true);
assertDeep('los únicos parámetros son los de las fichas de organismo, con el nombre exacto',
  direcciones.flatMap(u => [...new URL(u).searchParams]),
  ORGANISMOS.flatMap(nombre => IDIOMAS.map(() => ['organismo', nombre])));
assert('cada URL declara todas sus alternativas, incluida ella',
  urls.every(u => u['xhtml:link'].length === IDIOMAS.length + 1
    && u['xhtml:link'].some(enlace => enlace['@_href'] === u.loc)), true);
assert('lastmod es la fecha de los datos', urls.every(u => u.lastmod === '2026-12-28'), true);
assert('sin fecha de datos no hay lastmod',
  sitemapWeb({ ...SITIO, generadoEn: null }).contenido.includes('<lastmod>'), false);
assert('dos generaciones son idénticas', sitemapWeb(SITIO).contenido, contenido);

assert('las páginas que solo redirigen no van en el sitemap',
  sitemapWeb({ ...SITIO, paginas: [...PAGINAS, ...PAGINAS_REDIRIGIDAS] }).contenido, contenido);

const conAyuntamiento = sitemapWeb({ ...SITIO, ayuntamientos: ['Rivas-Vaciamadrid'] });
assertDeep('cada ayuntamiento tiene además una URL por idioma, con su nombre',
  parser.parse(conAyuntamiento.contenido).urlset.url.flatMap(u => [...new URL(u.loc).searchParams])
    .filter(([parametro]) => parametro === 'ayuntamiento'),
  IDIOMAS.map(() => ['ayuntamiento', 'Rivas-Vaciamadrid']));
assert('…y ninguna más', conAyuntamiento.numUrls, numUrls + IDIOMAS.length);

let errorLimite = null;
try {
  sitemapWeb({ ...SITIO, organismos: Array.from({ length: MAX_URLS_SITEMAP / IDIOMAS.length }, (_, i) => `O${i}`) });
} catch (error) {
  errorLimite = error;
}
assert('falla si supera el límite de URL de un sitemap', errorLimite !== null, true);

const robots = robotsWeb(URL_SITIO).split('\n');
assert('robots.txt anuncia el sitemap', robots.includes(`Sitemap: ${URL_SITIO}sitemap.xml`), true);
assert('robots.txt permite todo lo demás', robots.includes('Allow: /'), true);
assertDeep('solo deja fuera las descargas masivas', robots.filter(linea => linea.startsWith('Disallow:')),
  ['Disallow: /sitio/data/processed/contratos/', 'Disallow: /sitio/data/descargas/*.csv']);

const leerWeb = fichero => fs.readFileSync(new URL(`../src/web/${fichero}`, import.meta.url), 'utf8');
const error404 = paginaError(leerWeb(PAGINA_ERROR), URL_SITIO);
const enlaces = [...error404.matchAll(/<(?:a|link)\b[^>]*\shref="([^"]+)"/g)]
  .map(m => m[1]).filter(href => !href.startsWith('data:'));
assert('los enlaces de la página de error parten de la raíz del sitio',
  enlaces.every(href => href.startsWith('/sitio/')), true);
assertDeep('enlaza a la portada, el ranking y el buscador en los dos idiomas',
  ['', 'ranking.html', 'index.html#input-busqueda', 'en/', 'en/ranking.html', 'en/index.html#input-busqueda']
    .filter(ruta => !enlaces.includes(`/sitio/${ruta}`)), []);
assert('el buscador de la portada existe', leerWeb('index.html').includes('id="input-busqueda"'), true);
assert('la página de error no se indexa', error404.includes('content="noindex"'), true);

terminar();
