/**
 * scripts/lib/feeds-web.js
 *
 * Feeds Atom estáticos con los contratos nuevos, que escribe build-web.js:
 *
 *   data/feeds/contratos.xml          ← todos
 *   data/feeds/organismos/<id>.xml    ← uno por organismo, con el id de su ficha (data/web/organismos/)
 *   data/feeds/ayuntamientos/<id>.xml ← uno por ayuntamiento, con los contratos de sus órganos y el
 *                                       id de su ficha (data/web/ayuntamientos/)
 *   data/feeds/empresas/<id>.xml      ← uno por empresa con MIN_CONTRATOS_FEED_EMPRESA contratos o más
 *   data/feeds/indice.json            ← fichero del feed de cada empresa, por su clave del ranking
 *
 * Solo llevan los contratos con fecha de alta (ver lib/integrar-lote.js) y sin
 * las copias de otra publicación: como mucho MAX_ENTRADAS_FEED, los de alta más
 * reciente. Las personas físicas no tienen feed propio y las entradas no llevan
 * NIF. Sin contratos nuevos, un feed queda vacío pero válido, con la fecha de
 * los datos. Dos builds con los mismos datos dan ficheros idénticos.
 */

/**
 * @import { ContratoWeb } from './datos-web.js'
 * @import { EntradaRanking } from './calculos-web.js'
 */

import fs from 'fs';
import { anioDe } from './almacen-contratos.js';
import { archivosPorNombre } from './datos-web.js';
import { CalculosCAM, RankingCAM, Comun, EstadoUrl } from './calculos-web.js';
import { ayuntamientoDeOrgano } from './municipios.js';

/** Carpeta de los feeds dentro del sitio (también la usa src/web/js/datos.js) */
export const RUTA_FEEDS = 'data/feeds';
export const ARCHIVO_FEED_GLOBAL = 'contratos.xml';
export const DIR_FEEDS_ORGANISMOS = 'organismos/';
export const DIR_FEEDS_EMPRESAS = 'empresas/';
export const DIR_FEEDS_AYUNTAMIENTOS = 'ayuntamientos/';

/** Índice de los feeds de empresa y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_INDICE_FEEDS = 'indice.json';
export const VERSION_FEEDS = 1;

/** Entradas que lleva cada feed como mucho */
export const MAX_ENTRADAS_FEED = 100;

/** Contratos (sin copias) que necesita una empresa para tener feed */
export const MIN_CONTRATOS_FEED_EMPRESA = 10;

// Comienzo de los identificadores (tag URI, RFC 4151): no cambia aunque cambie
// la dirección del sitio, para que los lectores no repitan las entradas
const PREFIJO_TAG = 'tag:albus-quinctus.github.io,2026:';

/** Clase de identificador de cada cosa que lleva uno */
const TAG = Object.freeze({
  CONTRATO: 'contrato/',
  FEED_GLOBAL: 'feed/contratos',
  FEED_ORGANISMO: 'feed/organismos/',
  FEED_EMPRESA: 'feed/empresas/',
  FEED_AYUNTAMIENTO: 'feed/ayuntamientos/',
});

const NOMBRE_SITIO = 'ContratosCAM';
const SUBTITULO = 'Contratos nuevos en ContratosCAM. Se actualiza cada semana.';
const TITULO_GLOBAL = 'contratos nuevos';
const PREFIJO_TITULO_AYUNTAMIENTO = 'Ayuntamiento de ';
// Fecha de un feed vacío cuando no se conoce la de los datos
const FECHA_SIN_DATOS = '1970-01-01T00:00:00.000Z';

const EXTENSION_FEED = '.xml';
const EXTENSION_ARCHIVO = /\.json$/;

// Caracteres que XML 1.0 no admite
const PATRON_NO_XML = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;

// El apóstrofo como lo escapa Comun.esc y la entidad de XML
const APOSTROFO_HTML = '&#x27;';
const APOSTROFO_XML = '&apos;';

const FORMATO_IMPORTE = new Intl.NumberFormat('es-ES',
  { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });

const ETIQUETAS_PROCEDIMIENTO = JSON.parse(
  fs.readFileSync(new URL('../../src/web/locales/es.json', import.meta.url), 'utf8')).procedimientos;

/** @typedef {ContratoWeb & { fecha_alta?: string }} ContratoConAlta Fila del listado con su alta */

/**
 * Partes del resumen de una entrada, en orden; las que no tienen dato se omiten
 * @type {ReadonlyArray<{ etiqueta: string, valor: (c: ContratoConAlta) => string|null|undefined }>}
 */
const PARTES_RESUMEN = Object.freeze([
  { etiqueta: 'Organismo', valor: c => c.organismo },
  {
    etiqueta: 'Importe (sin IVA)',
    valor: c => (typeof c.importe === 'number'
      ? FORMATO_IMPORTE.format(c.importe) + (c.acuerdo_marco ? ' (techo de acuerdo marco)' : '')
      : null),
  },
  {
    etiqueta: 'Adjudicatario',
    valor: c => [c.adjudicatario, ...(c.reparto_lotes?.otros.map(o => o.adjudicatario) ?? [])]
      .filter(Boolean).join(', '),
  },
  {
    etiqueta: 'Procedimiento',
    valor: c => c.procedimiento && (ETIQUETAS_PROCEDIMIENTO[c.procedimiento] ?? c.procedimiento),
  },
]);

/**
 * Escapa un texto para XML (ver Comun.esc) y le quita lo que XML no admite.
 * @param {string} texto
 * @returns {string}
 */
export function escaparXml(texto) {
  // &apos; es la entidad de XML; la de Comun.esc es una referencia numérica,
  // que no todos los lectores traducen
  return Comun.esc(String(texto ?? '').replace(PATRON_NO_XML, '')).replaceAll(APOSTROFO_HTML, APOSTROFO_XML);
}

/**
 * @param {string} urlSitio - Con barra final
 * @param {ContratoWeb} contrato - Fila del listado
 * @returns {string} Enlace a su ficha, como los de la web
 */
function urlContrato(urlSitio, contrato) {
  const url = new URL(EstadoUrl.PAGINA.CONTRATOS, urlSitio);
  url.searchParams.set(EstadoUrl.PARAMETRO.CONTRATO, contrato.id);
  url.searchParams.set(EstadoUrl.PARAMETRO.ANIO_CONTRATO, EstadoUrl.anioDeEntrada({ anio: anioDe(contrato) }));
  return url.href;
}

/**
 * Orden de las entradas: las de alta más reciente primero y, a igualdad (las de
 * una misma carga), las publicadas más tarde y después por id.
 * @param {ContratoConAlta} a
 * @param {ContratoConAlta} b
 */
const compararEntradas = (a, b) =>
  CalculosCAM.compararTextos(b.fecha_alta, a.fecha_alta)
  || CalculosCAM.compararTextos(b.fecha_publicacion ?? '', a.fecha_publicacion ?? '')
  || CalculosCAM.compararTextos(a.id, b.id);

/**
 * @param {ContratoConAlta} contrato
 * @param {string} urlSitio
 * @returns {string} XML de la entrada de un contrato
 */
function xmlEntrada(contrato, urlSitio) {
  const resumen = PARTES_RESUMEN
    .map(({ etiqueta, valor }) => [etiqueta, valor(contrato)])
    .filter(([, valor]) => valor)
    .map(([etiqueta, valor]) => `${etiqueta}: ${valor}`)
    .join('. ');
  return [
    '  <entry>',
    `    <id>${escaparXml(PREFIJO_TAG + TAG.CONTRATO + contrato.id)}</id>`,
    `    <title>${escaparXml(contrato.objeto || contrato.expediente || contrato.id)}</title>`,
    `    <link rel="alternate" type="text/html" href="${escaparXml(urlContrato(urlSitio, contrato))}"/>`,
    `    <updated>${escaparXml(contrato.fecha_alta)}</updated>`,
    `    <summary>${escaparXml(resumen)}</summary>`,
    '  </entry>',
  ].join('\n');
}

/**
 * @param {object} feed
 * @param {string} feed.tag - Lo que sigue a PREFIJO_TAG en su id
 * @param {string} feed.titulo - Sin el nombre del sitio
 * @param {string} feed.ruta - Relativa a RUTA_FEEDS
 * @param {ContratoConAlta[]} feed.contratos - Con fecha de alta y sin copias
 * @param {{ urlSitio: string, generadoEn: string|null }} contexto
 * @returns {string} Documento Atom
 */
function xmlFeed({ tag, titulo, ruta, contratos }, { urlSitio, generadoEn }) {
  const entradas = [...contratos].sort(compararEntradas).slice(0, MAX_ENTRADAS_FEED);
  // La primera es la de alta más reciente
  const actualizado = entradas[0]?.fecha_alta ?? generadoEn ?? FECHA_SIN_DATOS;
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="es">',
    `  <id>${escaparXml(PREFIJO_TAG + tag)}</id>`,
    `  <title>${escaparXml(`${NOMBRE_SITIO} — ${titulo}`)}</title>`,
    `  <subtitle>${escaparXml(SUBTITULO)}</subtitle>`,
    `  <link rel="self" type="application/atom+xml" href="${escaparXml(`${urlSitio}${RUTA_FEEDS}/${ruta}`)}"/>`,
    `  <link rel="alternate" type="text/html" href="${escaparXml(urlSitio)}"/>`,
    `  <updated>${escaparXml(actualizado)}</updated>`,
    `  <author><name>${NOMBRE_SITIO}</name></author>`,
    ...entradas.map(contrato => xmlEntrada(contrato, urlSitio)),
    '</feed>',
    '',
  ].join('\n');
}

/**
 * Empresas que tienen feed: las del ranking (sin personas físicas) con
 * contratos suficientes en cualquiera de sus vistas.
 * @param {ContratoConAlta[]} filas - Contratos del listado de todos los años
 * @returns {EntradaRanking<ContratoConAlta>[]} Entradas del ranking
 */
function empresasConFeed(filas) {
  return RankingCAM.rankingDeVista(filas, { admite: () => true }).ranking
    .filter(entrada => entrada.numContratos >= MIN_CONTRATOS_FEED_EMPRESA && !Comun.esPersonaFisica(entrada.clave));
}

/**
 * Genera los feeds y el índice de los de empresa. Función pura: no escribe nada.
 * @param {ContratoWeb[]} filas - Contratos del listado de todos los años, con su objeto
 * @param {Map<string, string|undefined>} fechasAlta - fecha_alta de cada id
 * @param {{ urlSitio: string, generadoEn: string|null }} contexto - URL pública
 *   del sitio, con barra final, y meta.generado_en
 * @returns {{ ficheros: Array<{ ruta: string, contenido: string }>, indice: { version: number, empresas: Record<string, string> } }}
 *   Rutas relativas a RUTA_FEEDS
 */
export function feedsWeb(filas, fechasAlta, contexto) {
  const conAlta = filas.map(fila => ({ ...fila, fecha_alta: fechasAlta.get(fila.id) }));
  const esNuevo = c => Boolean(c.fecha_alta) && !c.duplicado_de;
  const generar = feed => ({ ruta: feed.ruta, contenido: xmlFeed(feed, contexto) });
  const idDe = archivo => archivo.replace(EXTENSION_ARCHIVO, '');

  const ficheros = [generar({
    tag: TAG.FEED_GLOBAL, titulo: TITULO_GLOBAL, ruta: ARCHIVO_FEED_GLOBAL, contratos: conAlta.filter(esNuevo),
  })];

  // Un feed por cada grupo (organismo o ayuntamiento), también si no tiene nada nuevo
  const generarGrupos = ({ claveDe, colectivo, tag, dir, titulo }) => {
    /** @type {Map<string, ContratoConAlta[]>} */
    const grupos = new Map();
    for (const contrato of conAlta) {
      const clave = claveDe(contrato);
      if (!clave) continue;
      if (!grupos.has(clave)) grupos.set(clave, []);
      if (esNuevo(contrato)) grupos.get(clave).push(contrato);
    }
    const archivos = archivosPorNombre([...grupos.keys()], colectivo);
    for (const [nombre, contratos] of grupos) {
      const id = idDe(archivos.get(nombre));
      ficheros.push(generar({
        tag: tag + id, titulo: titulo(nombre), ruta: dir + id + EXTENSION_FEED, contratos,
      }));
    }
  };
  generarGrupos({
    claveDe: c => c.organismo, colectivo: 'organismos', tag: TAG.FEED_ORGANISMO,
    dir: DIR_FEEDS_ORGANISMOS, titulo: nombre => nombre,
  });
  generarGrupos({
    claveDe: c => ayuntamientoDeOrgano(c.organismo ?? ''), colectivo: 'ayuntamientos', tag: TAG.FEED_AYUNTAMIENTO,
    dir: DIR_FEEDS_AYUNTAMIENTOS, titulo: municipio => PREFIJO_TITULO_AYUNTAMIENTO + municipio,
  });

  const empresas = empresasConFeed(conAlta);
  const archivosEmpresas = archivosPorNombre(empresas.map(e => e.clave), 'empresas');
  const indice = { version: VERSION_FEEDS, empresas: {} };
  for (const { clave, nombre, contratos } of empresas) {
    const id = idDe(archivosEmpresas.get(clave));
    indice.empresas[clave] = id + EXTENSION_FEED;
    ficheros.push(generar({
      tag: TAG.FEED_EMPRESA + id, titulo: nombre, ruta: DIR_FEEDS_EMPRESAS + id + EXTENSION_FEED,
      contratos: contratos.filter(esNuevo),
    }));
  }
  return { ficheros, indice };
}
