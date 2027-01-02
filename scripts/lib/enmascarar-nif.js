/**
 * scripts/lib/enmascarar-nif.js
 *
 * Módulo puro para enmascarar los NIF de las personas físicas (DNI, NIE y
 * NIF K/L/M) antes de publicarlos, como recomienda la AEPD en sus
 * orientaciones para la disposición adicional séptima de la LOPDGDD
 * (https://www.aepd.es/documento/orientaciones-da7.pdf): del DNI
 * 12345678X se publica ***4567** y del NIE X1234567L, ****4567*.
 *
 * - Los campos de NIF se enmascaran siempre que tengan la forma de un NIF de
 *   persona física, aunque su control sea erróneo, les falte la letra, lleven
 *   un cero de más delante o la fuente ya haya tapado algunas cifras con X
 *   (esas formas, combinadas, casi reconstruyen el DNI).
 * - En el texto libre solo se enmascaran los DNI y NIE con el control
 *   correcto, escritos seguidos o con puntos, espacios o guiones, para no
 *   estropear códigos con la misma forma (p. ej. los de las rutas escolares,
 *   28045049X, que además se reconocen por la palabra "ruta"). Antes de la
 *   letra solo se admite un espacio si va en mayúscula.
 * - En los identificadores compuestos (NIF y nombre, separados por
 *   SEPARADOR_NIF_NOMBRE) se enmascara el trozo del NIF.
 *
 * Enmascarar es idempotente: un NIF ya enmascarado no cambia.
 *
 * La entrada de los NIF debe venir ya normalizada (mayúsculas y sin símbolos,
 * como la deja normalizarNif en lib/nif-adjudicatario.js). Sin efectos secundarios.
 */

import {
  TIPO_NIF,
  TIPOS_NIF,
  PATRON_DNI_CERO_SOBRANTE,
  sinCeroSobrante,
  tipoDeNif,
  controlValido,
} from './nif.js';
import { memorizar } from './memorizar.js';

/** Carácter que sustituye a las posiciones ocultas */
export const CARACTER_OCULTO = '*';

/**
 * Posiciones que quedan a la vista de cada formato (de `desde` incluida a
 * `hasta` excluida): la cuarta a la séptima cifra del número.
 */
const VISIBLES_DNI = Object.freeze({ desde: 3, hasta: 7 });
const VISIBLES_NIE = Object.freeze({ desde: 4, hasta: 8 });

/** Posiciones a la vista de cada tipo de NIF de persona física de lib/nif.js */
const VISIBLES_POR_TIPO = Object.freeze({
  [TIPO_NIF.DNI]: VISIBLES_DNI,
  [TIPO_NIF.NIE]: VISIBLES_NIE,
  [TIPO_NIF.KLM]: VISIBLES_NIE,
});

/**
 * DNI que la fuente publica tapando con X dos o más de sus posiciones. Las dos
 * X van antes de la letra, así que un NIE (que solo tiene una) no entra.
 */
const PATRON_ENMASCARADO_POR_FUENTE = /^(?=\d*X\d*X[\dX]*[A-Z]$)[\dX]{8}[A-Z]$/;

/** Lo único de un NIF que puede quedar a la vista */
const PATRON_CIFRA = /\d/;

/**
 * Formatos de NIF de persona física que se enmascaran, con las posiciones que
 * quedan a la vista: los tipos de persona física de lib/nif.js, los mismos
 * sin la letra de control, el DNI con un cero de más y el que la fuente tapa
 * en parte con X, que también son de una persona.
 * @type {ReadonlyArray<{ patron: RegExp, visibles: { desde: number, hasta: number } }>}
 */
export const FORMATOS_PERSONA_FISICA = Object.freeze([
  ...TIPOS_NIF
    .filter(({ personaFisica }) => personaFisica)
    .map(({ tipo, patron }) => ({ patron, visibles: VISIBLES_POR_TIPO[tipo] })),
  { patron: /^\d{8}$/, visibles: VISIBLES_DNI },
  { patron: /^[XYZKLM]\d{7}$/, visibles: VISIBLES_NIE },
  { patron: PATRON_DNI_CERO_SOBRANTE, visibles: VISIBLES_DNI },
  { patron: PATRON_ENMASCARADO_POR_FUENTE, visibles: VISIBLES_DNI },
]);

/**
 * Forma de un NIF ya enmascarado: cuatro posiciones entre otras ocultas; las
 * que la fuente ya había tapado siguen ocultas.
 */
const PATRON_ENMASCARADO = /^\*{3,4}[\d*]{4}\**$/;

/**
 * DNI (con o sin un cero de más) o NIE completo dentro de un texto, sin letras
 * ni cifras pegadas. Admite un punto, un espacio o un guion entre los grupos
 * ("12.345.678-Z", "X-1234567-L"). Antes de la letra, un punto o un guion; con
 * espacios, solo si la letra va en mayúscula: en minúscula suele ser una
 * conjunción ("10.000.008 e 20.000.000").
 */
const PATRON_NIF_EN_TEXTO = /(?<![A-Za-z0-9]|\d\.)(?:0?\d{2}[. -]?\d{3}[. -]?\d{3}|[XYZKLMxyzklm][. -]?\d{7})(?:[.-]| ?- ?(?=[A-Z])| (?=[A-Z]))?[A-Za-z](?![A-Za-z0-9])/g;

/** Lo que separa las partes de un NIF escrito en un texto */
const PATRON_SEPARADORES_NIF = /[^A-Za-z0-9]/g;

/**
 * Código de una ruta escolar ("RUTA 28######-F", "Rutas: 28######F"): la
 * palabra "ruta" y el código del centro, que en Madrid empieza por 28, más la
 * letra de la ruta. No es un DNI, y enmascararlo estropearía el objeto.
 */
const PATRON_ANTES_CODIGO_RUTA = /\brutas?\W*$/i;
const PATRON_CODIGO_RUTA = /^28\d{6}(?: ?- ?| )?[A-Za-z]$/;

/** Separa el NIF y la clave del nombre en los identificadores compuestos */
export const SEPARADOR_NIF_NOMBRE = '|';

/**
 * Campos que guardan un NIF o un identificador que puede serlo, en el
 * contrato y en cada lote. El resto de textos se enmascaran como texto libre.
 */
export const CAMPOS_NIF = Object.freeze(['nif_adjudicatario', 'entity_id', 'entity_id_antes', 'entity_id_despues']);

/** Campos de texto que no se tocan: enlaces a la fuente, que dejarían de funcionar */
export const CAMPOS_SIN_ENMASCARAR = Object.freeze(['url_origen']);

/**
 * Formato de persona física de un NIF, o null si no lo es.
 * @param {string|null} nif
 * @returns {{ patron: RegExp, visibles: { desde: number, hasta: number } }|null}
 */
function formatoPersonaFisica(nif) {
  if (typeof nif !== 'string') return null;
  return FORMATOS_PERSONA_FISICA.find(({ patron }) => patron.test(nif)) ?? null;
}

/**
 * Indica si un NIF es de una persona física y está sin enmascarar.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function esNifPersonaFisica(nif) {
  return formatoPersonaFisica(nif) !== null;
}

/**
 * Indica si un NIF es un DNI que la fuente publica tapado en parte con X.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function esNifEnmascaradoPorFuente(nif) {
  return typeof nif === 'string' && PATRON_ENMASCARADO_POR_FUENTE.test(nif);
}

/**
 * Indica si un NIF ya está enmascarado.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function esNifEnmascarado(nif) {
  return typeof nif === 'string' && PATRON_ENMASCARADO.test(nif);
}

/**
 * Enmascara el NIF de una persona física. Cualquier otro valor (NIF de
 * persona jurídica, ya enmascarado, vacío…) se devuelve tal cual.
 * @param {string|null} nif
 * @returns {string|null}
 */
export function enmascararNif(nif) {
  const formato = formatoPersonaFisica(nif);
  if (formato === null) return nif;
  const { desde, hasta } = formato.visibles;
  return [...sinCeroSobrante(nif)]
    .map((caracter, posicion) => (posicion >= desde && posicion < hasta && PATRON_CIFRA.test(caracter) ? caracter : CARACTER_OCULTO))
    .join('');
}

/**
 * NIF de un trozo de texto, sin separadores y en mayúsculas.
 * @param {string} candidato
 * @returns {string}
 */
function sinSeparadores(candidato) {
  return candidato.replace(PATRON_SEPARADORES_NIF, '').toUpperCase();
}

/**
 * Indica si un trozo de texto es un DNI o NIE completo con el control correcto.
 * @param {string} candidato
 * @param {number} posicion - Dónde empieza en el texto
 * @param {string} texto - Texto en el que está
 * @returns {boolean}
 */
function esNifEnTexto(candidato, posicion, texto) {
  if (PATRON_CODIGO_RUTA.test(candidato) && PATRON_ANTES_CODIGO_RUTA.test(texto.slice(0, posicion))) return false;
  const nif = sinCeroSobrante(sinSeparadores(candidato));
  return Boolean(tipoDeNif(nif)?.personaFisica) && controlValido(nif);
}

/**
 * DNI y NIE completos (con el control correcto) que aparecen en un texto.
 * @param {string} texto
 * @returns {string[]} Tal como están escritos
 */
export function nifsEnTexto(texto) {
  return [...texto.matchAll(PATRON_NIF_EN_TEXTO)]
    .filter(hallazgo => esNifEnTexto(hallazgo[0], hallazgo.index, texto))
    .map(([candidato]) => candidato);
}

/**
 * Enmascara los DNI y NIE completos que aparecen en un texto libre.
 * @param {*} texto - Si no es una cadena se devuelve tal cual
 * @returns {*}
 */
export function enmascararTexto(texto) {
  // Todo DNI o NIE lleva cifras: un texto sin ninguna no se recorre
  if (typeof texto !== 'string' || !PATRON_CIFRA.test(texto)) return texto;
  return texto.replace(PATRON_NIF_EN_TEXTO, (candidato, posicion) => (
    esNifEnTexto(candidato, posicion, texto) ? enmascararNif(sinSeparadores(candidato)) : candidato
  ));
}

/** Marca que se pasa como campo al recorrer las claves de un objeto */
const CLAVE_DE_OBJETO = Symbol('clave de objeto');

/**
 * Enmascara un NIF o un identificador que puede llevarlo: el NIF solo o, si es
 * compuesto, el trozo anterior a SEPARADOR_NIF_NOMBRE.
 * @param {string} id
 * @returns {string}
 */
function calcularIdentificadorEnmascarado(id) {
  const [nif, ...resto] = id.split(SEPARADOR_NIF_NOMBRE);
  return [enmascararNif(nif), ...resto].join(SEPARADOR_NIF_NOMBRE);
}

/**
 * calcularIdentificadorEnmascarado memorizada: se pide para cada clave de
 * cada objeto, que son casi siempre los mismos nombres de campo.
 */
const enmascararIdentificador = memorizar(calcularIdentificadorEnmascarado);

/**
 * Enmascara una cadena: como identificador si es un campo de CAMPOS_NIF o una
 * clave (las del registro de entidades) y, en todo caso, como texto libre.
 * @param {string|symbol|null} campo - Campo que la guarda (CLAVE_DE_OBJETO en una clave)
 * @param {string} texto
 * @returns {string}
 */
function enmascararCadena(campo, texto) {
  if (CAMPOS_NIF.includes(/** @type {string} */ (campo)) || campo === CLAVE_DE_OBJETO) return enmascararTexto(enmascararIdentificador(texto));
  return enmascararTexto(texto);
}

/**
 * Recorre un valor y devuelve su copia enmascarada. Cada cadena que cambia
 * se anota en `cambios` con su ruta y su valor ya enmascarado (nunca el
 * completo, para poder mostrarlo).
 * @param {string|symbol|null} campo - Campo que guarda el valor (null en la raíz)
 * @param {*} valor
 * @param {string} ruta
 * @param {Array<{ ruta: string, enmascarado: string }>} cambios
 * @returns {*}
 */
function recorrer(campo, valor, ruta, cambios) {
  if (CAMPOS_SIN_ENMASCARAR.includes(/** @type {string} */ (campo))) return valor;
  if (Array.isArray(valor)) return valor.map((elemento, i) => recorrer(campo, elemento, `${ruta}[${i}]`, cambios));
  if (valor !== null && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([clave, interior]) => {
      const claveEnmascarada = recorrer(CLAVE_DE_OBJETO, clave, `${ruta}.(clave)`, cambios);
      return [claveEnmascarada, recorrer(clave, interior, `${ruta}.${claveEnmascarada}`, cambios)];
    }));
  }
  if (typeof valor !== 'string') return valor;
  const enmascarado = enmascararCadena(campo, valor);
  if (enmascarado !== valor) cambios.push({ ruta, enmascarado });
  return enmascarado;
}

/**
 * Copia de unos datos (un contrato, el registro de entidades…) con los NIF de
 * persona física enmascarados en todos sus campos y claves: el NIF del
 * adjudicatario, los de los lotes y los que aparezcan en los textos (objeto,
 * nombres, miembros de UTE, alias…).
 * @param {*} datos
 * @returns {*}
 */
export function enmascararDatos(datos) {
  return recorrer(null, datos, '', []);
}

/**
 * NIF de persona física sin enmascarar que quedan en unos datos: los que
 * enmascararDatos cambiaría. Cada uno se da con su ruta y ya enmascarado.
 * @param {*} datos
 * @param {string} [ruta] - Prefijo de las rutas (p. ej. el nombre del fichero)
 * @returns {Array<{ ruta: string, enmascarado: string }>}
 */
export function nifsSinEnmascarar(datos, ruta = '') {
  const cambios = [];
  recorrer(null, datos, ruta, cambios);
  return cambios;
}
