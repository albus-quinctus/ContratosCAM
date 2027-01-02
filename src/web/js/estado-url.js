/**
 * src/web/js/estado-url.js
 *
 * Estado de index.html (app.js) y ranking.html (ranking.js) en la URL: años,
 * búsqueda, filtros, orden y ficha abierta (y, en el ranking, la pestaña, en el
 * ancla), para poder compartir un enlace a lo que se está viendo. También construye los enlaces entre páginas. Los filtros reemplazan la entrada del historial; abrir
 * una ficha añade una, así que «Atrás» la cierra.
 *
 * Solo se escribe lo que difiere del valor por defecto.
 */

;(function () {
'use strict';

// Páginas a las que se enlaza con parámetros
const PAGINA = Object.freeze({
  CONTRATOS: 'index.html',
  RANKING: 'ranking.html',
  ORGANISMO: 'organismo.html',
});

// Parámetro del organismo: su filtro en la portada y el ranking, y su ficha
const PARAMETRO_ORGANISMO = 'organismo';
// Parámetro de la ficha de un ayuntamiento, que es la misma página
const PARAMETRO_AYUNTAMIENTO = 'ayuntamiento';

// Controles de las páginas cuyo valor va en la URL (cada página tiene algunos)
const PARAMETROS_URL = Object.freeze([
  { nombre: 'q',             id: 'input-busqueda' },
  { nombre: 'tipo',          id: 'filtro-tipo' },
  { nombre: 'tema',          id: 'filtro-tema' },
  { nombre: 'categoria',     id: 'filtro-categoria' },
  { nombre: PARAMETRO_ORGANISMO, id: 'filtro-organismo' },
  { nombre: 'procedimiento', id: 'filtro-procedimiento' },
  { nombre: 'estado',        id: 'filtro-estado' },
  { nombre: 'ute',           id: 'filtro-ute' },
  { nombre: 'plazo',         id: 'filtro-plazo' },
  { nombre: 'importe_min',   id: 'filtro-importe-min' },
  { nombre: 'importe_max',   id: 'filtro-importe-max' },
  { nombre: 'desde',         id: 'filtro-fecha-desde' },
  { nombre: 'hasta',         id: 'filtro-fecha-hasta' },
  { nombre: 'orden',         id: 'ordenar-por' },
  { nombre: 'vista',         id: 'vista-importe' },
]);

// El selector de organismos depende del de categoría, que se restaura antes
const ID_CATEGORIA = 'filtro-categoria';

// Resto de parámetros
const PARAMETRO = Object.freeze({
  ANIOS: 'anios',
  COLUMNA: 'col',
  DIRECCION: 'dir',
  CONTRATO: 'contrato',
  ANIO_CONTRATO: 'anio',
  EMPRESA: 'empresa',
  ORGANISMO: PARAMETRO_ORGANISMO,
  AYUNTAMIENTO: PARAMETRO_AYUNTAMIENTO,
});

// Parámetros de cada tipo de ficha abierta, por el que la identifica
const PARAMETROS_DE_FICHA = Object.freeze({
  [PARAMETRO.CONTRATO]: Object.freeze([PARAMETRO.CONTRATO, PARAMETRO.ANIO_CONTRATO]),
  [PARAMETRO.EMPRESA]: Object.freeze([PARAMETRO.EMPRESA]),
});

const SEPARADOR_LISTA = ',';
// Nombre en la URL de la entrada del índice sin año
const ANIO_SIN_FECHA = 'sin-fecha';
// Marca en el estado del historial de las entradas que añade abrir una ficha
const MARCA_HISTORIAL = 'contratoscamFicha';
const SELECTOR_CASILLAS_ANIOS = '#selector-anios-casillas input';
const SELECTOR_ENLACES_IDIOMA = 'a[data-idioma]';

// Valor de cada control de la página antes de tocarlo, por id
const valoresPorDefecto = new Map();
// Ficheros del índice marcados por defecto
let aniosPorDefecto = new Set();

/** @returns {Array<{nombre: string, id: string}>} Parámetros con control en esta página */
function parametrosDeLaPagina() {
  return PARAMETROS_URL.filter(({ id }) => document.getElementById(id));
}

/**
 * Anota el valor por defecto de los controles. Se llama con sus opciones ya
 * puestas y antes de restaurar nada.
 */
function preparar() {
  for (const { id } of parametrosDeLaPagina()) valoresPorDefecto.set(id, document.getElementById(id).value);
}

/** @returns {URLSearchParams} Parámetros de la URL actual */
function leer() {
  return new URLSearchParams(location.search);
}

/**
 * @param {URLSearchParams} parametros
 * @returns {boolean} Si cambian lo que se muestra al abrir la página
 */
function hayFiltros(parametros) {
  return [...PARAMETROS_URL.map(({ nombre }) => nombre), PARAMETRO.ANIOS, PARAMETRO.COLUMNA, PARAMETRO.DIRECCION]
    .some(nombre => parametros.has(nombre));
}

/**
 * Pone en unos controles el valor de la URL.
 * @param {URLSearchParams} parametros
 * @param {string[]} ids - Ids de los controles
 * @returns {Array<{id: string, texto: string}>} Selectores sin la opción que pide la URL
 */
function restaurarControles(parametros, ids) {
  const selects = new Map();
  for (const { nombre, id } of parametrosDeLaPagina()) {
    if (!ids.includes(id) || !parametros.has(nombre)) continue;
    const control = document.getElementById(id);
    const valor = parametros.get(nombre);
    if (control instanceof HTMLSelectElement) selects.set(id, { valor, texto: valor });
    else control.value = valor;
  }
  return DatosCAM.restaurarValores(selects);
}

/**
 * Pone en todos los controles el valor de la URL y avisa de lo que no existe.
 * @param {URLSearchParams} parametros
 * @param {object[]} contratos - Contratos de los que salen los selectores
 */
function restaurarFiltros(parametros, contratos) {
  const perdidos = restaurarControles(parametros, [ID_CATEGORIA]);
  Filtros.filtrarOrganismosPorCategoria(contratos, document.getElementById(ID_CATEGORIA).value);
  const resto = PARAMETROS_URL.map(({ id }) => id).filter(id => id !== ID_CATEGORIA);
  Filtros.avisarFiltrosQuitados([...perdidos, ...restaurarControles(parametros, resto)]);
}

/**
 * @param {{anio: string|null}} entrada - Entrada del índice
 * @returns {string} Cómo se nombra su año en la URL
 */
function anioDeEntrada(entrada) {
  return entrada?.anio ?? ANIO_SIN_FECHA;
}

/**
 * @param {Array<{anio: string|null}>} entradas
 * @returns {string} Sus años, como van en el parámetro de la URL
 */
function listaAnios(entradas) {
  return entradas.map(anioDeEntrada).join(SEPARADOR_LISTA);
}

/**
 * Años que pide la URL (o los de por defecto), más el del contrato que haya que
 * abrir.
 * @param {URLSearchParams} parametros
 * @param {{ archivos: object[], porDefecto: string[] }} indice
 * @returns {object[]} Entradas del índice
 */
function entradasPedidas(parametros, indice) {
  const porDefecto = new Set(indice.porDefecto);
  const pedidos = parametros.get(PARAMETRO.ANIOS)?.split(SEPARADOR_LISTA) ?? [];
  let elegidos = indice.archivos.filter(entrada => pedidos.includes(anioDeEntrada(entrada)));
  if (elegidos.length === 0) elegidos = indice.archivos.filter(entrada => porDefecto.has(entrada.archivo));
  const delContrato = parametros.get(PARAMETRO.ANIO_CONTRATO);
  return indice.archivos.filter(
    entrada => elegidos.includes(entrada) || anioDeEntrada(entrada) === delContrato);
}

/**
 * Marca en el selector de años los que pide la URL (ver entradasPedidas).
 * @param {URLSearchParams} parametros
 * @param {{ archivos: object[], porDefecto: string[] }} indice
 * @returns {object[]} Entradas del índice marcadas
 */
function restaurarAnios(parametros, indice) {
  aniosPorDefecto = new Set(indice.porDefecto);
  const marcadas = entradasPedidas(parametros, indice);
  document.querySelectorAll(SELECTOR_CASILLAS_ANIOS).forEach(casilla => {
    casilla.checked = marcadas.some(entrada => entrada.archivo === casilla.value);
  });
  window.SelectorAnios.sincronizar();
  return marcadas;
}

/**
 * Los enlaces del selector de idioma (ver js/i18n.js) se crean al cargar la
 * página: se les pone la consulta y el ancla actuales.
 */
function actualizarEnlacesIdioma() {
  document.querySelectorAll(SELECTOR_ENLACES_IDIOMA).forEach(enlace => {
    const url = new URL(enlace.href);
    url.search = location.search;
    url.hash = location.hash;
    enlace.href = url.href;
  });
}

/** @param {URL} url - Sustituye a la de la entrada actual del historial */
function reemplazarUrl(url) {
  history.replaceState(history.state, '', url);
  actualizarEnlacesIdioma();
}

/** @param {string} ancla - Sin «#»; vacía, la URL se queda sin ancla */
function escribirAncla(ancla) {
  const url = new URL(location.href);
  url.hash = ancla;
  reemplazarUrl(url);
}

/**
 * Escribe en la URL los años, los filtros y lo que se indique. Conserva la
 * ficha abierta.
 * @param {object} estado
 * @param {Array<{archivo: string, anio: string|null}>} estado.anios - Entradas marcadas
 * @param {Object<string, string>} [estado.extra] - Otros parámetros
 */
function escribir({ anios, extra = {} }) {
  const actuales = leer();
  const parametros = new URLSearchParams();
  for (const { nombre, id } of parametrosDeLaPagina()) {
    const { value } = document.getElementById(id);
    if (value !== valoresPorDefecto.get(id)) parametros.set(nombre, value);
  }
  const sonLosPorDefecto = anios.length === aniosPorDefecto.size
    && anios.every(entrada => aniosPorDefecto.has(entrada.archivo));
  if (!sonLosPorDefecto) parametros.set(PARAMETRO.ANIOS, listaAnios(anios));
  for (const [nombre, valor] of Object.entries(extra)) parametros.set(nombre, valor);
  for (const nombre of Object.values(PARAMETROS_DE_FICHA).flat()) {
    if (actuales.has(nombre)) parametros.set(nombre, actuales.get(nombre));
  }
  const url = new URL(location.href);
  url.search = parametros.toString();
  reemplazarUrl(url);
}

/**
 * @param {URL} url
 * @param {Object<string, string>} parametros
 * @returns {URL} La misma URL, con esos parámetros puestos
 */
function conParametros(url, parametros) {
  for (const [nombre, valor] of Object.entries(parametros)) url.searchParams.set(nombre, valor);
  return url;
}

/**
 * Enlace a otra página del mismo idioma.
 * @param {string} pagina - Ver PAGINA
 * @param {Object<string, string>} parametros
 * @returns {string}
 */
function urlPagina(pagina, parametros) {
  return conParametros(new URL(pagina, location.href), parametros).href;
}

/**
 * @param {string} nombre - El del organismo, tal cual
 * @returns {string} Enlace a su ficha
 */
function urlOrganismo(nombre) {
  return urlPagina(PAGINA.ORGANISMO, { [PARAMETRO.ORGANISMO]: nombre });
}

/**
 * @param {string} municipio
 * @returns {string} Enlace a la ficha de su ayuntamiento
 */
function urlAyuntamiento(municipio) {
  return urlPagina(PAGINA.ORGANISMO, { [PARAMETRO.AYUNTAMIENTO]: municipio });
}

/**
 * Enlace a una ficha, sin los filtros que haya puestos.
 * @param {string} param - El que la identifica (PARAMETRO.CONTRATO o PARAMETRO.EMPRESA)
 * @param {string} valor
 * @param {Object<string, string>} [extra]
 * @returns {string}
 */
function urlFicha(param, valor, extra = {}) {
  return conParametros(new URL(location.pathname, location.origin), { [param]: valor, ...extra }).href;
}

/**
 * Anota en la URL la ficha que se abre, como una entrada nueva del historial.
 * No hace nada si la URL ya es la de esa ficha.
 * @param {string} param
 * @param {string} valor
 * @param {Object<string, string>} [extra]
 */
function abrirEnUrl(param, valor, extra = {}) {
  if (leer().get(param) === valor) return;
  const url = conParametros(new URL(location.href), { [param]: valor, ...extra });
  history.pushState({ [MARCA_HISTORIAL]: true }, '', url);
}

/**
 * Quita de la URL la ficha que se cierra: vuelve atrás si su entrada la añadió
 * abrirEnUrl, y si no (se llegó con el enlace) la reemplaza.
 * @param {string} param
 */
function cerrarEnUrl(param) {
  if (!leer().has(param)) return;
  if (history.state?.[MARCA_HISTORIAL]) {
    history.back();
    return;
  }
  const url = new URL(location.href);
  for (const nombre of PARAMETROS_DE_FICHA[param]) url.searchParams.delete(nombre);
  reemplazarUrl(url);
}

/** @param {(parametros: URLSearchParams) => void} alCambiar - Al ir atrás o adelante */
function alVolver(alCambiar) {
  window.addEventListener('popstate', () => {
    actualizarEnlacesIdioma();
    alCambiar(leer());
  });
}

window.EstadoUrl = Object.freeze({
  PAGINA,
  PARAMETRO,
  preparar,
  leer,
  hayFiltros,
  restaurarControles,
  restaurarFiltros,
  entradasPedidas,
  restaurarAnios,
  anioDeEntrada,
  listaAnios,
  urlPagina,
  urlOrganismo,
  urlAyuntamiento,
  escribir,
  escribirAncla,
  urlFicha,
  abrirEnUrl,
  cerrarEnUrl,
  alVolver,
});

})();
