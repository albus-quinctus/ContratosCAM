/**
 * scripts/lib/clave-contrato.js
 *
 * Claves de un contrato: la de identidad, compartida por la deduplicación
 * (transform.js) y la integración en el almacén (lib/integrar-lote.js), y la
 * de posible duplicado, con la que validate.js avisa de contratos distintos
 * que parecen el mismo.
 */

import { claveOrganismo } from './entity-resolver.js';

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Campos que tienen que coincidir, normalizados, para que dos contratos se
 * consideren posibles duplicados.
 */
export const CAMPOS_CLAVE_DUPLICADO = Object.freeze(['organismo', 'expediente', 'objeto']);

/**
 * Devuelve la clave que identifica de forma única a un contrato.
 *
 * Se usa la URL del anuncio (`url_origen`): es única por licitación tanto en
 * PLACSP como en TED y no cambia cuando resolve-entities.js normaliza el
 * nombre del organismo. Si falta, se recurre a expediente + organismo.
 *
 * @param {Contrato} contrato - Contrato normalizado
 * @returns {string}
 */
export function claveContrato(contrato) {
  if (contrato.url_origen) return `URL:${contrato.url_origen}`;
  return `EXP:${contrato.expediente || ''}|${contrato.organismo || ''}`;
}

/**
 * Clave de posible duplicado: organismo, expediente y objeto normalizados
 * como los nombres de organismo (sin tildes, mayúsculas ni puntuación), de
 * modo que «300/2018/01370» y «300/2018/01370.» coinciden. Dos contratos con
 * la misma clave pero distinto id son el mismo anuncio publicado dos veces o
 * dos contratos que solo se distinguen por datos que no están en la clave:
 * no se fusionan, solo se avisa.
 *
 * @param {Contrato} contrato - Contrato normalizado
 * @returns {string|null} null si le falta alguno de los campos
 */
export function claveDuplicado(contrato) {
  const partes = CAMPOS_CLAVE_DUPLICADO.map(campo => (contrato[campo] ? claveOrganismo(String(contrato[campo])) : ''));
  return partes.every(Boolean) ? partes.join('|') : null;
}
