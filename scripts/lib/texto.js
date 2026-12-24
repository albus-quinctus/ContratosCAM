/**
 * scripts/lib/texto.js
 *
 * Limpieza de los textos libres que publica la fuente (objeto, adjudicatario…)
 * y conversión a null de los que quedan vacíos.
 */

/** Entidades HTML con nombre que se decodifican */
export const ENTIDADES_HTML = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
});

/**
 * Nombres de las etiquetas HTML (pegadas desde Word u otros editores) que se
 * quitan del texto. Solo se quitan estas: cualquier otro «<…>» es texto real
 * de la fuente (p. ej. «<CE>», «<<Plan…>>») y se conserva.
 */
export const ETIQUETAS_HTML = Object.freeze(['a', 'b', 'br', 'div', 'em', 'font', 'i', 'o:p', 'p', 'span', 'strong', 'u']);

/**
 * Tope de pasadas al repetir una corrección hasta que el texto deja de
 * cambiar (entidades codificadas varias veces, mojibake repetido). Evita un
 * bucle sin fin ante un texto patológico.
 */
export const MAX_PASADAS = 10;

/** Valores de un campo de texto que equivalen a no tenerlo y se guardan como null */
export const VALORES_VACIOS = Object.freeze(['', '-', 'N/A']);

const PATRON_ENTIDAD = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const PATRON_ESPACIOS = /\s+/g;
const BASE_DECIMAL = 10;
const BASE_HEXADECIMAL = 16;

/**
 * Etiqueta de apertura o cierre de la lista blanca. Si lleva atributos, el
 * primero ha de tener la forma «nombre=» (así «<a definir>» no se toma por
 * etiqueta). Los atributos admiten comillas anidadas (tras decodificar,
 * `font-family: "Calibri",sans-serif` queda dentro de `style="…"`), así que
 * se acepta cualquier cosa salvo «<» y «>» hasta el «>» que la cierra (ese
 * tramo ya incluye los espacios y la «/» finales: repetirlos fuera haría que
 * una etiqueta sin cerrar seguida de muchos espacios costara tiempo
 * cuadrático).
 */
const PATRON_ETIQUETA = new RegExp(
  `</?(?:${ETIQUETAS_HTML.join('|')})(?:\\s+[\\w:-]+\\s*=[^<>]*>|\\s*/?>)`,
  'gi',
);

/**
 * Secuencia de caracteres Latin-1 no ASCII: candidata a ser UTF-8 leído
 * como Latin-1 (mojibake).
 */
const PATRON_TRAMO_LATIN1 = /[\u0080-\u00FF]+/g;

/**
 * Marca de mojibake: «Ã» o «Â» (bytes iniciales C3/C2 de UTF-8) seguidos
 * de un byte de continuación (U+0080–U+00BF). En castellano o portugués
 * legítimos no aparece (en «INFORMAÇÃO» la «Ã» va seguida de «O»).
 */
const PATRON_MARCA_MOJIBAKE = /[ÂÃ][\u0080-\u00BF]/;

/** Carácter de sustitución: el UTF-8 resultante no es válido */
const CARACTER_SUSTITUCION = '\uFFFD';

/**
 * Variantes rotas que la fuente publica tal cual (restos de una
 * concatenación SQL), con el texto que les corresponde. Se corrigen en cada
 * pasada, antes de decodificar: «&' || 'nbsp;» queda «&nbsp;» y se
 * decodifica después (y una que aparezca al decodificar, como en
 * «&amp;' || 'nbsp;», se corrige en la pasada siguiente).
 * @type {ReadonlyArray<{ patron: RegExp, reemplazo: string }>}
 */
const VARIANTES_ROTAS = Object.freeze([
  { patron: /&' \|\| '/g, reemplazo: '&' },
]);

/**
 * Aplica una transformación repetidamente hasta que el texto deja de
 * cambiar, con un máximo de MAX_PASADAS pasadas.
 * @param {string} texto
 * @param {(texto: string) => string} transformar
 * @returns {string}
 */
function hastaEstabilizar(texto, transformar) {
  let actual = texto;
  for (let pasada = 0; pasada < MAX_PASADAS; pasada++) {
    const siguiente = transformar(actual);
    if (siguiente === actual) break;
    actual = siguiente;
  }
  return actual;
}

/**
 * Decodifica una entidad HTML (numérica o con nombre). Las desconocidas o
 * fuera de rango se devuelven intactas.
 * @param {string} entidad - Entidad completa, p. ej. «&amp;»
 * @param {string|undefined} decimal
 * @param {string|undefined} hexadecimal
 * @param {string|undefined} nombre
 * @returns {string}
 */
function decodificarEntidad(entidad, decimal, hexadecimal, nombre) {
  if (nombre !== undefined) return ENTIDADES_HTML[nombre.toLowerCase()] ?? entidad;
  const codigo = decimal !== undefined
    ? parseInt(decimal, BASE_DECIMAL)
    : parseInt(hexadecimal, BASE_HEXADECIMAL);
  try {
    return String.fromCodePoint(codigo);
  } catch {
    return entidad;
  }
}

/**
 * Decodifica una pasada de entidades HTML, tras corregir sus variantes rotas.
 * @param {string} texto
 * @returns {string}
 */
function decodificarEntidades(texto) {
  return VARIANTES_ROTAS
    .reduce((t, { patron, reemplazo }) => t.replace(patron, reemplazo), texto)
    .replace(PATRON_ENTIDAD, decodificarEntidad);
}

/**
 * Repara un tramo Latin-1 con mojibake, interpretando sus caracteres como
 * bytes UTF-8. Si el tramo no tiene marcas de mojibake o el resultado no es
 * UTF-8 válido, se devuelve intacto.
 * @param {string} tramo
 * @returns {string}
 */
function repararTramo(tramo) {
  if (!PATRON_MARCA_MOJIBAKE.test(tramo)) return tramo;
  const reparado = Buffer.from(tramo, 'latin1').toString('utf8');
  return reparado.includes(CARACTER_SUSTITUCION) ? tramo : reparado;
}

/**
 * Repara una pasada de mojibake, tramo a tramo, para que los caracteres
 * fuera de Latin-1 del resto del texto («–», «€») no impidan la reparación.
 * @param {string} texto
 * @returns {string}
 */
function repararMojibake(texto) {
  return texto.replace(PATRON_TRAMO_LATIN1, repararTramo);
}

/**
 * Limpia un texto de la fuente: corrige las variantes rotas de entidades,
 * decodifica las entidades HTML (aunque vengan codificadas varias veces),
 * sustituye por un espacio las etiquetas HTML conocidas (incluido «<br>»),
 * repara el mojibake (UTF-8 leído como Latin-1, aunque esté repetido) y
 * colapsa cualquier secuencia de espacios, tabuladores y saltos de línea en
 * un espacio. Los «�» se dejan como están (el dato se perdió en origen).
 * Lo que no es un texto se devuelve tal cual.
 *
 * @param {*} valor
 * @returns {*}
 */
export function limpiarTexto(valor) {
  if (typeof valor !== 'string') return valor;
  const decodificado = hastaEstabilizar(valor, decodificarEntidades);
  return hastaEstabilizar(decodificado.replace(PATRON_ETIQUETA, ' '), repararMojibake)
    .replace(PATRON_ESPACIOS, ' ')
    .trim();
}

/**
 * Convierte un campo vacío o string vacío a null.
 * @param {*} valor
 * @returns {*}
 */
export function limpiarVacio(valor) {
  return VALORES_VACIOS.includes(valor) ? null : valor;
}

/**
 * Limpia un texto libre de la fuente y convierte el resultado vacío a null.
 * @param {*} valor
 * @returns {*}
 */
export function limpiarCampoTexto(valor) {
  return limpiarVacio(limpiarTexto(valor));
}

/**
 * Limpia el nombre de un organismo (entidades HTML y espacios).
 * La normalización semántica (variantes, tildes) se hace en resolve-entities.js.
 * @param {string|null} nombre
 * @returns {string|null}
 */
export function normalizarOrganismo(nombre) {
  return limpiarTexto(nombre) || null;
}
