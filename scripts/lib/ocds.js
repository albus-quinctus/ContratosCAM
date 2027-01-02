/**
 * scripts/lib/ocds.js
 *
 * Traducción de los contratos normalizados al Open Contracting Data Standard
 * (OCDS): un release por contrato y un release package por fichero de año
 * (lo usa scripts/exportar-ocds.js). Módulo puro, sin efectos secundarios.
 *
 * Los contratos deben llegar ya enmascarados (lib/enmascarar-nif.js).
 *
 * El mapeo no está validado contra el esquema oficial: hay que revisarlo en la
 * OCDS Data Review Tool antes de publicarlo.
 */

/** @import { Contrato, Lote } from './esquema-contrato.js' */
/** @import { Adjudicacion } from './entity-resolver.js' */

import { RUTA_DATOS_WEB } from './datos-web.js';
import { claveAdjudicatario, claveEmpresa, claveOrganismo } from './entity-resolver.js';
import { ESTADO, ESTADO_LEGACY } from './estados.js';
import { FECHA_SOLO_DIA } from './fechas.js';
import { esNifDeRelleno, tipoDeNif } from './nif.js';
import { PROCEDIMIENTOS_OCDS } from './procedimientos.js';
import { TIPO } from './tipos.js';

export const VERSION_OCDS = '1.1';
export const MONEDA = 'EUR';
export const IDIOMA = 'es';

/** Provisional: falta registrar el prefijo de ocid en Open Contracting */
export const PREFIJO_OCID = 'ocds-pendiente';

/** Provisional: falta confirmar el esquema del NIF en org-id.guide */
export const ESQUEMA_NIF = 'ES-RMC';

/** Carpeta de la exportación, dentro de data/ y de los datos de la web */
export const CARPETA_OCDS = 'ocds';

/** Dirección pública de los paquetes (la del sitio, og:url de src/web/index.html) */
const URL_PAQUETES = `https://albus-quinctus.github.io/ContratosCAM/${RUTA_DATOS_WEB}/${CARPETA_OCDS}/`;

const EDITOR = Object.freeze({ name: 'ContratosCAM' });

/** Hora con la que se completan las fechas sin hora: OCDS exige fecha y hora */
const HORA_SIN_CONOCER = 'T00:00:00Z';

const TIPO_INICIACION = 'tender';
const ESQUEMA_CPV = 'CPV';
const TIPO_DOCUMENTO = 'tenderNotice';

export const ESTADO_TENDER = Object.freeze({ PLANNED: 'planned', ACTIVE: 'active', COMPLETE: 'complete', CANCELLED: 'cancelled' });
export const ESTADO_AWARD = Object.freeze({ PENDING: 'pending', ACTIVE: 'active', CANCELLED: 'cancelled' });
export const ESTADO_CONTRACT = Object.freeze({ PENDING: 'pending', ACTIVE: 'active', CANCELLED: 'cancelled' });
export const TAG = Object.freeze({
  TENDER: 'tender',
  TENDER_CANCELLATION: 'tenderCancellation',
  AWARD: 'award',
  CONTRACT: 'contract',
});
export const CATEGORIA_OCDS = Object.freeze({ GOODS: 'goods', SERVICES: 'services', WORKS: 'works' });
export const ROL = Object.freeze({ BUYER: 'buyer', SUPPLIER: 'supplier' });

/** Estado OCDS de cada sección y etiqueta base del release según el estado del contrato. null: se omite */
const ANUNCIADO = Object.freeze({ tender: ESTADO_TENDER.ACTIVE, award: null, contract: null, tag: TAG.TENDER });
const EJECUTADO = Object.freeze({
  tender: ESTADO_TENDER.COMPLETE, award: ESTADO_AWARD.ACTIVE, contract: ESTADO_CONTRACT.ACTIVE, tag: TAG.TENDER,
});

export const ESTADOS_OCDS = Object.freeze({
  [ESTADO.EN_LICITACION]: ANUNCIADO,
  [ESTADO_LEGACY.PUBLICADO]: ANUNCIADO,
  [ESTADO.EN_EVALUACION]: ANUNCIADO,
  [ESTADO.ANUNCIO_PREVIO]: Object.freeze({ ...ANUNCIADO, tender: ESTADO_TENDER.PLANNED }),
  [ESTADO.ADJUDICADO]: Object.freeze({ ...EJECUTADO, contract: ESTADO_CONTRACT.PENDING }),
  [ESTADO.FORMALIZADO]: EJECUTADO,
  [ESTADO.RESUELTO]: EJECUTADO,
  [ESTADO.ANULADO]: Object.freeze({
    tender: ESTADO_TENDER.CANCELLED,
    award: ESTADO_AWARD.CANCELLED,
    contract: ESTADO_CONTRACT.CANCELLED,
    tag: TAG.TENDER_CANCELLATION,
  }),
  [ESTADO.POSIBLEMENTE_RESUELTO]: Object.freeze({ ...EJECUTADO, tender: null }),
});

/** `tender.mainProcurementCategory` de cada tipo de contrato. null: se omite */
export const TIPOS_OCDS = Object.freeze({
  [TIPO.SUMINISTROS]: CATEGORIA_OCDS.GOODS,
  [TIPO.SERVICIOS]: CATEGORIA_OCDS.SERVICES,
  [TIPO.GESTION_SERVICIOS_PUBLICOS]: CATEGORIA_OCDS.SERVICES,
  [TIPO.CONCESION_SERVICIOS]: CATEGORIA_OCDS.SERVICES,
  [TIPO.OBRAS]: CATEGORIA_OCDS.WORKS,
  [TIPO.CONCESION_OBRAS]: CATEGORIA_OCDS.WORKS,
  [TIPO.ADMINISTRATIVO_ESPECIAL]: null,
  [TIPO.PRIVADO]: null,
  [TIPO.COLABORACION_PUBLICO_PRIVADA]: null,
  [TIPO.PATRIMONIAL]: null,
});

/** Secciones que dependen de los datos y la etiqueta que añade cada una */
const ETIQUETAS_DE_SECCION = Object.freeze([
  { seccion: 'awards', tag: TAG.AWARD },
  { seccion: 'contracts', tag: TAG.CONTRACT },
]);

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Copia sin las claves que no dicen nada: null, undefined, cadenas, listas y
 * objetos vacíos. 0 se conserva.
 * @param {*} valor
 * @returns {*} undefined si no queda nada
 */
function sinVacios(valor) {
  if (valor === null || valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'object') return valor;
  const entradas = Object.entries(valor)
    .map(([clave, interior]) => [clave, sinVacios(interior)])
    .filter(([, interior]) => interior !== undefined);
  if (entradas.length === 0) return undefined;
  return Array.isArray(valor) ? entradas.map(([, interior]) => interior) : Object.fromEntries(entradas);
}

const fechaHora = fecha => (FECHA_SOLO_DIA.test(fecha) ? `${fecha}${HORA_SIN_CONOCER}` : fecha);

/** @typedef {{ id: string, name: string }} Organizacion */

/** @typedef {{ datos: Contrato | Lote, proveedor: Organizacion|null }} AdjudicacionOcds */

/**
 * @typedef {{ etiquetas: Record<string, string>, adjudicaciones: AdjudicacionOcds[] }} ContextoRelease
 * `etiquetas`: nombre de cada procedimiento
 */

/** @typedef {Readonly<Record<string, (contrato: Contrato, contexto: ContextoRelease) => unknown>>} Calculos */

/** @typedef {Record<string, unknown> & { tag: string[] }} Release */

const importeOcds = importe => (importe == null ? null : { amount: importe, currency: MONEDA });

export const ocidDe = contrato => `${PREFIJO_OCID}-${contrato.id}`;

/**
 * Solo se publica como identificador el NIF reconocido de una persona jurídica.
 * El resto puede ser de una persona física aunque no tenga la forma de su NIF
 * (p. ej. enmascarado por la fuente o con una cifra de más).
 */
const esNifPublicable = nif => Boolean(nif) && tipoDeNif(nif)?.personaFisica === false && !esNifDeRelleno(nif);

/**
 * Id de la empresa o persona adjudicataria de un contrato o de uno de sus
 * lotes: el entity_id del contrato si es la suya.
 * @param {Contrato | Lote} adjudicacion - El contrato o uno de sus lotes
 * @param {Contrato} contrato
 * @returns {string}
 */
function idProveedor(adjudicacion, contrato) {
  const esLaDelContrato = adjudicacion.adjudicatario === contrato.adjudicatario
    && adjudicacion.nif_adjudicatario === contrato.nif_adjudicatario;
  if (esLaDelContrato && contrato.entity_id) return contrato.entity_id;
  return esNifPublicable(adjudicacion.nif_adjudicatario)
    ? claveAdjudicatario(/** @type {Adjudicacion} */ (adjudicacion))
    : claveEmpresa(adjudicacion.adjudicatario);
}

/**
 * Adjudicaciones de un contrato: una por lote o, sin lotes, la del propio
 * contrato si tiene adjudicatario.
 * @param {Contrato} contrato
 * @returns {AdjudicacionOcds[]}
 */
function adjudicacionesDe(contrato) {
  const conAdjudicatario = contrato.adjudicatario ? [contrato] : [];
  return (contrato.lotes ?? conAdjudicatario).map(datos => ({
    datos,
    proveedor: datos.adjudicatario ? { id: idProveedor(datos, contrato), name: datos.adjudicatario } : null,
  }));
}

/**
 * @param {Contrato} contrato
 * @returns {Organizacion|null}
 */
const compradorDe = contrato => (
  contrato.organismo ? { id: claveOrganismo(contrato.organismo), name: contrato.organismo } : null
);

/**
 * Organizaciones que intervienen, cada una una vez con todos sus papeles.
 * @param {Organizacion|null} comprador
 * @param {AdjudicacionOcds[]} adjudicaciones
 * @returns {Array<Organizacion & { identifier?: { scheme: string, id: string }|null, roles: string[] }>}
 */
function participantes(comprador, adjudicaciones) {
  const porId = new Map();
  const anotar = (organizacion, rol, identifier) => {
    const previa = porId.get(organizacion.id) ?? { ...organizacion, identifier, roles: [] };
    if (!previa.roles.includes(rol)) previa.roles.push(rol);
    porId.set(organizacion.id, previa);
  };

  if (comprador) anotar(comprador, ROL.BUYER);
  for (const { datos, proveedor } of adjudicaciones) {
    if (!proveedor) continue;
    const nif = datos.nif_adjudicatario;
    anotar(proveedor, ROL.SUPPLIER, esNifPublicable(nif) ? { scheme: ESQUEMA_NIF, id: nif } : null);
  }
  return [...porId.values()];
}

// ─────────────────────────────────────────────────────────────────────────────
// Secciones del release
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Campos de `tender`, calculados a partir del contrato
 * @type {Calculos}
 */
const CAMPOS_TENDER = Object.freeze({
  id: contrato => contrato.expediente || contrato.id,
  title: contrato => contrato.objeto,
  status: contrato => ESTADOS_OCDS[contrato.estado]?.tender,
  procurementMethod: contrato => PROCEDIMIENTOS_OCDS[contrato.procedimiento],
  procurementMethodDetails: (contrato, { etiquetas }) => {
    const etiqueta = etiquetas[contrato.procedimiento];
    if (!etiqueta || !contrato.procedimiento_codigo) return etiqueta;
    return `${etiqueta} (código ${contrato.procedimiento_codigo})`;
  },
  mainProcurementCategory: contrato => TIPOS_OCDS[contrato.tipo],
  value: contrato => importeOcds(contrato.valor_estimado),
  numberOfTenderers: contrato => contrato.num_ofertas,
  awardCriteriaDetails: contrato => contrato.criterios_adjudicacion,
  items: contrato => (contrato.cpv
    ? [{ id: '1', classification: { scheme: ESQUEMA_CPV, id: contrato.cpv, description: contrato.cpv_descripcion } }]
    : null),
  documents: contrato => (contrato.url_origen
    ? [{
      id: contrato.id,
      documentType: TIPO_DOCUMENTO,
      url: contrato.url_origen,
      datePublished: fechaHora(contrato.fecha_publicacion),
    }]
    : null),
});

const idAdjudicacion = (contrato, i) => `${ocidDe(contrato)}-award-${i + 1}`;

/**
 * Campos del release, calculados a partir del contrato y sus adjudicaciones
 * @type {Calculos}
 */
const CAMPOS_OCDS = Object.freeze({
  ocid: ocidDe,
  id: contrato => `${ocidDe(contrato)}-${contrato.fecha_actualizacion}`,
  date: contrato => fechaHora(contrato.fecha_actualizacion),
  initiationType: () => TIPO_INICIACION,
  language: () => IDIOMA,
  parties: (contrato, { adjudicaciones }) => participantes(compradorDe(contrato), adjudicaciones),
  buyer: compradorDe,
  tender: (contrato, contexto) => Object.fromEntries(
    Object.entries(CAMPOS_TENDER).map(([campo, calcular]) => [campo, calcular(contrato, contexto)])),
  awards: (contrato, { adjudicaciones }) => adjudicaciones.map(({ datos, proveedor }, i) => ({
    id: idAdjudicacion(contrato, i),
    title: contrato.objeto,
    status: ESTADOS_OCDS[contrato.estado]?.award,
    date: fechaHora(datos.fecha_adjudicacion),
    value: importeOcds(datos.importe),
    suppliers: proveedor ? [proveedor] : null,
  })),
  contracts: (contrato, { adjudicaciones }) => (contrato.fecha_formalizacion
    ? adjudicaciones.map(({ datos }, i) => ({
      id: `${ocidDe(contrato)}-contract-${i + 1}`,
      awardID: idAdjudicacion(contrato, i),
      status: ESTADOS_OCDS[contrato.estado]?.contract,
      dateSigned: fechaHora(contrato.fecha_formalizacion),
      value: importeOcds(datos.importe),
    }))
    : null),
});

/**
 * Release de un contrato.
 * @param {Contrato} contrato - Contrato enmascarado
 * @param {{ etiquetas: Record<string, string> }} opciones - Nombre de cada procedimiento
 * @returns {Release}
 */
export function releaseDeContrato(contrato, { etiquetas }) {
  const contexto = { etiquetas, adjudicaciones: adjudicacionesDe(contrato) };
  const release = sinVacios(Object.fromEntries(
    Object.entries(CAMPOS_OCDS).map(([campo, calcular]) => [campo, calcular(contrato, contexto)])));
  const tagBase = ESTADOS_OCDS[contrato.estado]?.tag ?? TAG.TENDER;
  const tag = [tagBase, ...ETIQUETAS_DE_SECCION.filter(({ seccion }) => release[seccion]).map(s => s.tag)];
  return { ...release, tag };
}

/**
 * Release package de un fichero de contratos.
 * @param {{ archivo: string }} entrada - Entrada del índice de contratos
 * @param {Contrato[]} contratos - Contratos enmascarados
 * @param {{ publicadoEn: string, etiquetas: Record<string, string> }} opciones
 * @returns {{ uri: string, version: string, publishedDate: string, publisher: { name: string },
 *   releases: Release[] }}
 */
export function paqueteDeArchivo(entrada, contratos, { publicadoEn, etiquetas }) {
  return {
    uri: `${URL_PAQUETES}${entrada.archivo}`,
    version: VERSION_OCDS,
    publishedDate: publicadoEn,
    publisher: EDITOR,
    releases: contratos.map(contrato => releaseDeContrato(contrato, { etiquetas })),
  };
}
