/**
 * scripts/lib/correccion-textos.js
 *
 * Limpieza de los textos libres ya guardados: transform.js los limpia con
 * lib/texto.js al integrarlos, pero los contratos almacenados antes, o con
 * una limpieza anterior, siguen como llegaron. La usa
 * scripts/corregir-textos.js.
 *
 * Cada campo se deja igual que lo dejaría transform.js. Una segunda pasada no
 * cambia nada.
 *
 * No toca entity_id, es_ute ni miembros_ute: los recalcula
 * resolve-entities.js a partir de los nombres ya corregidos.
 */

import { limpiarCampoTexto, normalizarOrganismo } from './texto.js';

/**
 * Campos del contrato que se limpian, con la misma función con la que los
 * limpia transform.js. adjudicatario_original va incluido porque
 * resolve-entities.js parte de él: sin limpiarlo volvería a escribir el
 * nombre sucio en adjudicatario.
 * @type {ReadonlyArray<{ campo: string, limpiar: (valor: string) => string|null }>}
 */
const CAMPOS_CONTRATO = Object.freeze([
  { campo: 'objeto', limpiar: limpiarCampoTexto },
  { campo: 'adjudicatario', limpiar: limpiarCampoTexto },
  { campo: 'adjudicatario_original', limpiar: limpiarCampoTexto },
  { campo: 'organismo', limpiar: normalizarOrganismo },
  { campo: 'expediente', limpiar: limpiarCampoTexto },
]);

/** Campos de cada lote que se limpian, como en transformarLotes de transform.js */
const CAMPOS_LOTE = Object.freeze([
  { campo: 'adjudicatario', limpiar: limpiarCampoTexto },
]);

/** Campo del contrato con el detalle por lote */
const CAMPO_LOTES = 'lotes';

/** Cambios de ejemplo que se devuelven como máximo */
const MAX_MUESTRA = 10;

/**
 * Limpia los campos indicados de un contrato o de un lote.
 * @param {object} registro
 * @param {ReadonlyArray<{ campo: string, limpiar: (valor: string) => string|null }>} campos
 * @param {string} prefijo - Antepuesto al nombre del campo en los cambios
 * @returns {{ registro: object, cambios: Array<{ campo: string, antes: string, despues: string|null }> }}
 *   El registro (una copia si cambia, el mismo si no) y lo que cambia
 */
function limpiarCampos(registro, campos, prefijo = '') {
  const cambios = [];
  const limpio = { ...registro };
  for (const { campo, limpiar } of campos) {
    const antes = registro[campo];
    if (typeof antes !== 'string') continue;
    const despues = limpiar(antes);
    if (despues === antes) continue;
    limpio[campo] = despues;
    cambios.push({ campo: `${prefijo}${campo}`, antes, despues });
  }
  return { registro: cambios.length > 0 ? limpio : registro, cambios };
}

/**
 * Limpia los textos de un contrato y de sus lotes.
 * @param {object} contrato
 * @returns {{ contrato: object, cambios: Array<{ campo: string, antes: string, despues: string|null }> }}
 *   El contrato (una copia si cambia, el mismo si no) y lo que cambia
 */
export function corregirTextosDeContrato(contrato) {
  const { registro: limpio, cambios } = limpiarCampos(contrato, CAMPOS_CONTRATO);
  if (!Array.isArray(contrato[CAMPO_LOTES])) return { contrato: limpio, cambios };

  const lotes = contrato[CAMPO_LOTES].map(lote => limpiarCampos(lote, CAMPOS_LOTE, `${CAMPO_LOTES}[].`));
  const cambiosLotes = lotes.flatMap(l => l.cambios);
  if (cambiosLotes.length === 0) return { contrato: limpio, cambios };

  return {
    contrato: { ...limpio, [CAMPO_LOTES]: lotes.map(l => l.registro) },
    cambios: [...cambios, ...cambiosLotes],
  };
}

/**
 * Elige los ejemplos alternando entre campos, para que se vean todos.
 * @param {Array<Array<object>>} porCampo - Cambios de cada campo
 * @returns {object[]} Como máximo MAX_MUESTRA cambios
 */
function elegirMuestra(porCampo) {
  const rondas = Math.min(MAX_MUESTRA, Math.max(0, ...porCampo.map(lista => lista.length)));
  return Array.from({ length: rondas }, (_, i) => porCampo.flatMap(lista => lista.slice(i, i + 1)))
    .flat()
    .slice(0, MAX_MUESTRA);
}

/**
 * Limpia los textos de todos los contratos.
 * @param {object[]} contratos
 * @returns {{
 *   contratos: object[],
 *   corregidos: number,
 *   cambios: Array<{ campo: string, total: number }>,
 *   muestra: Array<{ id: string, campo: string, antes: string, despues: string|null }>
 * }} Los contratos (corregidos o tal cual), cuántos cambian, cuántos contratos
 *   cambian en cada campo y unos cambios de ejemplo
 */
export function corregirTextos(contratos) {
  const porCampo = new Map();
  let corregidos = 0;
  const resultado = contratos.map(contrato => {
    const { contrato: limpio, cambios } = corregirTextosDeContrato(contrato);
    if (cambios.length === 0) return contrato;
    corregidos++;
    // Un contrato cuenta una vez por campo, aunque cambie en varios lotes
    const primeros = new Map(cambios.toReversed().map(c => [c.campo, c]));
    for (const [campo, cambio] of primeros) {
      if (!porCampo.has(campo)) porCampo.set(campo, []);
      porCampo.get(campo).push({ id: contrato.id, ...cambio });
    }
    return limpio;
  });

  const cambios = [...porCampo].map(([campo, lista]) => ({ campo, total: lista.length }));
  return { contratos: resultado, corregidos, cambios, muestra: elegirMuestra([...porCampo.values()]) };
}
