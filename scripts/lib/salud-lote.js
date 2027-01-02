/**
 * scripts/lib/salud-lote.js
 *
 * Salud de las cargas semanales. El almacén es acumulativo, así que su total no
 * dice si una fuente ha dejado de llegar: se comprueba lo que aporta cada feed
 * de PLACSP en cada lote, comparado con las cargas anteriores, y la antigüedad
 * de la última carga.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { FEEDS_HISTORICO } from './feeds-placsp.js';
import { idDeContrato } from './integrar-lote.js';

/** @import { Contrato } from './esquema-contrato.js' */
/** @import { Carga } from './almacen-contratos.js' */

/**
 * Lo que aporta un feed en un lote.
 * @typedef {{ recibidos: number, novedades: number }} AporteFeed
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Avisos del último lote integrado, uno por línea, que lee update-data.yml */
export const AVISOS_LOTE_FILE = path.join(__dirname, '../../data/raw/avisos-lote.txt');

/**
 * Cargas seguidas (contando la actual) sin contratos de un feed, o sin ninguno
 * nuevo ni modificado, para avisar. Con una sola avisaría al repetir a mano la
 * carga del mismo día.
 */
export const CARGAS_SEGUIDAS_SIN_APORTE = 2;

/** Cargas anteriores con las que se calcula lo habitual de un feed */
export const CARGAS_RECIENTES = 6;

/** Con menos cargas anteriores no hay referencia para hablar de caída */
export const CARGAS_MINIMAS_PARA_CAIDA = 4;

/**
 * Se avisa si un feed trae menos de esta fracción de lo habitual. Cada semana
 * se leen las mismas páginas, y en noviembre y diciembre de 2026 ninguna carga
 * bajó de 3/4 de lo habitual.
 */
export const FRACCION_CAIDA_BRUSCA = 0.5;

/** Antigüedad máxima de la última carga: una semanal y el retraso de su cron */
export const DIAS_MAXIMOS_SIN_CARGA = 10;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Medidas de cada feed que no pueden quedarse a cero */
const MEDIDAS_SIN_APORTE = Object.freeze([
  { medida: 'recibidos', texto: 'sin ningún contrato de Madrid' },
  { medida: 'novedades', texto: 'sin ningún contrato nuevo ni modificado' },
]);

/**
 * Lo que aporta cada feed de PLACSP en un lote.
 * @param {Contrato[]} almacenados - Contratos antes de integrar
 * @param {Contrato[]} integrados - Contratos después de integrar
 * @param {Contrato[]} lote - Contratos que llegan en la carga
 * @returns {Record<string, AporteFeed>} Por fuente
 */
export function aportePorFuente(almacenados, integrados, lote) {
  const porId = contratos => new Map(contratos.map(c => [c.id, c]));
  const antes = porId(almacenados);
  const despues = porId(integrados);
  return Object.fromEntries(FEEDS_HISTORICO.map(({ fuente }) => {
    const delFeed = lote.filter(c => c.fuente === fuente);
    const ids = [...new Set(delFeed.map(c => c.id || idDeContrato(c)))];
    const novedades = ids.filter(id => JSON.stringify(antes.get(id)) !== JSON.stringify(despues.get(id))).length;
    return [fuente, { recibidos: delFeed.length, novedades }];
  }));
}

/**
 * @param {number[]} valores - Al menos uno
 * @returns {number}
 */
function mediana(valores) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const centro = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[centro] : (ordenados[centro - 1] + ordenados[centro]) / 2;
}

/**
 * Avisos de un lote. Lo habitual de un feed es la mediana de sus cargas
 * recientes, que no se dispara con una descarga atrasada más larga de lo normal.
 * @param {Pick<Carga, 'por_fuente'>[]} cargas - Registro de cargas anterior; solo cuentan las que anotan por_fuente
 * @param {Record<string, AporteFeed>} actual - Ver aportePorFuente
 * @returns {string[]}
 */
export function avisosDeLote(cargas, actual) {
  return FEEDS_HISTORICO.flatMap(({ clave, fuente }) => {
    const anteriores = cargas.map(c => c.por_fuente?.[fuente]).filter(Boolean);
    const ultimas = [...anteriores.slice(1 - CARGAS_SEGUIDAS_SIN_APORTE), actual[fuente]];
    const sinAporte = MEDIDAS_SIN_APORTE.find(({ medida }) =>
      ultimas.length >= CARGAS_SEGUIDAS_SIN_APORTE && ultimas.every(c => c[medida] === 0));
    const avisos = sinAporte
      ? [`Feed ${clave}: ${CARGAS_SEGUIDAS_SIN_APORTE} cargas seguidas ${sinAporte.texto}`]
      : [];

    const recientes = anteriores.slice(-CARGAS_RECIENTES).map(c => c.recibidos);
    if (recientes.length >= CARGAS_MINIMAS_PARA_CAIDA) {
      const habitual = mediana(recientes);
      const { recibidos } = actual[fuente];
      if (recibidos < habitual * FRACCION_CAIDA_BRUSCA) {
        avisos.push(`Feed ${clave}: ${recibidos} contratos de Madrid, cuando lo habitual son ${Math.round(habitual)}`);
      }
    }
    return avisos;
  });
}

/**
 * Aviso si la última carga es demasiado antigua o no consta.
 * @param {string|null} fechaCarga - Fecha ISO de la última carga (generado_en de meta.json)
 * @param {Date} hoy
 * @returns {string|null}
 */
export function avisoDeAntiguedad(fechaCarga, hoy) {
  const dias = (hoy.getTime() - Date.parse(fechaCarga)) / MS_POR_DIA;
  if (Number.isNaN(dias)) return 'No consta la fecha de la última carga de datos';
  if (dias <= DIAS_MAXIMOS_SIN_CARGA) return null;
  return `La última carga de datos es del ${fechaCarga.slice(0, 10)}, hace más de ${DIAS_MAXIMOS_SIN_CARGA} días`;
}
