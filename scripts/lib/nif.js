/**
 * scripts/lib/nif.js
 *
 * Módulo puro para clasificar un NIF español y comprobar su carácter de
 * control: persona jurídica (CIF), DNI, NIE y NIF de formato K/L/M.
 *
 * Un NIF "fiable" es el que tiene un formato reconocido y su control es
 * correcto. El resto (control erróneo, formato desconocido o NIF de relleno)
 * no identifica a una empresa y no se puede usar para agrupar contratos.
 *
 * La entrada debe venir ya normalizada (mayúsculas y sin símbolos, como la
 * deja normalizarNif en lib/nif-adjudicatario.js). Sin efectos secundarios.
 */

/** Tipos de NIF reconocidos */
export const TIPO_NIF = Object.freeze({
  PERSONA_JURIDICA: 'persona_juridica',
  DNI: 'dni',
  NIE: 'nie',
  KLM: 'klm',
});

/** Resultado de evaluar un NIF */
export const ESTADO_NIF = Object.freeze({
  VALIDO: 'valido',
  CONTROL_ERRONEO: 'control_erroneo',
  FORMATO_DESCONOCIDO: 'formato_desconocido',
  RELLENO: 'relleno',
});

/**
 * NIF de relleno que se escriben en los anuncios cuando no hay uno real y no
 * siguen un patrón de PATRONES_NIF_RELLENO.
 */
export const NIFS_DE_RELLENO = Object.freeze(['I99999999']);

/**
 * Patrones de NIF de relleno: una letra con la parte numérica toda a ceros
 * (A00000000, U00000000, X00000000…) o el DNI todo a ceros (00000000T).
 * Pueden pasar el control, así que se comprueban antes que el tipo.
 * @type {ReadonlyArray<RegExp>}
 */
export const PATRONES_NIF_RELLENO = Object.freeze([
  /^[A-Z]0{8}$/,
  /^0{8}[A-Z]$/,
]);

/**
 * Indica si un NIF es de relleno.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function esNifDeRelleno(nif) {
  return NIFS_DE_RELLENO.includes(nif) || PATRONES_NIF_RELLENO.some(patron => patron.test(nif));
}

/** DNI al que la fuente antepone un cero que no es suyo (0 + 8 cifras + letra) */
export const PATRON_DNI_CERO_SOBRANTE = /^0(\d{8}[A-Z])$/;

/**
 * Quita el cero que sobra delante de un DNI. Cualquier otro valor se devuelve
 * tal cual.
 * @param {string|null} nif
 * @returns {string|null}
 */
export function sinCeroSobrante(nif) {
  return nif?.replace(PATRON_DNI_CERO_SOBRANTE, '$1') ?? nif;
}

/** Letras del control de DNI, NIE y KLM, indexadas por el resto de dividir entre 23 */
const LETRAS_DNI = 'TRWAGMYFPDXBNJZSQVHLCKE';
const MODULO_LETRAS_DNI = LETRAS_DNI.length;

/** Dígito inicial con el que se completa el NIE para calcular su letra */
const PREFIJOS_NIE = Object.freeze({ X: '0', Y: '1', Z: '2' });

/** Letra de control de una persona jurídica según su dígito de control (0 → J) */
const LETRAS_CONTROL_CIF = 'JABCDEFGHI';

/** Posiciones del cuerpo numérico del NIF de persona jurídica y de su control */
const DIGITOS_CUERPO_CIF = 7;
const DIGITOS_POR_DECENA = 10;

/**
 * Letra de control del DNI para un número.
 * @param {string} digitos
 * @returns {string}
 */
function letraDni(digitos) {
  return LETRAS_DNI[Number(digitos) % MODULO_LETRAS_DNI];
}

/**
 * Comprueba el control de una persona jurídica: acepta el dígito o la letra
 * correspondiente (la norma exige uno u otro según la letra inicial, pero
 * ambos se aceptan aquí).
 * @param {string} nif
 * @returns {boolean}
 */
function controlPersonaJuridica(nif) {
  const cuerpo = nif.slice(1, 1 + DIGITOS_CUERPO_CIF);
  const suma = [...cuerpo].reduce((acumulado, caracter, posicion) => {
    const digito = Number(caracter);
    if (posicion % 2 !== 0) return acumulado + digito;
    const doble = digito * 2;
    return acumulado + Math.floor(doble / DIGITOS_POR_DECENA) + (doble % DIGITOS_POR_DECENA);
  }, 0);
  const control = (DIGITOS_POR_DECENA - (suma % DIGITOS_POR_DECENA)) % DIGITOS_POR_DECENA;
  return [String(control), LETRAS_CONTROL_CIF[control]].includes(nif.at(-1));
}

/**
 * Tipos de NIF reconocidos: formato, si identifica a una persona física y
 * cómo se comprueba su control.
 * @type {ReadonlyArray<{ tipo: string, personaFisica: boolean, patron: RegExp, controlValido: (nif: string) => boolean }>}
 */
export const TIPOS_NIF = Object.freeze([
  {
    tipo: TIPO_NIF.PERSONA_JURIDICA,
    personaFisica: false,
    patron: /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/,
    controlValido: controlPersonaJuridica,
  },
  {
    tipo: TIPO_NIF.DNI,
    personaFisica: true,
    patron: /^\d{8}[A-Z]$/,
    controlValido: nif => nif.at(-1) === letraDni(nif.slice(0, -1)),
  },
  {
    tipo: TIPO_NIF.NIE,
    personaFisica: true,
    patron: /^[XYZ]\d{7}[A-Z]$/,
    controlValido: nif => nif.at(-1) === letraDni(PREFIJOS_NIE[nif[0]] + nif.slice(1, -1)),
  },
  {
    tipo: TIPO_NIF.KLM,
    personaFisica: true,
    patron: /^[KLM]\d{7}[A-Z]$/,
    controlValido: nif => nif.at(-1) === letraDni(nif.slice(1, -1)),
  },
]);

/**
 * Tipo al que corresponde el formato de un NIF.
 * @param {string|null} nif
 * @returns {{ tipo: string, personaFisica: boolean, patron: RegExp, controlValido: (nif: string) => boolean }|null}
 */
export function tipoDeNif(nif) {
  if (!nif) return null;
  return TIPOS_NIF.find(({ patron }) => patron.test(nif)) ?? null;
}

/**
 * Indica si el NIF tiene un formato reconocido y su control es correcto.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function controlValido(nif) {
  const tipo = tipoDeNif(nif);
  return tipo !== null && tipo.controlValido(nif);
}

/**
 * Estado de un NIF: de relleno, de formato desconocido, con control erróneo
 * o válido (en ese orden de comprobación).
 * @param {string|null} nif
 * @returns {string} Un valor de ESTADO_NIF
 */
export function estadoNif(nif) {
  if (esNifDeRelleno(nif)) return ESTADO_NIF.RELLENO;
  const tipo = tipoDeNif(nif);
  if (tipo === null) return ESTADO_NIF.FORMATO_DESCONOCIDO;
  return tipo.controlValido(nif) ? ESTADO_NIF.VALIDO : ESTADO_NIF.CONTROL_ERRONEO;
}

/**
 * Indica si el NIF identifica de forma fiable a una empresa o persona.
 * @param {string|null} nif
 * @returns {boolean}
 */
export function nifFiable(nif) {
  return estadoNif(nif) === ESTADO_NIF.VALIDO;
}
