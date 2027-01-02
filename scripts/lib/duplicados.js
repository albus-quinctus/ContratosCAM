/**
 * scripts/lib/duplicados.js
 *
 * Contratos publicados más de una vez: mismo organismo, expediente y objeto
 * (claveDuplicado, ver lib/clave-contrato.js) con distinto id, porque la fuente
 * vuelve a publicar el anuncio con otra dirección.
 *
 * De cada grupo se elige un registro principal (CRITERIOS_PRINCIPAL) y cada uno
 * de los demás es una copia de un caso de CASOS_DUPLICADO. No se borran ni se
 * fusionan (cambiarían los ids y los enlaces): la web marca las copias y no las
 * suma, y validate.js avisa. Se calcula en cada generación de la web, porque el
 * principal puede cambiar con cada carga de datos.
 */

/** @import { Contrato } from './esquema-contrato.js' */
/** @import { Adjudicacion } from './entity-resolver.js' */
import { claveDuplicado } from './clave-contrato.js';
import { claveAdjudicatario } from './entity-resolver.js';
import { ESTADO } from './estados.js';

/** @typedef {Pick<Contrato, 'id' | 'fecha_publicacion' | 'url_origen'>} Publicacion */

/**
 * Campos que anotarDuplicados añade a un contrato.
 * @typedef {{ duplicado_de?: string, caso_duplicado?: string, otras_publicaciones?: Publicacion[] }} AnotacionDuplicado
 */

/** @typedef {{ duplicado_de: string, caso: string, cuentaEnTotales: boolean }} ClasificacionCopia */

/** Casos de copia */
export const CASO_DUPLICADO = Object.freeze({
  COPIA_EXACTA: 'copia_exacta',
  FASE_PREVIA: 'fase_previa',
  OTRO_ADJUDICATARIO_MISMO_IMPORTE: 'otro_adjudicatario_mismo_importe',
  REVISAR: 'revisar',
});

/**
 * Casos en orden: cada copia es del primero que se cumple. `cuentaEnTotales`
 * indica si su importe se sigue sumando.
 * @type {ReadonlyArray<{
 *   caso: string,
 *   cuentaEnTotales: boolean,
 *   aplica: (copia: Contrato, principal: Contrato) => boolean,
 * }>}
 */
export const CASOS_DUPLICADO = Object.freeze([
  {
    // La misma adjudicación publicada dos veces
    caso: CASO_DUPLICADO.COPIA_EXACTA,
    cuentaEnTotales: false,
    aplica: (copia, principal) => Boolean(copia.adjudicatario && principal.adjudicatario)
      && claveAdjudicatario(/** @type {Adjudicacion} */ (copia))
        === claveAdjudicatario(/** @type {Adjudicacion} */ (principal))
      && copia.importe === principal.importe,
  },
  {
    // Ficha de una fase anterior que no se actualizó
    caso: CASO_DUPLICADO.FASE_PREVIA,
    cuentaEnTotales: false,
    aplica: copia => !copia.adjudicatario,
  },
  {
    // Contrato por lotes: cada ficha lleva el importe total y una empresa
    caso: CASO_DUPLICADO.OTRO_ADJUDICATARIO_MISMO_IMPORTE,
    cuentaEnTotales: false,
    aplica: (copia, principal) => copia.importe === principal.importe,
  },
  {
    // Otro importe: pueden ser adjudicaciones distintas
    caso: CASO_DUPLICADO.REVISAR,
    cuentaEnTotales: true,
    aplica: () => true,
  },
]);

/**
 * Criterios para elegir el principal de un grupo, en orden: gana el de mayor
 * valor. Si empatan en todos, el de menor id.
 * @type {ReadonlyArray<{ criterio: string, valor: (contrato: Contrato) => number | string }>}
 */
export const CRITERIOS_PRINCIPAL = Object.freeze([
  { criterio: 'con_adjudicatario', valor: c => Number(Boolean(c.adjudicatario)) },
  { criterio: 'no_anulado', valor: c => Number(c.estado !== ESTADO.ANULADO) },
  { criterio: 'mas_reciente', valor: c => c.fecha_actualizacion || '' },
]);

/** Campos con los que una ficha enlaza a las demás publicaciones de su grupo */
const CAMPOS_PUBLICACION = Object.freeze(['id', 'fecha_publicacion', 'url_origen']);

/**
 * Orden de dos contratos como candidatos a principal.
 * @param {Contrato} a
 * @param {Contrato} b
 * @returns {number} Negativo si va antes `a`
 */
function compararCandidatos(a, b) {
  for (const { valor } of CRITERIOS_PRINCIPAL) {
    const valorA = valor(a);
    const valorB = valor(b);
    if (valorA !== valorB) return valorA > valorB ? -1 : 1;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Agrupa los contratos con la misma clave de posible duplicado y distinto id.
 * @param {Contrato[]} contratos
 * @returns {Contrato[][]} Grupos de dos o más contratos, con el principal primero
 */
export function gruposDuplicados(contratos) {
  /** @type {Map<string, Contrato[]>} */
  const porClave = new Map();
  for (const contrato of contratos) {
    const clave = claveDuplicado(contrato);
    if (!clave) continue;
    if (!porClave.has(clave)) porClave.set(clave, []);
    porClave.get(clave).push(contrato);
  }
  return [...porClave.values()]
    .filter(grupo => new Set(grupo.map(c => c.id)).size > 1)
    .map(grupo => grupo.sort(compararCandidatos));
}

/**
 * Caso de cada copia de un grupo.
 * @param {Contrato[]} grupo - De gruposDuplicados
 * @returns {Array<[string, ClasificacionCopia]>}
 *   Pares id de la copia y su clasificación
 */
function clasificarGrupo([principal, ...copias]) {
  return copias.map(copia => {
    const { caso, cuentaEnTotales } = CASOS_DUPLICADO.find(({ aplica }) => aplica(copia, principal));
    return [copia.id, { duplicado_de: principal.id, caso, cuentaEnTotales }];
  });
}

/**
 * Clasifica las copias de unos contratos.
 * @param {Contrato[]} contratos
 * @returns {Map<string, ClasificacionCopia>} Por id de la copia
 */
export function clasificarDuplicados(contratos) {
  return new Map(gruposDuplicados(contratos).flatMap(clasificarGrupo));
}

/**
 * Campos que la web añade a los contratos publicados más de una vez. Las copias
 * que no suman llevan `duplicado_de` y `caso_duplicado`; ellas y su principal,
 * `otras_publicaciones`. Las copias a revisar se tratan como contratos aparte.
 * @param {Contrato[]} contratos - Todos los contratos, de todos los años
 * @returns {Map<string, AnotacionDuplicado>} Por id
 */
export function anotarDuplicados(contratos) {
  /** @type {Map<string, AnotacionDuplicado>} */
  const anotaciones = new Map();
  for (const grupo of gruposDuplicados(contratos)) {
    const copias = new Map(clasificarGrupo(grupo).filter(([, { cuentaEnTotales }]) => !cuentaEnTotales));
    if (copias.size === 0) continue;
    const mismas = grupo.filter((c, posicion) => posicion === 0 || copias.has(c.id));
    for (const contrato of mismas) {
      const copia = copias.get(contrato.id);
      anotaciones.set(contrato.id, {
        ...(copia && { duplicado_de: copia.duplicado_de, caso_duplicado: copia.caso }),
        otras_publicaciones: mismas
          .filter(otro => otro.id !== contrato.id)
          .map(otro => Object.fromEntries(CAMPOS_PUBLICACION.map(campo => [campo, otro[campo]]))),
      });
    }
  }
  return anotaciones;
}
