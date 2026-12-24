/**
 * src/web/js/presentacion.js
 *
 * Utilidades de presentación compartidas por index.html (app.js) y
 * ranking.html (ranking.js): cifras abreviadas, marcas y notas de los
 * importes, estilo y alternativas de texto de las gráficas, y movimiento.
 */

;(function () {
'use strict';

const { t, locale } = window.I18n;

// A partir de este importe las cifras destacadas se muestran en millones
const UN_MILLON = 1e6;
// A partir de este número de millones ya no se muestran decimales
const MILLONES_SIN_DECIMALES = 100;
// Lo que se muestra cuando no hay importe que sumar
const SIN_IMPORTE = '—';

// Colores de las gráficas: deben coincidir con las variables de css/styles.css
const COLOR_PRINCIPAL = '#c8102e';
const COLOR_RELLENO = 'rgba(200,16,46,.08)';
const COLOR_TEXTO = '#3d434d';
const COLOR_FILETE = '#e5e0d5';
const COLOR_FONDO = '#faf8f3';
const FUENTE_GRAFICAS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

// Series de las gráficas de sectores: el rojo de acento y luego tintas y ocres
const COLORES = Object.freeze([
  COLOR_PRINCIPAL, '#16191f', '#6a6f78', '#a8a294', '#7a1f2b',
  '#3d5a73', '#b08d57', '#4f6b52', '#cfc9bd', '#8c5a3c',
]);

// Preferencia del sistema para reducir las animaciones
const CONSULTA_MOVIMIENTO_REDUCIDO = '(prefers-reduced-motion: reduce)';

// Alternativas de texto de las gráficas: sufijo del id de su tabla (tras el del
// canvas), separador de los datos de la etiqueta y dónde está el título
const SUFIJO_TABLA_GRAFICA = '-tabla';
const SEPARADOR_DATOS_GRAFICA = '; ';
const SELECTOR_TARJETA_GRAFICA = '.chart-card';
const SELECTOR_TITULO_GRAFICA = '.chart-title';
// Celdas de cada fila de esa tabla: la cabecera tiene dos encabezados de
// columna; cada fila de datos, el encabezado de la fila y su cifra
const CELDAS_CABECERA_GRAFICA = Object.freeze([
  { elemento: 'th', alcance: 'col' },
  { elemento: 'th', alcance: 'col' },
]);
const CELDAS_FILA_GRAFICA = Object.freeze([
  { elemento: 'th', alcance: 'row' },
  { elemento: 'td' },
]);

/**
 * Importe abreviado en millones si es grande.
 * @param {number} valor - Mayor que 0
 * @param {string} exacto - El importe ya formateado entero (p. ej. "11.763.175.469 €")
 * @returns {string}
 */
function importeAbreviado(valor, exacto) {
  if (valor < UN_MILLON) return exacto;
  const millones = valor / UN_MILLON;
  const decimales = millones >= MILLONES_SIN_DECIMALES ? 0 : 1;
  return t('comun.millones', {
    cifra: millones.toLocaleString(locale, { maximumFractionDigits: decimales }),
  });
}

/**
 * Muestra un importe destacado: abreviado en millones si es grande, con la
 * cifra exacta en el title, o una raya si no hay importe.
 * @param {HTMLElement} el
 * @param {number} valor
 * @param {string} exacto - El importe ya formateado entero (p. ej. "11.763.175.469 €")
 */
function mostrarImporteDestacado(el, valor, exacto) {
  if (!(valor > 0)) {
    el.textContent = SIN_IMPORTE;
    el.title = '';
    return;
  }
  el.title = exacto;
  el.textContent = importeAbreviado(valor, exacto);
}

/**
 * Muestra bajo un importe destacado el techo de los acuerdos marco, que no
 * está sumado en él. Se oculta si no hay techo.
 * @param {HTMLElement} el
 * @param {number} techo
 * @param {(valor: number) => string} formatear - Formato entero del importe
 */
function mostrarTecho(el, techo, formatear) {
  el.hidden = !(techo > 0);
  if (el.hidden) return;
  el.title = formatear(techo);
  el.textContent = t('comun.techoAparte', { importe: importeAbreviado(techo, formatear(techo)) });
}

/**
 * HTML de las marcas del importe de un contrato (acuerdo marco y avisos).
 * Con enlace, cada una lleva a su explicación en sobre.html; sin él (en una
 * fila de la tabla, que abre la ficha al pulsarla), queda como texto.
 * @param {object} c - Contrato del listado
 * @param {(texto: string) => string} esc - Escapa texto para HTML
 * @param {{ conEnlace?: boolean }} [opciones]
 * @returns {string} Vacío si no tiene marcas
 */
function htmlMarcasImporte(c, esc, { conEnlace = false } = {}) {
  return DatosCAM.marcasImporte(c).map(({ texto, url }) => (conEnlace
    ? '<a class="badge badge--marca" href="' + esc(url) + '">' + esc(texto) + '</a>'
    : '<span class="badge badge--marca">' + esc(texto) + '</span>'
  )).join(' ');
}

/**
 * Partes de la nota que dice qué no está sumado en las cifras de una
 * selección, en orden. `cuenta` y `importe` leen el resumen (ver
 * DatosCAM.resumenImportes; el ranking añade lo que queda sin repartir y los
 * acuerdos marco que se ven en su otra vista); las partes sin ningún contrato
 * no se muestran.
 */
const PARTES_NOTA_CIFRAS = Object.freeze([
  { clave: 'notas.techo', cuenta: r => r.acuerdosMarco, importe: r => r.techo },
  { clave: 'notas.fueraDeTotales', cuenta: r => r.fueraDeTotales },
  { clave: 'notas.sinImporte', cuenta: r => r.sinImporte },
  { clave: 'notas.sinRepartir', cuenta: r => r.sinRepartir || 0, importe: r => r.importeSinRepartir },
  { clave: 'notas.acuerdosMarcoAparte', cuenta: r => r.acuerdosMarcoAparte || 0 },
]);

/**
 * Muestra la nota que dice qué no está sumado, con el enlace a «Cómo leer las
 * cifras». Se oculta si todo está sumado.
 * @param {HTMLElement} el
 * @param {object} resumen - Resumen de importes (y, en el ranking, lo que queda sin repartir)
 * @param {(valor: number) => string} formatear - Formato entero del importe
 */
function mostrarNotaCifras(el, resumen, formatear) {
  const partes = PARTES_NOTA_CIFRAS
    .filter(parte => parte.cuenta(resumen) > 0)
    .map(parte => t(parte.clave, {
      count: parte.cuenta(resumen),
      importe: parte.importe ? formatear(parte.importe(resumen)) : '',
    }));
  el.hidden = partes.length === 0;
  el.textContent = '';
  if (el.hidden) return;
  const enlace = document.createElement('a');
  enlace.href = DatosCAM.URL_COMO_LEER_CIFRAS;
  enlace.textContent = t('notas.comoLeer');
  el.append(partes.join(' · ') + '. ', enlace);
}

/**
 * Indica si Chart.js ha cargado. Se carga desde un CDN, así que puede faltar
 * (bloqueadores, CDN caído): en ese caso se oculta la sección de las gráficas
 * y el resto de la página sigue funcionando.
 * @param {HTMLElement} seccion - Sección que contiene las gráficas
 * @returns {boolean}
 */
function graficasDisponibles(seccion) {
  const disponibles = typeof window.Chart === 'function';
  if (!disponibles) seccion.hidden = true;
  return disponibles;
}

/**
 * Aplica a Chart.js la tipografía y los colores de la web. Se llama antes de
 * crear cada gráfica. La animación no se fija aquí sino con
 * animacionGraficas, porque las opciones de cada gráfica pisan Chart.defaults.
 */
function aplicarEstiloGraficas() {
  Chart.defaults.font.family = FUENTE_GRAFICAS;
  Chart.defaults.color = COLOR_TEXTO;
  Chart.defaults.borderColor = COLOR_FILETE;
}

/**
 * Indica si el sistema pide reducir las animaciones.
 * @returns {boolean}
 */
function movimientoReducido() {
  return window.matchMedia(CONSULTA_MOVIMIENTO_REDUCIDO).matches;
}

/**
 * Opción `animation` de Chart.js: sin animación con movimiento reducido.
 * @param {number} duracionMs
 * @returns {false|{ duration: number }}
 */
function animacionGraficas(duracionMs) {
  return movimientoReducido() ? false : { duration: duracionMs };
}

/** Vuelve al principio de la página (al cambiar de página de una tabla). */
function subirAlInicio() {
  window.scrollTo({ top: 0, behavior: movimientoReducido() ? 'auto' : 'smooth' });
}

/**
 * Fila de tabla con una celda por texto, según la configuración de cada columna.
 * @param {string[]} textos
 * @param {ReadonlyArray<{ elemento: string, alcance?: string }>} celdas
 * @returns {HTMLTableRowElement}
 */
function filaTabla(textos, celdas) {
  const fila = document.createElement('tr');
  textos.forEach((texto, i) => {
    const celda = document.createElement(celdas[i].elemento);
    if (celdas[i].alcance) celda.scope = celdas[i].alcance;
    celda.textContent = texto;
    fila.append(celda);
  });
  return fila;
}

/** Crea, tras el contenedor de la gráfica, el desplegable con su tabla de datos. */
function crearTablaGrafica(canvas) {
  const detalles = document.createElement('details');
  detalles.className = 'tabla-grafica';
  detalles.id = canvas.id + SUFIJO_TABLA_GRAFICA;
  const resumen = document.createElement('summary');
  resumen.textContent = t('comun.verComoTabla');
  const tabla = document.createElement('table');
  tabla.append(document.createElement('thead'), document.createElement('tbody'));
  detalles.append(resumen, tabla);
  canvas.parentElement.after(detalles);
  return detalles;
}

/**
 * Da a una gráfica sus alternativas de texto: la etiqueta del canvas con las
 * cifras y una tabla desplegable con los mismos datos.
 * @param {HTMLCanvasElement} canvas
 * @param {[string, string]} columnas - Encabezados de la tabla
 * @param {Array<[string, string]>} filas - Etiqueta y cifra ya formateada, en el orden de la gráfica
 */
function describirGrafica(canvas, columnas, filas) {
  const titulo = canvas.closest(SELECTOR_TARJETA_GRAFICA).querySelector(SELECTOR_TITULO_GRAFICA).textContent;
  const datos = filas
    .map(([etiqueta, valor]) => t('comun.datoGrafica', { etiqueta, valor }))
    .join(SEPARADOR_DATOS_GRAFICA);
  canvas.setAttribute('aria-label', t('comun.etiquetaGrafica', { titulo, datos }));

  // Si la tabla ya existe solo cambia su contenido, para que siga como estaba
  const detalles = document.getElementById(canvas.id + SUFIJO_TABLA_GRAFICA) || crearTablaGrafica(canvas);
  detalles.querySelector('thead').replaceChildren(filaTabla(columnas, CELDAS_CABECERA_GRAFICA));
  detalles.querySelector('tbody').replaceChildren(...filas.map(fila => filaTabla(fila, CELDAS_FILA_GRAFICA)));
}

window.Presentacion = Object.freeze({
  COLORES,
  COLOR_PRINCIPAL,
  COLOR_RELLENO,
  COLOR_FONDO,
  mostrarImporteDestacado,
  mostrarTecho,
  htmlMarcasImporte,
  mostrarNotaCifras,
  graficasDisponibles,
  aplicarEstiloGraficas,
  animacionGraficas,
  subirAlInicio,
  describirGrafica,
});

})();
