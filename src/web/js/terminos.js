/**
 * src/web/js/terminos.js
 *
 * Términos explicados: una palabra con subrayado de puntos que, al pasar el
 * ratón, enfocarla o tocarla, muestra su definición con un enlace a su entrada
 * del glosario (datos.html). Cada término es un botón con data-termino, escrito
 * en el HTML de la página o con htmlTermino; los eventos se atienden en el
 * documento, así que valen para lo que se pinte después.
 *
 * Hay una sola definición a la vista. Se inserta tras su botón (para llegar a
 * su enlace con el tabulador) y se muestra como popover, por encima de las
 * tablas con desplazamiento y de los diálogos.
 */

;(function () {
'use strict';

const { t } = window.I18n;

// Comienzo del ancla de cada término en el glosario de datos.html y de las
// claves de su definición (locales: ayudas.textos)
const PREFIJO_ANCLA = 'glosario-';
const PREFIJO_DEFINICION = 'ayudas.textos.';

/** Términos sueltos */
const TERMINOS_SIMPLES = Object.freeze([
  'importe', 'sinIva', 'valorEstimado', 'adjudicatario', 'ute', 'repartirUte', 'acuerdoMarco', 'gastoMaximo',
  'vistaImporte', 'organoContratacion', 'expediente', 'nif', 'ted', 'cpv', 'plazoOfertas', 'categoriaOrganismo',
  'tipoContrato', 'procedimientoContrato', 'estadoContrato',
]);

/**
 * Términos con un valor por cada clave del dato (estado.resuelto,
 * tipo.obras…). Lo comprueba scripts/_qa-terminos.js.
 */
const GRUPOS_TERMINOS = Object.freeze({
  estado: Object.freeze([
    'en_licitacion', 'en_evaluacion', 'pre_adjudicado', 'adjudicado', 'formalizado', 'resuelto', 'anulado',
    'posiblemente_resuelto', 'publicado',
  ]),
  tipo: Object.freeze([
    'servicios', 'suministros', 'obras', 'administrativo_especial', 'privado', 'gestion_servicios_publicos',
    'colaboracion_publico_privada', 'concesion_obras', 'concesion_servicios', 'patrimonial',
  ]),
  procedimiento: Object.freeze([
    'abierto', 'abierto_simplificado', 'abierto_simplificado_abreviado', 'restringido', 'negociado',
    'negociado_sin_publicidad', 'negociado_con_publicidad', 'licitacion_con_negociacion', 'dialogo_competitivo',
    'asociacion_innovacion', 'derivado_asociacion_innovacion', 'basado_acuerdo_marco', 'sistema_dinamico',
    'concurso_proyectos', 'menor', 'normas_internas',
  ]),
});

// Lo que un término no toma de su propia clave: una definición más corta que la
// del glosario, o la entrada de otro término
const AJUSTES_TERMINOS = Object.freeze({
  'estado.resuelto': Object.freeze({ definicion: 'ayudas.cortas.estado.resuelto' }),
  repartirUte: Object.freeze({ ancla: PREFIJO_ANCLA + 'ute' }),
});

/**
 * @type {Readonly<Record<string, { definicion: string, ancla: string }>>}
 *   Clave del término → texto de su definición y ancla de su entrada
 */
const TERMINOS = Object.freeze(Object.fromEntries([
  ...TERMINOS_SIMPLES,
  ...Object.entries(GRUPOS_TERMINOS).flatMap(([grupo, valores]) => valores.map(valor => grupo + '.' + valor)),
].map(clave => [clave, Object.freeze({
  definicion: PREFIJO_DEFINICION + clave,
  ancla: PREFIJO_ANCLA + clave.replaceAll('.', '-'),
  ...AJUSTES_TERMINOS[clave],
})])));

const ATRIBUTO_TERMINO = 'data-termino';
const SELECTOR_TERMINO = '[' + ATRIBUTO_TERMINO + ']';
const CLASE_TERMINO = 'termino';
const ID_DEFINICION = 'definicion-termino';
// Separación entre la palabra y su definición, y de esta al borde de la ventana
const SEPARACION = 4;
const MARGEN_VENTANA = 8;
// Lo que tarda en cerrarse al apartar el ratón, para poder llegar a la definición
const MS_CIERRE = 200;
const PUNTERO_RATON = 'mouse';
const TECLA_CERRAR = 'Escape';

/**
 * @param {string} clave - De TERMINOS
 * @param {string} contenido - HTML de la palabra, ya escapado
 * @returns {string} El botón del término; el contenido tal cual si no lo es
 */
function htmlTermino(clave, contenido) {
  if (!Object.hasOwn(TERMINOS, clave)) return contenido;
  return '<button type="button" class="' + CLASE_TERMINO + '" ' + ATRIBUTO_TERMINO + '="' + clave +
    '" aria-expanded="false">' + contenido + '</button>';
}

/**
 * @param {string} clave - De TERMINOS
 * @param {string} texto
 * @returns {HTMLButtonElement} El botón del término (ver htmlTermino)
 */
function botonTermino(clave, texto) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = CLASE_TERMINO;
  boton.setAttribute(ATRIBUTO_TERMINO, clave);
  boton.setAttribute('aria-expanded', 'false');
  boton.textContent = texto;
  return boton;
}

let definicion = null; // El elemento de la definición; se crea la primera vez
let abierto = null;    // El botón cuya definición se ve
let fijado = false;    // Si se abrió pulsando: no se cierra al apartar el ratón
let cierrePendiente;

/** @returns {HTMLElement} */
function elementoDefinicion() {
  if (!definicion) {
    definicion = document.createElement('span');
    definicion.id = ID_DEFINICION;
    definicion.className = 'termino-def';
    definicion.popover = 'manual';
  }
  return definicion;
}

/** Pone la definición bajo su palabra o, si no cabe, encima. */
function colocar() {
  if (!abierto?.isConnected) return;
  const palabra = abierto.getBoundingClientRect();
  const { offsetWidth: ancho, offsetHeight: alto } = definicion;
  const izquierda = Math.min(palabra.left, document.documentElement.clientWidth - ancho - MARGEN_VENTANA);
  const debajo = palabra.bottom + SEPARACION;
  const encima = palabra.top - SEPARACION - alto;
  const cabeDebajo = debajo + alto <= window.innerHeight || encima < 0;
  definicion.style.left = Math.max(MARGEN_VENTANA, izquierda) + 'px';
  definicion.style.top = (cabeDebajo ? debajo : encima) + 'px';
}

function cerrar() {
  clearTimeout(cierrePendiente);
  if (!abierto) return;
  abierto.setAttribute('aria-expanded', 'false');
  abierto.removeAttribute('aria-describedby');
  abierto.removeAttribute('aria-controls');
  definicion.remove();
  abierto = null;
  fijado = false;
}

/** @param {HTMLElement} boton - Con la clave de su término en data-termino */
function abrir(boton) {
  clearTimeout(cierrePendiente);
  // Sin traducciones aún no hay nada que decir
  if (boton === abierto || !window.i18next?.isInitialized) return;
  cerrar();
  const { definicion: clave, ancla } = TERMINOS[boton.getAttribute(ATRIBUTO_TERMINO)];
  const elemento = elementoDefinicion();
  const enlace = document.createElement('a');
  enlace.href = DatosCAM.urlSobre(ancla);
  enlace.textContent = t('ayudas.glosario');
  elemento.replaceChildren(t(clave) + ' ', enlace);
  abierto = boton;
  boton.after(elemento);
  elemento.showPopover();
  boton.setAttribute('aria-expanded', 'true');
  boton.setAttribute('aria-describedby', ID_DEFINICION);
  boton.setAttribute('aria-controls', ID_DEFINICION);
  colocar();
}

/** @returns {boolean} Si un nodo es la palabra abierta o está en su definición */
const esDelAbierto = nodo => Boolean(abierto) && (abierto.contains(nodo) || definicion.contains(nodo));

// Se atiende en la fase de captura: pulsar un término o su definición no llega
// a la fila de la tabla en la que estén (que abriría su ficha)
document.addEventListener('click', e => {
  const boton = e.target.closest(SELECTOR_TERMINO);
  if (!boton) {
    if (esDelAbierto(e.target)) e.stopPropagation();
    else cerrar();
    return;
  }
  e.stopPropagation();
  if (boton === abierto && fijado) {
    cerrar();
    return;
  }
  abrir(boton);
  fijado = true;
}, true);

document.addEventListener('focusin', e => {
  const boton = e.target.closest(SELECTOR_TERMINO);
  if (boton) abrir(boton);
  else if (!esDelAbierto(e.target)) cerrar();
});

document.addEventListener('pointerover', e => {
  if (e.pointerType !== PUNTERO_RATON) return;
  const boton = e.target.closest(SELECTOR_TERMINO);
  if (boton) abrir(boton);
  else if (esDelAbierto(e.target)) clearTimeout(cierrePendiente);
});

document.addEventListener('pointerout', e => {
  if (e.pointerType !== PUNTERO_RATON || fijado || !esDelAbierto(e.target) || esDelAbierto(e.relatedTarget)) return;
  if (document.activeElement === abierto) return;
  clearTimeout(cierrePendiente);
  cierrePendiente = setTimeout(cerrar, MS_CIERRE);
});

// En la captura y sin propagarse, para que dentro de un diálogo cierre solo la
// definición
document.addEventListener('keydown', e => {
  if (e.key !== TECLA_CERRAR || !abierto?.isConnected) return;
  e.preventDefault();
  e.stopPropagation();
  if (definicion.contains(document.activeElement)) abierto.focus();
  cerrar();
}, true);

// Un diálogo que se cierra se lleva su definición
document.addEventListener('close', cerrar, true);
window.addEventListener('scroll', colocar, { capture: true, passive: true });
window.addEventListener('resize', colocar);

window.Terminos = Object.freeze({
  TERMINOS,
  GRUPOS_TERMINOS,
  htmlTermino,
  botonTermino,
});

})();
