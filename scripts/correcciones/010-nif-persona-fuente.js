/**
 * scripts/correcciones/010-nif-persona-fuente.js
 *
 * Protege los DNI guardados en formas que no se enmascaraban: con un cero de
 * más delante o tapados en parte con X por la fuente, que combinados casi
 * reconstruyen el DNI (ver lib/enmascarar-nif.js y normalizarNif en
 * lib/nif-adjudicatario.js). El NIF tapado por la fuente pasa a no constar y el
 * resto se enmascara. Si modifica contratos hay que ejecutar después
 * npm run resolve (recalcula entity_id y limpia el registro de entidades).
 */

import { enmascararNif, esNifEnmascaradoPorFuente } from '../lib/enmascarar-nif.js';

/**
 * Campos que se corrigen, en el contrato y en cada lote, y cómo.
 * @type {ReadonlyArray<{ campo: string, corregir: function(string): (string|null) }>}
 */
const CAMPOS = Object.freeze([
  { campo: 'nif_adjudicatario', corregir: nif => (esNifEnmascaradoPorFuente(nif) ? null : enmascararNif(nif)) },
  { campo: 'entity_id', corregir: enmascararNif },
]);

/** Prefijo con el que se nombran en el resumen los campos de los lotes */
const PREFIJO_LOTES = 'lotes[].';

/**
 * Corrige los campos de NIF de un contrato o de un lote.
 * @param {object} datos
 * @param {string} prefijo - Con el que se anotan los campos que cambian
 * @param {Set<string>} cambiados - Campos que cambian, se van añadiendo
 * @returns {object} Copia corregida
 */
function corregirCampos(datos, prefijo, cambiados) {
  const corregido = { ...datos };
  for (const { campo, corregir } of CAMPOS) {
    if (!datos[campo]) continue;
    const valor = corregir(datos[campo]);
    if (valor === datos[campo]) continue;
    corregido[campo] = valor;
    cambiados.add(`${prefijo}${campo}`);
  }
  return corregido;
}

/**
 * Corrige un contrato y sus lotes.
 * @param {object} contrato
 * @returns {{ contrato: object, campos: string[] }} La copia corregida y los campos que cambian
 */
function corregirNifs(contrato) {
  const cambiados = new Set();
  const corregido = corregirCampos(contrato, '', cambiados);
  if (contrato.lotes) corregido.lotes = contrato.lotes.map(lote => corregirCampos(lote, PREFIJO_LOTES, cambiados));
  return { contrato: corregido, campos: [...cambiados] };
}

export default Object.freeze({
  motivo: 'DNI publicado con un cero de más o tapado en parte con X: se enmascara o pasa a no constar',
  corregir: contrato => {
    const { contrato: corregido, campos } = corregirNifs(contrato);
    return campos.length > 0 ? corregido : null;
  },
  // Sin valores: el resumen y el registro de cargas no deben llevar ningún NIF
  cambio: original => ({ campos: corregirNifs(original).campos }),
  describir: ({ campos }) => campos.join(', '),
});
