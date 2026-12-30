/**
 * src/web/js/presentacion.js
 *
 * Utilidades de presentación compartidas por index.html (app.js) y
 * ranking.html (ranking.js): cifras abreviadas, marcas y notas de los
 * importes, estilo y alternativas de texto de las gráficas, y movimiento.
 */

;(function () {
'use strict';

const { t, locale, formatearNumero } = window.I18n;
const { INDICADOR, cumpleCriterio } = window.CalculosCAM;

// Prefijo del ancla de cada indicador en la metodología de datos.html
const PREFIJO_ANCLA_INDICADOR = 'indicador-';
// Prefijo de los textos de cada indicador (locales: indicadores)
const PREFIJO_CLAVE_INDICADOR = 'indicadores.';

/**
 * @param {string} clave - De INDICADOR
 * @returns {string} Ancla de su metodología en datos.html
 */
const anclaIndicador = clave => PREFIJO_ANCLA_INDICADOR + clave;

/**
 * @param {string} clave - De INDICADOR
 * @param {string} texto - Cuál de sus textos (nombre, fórmula…)
 * @returns {string} Clave de traducción
 */
const claveTextoIndicador = (clave, texto) => PREFIJO_CLAVE_INDICADOR + clave + '.' + texto;

/**
 * Marcas «Para revisar» de la ficha de un contrato, con los criterios de los
 * indicadores (ver CalculosCAM.CRITERIOS_CONTRATO).
 * @type {ReadonlyArray<{ clave: string, aplica: (contrato: object) => boolean,
 *   claveEtiqueta: string, claveExplicacion: string, ancla: string }>}
 */
const MARCAS_REVISION = Object.freeze(
  [INDICADOR.NO_COMPETITIVOS, INDICADOR.OFERTA_UNICA].map(clave => Object.freeze({
    clave,
    aplica: contrato => cumpleCriterio(clave, contrato),
    claveEtiqueta: claveTextoIndicador(clave, 'marca'),
    claveExplicacion: claveTextoIndicador(clave, 'explicacion'),
    ancla: anclaIndicador(clave),
  })));

// Ancla del glosario en datos.html
const ANCLA_GLOSARIO = 'glosario';

/**
 * Ayudas de la ficha de un contrato: qué texto (locales: ayudas.textos) explica
 * cada término en ese contrato; null si ahí no hace falta.
 * @type {Readonly<Record<string, (c: object) => string|null>>}
 */
const AYUDAS = Object.freeze({
  importe: () => 'importe',
  valorEstimado: () => 'valorEstimado',
  adjudicatario: () => 'adjudicatario',
  ute: c => (c.es_ute ? 'ute' : null),
  acuerdoMarco: c => (c.acuerdo_marco ? 'acuerdoMarco' : null),
  estado: c => (c.estado ? 'estado.' + c.estado : null),
  procedimiento: c => (c.procedimiento ? 'procedimiento.' + c.procedimiento : null),
});

/**
 * Botón «?» junto a un término que despliega su explicación.
 * @param {string} ayuda - De AYUDAS
 * @param {object} c - Contrato completo
 * @param {string} claveTermino - Traducción del nombre del término, para el botón
 * @param {(texto: string) => string} esc - Escapa texto para HTML
 * @returns {string} Vacío si no hay explicación para ese contrato
 */
function htmlAyuda(ayuda, c, claveTermino, esc) {
  const clave = AYUDAS[ayuda](c);
  const texto = clave ? t('ayudas.textos.' + clave, { defaultValue: '' }) : '';
  if (!texto) return '';
  return ' <details class="ayuda"><summary aria-label="' +
    esc(t('ayudas.boton', { termino: t(claveTermino) })) + '">?</summary>' +
    '<p>' + esc(texto) + ' <a href="' + esc(DatosCAM.urlSobre(ANCLA_GLOSARIO)) + '">' +
    esc(t('ayudas.glosario')) + '</a></p></details>';
}

// Los porcentajes de los indicadores vienen sobre 100; Intl los espera sobre 1
const BASE_PORCENTAJE = 100;
const OPCIONES_PORCENTAJE_INDICADOR = Object.freeze({ style: 'percent', maximumFractionDigits: 1 });

// A partir de este importe las cifras destacadas se muestran en millones
const UN_MILLON = 1e6;
// A partir de este número de millones ya no se muestran decimales
const MILLONES_SIN_DECIMALES = 100;
// Lo que se muestra cuando no hay importe que sumar
const SIN_IMPORTE = '—';

// Marca con la que se separa la cifra de su unidad en 'comun.millones'
const MARCA_CIFRA = '\u0000';

// Titular por concentración: parte mínima del importe que reúnen los primeros
const UMBRAL_CONCENTRACION = 0.5;

// Formato de los porcentajes
const OPCIONES_PORCENTAJE = Object.freeze({ style: 'percent', maximumFractionDigits: 0 });

// Entradilla con cifras
const CLAVE_ENTRADILLA = 'indice.entradillaCifras';
const formatoFechaCorte = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' });

// Pie de cada gráfica: sufijo de su id y textos con y sin fecha de los datos
const SUFIJO_PIE_GRAFICA = '-pie';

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

// Chart.js, servido desde el propio sitio: solo se descarga cuando se va a ver
// alguna gráfica
const VERSION_CHART = '4.4.0';
const URL_CHART = window.I18n.urlRaiz + 'js/vendor/chart.js-' + VERSION_CHART + '/chart.umd.js';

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
 * Cifra en millones de un importe, sin la unidad.
 * @param {number} valor - Al menos un millón
 * @returns {string}
 */
function cifraEnMillones(valor) {
  const millones = valor / UN_MILLON;
  const decimales = millones >= MILLONES_SIN_DECIMALES ? 0 : 1;
  return formatearNumero(millones, { maximumFractionDigits: decimales });
}

/**
 * Importe abreviado en millones si es grande.
 * @param {number} valor - Mayor que 0
 * @param {string} exacto - El importe ya formateado entero (p. ej. "11.763.175.469 €")
 * @returns {string}
 */
function importeAbreviado(valor, exacto) {
  if (valor < UN_MILLON) return exacto;
  return t('comun.millones', { cifra: cifraEnMillones(valor) });
}

/**
 * Unidad de una cifra destacada, en pequeño.
 * @param {string} texto
 * @returns {HTMLElement|string} Cadena vacía si no hay unidad
 */
function unidadPequenia(texto) {
  if (!texto) return '';
  const small = document.createElement('small');
  small.textContent = texto;
  return small;
}

/**
 * Muestra un importe destacado: abreviado en millones si es grande (con la
 * unidad en pequeño y la cifra exacta en el title), o una raya si no hay
 * importe.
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
  if (valor < UN_MILLON) {
    el.textContent = exacto;
    return;
  }
  const [antes, despues] = t('comun.millones', { cifra: MARCA_CIFRA }).split(MARCA_CIFRA);
  el.replaceChildren(unidadPequenia(antes), cifraEnMillones(valor), unidadPequenia(despues));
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
 * Con enlace, cada una lleva a su explicación en datos.html; sin él (en una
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
 * @param {number} pct - De 0 a 100, como en los indicadores
 * @returns {string} Con un decimal como mucho, en el idioma de la página
 */
function formatearPorcentajeIndicador(pct) {
  return formatearNumero(pct / BASE_PORCENTAJE, OPCIONES_PORCENTAJE_INDICADOR);
}

/**
 * Bloque «Para revisar» de la ficha de un contrato: cada marca que aplica, con
 * su explicación y el enlace a su metodología, y el aviso de que no es una
 * irregularidad.
 * @param {object} c - Contrato completo
 * @param {(texto: string) => string} esc - Escapa texto para HTML
 * @returns {string} Vacío si no aplica ninguna
 */
function htmlParaRevisar(c, esc) {
  const marcas = MARCAS_REVISION.filter(marca => marca.aplica(c));
  if (marcas.length === 0) return '';
  return '<div class="modal-field revisar"><div class="modal-field-label">' + esc(t('indicadores.paraRevisar')) + '</div>' +
    '<div class="modal-field-value"><ul class="revisar-lista">' +
    marcas.map(({ claveEtiqueta, claveExplicacion, ancla }) =>
      '<li><strong>' + esc(t(claveEtiqueta)) + '</strong>. ' + esc(t(claveExplicacion)) +
      ' <a href="' + esc(DatosCAM.urlSobre(ancla)) + '">' + esc(t('indicadores.comoSeCalcula')) + '</a></li>').join('') +
    '</ul><p class="revisar-aviso">' + esc(t('indicadores.aviso')) + '</p></div></div>';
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
  { clave: 'notas.anulados', cuenta: r => r.anulados },
  { clave: 'notas.fueraDeTotales', cuenta: r => r.fueraDeTotales },
  { clave: 'notas.duplicados', cuenta: r => r.duplicados || 0 },
  { clave: 'notas.sinImporte', cuenta: r => r.sinImporte },
  { clave: 'notas.genericos', cuenta: r => r.genericos || 0 },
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
 * Porcentaje en el idioma de la página.
 * @param {number} parte - De 0 a 1
 * @returns {string}
 */
function formatearPorcentaje(parte) {
  return formatearNumero(parte, OPCIONES_PORCENTAJE);
}

/**
 * Cabecera de los resultados de una tabla: título y cuántos hay.
 * @param {HTMLElement} el
 * @param {string} claveTitulo
 * @param {number} total
 */
function mostrarRecuentoResultados(el, claveTitulo, total) {
  const recuento = document.createElement('span');
  recuento.className = 'results-count-num';
  recuento.textContent = t('comun.resultados', { count: total });
  el.replaceChildren(t(claveTitulo), ' ', recuento);
}

/**
 * Titular que corresponde a unos hechos: el de la primera regla que se cumple.
 * @param {ReadonlyArray<{ clave: string, condicion: (hechos: object) => boolean, valores: (hechos: object) => object }>} reglas
 *   En orden de prioridad
 * @param {object} hechos
 * @returns {{ clave: string, valores: object }|null} null si no se cumple ninguna
 */
function elegirTitular(reglas, hechos) {
  const regla = reglas.find(({ condicion }) => condicion(hechos));
  return regla ? { clave: regla.clave, valores: regla.valores(hechos) } : null;
}

/**
 * Escribe el titular (ver elegirTitular); sin regla cumplida, el fijo.
 * @param {HTMLElement} el
 * @param {Parameters<typeof elegirTitular>[0]} reglas
 * @param {object} hechos
 * @param {string} claveFija
 */
function mostrarTitular(el, reglas, hechos, claveFija) {
  const titular = elegirTitular(reglas, hechos);
  el.textContent = titular ? t(titular.clave, titular.valores) : t(claveFija);
}

/**
 * Regla de titular (ver elegirTitular) para cuando unos pocos adjudicatarios
 * reúnen buena parte del importe. Lee `hechos.concentracion`
 * (ver DatosCAM.concentracionAdjudicado).
 * @param {string} clave - Texto del titular en esa página
 */
function reglaConcentracion(clave) {
  return Object.freeze({
    clave,
    condicion: ({ concentracion }) => concentracion.cuota >= UMBRAL_CONCENTRACION,
    valores: ({ concentracion }) => ({
      numero: concentracion.numero,
      porcentaje: formatearPorcentaje(concentracion.cuota),
    }),
  });
}

/**
 * Escribe la entradilla con las cifras del año más reciente de unos
 * contratos (ver mostrarEntradillaPeriodo).
 * @param {HTMLElement} el
 * @param {object[]} contratos - Contratos de los años marcados
 * @param {string} [generadoEn] - meta.generado_en
 * @param {string} [clave] - Texto de la entradilla en esa página
 */
function mostrarEntradillaCifras(el, contratos, generadoEn, clave) {
  mostrarEntradillaPeriodo(el, DatosCAM.periodoReciente(contratos, generadoEn), clave);
}

/**
 * Escribe la entradilla con las cifras de un periodo ya calculado (p. ej. el
 * del resumen de la portada). Se oculta si no hay periodo.
 * @param {HTMLElement} el
 * @param {{ anio: number, corte: string, actual: number }|null} periodo - Ver DatosCAM.periodoReciente
 * @param {string} [clave] - Texto de la entradilla en esa página
 */
function mostrarEntradillaPeriodo(el, periodo, clave = CLAVE_ENTRADILLA) {
  el.hidden = !periodo;
  if (!periodo) return;
  el.textContent = t(clave, {
    anio: periodo.anio,
    count: periodo.actual,
    fecha: formatoFechaCorte.format(new Date(periodo.corte + 'T00:00:00')),
  });
}

/**
 * Pie de una gráfica: fuente, fecha de los datos y cómo se calcula. Se crea al
 * final de su tarjeta la primera vez y después solo cambia su texto.
 * @param {HTMLCanvasElement} canvas
 * @param {string} claveCalculo
 * @param {string|null} fechaDatos - Ya escrita (ver Comun.textoFechaDatos)
 */
function mostrarPieGrafica(canvas, claveCalculo, fechaDatos) {
  const id = canvas.id + SUFIJO_PIE_GRAFICA;
  let pie = document.getElementById(id);
  if (!pie) {
    pie = document.createElement('p');
    pie.id = id;
    pie.className = 'chart-pie';
    canvas.closest(SELECTOR_TARJETA_GRAFICA).append(pie);
  }
  const calculo = t(claveCalculo);
  pie.textContent = fechaDatos
    ? t('comun.pieGrafica', { fecha: fechaDatos, calculo })
    : t('comun.pieGraficaSinFecha', { calculo });
}

// Descarga de Chart.js, única para toda la página
let cargaChart = null;
// Carga de las gráficas de cada sección, para observarla una sola vez
const cargasPorSeccion = new WeakMap();

/**
 * Indica si Chart.js está disponible.
 * @returns {boolean}
 */
function chartCargado() {
  return typeof window.Chart === 'function';
}

/**
 * Inserta el <script> de Chart.js la primera vez que se pide.
 * @returns {Promise<boolean>} false si no se ha podido cargar
 */
function descargarChart() {
  if (!cargaChart) {
    cargaChart = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = URL_CHART;
      script.addEventListener('load', () => resolve(chartCargado()));
      script.addEventListener('error', () => resolve(false));
      document.head.append(script);
    });
  }
  return cargaChart;
}

/**
 * Espera a que un elemento entre en pantalla. Sin IntersectionObserver no
 * espera.
 * @param {HTMLElement} elemento
 * @returns {Promise<void>}
 */
function esperarEnPantalla(elemento) {
  if (!('IntersectionObserver' in window)) return Promise.resolve();
  return new Promise(resolve => {
    const observador = new IntersectionObserver(entradas => {
      if (!entradas.some(entrada => entrada.isIntersecting)) return;
      observador.disconnect();
      resolve();
    });
    observador.observe(elemento);
  });
}

/**
 * Carga Chart.js cuando la sección de las gráficas entra en pantalla. Si la
 * descarga falla, oculta la sección y el resto de la página sigue funcionando.
 * @param {HTMLElement} seccion - Sección que contiene las gráficas
 * @returns {Promise<boolean>} true cuando ya se pueden crear las gráficas
 */
function cargarGraficas(seccion) {
  if (chartCargado()) return Promise.resolve(true);
  if (!cargasPorSeccion.has(seccion)) {
    cargasPorSeccion.set(seccion, esperarEnPantalla(seccion)
      .then(descargarChart)
      .then(cargado => {
        if (!cargado) seccion.hidden = true;
        return cargado;
      }));
  }
  return cargasPorSeccion.get(seccion);
}

// Última configuración pedida para cada canvas cuya gráfica aún no se ha creado
const graficasPorCrear = new WeakMap();

/**
 * Crea la gráfica cuando su sección está en pantalla y Chart.js disponible
 * (ver cargarGraficas), con la última configuración pedida hasta entonces.
 * @param {HTMLCanvasElement} canvas
 */
function crearAlVerse(canvas) {
  const seccion = canvas.closest('section');
  cargarGraficas(seccion).then(disponibles => {
    if (!disponibles) return;
    esperarEnPantalla(seccion).then(() => {
      aplicarEstiloGraficas();
      new Chart(canvas, graficasPorCrear.get(canvas));
      graficasPorCrear.delete(canvas);
    });
  });
}

/**
 * Pide la gráfica de un canvas. La primera vez se crea cuando se ve; si ya
 * existe, se le cambian los datos al momento y sin animación.
 * @param {HTMLCanvasElement} canvas
 * @param {object} configuracion - La de Chart.js. Las opciones solo se usan al
 *   crearla: lo que cambie después deben leerlo sus funciones
 */
function crearOActualizarGrafica(canvas, configuracion) {
  const grafica = chartCargado() ? Chart.getChart(canvas) : undefined;
  if (!grafica) {
    const enEspera = graficasPorCrear.has(canvas);
    graficasPorCrear.set(canvas, configuracion);
    if (!enEspera) crearAlVerse(canvas);
    return;
  }
  // Lo ocultado en la leyenda va por posición: con otros datos sería otra cosa
  grafica.data.labels.forEach((_, i) => {
    if (!grafica.getDataVisibility(i)) grafica.toggleDataVisibility(i);
  });
  grafica.data = configuracion.data;
  grafica.update('none');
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

/**
 * Elemento del título de una gráfica, el de su tarjeta.
 * @param {HTMLCanvasElement} canvas
 * @returns {HTMLElement}
 */
function tituloGrafica(canvas) {
  return canvas.closest(SELECTOR_TARJETA_GRAFICA).querySelector(SELECTOR_TITULO_GRAFICA);
}

/** Crea, tras el contenedor de la gráfica, el desplegable con su tabla de datos. */
function crearTablaGrafica(canvas) {
  const detalles = document.createElement('details');
  detalles.className = 'tabla-grafica';
  detalles.id = canvas.id + SUFIJO_TABLA_GRAFICA;
  const resumen = document.createElement('summary');
  resumen.textContent = t('comun.verComoTabla');
  const tabla = document.createElement('table');
  const titulo = document.createElement('caption');
  titulo.className = 'sr-only';
  tabla.append(titulo, document.createElement('thead'), document.createElement('tbody'));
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
  const titulo = tituloGrafica(canvas).textContent;
  const datos = filas
    .map(([etiqueta, valor]) => t('comun.datoGrafica', { etiqueta, valor }))
    .join(SEPARADOR_DATOS_GRAFICA);
  canvas.setAttribute('aria-label', t('comun.etiquetaGrafica', { titulo, datos }));

  // Si la tabla ya existe solo cambia su contenido, para que siga como estaba
  const detalles = document.getElementById(canvas.id + SUFIJO_TABLA_GRAFICA) || crearTablaGrafica(canvas);
  detalles.querySelector('caption').textContent = titulo;
  detalles.querySelector('thead').replaceChildren(filaTabla(columnas, CELDAS_CABECERA_GRAFICA));
  detalles.querySelector('tbody').replaceChildren(...filas.map(fila => filaTabla(fila, CELDAS_FILA_GRAFICA)));
}

window.Presentacion = Object.freeze({
  COLORES,
  COLOR_PRINCIPAL,
  COLOR_RELLENO,
  COLOR_FONDO,
  formatearPorcentaje,
  importeAbreviado,
  mostrarImporteDestacado,
  mostrarTecho,
  htmlMarcasImporte,
  MARCAS_REVISION,
  anclaIndicador,
  claveTextoIndicador,
  htmlParaRevisar,
  htmlAyuda,
  formatearPorcentajeIndicador,
  mostrarNotaCifras,
  mostrarRecuentoResultados,
  elegirTitular,
  mostrarTitular,
  reglaConcentracion,
  mostrarEntradillaCifras,
  mostrarEntradillaPeriodo,
  mostrarPieGrafica,
  tituloGrafica,
  crearOActualizarGrafica,
  animacionGraficas,
  subirAlInicio,
  describirGrafica,
});

})();
