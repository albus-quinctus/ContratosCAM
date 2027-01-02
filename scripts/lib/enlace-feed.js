/**
 * scripts/lib/enlace-feed.js
 *
 * Enlace entre lo que se descarga de un feed Atom y lo ya publicado. Los feeds
 * de PLACSP van de la modificación más reciente a la más antigua: si las
 * páginas descargadas no llegan hasta la última entrada que ya se tiene, entre
 * las dos queda un hueco que ninguna carga posterior rellena.
 *
 * La última entrada conocida de un feed es la mayor fecha_actualizacion de los
 * contratos publicados de su fuente.
 */

import { compararFechas, normalizarFechaVersion } from './integrar-lote.js';

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Máximo de páginas para enlazar, en múltiplos de las `paginasSemanales` del
 * feed: con 4 se recuperan solas unas ocho semanas sin ejecuciones. Un hueco
 * mayor se rellena con la carga histórica.
 */
export const FACTOR_MAXIMO_ENLACE = 4;

/**
 * Última fecha de modificación conocida de una fuente.
 * @param {Contrato[]} contratos - Contratos publicados
 * @param {string} fuente
 * @returns {string|null} null si no hay ninguno de esa fuente
 */
export function ultimaFechaConocida(contratos, fuente) {
  return contratos
    .filter(c => c.fuente === fuente)
    .map(c => normalizarFechaVersion(c.fecha_actualizacion))
    .reduce((ultima, fecha) => (fecha && (!ultima || compararFechas(fecha, ultima) > 0) ? fecha : ultima), null);
}

/**
 * Indica si una página llega hasta lo ya conocido: alguna de sus entradas es de
 * esa fecha o anterior.
 * @param {string} xml - Página del feed Atom
 * @param {string} conocida - Fecha normalizada de la última entrada conocida
 * @returns {boolean}
 */
export function paginaEnlaza(xml, conocida) {
  // Lo anterior a la primera <entry> es la cabecera, con la fecha del propio feed
  return xml.split(/<entry>/i).slice(1).some(entrada => {
    const fecha = normalizarFechaVersion(entrada.match(/<updated>([^<]+)<\/updated>/i)?.[1].trim());
    return fecha !== null && compararFechas(fecha, conocida) <= 0;
  });
}
