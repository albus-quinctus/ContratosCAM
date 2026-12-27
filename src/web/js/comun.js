/**
 * src/web/js/comun.js
 *
 * Utilidades compartidas por index.html (app.js) y ranking.html (ranking.js):
 * formato de importes y fechas, escapado de HTML y URLs, clase del badge de
 * tipo, fecha de actualización, descarga de CSV y diálogos (ficha de detalle y
 * "Sobre los datos").
 */

;(function () {
'use strict';

const { t, locale, formatearNumero } = window.I18n;

// Lo que se muestra cuando falta un importe o una fecha
const SIN_DATO = '—';

// Clase del badge cuando el valor no tiene una propia
const CLASE_BADGE_DEFECTO = 'badge--default';

// Clase del badge de tipo según el fragmento que contiene el tipo (en minúsculas)
const CLASES_TIPO = Object.freeze([
  { fragmento: 'obra',       clase: 'badge--obras' },
  { fragmento: 'servicio',   clase: 'badge--servicios' },
  { fragmento: 'suministro', clase: 'badge--suministros' },
]);

// Formato entero de los importes
const OPCIONES_IMPORTE = Object.freeze({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

// Formato de la fecha de actualización de los datos
const OPCIONES_FECHA_ACTUALIZACION = Object.freeze({ year: 'numeric', month: 'long', day: 'numeric' });

// CSV: separador de columnas, de filas y de los valores de una columna con varios
const SEPARADOR_CSV = ';';
const FIN_FILA_CSV = '\r\n';
const SEPARADOR_LISTA_CSV = ' | ';
// Marca de orden de bytes: Excel abre el CSV como UTF-8
const BOM = '\uFEFF';

// Repositorio del proyecto, y plantilla y título (el `title:` de la plantilla,
// en .github/ISSUE_TEMPLATE/) de las issues de errores en los datos
const URL_REPOSITORIO = 'https://github.com/albus-quinctus/ContratosCAM';
const PLANTILLA_ERROR = 'error-en-datos.md';
const TITULO_ERROR = 'Error en los datos: ';

// Elementos del modal "Sobre los datos"
const IDS_MODAL_SOBRE = Object.freeze({
  boton: 'btn-sobre-datos',
  dialogo: 'modal-sobre',
  cerrar: 'modal-sobre-close',
});

// Elementos del diálogo de detalle (contrato en la portada, empresa en el ranking)
const IDS_DIALOGO_DETALLE = Object.freeze({
  dialogo: 'modal-detalle',
  cerrar: 'modal-close',
});

function formatearImporte(valor) {
  if (valor === null || valor === undefined || isNaN(valor)) return SIN_DATO;
  return formatearNumero(valor, OPCIONES_IMPORTE);
}

/**
 * Convierte una fecha AAAA-MM-DD en DD/MM/AAAA. Si no tiene esa forma se
 * devuelve tal cual.
 * @param {string|null} fecha
 * @returns {string}
 */
function formatearFecha(fecha) {
  if (!fecha) return SIN_DATO;
  const partes = fecha.split('-');
  if (partes.length !== 3) return fecha;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

/** Escapa caracteres HTML para prevenir XSS al insertar en innerHTML. */
function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/**
 * Valida que una URL tenga un protocolo seguro (http/https).
 * Previene inyección de javascript: en atributos href.
 * @param {string} url
 * @returns {string} URL segura o cadena vacía
 */
function sanitizarUrl(url) {
  if (!url) return '';
  const u = String(url).trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/**
 * Clase CSS del badge de tipo de contrato (ver CLASES_TIPO).
 * @param {string|null} tipo
 * @returns {string}
 */
function badgeClass(tipo) {
  if (!tipo) return CLASE_BADGE_DEFECTO;
  const minusculas = tipo.toLowerCase();
  const encontrada = CLASES_TIPO.find(({ fragmento }) => minusculas.includes(fragmento));
  return encontrada ? encontrada.clase : CLASE_BADGE_DEFECTO;
}

/**
 * Fecha en que se generaron los datos, ya escrita en el idioma de la página.
 * @param {object|null} meta - Contenido de meta.json, o null si no se pudo cargar
 * @returns {string|null} null si no se conoce
 */
function textoFechaDatos(meta) {
  if (!meta || !meta.generado_en) return null;
  return new Date(meta.generado_en).toLocaleDateString(locale, OPCIONES_FECHA_ACTUALIZACION);
}

/**
 * Muestra en la cabecera la fecha en que se generaron los datos.
 * @param {object|null} meta - Contenido de meta.json, o null si no se pudo cargar
 */
function mostrarFechaActualizacion(meta) {
  const el = document.getElementById('data-update-date');
  if (!el) return;
  const fecha = textoFechaDatos(meta);
  el.textContent = fecha ? t('actualizacion.fecha', { fecha }) : t('actualizacion.desconocida');
}

/**
 * Escapa un valor para CSV de forma segura:
 * - Une con SEPARADOR_LISTA_CSV los valores de una columna con varios
 * - Envuelve en comillas si contiene separador, comillas o saltos de línea
 * - Escapa comillas dobles duplicándolas ("")
 * - Previene CSV injection: si empieza con =, +, -, @ se prefija con apóstrofe
 * @param {*} valor
 * @returns {string}
 */
function escaparCsv(valor) {
  let v = Array.isArray(valor) ? valor.join(SEPARADOR_LISTA_CSV) : String(valor ?? '');
  // Prevenir CSV injection (fórmulas en Excel)
  if (/^[=+\-@\t\r]/.test(v)) {
    v = "'" + v;
  }
  if (v.includes(SEPARADOR_CSV) || v.includes('"') || v.includes('\n') || v.includes('\r')) {
    return '"' + v.replace(/"/g, '""') + '"';
  }
  return v;
}

/**
 * Descarga un CSV con la cabecera y las filas dadas. El fichero se llama
 * `<prefijo>-<AAAA-MM-DD>.csv`.
 * @param {string} prefijo - Comienzo del nombre del fichero
 * @param {string[]} cabecera - Nombres de las columnas
 * @param {Array<Array<*>>} filas - Valores de cada fila, en el orden de la cabecera
 */
function descargarCsv(prefijo, cabecera, filas) {
  const lineas = [cabecera, ...filas].map(fila => fila.map(escaparCsv).join(SEPARADOR_CSV));
  const blob = new Blob([BOM + lineas.join(FIN_FILA_CSV)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = prefijo + '-' + new Date().toISOString().split('T')[0] + '.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Enlace para abrir una issue que avise de un error en un contrato. Solo lleva
 * la plantilla y el título: con `body` se perdería el texto de la plantilla.
 * @param {object} contrato
 * @param {string} urlFicha - Enlace a su ficha
 * @returns {string}
 */
function urlAvisarError(contrato, urlFicha) {
  const parametros = new URLSearchParams({
    template: PLANTILLA_ERROR,
    title: TITULO_ERROR + (contrato.expediente || contrato.id) + ' · ' + urlFicha,
  });
  return URL_REPOSITORIO + '/issues/new?' + parametros;
}

/**
 * Muestra un mensaje en el cuerpo del modal (en vez de una ficha).
 * @param {HTMLElement} contenido - Cuerpo del modal
 * @param {string} texto
 * @param {boolean} [cargando] - Si es true, con indicador de carga
 */
function mostrarEstadoModal(contenido, texto, cargando = false) {
  contenido.innerHTML =
    '<div class="empty-state">' + (cargando ? '<div class="loading-spinner"></div>' : '') + '<p></p></div>';
  contenido.querySelector('p').textContent = texto;
}

/**
 * Indica si un clic cae fuera del cuadro del diálogo. Un clic en el fondo
 * (::backdrop) llega con el propio diálogo como destino.
 * @param {HTMLDialogElement} dialogo
 * @param {MouseEvent} e
 * @returns {boolean}
 */
function clicFueraDelCuadro(dialogo, e) {
  const { left, right, top, bottom } = dialogo.getBoundingClientRect();
  return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
}

/**
 * Prepara un diálogo modal: se cierra con su botón, pulsando fuera del cuadro
 * y con Escape (nativo), y al cerrarse devuelve el foco a quien lo abrió.
 * @param {HTMLDialogElement} dialogo
 * @param {HTMLButtonElement} botonCerrar
 * @param {() => void} [alCerrar] - Se llama cada vez que se cierra
 * @returns {(disparador: HTMLElement) => void} Abre el diálogo
 */
function prepararDialogo(dialogo, botonCerrar, alCerrar = () => {}) {
  let disparador = null;
  botonCerrar.addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('click', e => {
    if (e.target === dialogo && clicFueraDelCuadro(dialogo, e)) dialogo.close();
  });
  dialogo.addEventListener('close', () => {
    alCerrar();
    if (disparador?.isConnected) disparador.focus();
    disparador = null;
  });
  return nuevoDisparador => {
    disparador = nuevoDisparador;
    if (!dialogo.open) dialogo.showModal();
    botonCerrar.focus();
  };
}

/**
 * Prepara el diálogo de detalle de la página (ver prepararDialogo).
 * @param {() => void} alCerrar
 * @returns {(disparador: HTMLElement) => void}
 */
function prepararDialogoDetalle(alCerrar) {
  return prepararDialogo(
    document.getElementById(IDS_DIALOGO_DETALLE.dialogo),
    document.getElementById(IDS_DIALOGO_DETALLE.cerrar),
    alCerrar,
  );
}

/**
 * Abre el modal "Sobre los datos" con su botón. No hace nada si la página no
 * lo tiene.
 */
function inicializarModalSobre() {
  const boton = document.getElementById(IDS_MODAL_SOBRE.boton);
  const dialogo = document.getElementById(IDS_MODAL_SOBRE.dialogo);
  const cerrar = document.getElementById(IDS_MODAL_SOBRE.cerrar);
  if (!boton || !dialogo || !cerrar) return;

  const abrir = prepararDialogo(dialogo, cerrar);
  boton.addEventListener('click', () => abrir(boton));
}

window.Comun = Object.freeze({
  SIN_DATO,
  CLASE_BADGE_DEFECTO,
  formatearNumero,
  formatearImporte,
  formatearFecha,
  esc,
  sanitizarUrl,
  debounce,
  badgeClass,
  textoFechaDatos,
  mostrarFechaActualizacion,
  descargarCsv,
  urlAvisarError,
  mostrarEstadoModal,
  prepararDialogo,
  prepararDialogoDetalle,
  inicializarModalSobre,
});

})();
