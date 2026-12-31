/**
 * src/web/js/ranking.js
 *
 * Lógica de la página de ranking de adjudicatarios de ContratosCAM.
 *
 * Carga los datos por años desde JSON estáticos, agrega por adjudicatario (ver
 * js/ranking-calculos.js) y presenta un ranking interactivo con filtros,
 * gráfica y modal de detalle. La pestaña de administraciones es aparte (ver
 * js/administraciones.js): aquí solo se le pasan los años y sus contratos.
 *
 * Al abrir, la página se pinta con el resumen precalculado y los controles
 * desactivados hasta que llegan los listados. Las funciones «pintar…» reciben
 * los valores ya calculados y sirven para los dos casos.
 */

;(function () {
'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

// Traducción al idioma de la página (ver js/i18n.js)
const { t } = window.I18n;

const CONFIG = Object.freeze({
  DEBOUNCE_MS: 300,
  ANIMACION_GRAFICA_MS: 400,
});

const {
  TAMANO_PAGINA, TOP_GRAFICA, ORDENADORES, cifrasDeContratos, rankingDeVista, totalesRanking, notaRanking, sociosUte,
} = window.RankingCAM;

// Contratos que lista el modal de una empresa (los primeros del orden elegido)
const MAX_CONTRATOS_MODAL = 20;
// Texto del objeto de cada contrato del modal
const SELECTOR_OBJETO_MODAL = '.modal-contrato-objeto > span';
// Texto de la celda del enlace al anuncio cuando no hay enlace
const SIN_ENLACE = '—';
// Comienzo del nombre del CSV exportado
const PREFIJO_CSV = 'ranking-adjudicatarios';
// Botón de cada fila que abre el detalle de la empresa
const SELECTOR_BOTON_DETALLE = '.btn-detalle';

// Controles que se desactivan mientras la página se ve con el resumen: todos
// necesitan los listados
const CONTROLES_CON_LISTADOS = Object.freeze([
  '#input-busqueda',
  '.ranking-filters select',
  '#btn-limpiar',
  '#btn-exportar',
  '#toggle-ute',
  '.chart-toggle-btn',
  '#selector-anios-casillas input',
  '#btn-todos-anios',
  '#btn-anterior',
  '#btn-siguiente',
  SELECTOR_BOTON_DETALLE,
]);

const { COLOR_PRINCIPAL } = window.Presentacion;
const { Filtros, EstadoUrl, Administraciones } = window;
const { htmlTermino } = window.Terminos;
const { DIRECCION_DESCENDENTE, ARIA_SORT, ordenarContratos, alternarOrden } = window.CalculosCAM;
const {
  formatearNumero, formatearImporte, formatearFecha, esc, sanitizarUrl, debounce, badgeClass,
  textoFechaDatos, mostrarFechaActualizacion, descargarCsv, prepararDialogoDetalle, prepararAvisos,
  mostrarEstadoModal,
  terminosDe, contieneTerminos, alPulsarFila, habilitarControles, esPersonaFisica, marcarCabecerasOrden,
} = window.Comun;

// Titulares de la página, en orden de prioridad (ver Presentacion.elegirTitular)
const REGLAS_TITULAR = Object.freeze([
  Presentacion.reglaConcentracion('ranking.titulares.concentracion'),
]);

// Texto de la entradilla con cifras
const CLAVE_ENTRADILLA = 'ranking.entradillaCifras';

// Métricas de la gráfica: su botón (data-metric) y el criterio de ordenación
// del mismo nombre
const METRICA = Object.freeze({ importe: 'importe', contratos: 'contratos' });

// Lo que cambia en la gráfica según su métrica
const GRAFICA_METRICA = Object.freeze({
  [METRICA.importe]: Object.freeze({
    titulo:   'ranking.graficaTitulo',
    calculo:  'ranking.calculoImporte',
    eje:      'ranking.ejeImporte',
    formatear: formatearImporte,
    tooltip:   formatearImporte,
  }),
  [METRICA.contratos]: Object.freeze({
    titulo:   'ranking.graficaTituloContratos',
    calculo:  'ranking.calculoContratos',
    eje:      'ranking.ejeContratos',
    formatear: formatearNumero,
    tooltip:   count => t('ranking.tooltipContratos', { count }),
  }),
});

// Campo numérico que corresponde a cada criterio de ordenación
// (usado para escalar la barra de progreso de cada fila)
const CAMPO_METRICA = {
  importe:   'importeTotal',
  contratos: 'numContratos',
  media:     'importeMedio',
  nombre:    'importeTotal', // al ordenar por nombre la barra muestra importe
};

// Columnas por las que se ordenan los contratos del modal (campos del contrato)
// y orden con el que se abre
const COLUMNA_MODAL = Object.freeze({ fecha: 'fecha_publicacion', importe: 'importe' });
const ORDEN_MODAL = Object.freeze({ col: COLUMNA_MODAL.importe, dir: DIRECCION_DESCENDENTE });
// Columnas de la tabla de contratos del modal; las que llevan `orden` la ordenan
const COLUMNAS_MODAL = Object.freeze([
  Object.freeze({ texto: 'ranking.detalle.colObjeto' }),
  Object.freeze({ texto: 'comun.organismo' }),
  Object.freeze({ texto: 'comun.importe', orden: COLUMNA_MODAL.importe }),
  Object.freeze({ texto: 'comun.fecha', orden: COLUMNA_MODAL.fecha }),
  Object.freeze({ texto: 'ranking.detalle.colEnlace' }),
]);
const SELECTOR_CABECERAS_MODAL = '#modal-content th.sortable';
// Avisos bajo la tabla del modal
const CLASE_AVISO_MAS_CONTRATOS = 'modal-mas-contratos';
const CLASE_AVISO_ERROR_DETALLE = 'modal-error-detalle';

// Medalla de los primeros puestos: hasta qué posición llega cada una
const MEDALLAS = Object.freeze([
  Object.freeze({ hasta: 3, clase: 'medal--gold' }),
  Object.freeze({ hasta: 10, clase: 'medal--silver' }),
  Object.freeze({ hasta: 25, clase: 'medal--bronze' }),
]);

// ─────────────────────────────────────────────────────────────────────────────
// Estado de la aplicación
// ─────────────────────────────────────────────────────────────────────────────

// Selectores de filtro cuyas opciones salen de los contratos cargados
const SELECTS_FILTRO = Object.freeze(['filtro-tipo', 'filtro-categoria', 'filtro-organismo']);

// Selector de los importes que suma el ranking (ver DatosCAM.vistaImporte)
const ID_VISTA_IMPORTE = 'vista-importe';

// Campos que solo buscan en los años marcados
const CAMPOS_FUERA_DE_ANIOS = Object.freeze(['input-busqueda']);

const estado = {
  contratos: [],          // Contratos de los años marcados
  anios: [],              // Entradas del índice marcadas en el selector de años
  ranking: [],            // Array de entradas agregadas por adjudicatario
  rankingFiltrado: [],    // Subconjunto tras aplicar filtros/búsqueda
  contratosRanking: [],   // Contratos distintos del ranking (alimentan los selectores de filtro)
  cifrasRanking: null,    // Cifras de todos ellos (ver cifrasDeContratos)
  notaVista: null,        // Lo que la nota de las cifras saca de la vista y los años, sin filtros
  rankingCompleto: false, // Si se muestran todas las entradas con todos sus contratos
  paginaActual: 1,
  metricaGrafica: METRICA.importe, // Ver METRICA
  meta: null,             // Contenido de meta.json
  incluirEstimacionUte: false, // Toggle para incluir importes estimados de UTEs
};

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

function medalla(posicion) {
  const encontrada = MEDALLAS.find(({ hasta }) => posicion <= hasta);
  if (!encontrada) return '';
  return '<span class="medal ' + encontrada.clase + '" role="img" aria-label="' +
    esc(t('ranking.medalla', { puesto: encontrada.hasta })) + '"></span>';
}

/**
 * Importe de un contrato atribuido a una empresa del ranking.
 * @param {object} entrada - Empresa del ranking
 * @param {object} c - Contrato de la empresa
 * @returns {number}
 */
function importeDe(entrada, c) {
  return entrada.importePorContrato.get(c);
}

/** @returns {{ valor: string, etiqueta: string, admite: (c: object) => boolean }} Vista de importes elegida */
function vistaElegida() {
  return DatosCAM.vistaImporte(document.getElementById(ID_VISTA_IMPORTE).value);
}

// ─────────────────────────────────────────────────────────────────────────────
// Filtrado y ordenación del ranking
// ─────────────────────────────────────────────────────────────────────────────

function obtenerFiltros() {
  return {
    busqueda:   document.getElementById('input-busqueda').value,
    tipo:       document.getElementById('filtro-tipo').value,
    categoria:  document.getElementById('filtro-categoria').value,
    organismo:  document.getElementById('filtro-organismo').value,
    ute:        document.getElementById('filtro-ute').value,
    ordenarPor: document.getElementById('ordenar-por').value,
  };
}

function aplicarFiltros() {
  const f = obtenerFiltros();
  const hayFiltroContrato = Boolean(f.tipo || f.categoria || f.organismo);

  const buscados = terminosDe(f.busqueda);
  const resultado = estado.ranking.filter(entrada => {
    if (!contieneTerminos(entrada.textoBusqueda, buscados)) return false;
    if (f.tipo      && !entrada.tipos.includes(f.tipo))           return false;
    if (f.categoria && !entrada.categorias.includes(f.categoria)) return false;
    if (f.organismo && !entrada.organismos.includes(f.organismo)) return false;
    if (!DatosCAM.admiteFiltroUte(f.ute, entrada.esUte)) return false;
    return true;
  });

  // Cuando hay filtros de tipo/organismo/año, recalcular métricas
  // usando solo los contratos que coinciden con los filtros aplicados.
  // Esto evita mostrar importes globales cuando el usuario filtra por un subconjunto.
  let rankingRecalculado;
  if (hayFiltroContrato) {
    rankingRecalculado = resultado.map(entrada => {
      const contratosFiltrados = entrada.contratos.filter(c => {
        if (f.tipo && c.tipo !== f.tipo) return false;
        if (f.categoria && (c.categoria_organismo || Filtros.CATEGORIA_SIN_CLASIFICAR) !== f.categoria) return false;
        if (f.organismo && c.organismo !== f.organismo) return false;
        return true;
      });
      const n = contratosFiltrados.length;
      const importeTotal = contratosFiltrados.reduce((s, c) => s + importeDe(entrada, c), 0);
      return Object.assign({}, entrada, {
        numContratos: n,
        importeTotal: importeTotal,
        importeMedio: n > 0 ? importeTotal / n : 0,
        contratosFiltrados: contratosFiltrados,
      });
    // Una empresa puede cumplir cada filtro por separado y ningún contrato todos a la vez
    }).filter(entrada => entrada.numContratos > 0);
  } else {
    rankingRecalculado = resultado;
  }

  rankingRecalculado.sort(ORDENADORES[f.ordenarPor] || ORDENADORES.importe);

  estado.rankingFiltrado = rankingRecalculado;
  estado.rankingCompleto = !hayFiltroContrato && rankingRecalculado.length === estado.ranking.length;
  estado.paginaActual = 1;

  // Sincronizar la métrica de la gráfica con el criterio de ordenación
  estado.metricaGrafica = METRICA[f.ordenarPor] || METRICA.importe;
  marcarMetrica();

  renderizarTabla();
  renderizarPaginacion();
  actualizarEstadisticas();
  renderizarGrafica();
  escribirUrl();
}

/** Lleva a la URL los años y los filtros. */
function escribirUrl() {
  EstadoUrl.escribir({ anios: estado.anios });
}

/** Marca el botón de la métrica que muestra la gráfica. */
function marcarMetrica() {
  document.querySelectorAll('.chart-toggle-btn').forEach(btn => {
    const activo = btn.dataset.metric === estado.metricaGrafica;
    btn.classList.toggle('active', activo);
    btn.setAttribute('aria-pressed', String(activo));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Renderizado de la tabla de ranking
// ─────────────────────────────────────────────────────────────────────────────

function renderizarTabla() {
  const tbody = document.getElementById('tabla-body');
  const inicio = (estado.paginaActual - 1) * TAMANO_PAGINA;
  const pagina = estado.rankingFiltrado.slice(inicio, inicio + TAMANO_PAGINA);
  const total  = estado.rankingFiltrado.length;

  Presentacion.mostrarRecuentoResultados(
    document.getElementById('results-count'), 'ranking.tituloResultados', total);

  if (pagina.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="' + DatosCAM.columnasTabla(tbody) + '"><div class="empty-state">' +
      '<p>' + esc(t('ranking.sinAdjudicatarios')) + '</p>' +
      '</div></td></tr>';
    Filtros.sugerirTodosLosAnios(tbody.querySelector('.empty-state'), CAMPOS_FUERA_DE_ANIOS);
    return;
  }

  // La barra de progreso refleja la métrica de ordenación activa
  const f = obtenerFiltros();
  const campoMetrica = CAMPO_METRICA[f.ordenarPor] || CAMPO_METRICA.importe;
  pintarFilas(pagina, inicio, campoMetrica, estado.rankingFiltrado[0][campoMetrica]);
}

/**
 * Pinta las filas de una página de la tabla.
 * @param {object[]} pagina - Entradas del ranking o filas del resumen
 * @param {number} inicio - Posición de la primera entre todos los resultados
 * @param {string} campoMetrica - El que miden las barras
 * @param {number} valorMax - El de la barra entera
 */
function pintarFilas(pagina, inicio, campoMetrica, valorMax) {
  document.getElementById('tabla-body').innerHTML = pagina.map((entrada, i) => {
    const posicion  = inicio + i + 1;
    const porcentaje = valorMax > 0 ? (entrada[campoMetrica] / valorMax) * 100 : 0;
    const tiposBadges = entrada.tipos
      .slice(0, 3)
      .map(tipo => '<span class="badge ' + badgeClass(tipo) + '">' + esc(Filtros.etiquetaValor('tipo', tipo)) + '</span>')
      .join(' ');
    const { numUtes } = entrada;

    return (
      '<tr data-idx="' + (inicio + i) + '">' +
      '<td class="col-pos">' +
        '<div class="pos-wrapper">' +
          '<span class="pos-number">' + posicion + '</span>' +
          medalla(posicion) +
        '</div>' +
      '</td>' +
      '<td class="col-empresa">' +
        '<div class="empresa-nombre">' + esc(entrada.nombre) +
          (entrada.esUte ? ' ' + htmlTermino('ute', '<span class="badge badge--ute">UTE</span>') : '') +
        '</div>' +
        (entrada.nif ? '<div class="empresa-nif">' + esc(t('comun.nif')) + ': ' + esc(entrada.nif) + '</div>' : '') +
        (numUtes > 0
          ? '<div class="empresa-ute-info" title="' + esc(t('ranking.participaUtes', { count: numUtes })) + '">' + esc(t('ranking.numUtes', { count: numUtes })) + '</div>'
          : '') +
        '<div class="ranking-bar-wrapper" aria-hidden="true">' +
          '<div class="ranking-bar" style="width:' + porcentaje.toFixed(1) + '%"></div>' +
        '</div>' +
      '</td>' +
      '<td class="col-ncontratos">' +
        '<span class="num-contratos">' + formatearNumero(entrada.numContratos) + '</span>' +
        (estado.incluirEstimacionUte && entrada.numContratosUte > 0
          ? '<div class="ute-estimacion">' + esc(t('ranking.viaUte', { count: entrada.numContratosUte })) + '</div>'
          : '') +
      '</td>' +
      '<td class="col-importe-total">' +
        '<span class="cell-importe">' + formatearImporte(entrada.importeTotal) + '</span>' +
        (estado.incluirEstimacionUte && entrada.importeUteEstimado > 0
          ? '<div class="ute-estimacion">≈ +' + formatearImporte(entrada.importeUteEstimado) + '</div>'
          : '') +
      '</td>' +
      '<td class="col-importe-medio">' +
        '<span class="cell-importe-medio">' + formatearImporte(entrada.importeMedio) + '</span>' +
      '</td>' +
      '<td class="col-tipos">' + (tiposBadges || '—') + '</td>' +
      '<td class="col-acciones">' +
        // El botón dispara el mismo evento que el click en la fila (ver inicializarFilas)
        '<button class="btn btn--sm btn--secondary btn-detalle" type="button" aria-label="' + esc(t('ranking.verContratosDe', { nombre: entrada.nombre })) + '">' + esc(t('ranking.ver')) + '</button>' +
      '</td>' +
      '</tr>'
    );
  }).join('');
}

/** Atiende los clics en las filas de la tabla (ver Comun.alPulsarFila). */
function inicializarFilas() {
  alPulsarFila(document.getElementById('tabla-body'), (posicion, fila) => {
    abrirModal(estado.rankingFiltrado[posicion], fila.querySelector(SELECTOR_BOTON_DETALLE));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Paginación
// ─────────────────────────────────────────────────────────────────────────────

/** @param {number} [total] - Resultados; por defecto, los filtrados */
function renderizarPaginacion(total = estado.rankingFiltrado.length) {
  const totalPaginas = Math.ceil(total / TAMANO_PAGINA);
  document.getElementById('btn-anterior').disabled  = estado.paginaActual <= 1;
  document.getElementById('btn-siguiente').disabled = estado.paginaActual >= totalPaginas;
  document.getElementById('pagination-info').textContent =
    totalPaginas > 0
      ? t('paginacion.pagina', { actual: estado.paginaActual, total: totalPaginas })
      : t('comun.sinResultados');
}

// ─────────────────────────────────────────────────────────────────────────────
// Estadísticas del encabezado
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {ReturnType<typeof totalesRanking>} totales
 * @param {object} nota - Ver RankingCAM.notaRanking
 */
function pintarCifras({ adjudicatarios, contratos, importe, primero }, nota) {
  document.getElementById('stat-total-adj').textContent = formatearNumero(adjudicatarios);
  document.getElementById('stat-total-contratos').textContent = formatearNumero(contratos);
  Presentacion.mostrarImporteDestacado(
    document.getElementById('stat-importe-total'), importe, formatearImporte(importe));
  document.getElementById('stat-importe-etiqueta').textContent = t(vistaElegida().etiqueta);
  Presentacion.mostrarNotaCifras(document.getElementById('nota-cifras'), nota, formatearImporte);
  document.getElementById('stat-top-empresa').textContent = primero
    ? (primero.length > 22 ? primero.substring(0, 22) + '…' : primero)
    : '—';
}

function actualizarEstadisticas() {
  const datos = estado.rankingFiltrado;
  const cifras = estado.rankingCompleto
    ? estado.cifrasRanking
    : cifrasDeContratos([...new Set(datos.flatMap(e => e.contratosFiltrados || e.contratos))]);
  pintarCifras(totalesRanking(datos, cifras.total), notaRanking(estado.notaVista, cifras));
}

// ─────────────────────────────────────────────────────────────────────────────
// Gráfica Top 10
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {object} Lo que cambia en la gráfica con la métrica elegida (ver GRAFICA_METRICA) */
function metricaElegida() {
  return GRAFICA_METRICA[estado.metricaGrafica];
}

function renderizarGrafica() {
  pintarGrafica(estado.rankingFiltrado.slice(0, TOP_GRAFICA));
}

/** @param {object[]} top10 - Entradas del ranking o filas del resumen */
function pintarGrafica(top10) {
  const canvas = document.getElementById('chart-top10');
  if (!canvas) return;
  const metrica  = metricaElegida();
  const labels   = top10.map(e => e.nombre.length > 30 ? e.nombre.substring(0, 30) + '…' : e.nombre);
  const valores  = top10.map(e => e[CAMPO_METRICA[estado.metricaGrafica]]);
  const labelEje = t(metrica.eje);
  // El título va antes de describir la gráfica: su tabla de datos lo usa
  Presentacion.tituloGrafica(canvas).textContent = t(metrica.titulo);

  Presentacion.crearOActualizarGrafica(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: labelEje,
        data: valores,
        backgroundColor: COLOR_PRINCIPAL,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: Presentacion.animacionGraficas(CONFIG.ANIMACION_GRAFICA_MS),
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => metricaElegida().tooltip(ctx.parsed.x),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { font: { size: 10 }, callback: valor => metricaElegida().formatear(valor) },
        },
        y: { ticks: { font: { size: 11 } } },
      },
    },
  });
  Presentacion.describirGrafica(canvas, [t('ranking.colEmpresa'), labelEje],
    top10.map((e, i) => [e.nombre, metrica.formatear(valores[i])]));
  Presentacion.mostrarPieGrafica(canvas, metrica.calculo, textoFechaDatos(estado.meta));
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal de detalle de empresa
// ─────────────────────────────────────────────────────────────────────────────

// Número del último modal abierto: si mientras se cargan los enlaces de sus
// contratos se abre otro modal o se cierra, la respuesta ya no vale
let ultimoModal = 0;

// Abre el diálogo de detalle (ver Comun.prepararDialogo); se prepara en init
let abrirDialogoDetalle;

/**
 * HTML de la celda del enlace al anuncio oficial de un contrato.
 * @param {string|null|undefined} url - url_origen del contrato
 * @returns {string}
 */
function htmlEnlace(url) {
  const urlSegura = sanitizarUrl(url);
  return urlSegura
    ? '<a href="' + esc(urlSegura) + '" target="_blank" rel="noopener noreferrer" title="' + esc(t('ranking.detalle.verAnuncioOficial')) + '">↗</a>'
    : SIN_ENLACE;
}

/**
 * Pide el detalle de los contratos del modal y rellena la celda de enlace de
 * cada uno, y su objeto, que llega con él. Si falla, deja las celdas sin
 * enlace ni objeto y lo avisa bajo la tabla. Si solo faltan objetos, lo dice en
 * su celda.
 *
 * Coste: el objeto viene en un fichero por año con todos sus contratos, así que
 * abrir una empresa con contratos en varios años descarga el fichero de cada uno
 * (alrededor de 1 MB comprimido por año reciente), una sola vez por página.
 * @param {object[]} contratos - Contratos del listado, en el orden de las filas
 * @param {number} peticion - Número del modal que los pide (ver ultimoModal)
 */
async function rellenarDetalle(contratos, peticion) {
  const contenido = document.getElementById('modal-content');
  const celdas = [...contenido.querySelectorAll('td.modal-contrato-link')];
  const objetos = [...contenido.querySelectorAll(SELECTOR_OBJETO_MODAL)];
  let completos;
  try {
    completos = await DatosCAM.cargarDetalles(contratos);
  } catch (err) {
    console.error(err);
  }
  // Al reordenar, las filas que se pidieron ya no están en la página
  if (peticion !== ultimoModal || !celdas[0]?.isConnected) return;
  celdas.forEach((celda, i) => {
    celda.innerHTML = completos ? htmlEnlace(completos[i].url_origen) : SIN_ENLACE;
    celda.removeAttribute('aria-busy');
    celda.removeAttribute('title');
    objetos[i].textContent = completos && DatosCAM.faltaObjeto(completos[i])
      ? t('indice.objetoNoDisponible')
      : (completos ? completos[i].objeto : contratos[i].objeto) || '—';
  });
  if (!completos) {
    const nota = document.createElement('p');
    nota.className = 'modal-more-note ' + CLASE_AVISO_ERROR_DETALLE;
    nota.textContent = t('comun.errorCargaDetalle');
    contenido.querySelector('.modal-tabla-wrapper').after(nota);
  }
}

// Id del título de la tabla de socios, que le da nombre
const ID_TITULO_SOCIOS = 'modal-socios-titulo';

/**
 * HTML de la tabla de socios habituales en UTE de una empresa.
 * @param {object} entrada - Empresa del ranking
 * @returns {string} Vacío si no tiene socios
 */
function htmlSociosUte(entrada) {
  const socios = sociosUte(entrada);
  if (socios.length === 0) return '';
  const filas = socios.map(socio =>
    '<tr>' +
    '<td>' + esc(socio.nombre) + '</td>' +
    '<td class="modal-socio-utes">' + formatearNumero(socio.numUtes) + '</td>' +
    '<td class="modal-contrato-importe">' + formatearImporte(socio.importeEstimado) + '</td>' +
    '</tr>').join('');
  return '<div class="modal-field modal-socios-ute">' +
    '<div class="modal-field-label" id="' + ID_TITULO_SOCIOS + '">' + esc(t('ranking.detalle.sociosUte')) + '</div>' +
    '<div class="modal-socios-wrapper"><table class="modal-contratos-table" aria-labelledby="' + ID_TITULO_SOCIOS + '">' +
      '<thead><tr>' +
        ['ranking.detalle.colSocio', 'ranking.detalle.colUtes', 'ranking.detalle.colImporteCompartido']
          .map(clave => '<th scope="col">' + esc(t(clave)) + '</th>').join('') +
      '</tr></thead>' +
      '<tbody>' + filas + '</tbody>' +
    '</table></div></div>';
}

/**
 * Ordena los contratos del modal como la tabla del buscador. Los que no suman
 * (fuera_de_totales) van al final al ordenar por importe, como los que no lo tienen.
 * @param {object} entrada - Empresa del ranking
 * @param {object[]} contratos - No se modifica
 * @param {{ col: string, dir: string }} orden
 * @returns {object[]}
 */
function ordenarContratosModal(entrada, contratos, { col, dir }) {
  const filas = contratos.map(contrato => ({
    contrato,
    [COLUMNA_MODAL.fecha]: contrato.fecha_publicacion,
    [COLUMNA_MODAL.importe]: contrato.fuera_de_totales ? null : importeDe(entrada, contrato),
  }));
  return ordenarContratos(filas, col, dir).map(fila => fila.contrato);
}

/**
 * HTML de las filas de la tabla de contratos del modal. El enlace al anuncio
 * está en el detalle, que se pide después, con el objeto (ver rellenarDetalle)
 * @param {object} entrada - Empresa del ranking
 * @param {object[]} contratos
 * @returns {string}
 */
function htmlFilasContratos(entrada, contratos) {
  const marcas = c => Presentacion.htmlMarcasImporte(c, esc, { conEnlace: true });
  return contratos.map(c => (
    '<tr>' +
    '<td class="modal-contrato-objeto"><span>' + (esc(c.objeto) || '…') + '</span>' +
      (marcas(c) ? '<div class="marcas-importe">' + marcas(c) + '</div>' : '') + '</td>' +
    '<td class="modal-contrato-organismo">' + esc(c.organismo || '—') + '</td>' +
    // Un importe que no se suma se muestra tal como lo publica la fuente
    '<td class="modal-contrato-importe">'  + formatearImporte(c.fuera_de_totales ? c.importe : importeDe(entrada, c)) + '</td>' +
    '<td class="modal-contrato-fecha">'    + formatearFecha(c.fecha_publicacion) + '</td>' +
    '<td class="modal-contrato-link" aria-busy="true" title="' + esc(t('comun.cargandoDetalle')) + '">…</td>' +
    '</tr>'
  )).join('');
}

/** @returns {string} HTML de la cabecera de una columna (ver COLUMNAS_MODAL) */
function htmlCabeceraModal({ texto, orden }) {
  if (!orden) return '<th>' + esc(t(texto)) + '</th>';
  return '<th class="sortable" data-col="' + orden + '"><button type="button" class="boton-orden">' +
    '<span>' + esc(t(texto)) + '</span> <span class="sort-icon" aria-hidden="true">↕</span></button></th>';
}

/**
 * Pinta en la tabla del modal los primeros contratos del orden pedido y pide su
 * detalle. Deja la cabecera como está, para no perder el foco.
 * @param {object} entrada - Empresa del ranking
 * @param {object[]} contratos - Todos los de la empresa que cumplen los filtros
 * @param {{ col: string, dir: string }} orden
 * @param {number} peticion - Número del modal (ver ultimoModal)
 */
function pintarContratosModal(entrada, contratos, orden, peticion) {
  const contenido = document.getElementById('modal-content');
  const visibles = ordenarContratosModal(entrada, contratos, orden).slice(0, MAX_CONTRATOS_MODAL);
  contenido.querySelector('.modal-tabla-wrapper tbody').innerHTML = htmlFilasContratos(entrada, visibles);
  marcarCabecerasOrden(document.querySelectorAll(SELECTOR_CABECERAS_MODAL), orden.col, ARIA_SORT[orden.dir]);
  contenido.querySelector('.' + CLASE_AVISO_ERROR_DETALLE)?.remove();
  const aviso = contenido.querySelector('.' + CLASE_AVISO_MAS_CONTRATOS);
  if (aviso) {
    aviso.textContent = t('ranking.detalle.masContratos.' + orden.col + '.' + orden.dir, {
      max: MAX_CONTRATOS_MODAL, total: contratos.length,
    });
  }
  rellenarDetalle(visibles, peticion);
}

/** Ordena la tabla de contratos del modal al pulsar sus cabeceras. */
function inicializarOrdenModal(entrada, contratos, peticion) {
  let orden = ORDEN_MODAL;
  document.querySelectorAll(SELECTOR_CABECERAS_MODAL).forEach(th => {
    th.querySelector('button').addEventListener('click', () => {
      orden = alternarOrden(orden, th.dataset.col);
      pintarContratosModal(entrada, contratos, orden, peticion);
    });
  });
  pintarContratosModal(entrada, contratos, orden, peticion);
}

/**
 * @param {object} entrada - Empresa del ranking
 * @param {HTMLElement} disparador - Recibe el foco al cerrar
 */
function abrirModal(entrada, disparador) {
  // Las personas físicas no tienen ficha propia: no se enlaza
  if (!esPersonaFisica(entrada.clave)) {
    EstadoUrl.abrirEnUrl(EstadoUrl.PARAMETRO.EMPRESA, entrada.clave);
  }
  const peticion = ++ultimoModal;
  const contenido = document.getElementById('modal-content');

  // Actualizar el título accesible del modal con el nombre real de la empresa
  document.getElementById('modal-heading').textContent = entrada.nombre;

  // Si hay filtros activos, usar los contratos filtrados; si no, todos
  const contratosRelevantes = entrada.contratosFiltrados || entrada.contratos;

  // Importe acumulado por tipo (un solo bucle)
  const importePorTipo = {};
  for (const c of contratosRelevantes) {
    const tipo = c.tipo || t('comun.sinClasificar');
    importePorTipo[tipo] = (importePorTipo[tipo] || 0) + importeDe(entrada, c);
  }

  const tiposHtml = Object.entries(importePorTipo)
    .sort((a, b) => b[1] - a[1])
    .map(([tipo, imp]) =>
      '<div class="modal-tipo-row">' +
      '<span class="badge ' + badgeClass(tipo) + '">' + esc(Filtros.etiquetaValor('tipo', tipo)) + '</span>' +
      '<span class="modal-tipo-importe">' + formatearImporte(imp) + '</span>' +
      '</div>'
    ).join('');

  const masContratos = contratosRelevantes.length > MAX_CONTRATOS_MODAL
    ? '<p class="modal-more-note ' + CLASE_AVISO_MAS_CONTRATOS + '"></p>'
    : '';

  // Sección de miembros UTE (si es UTE con miembros conocidos)
  let uteHtml = '';
  if (entrada.esUte && entrada.miembrosUte.length > 0) {
    uteHtml =
      '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.miembrosUte')) + '</div>' +
      '<div class="modal-field-value"><ul class="ute-miembros-list">' +
      entrada.miembrosUte.map(function(m) { return '<li>' + esc(m) + '</li>'; }).join('') +
      '</ul></div></div>';
  }

  // Sección de participaciones en UTEs (si la empresa participa en UTEs)
  let participacionesHtml = '';
  if (entrada.participacionesUte.length > 0) {
    participacionesHtml =
      '<div class="modal-field"><div class="modal-field-label">' + esc(t('ranking.detalle.participacionUtes', { count: entrada.participacionesUte.length })) + '</div>' +
      '<div class="modal-ute-participaciones">' +
      entrada.participacionesUte.map(function(p) {
        return '<div class="modal-ute-row">' +
          '<span class="modal-ute-nombre">' + esc(p.nombreUte) + '</span>' +
          '<span class="modal-ute-detalle">' + esc(t('ranking.detalle.uteContratos', { count: p.numContratos })) +
          ' · ' + esc(t('ranking.detalle.uteTotal', { importe: formatearImporte(p.importeTotal) })) +
          ' · ' + esc(t('ranking.detalle.uteEstimado', { importe: formatearImporte(p.importeEstimado), miembros: p.numMiembros })) + '</span>' +
          '</div>';
      }).join('') +
      '</div></div>';
  }

  contenido.innerHTML =
    '<div class="modal-empresa-header">' +
      '<div class="modal-empresa-nombre">' + esc(entrada.nombre) +
        (entrada.esUte ? ' ' + htmlTermino('ute', '<span class="badge badge--ute">UTE</span>') : '') +
      '</div>' +
      (entrada.nif ? '<div class="modal-empresa-nif">' + esc(t('comun.nif')) + ': ' + esc(entrada.nif) + '</div>' : '') +
      '<div class="modal-empresa-feed avisos" hidden></div>' +
    '</div>' +
    uteHtml +
    '<hr class="modal-divider" />' +

    '<div class="modal-metricas">' +
      '<div class="modal-metrica">' +
        '<div class="modal-field-label">' + esc(t('ranking.contratosAdjudicados')) + '</div>' +
        '<div class="modal-metrica-valor">' + formatearNumero(entrada.numContratos) + '</div>' +
      '</div>' +
      '<div class="modal-metrica">' +
        '<div class="modal-field-label">' + esc(t('comun.importeTotal')) + '</div>' +
        '<div class="modal-metrica-valor modal-metrica-valor--importe">' + formatearImporte(entrada.importeTotal) + '</div>' +
      '</div>' +
      '<div class="modal-metrica">' +
        '<div class="modal-field-label">' + esc(t('ranking.detalle.importeMedioContrato')) + '</div>' +
        '<div class="modal-metrica-valor">' + formatearImporte(entrada.importeMedio) + '</div>' +
      '</div>' +
    '</div>' +
    '<hr class="modal-divider" />' +

    '<div class="modal-field">' +
      '<div class="modal-field-label">' + esc(t('ranking.detalle.desgloseTipo')) + '</div>' +
      '<div class="modal-tipos-lista">' + tiposHtml + '</div>' +
    '</div>' +

    '<div class="modal-field">' +
      '<div class="modal-field-label">' + esc(t('ranking.detalle.organismosContratantes', { count: entrada.organismos.length })) + '</div>' +
      '<div class="modal-organismos-lista">' +
        entrada.organismos.map(o => '<a class="modal-organismo-tag" href="' + esc(EstadoUrl.urlOrganismo(o)) + '">' + esc(o) + '</a>').join('') +
      '</div>' +
    '</div>' +
    participacionesHtml +
    htmlSociosUte(entrada) +
    '<hr class="modal-divider" />' +

    '<div class="modal-field">' +
      '<div class="modal-field-label">' + esc(t('ranking.detalle.contratosIndividuales')) + '</div>' +
      '<div class="modal-tabla-wrapper">' +
        '<table class="modal-contratos-table">' +
          '<caption class="sr-only">' + esc(t('ranking.detalle.contratosIndividuales')) + '</caption>' +
          '<thead><tr>' + COLUMNAS_MODAL.map(htmlCabeceraModal).join('') + '</tr></thead>' +
          '<tbody></tbody>' +
        '</table>' +
      '</div>' +
      masContratos +
    '</div>';

  abrirDialogoDetalle(disparador);
  inicializarOrdenModal(entrada, contratosRelevantes, peticion);
  mostrarAvisos(entrada, peticion);
}

/**
 * Ofrece avisos de los contratos nuevos de la empresa del modal, si tiene feed.
 * @param {{ clave: string, nombre: string }} entrada
 * @param {number} peticion - Número del modal que lo pide (ver ultimoModal)
 */
async function mostrarAvisos({ clave, nombre }, peticion) {
  const url = await DatosCAM.cargarFeedEmpresa(clave);
  if (!url || peticion !== ultimoModal) return;
  const contenedor = document.querySelector('#modal-content .modal-empresa-feed');
  prepararAvisos(contenedor, { titulo: t('avisos.tituloEmpresa', { nombre }), url });
  contenedor.hidden = false;
}

/** Al cerrar el diálogo, los enlaces que se estén cargando dejan de valer. */
function anularModal() {
  ultimoModal++;
  EstadoUrl.cerrarEnUrl(EstadoUrl.PARAMETRO.EMPRESA);
}

/**
 * @param {URLSearchParams} parametros
 * @returns {string|null} Clave de la empresa que pide la URL. La de una persona
 *   física se ignora: no tiene ficha propia
 */
function empresaPedida(parametros) {
  const clave = parametros.get(EstadoUrl.PARAMETRO.EMPRESA);
  return clave && !esPersonaFisica(clave) ? clave : null;
}

/**
 * Abre el detalle de la empresa que pide la URL; si no está en el ranking que
 * se ve, lo dice en el diálogo.
 * @param {string} clave
 */
function abrirDesdeUrl(clave) {
  const buscador = document.getElementById('input-busqueda');
  const posicion = estado.rankingFiltrado.findIndex(entrada => entrada.clave === clave);
  if (posicion >= 0) {
    const boton = document.querySelector('#tabla-body tr[data-idx="' + posicion + '"] ' + SELECTOR_BOTON_DETALLE);
    abrirModal(estado.rankingFiltrado[posicion], boton || buscador);
    return;
  }
  ultimoModal++;
  const mensaje = t('comun.enlaceNoEncontrado');
  document.getElementById('modal-heading').textContent = mensaje;
  abrirDialogoDetalle(buscador);
  mostrarEstadoModal(document.getElementById('modal-content'), mensaje);
}

// ─────────────────────────────────────────────────────────────────────────────
// Exportar CSV del ranking
// ─────────────────────────────────────────────────────────────────────────────

function exportarCsv() {
  const cabecera = ['posicion', 'adjudicatario', 'nif', 'num_contratos', 'importe_total', 'importe_medio', 'importe_de', 'tipos', 'organismos'];
  const vista = vistaElegida().valor;
  const filas = estado.rankingFiltrado.map((e, i) => [
    i + 1,
    e.nombre,
    e.nif || '',
    e.numContratos,
    e.importeTotal.toFixed(2),
    e.importeMedio.toFixed(2),
    vista,
    e.tipos,
    e.organismos,
  ]);
  descargarCsv(PREFIJO_CSV, cabecera, filas);
}

// ─────────────────────────────────────────────────────────────────────────────
// Inicialización de selectores de filtro
// ─────────────────────────────────────────────────────────────────────────────

/** Puebla los selectores salvo el de organismos, que depende de la categoría elegida. */
function inicializarFiltros() {
  Filtros.poblarSelect('filtro-tipo', Filtros.valoresUnicos(estado.contratosRanking, 'tipo'),
    v => Filtros.etiquetaValor('tipo', v));
  Filtros.poblarSelectCategoria(estado.contratosRanking);
}

/**
 * Vuelve a poblar los filtros con el ranking calculado, conservando lo
 * elegido si sigue disponible.
 */
function repoblarFiltros() {
  Filtros.repoblarConservando(SELECTS_FILTRO, valores => {
    inicializarFiltros();
    Filtros.filtrarOrganismosPorCategoria(estado.contratosRanking, valores.get('filtro-categoria').valor);
  });
}

/**
 * Recalcula el ranking con los contratos de los años marcados en el selector
 * de años.
 * @param {Array} contratos
 */
function mostrarAnios(contratos, marcadas) {
  estado.contratos = contratos;
  estado.anios = marcadas;
  Administraciones.mostrarAnios(contratos, marcadas);
  actualizarEntradilla();
  recalcularRanking();
}

/**
 * Titular y entradilla con cifras. Salen de los contratos de los años
 * marcados, sin filtros, para que no cambien con cada búsqueda.
 */
function actualizarEntradilla() {
  Presentacion.mostrarEntradillaCifras(document.getElementById('entradilla-cifras'),
    estado.contratos, estado.meta?.generado_en, CLAVE_ENTRADILLA);
  pintarTitular(DatosCAM.concentracionAdjudicado(estado.contratos));
}

/** @param {{ numero: number, cuota: number }} concentracion - Ver DatosCAM.concentracionAdjudicado */
function pintarTitular(concentracion) {
  const titular = document.getElementById('apertura-titular');
  Presentacion.mostrarTitular(titular, REGLAS_TITULAR, { concentracion }, titular.dataset.i18n);
}

/**
 * Pinta la página con el resumen y desactiva lo que necesita los listados.
 * @param {object} resumen - De los años marcados (ver RankingCAM.resumenRanking)
 */
function mostrarResumen({ periodo, concentracion, totales, nota, filas }) {
  mostrarFechaActualizacion(estado.meta);
  Presentacion.mostrarEntradillaPeriodo(document.getElementById('entradilla-cifras'), periodo, CLAVE_ENTRADILLA);
  pintarTitular(concentracion);
  pintarCifras(totales, nota);
  document.getElementById('results-count').textContent = t('indice.cargandoResto');
  pintarFilas(filas, 0, CAMPO_METRICA[estado.metricaGrafica], filas[0]?.[CAMPO_METRICA[estado.metricaGrafica]]);
  renderizarPaginacion(totales.adjudicatarios);
  habilitarControles(CONTROLES_CON_LISTADOS, false);
  pintarGrafica(filas.slice(0, TOP_GRAFICA));
}

/** Construye el ranking con los contratos de la vista de importes elegida. */
function reconstruirRanking() {
  const { ranking, contratosRanking, cifras, notaVista } = rankingDeVista(estado.contratos, vistaElegida());
  Object.assign(estado, { ranking, contratosRanking, cifrasRanking: cifras, notaVista });
}

/**
 * Recalcula el ranking y vuelve a aplicar los filtros.
 */
function recalcularRanking() {
  reconstruirRanking();
  repoblarFiltros();
  aplicarFiltros();
}

// ─────────────────────────────────────────────────────────────────────────────
// Punto de entrada
// ─────────────────────────────────────────────────────────────────────────────

async function init() {
  // 1. Cargar índice, metadatos, resumen y traducciones; pintar con el resumen
  // y cargar los años por defecto
  let contratos;
  let conResumen;
  // Antes de que cualquier cambio reescriba la URL
  const parametros = EstadoUrl.leer();
  DatosCAM.adelantarListados(indice => EstadoUrl.entradasPedidas(parametros, indice));
  try {
    let encontrado;
    let resumen;
    [encontrado, estado.meta, resumen] = await Promise.all([
      DatosCAM.cargarIndice(), DatosCAM.cargarMeta(), DatosCAM.cargarResumenRanking(), window.I18n.listo,
    ]);
    // Antes que los años: al cambiarlos, el ranking lee la vista de importes
    DatosCAM.poblarVistaImporte(ID_VISTA_IMPORTE);
    DatosCAM.poblarFiltroUte('filtro-ute');
    EstadoUrl.preparar();
    EstadoUrl.restaurarControles(parametros, [ID_VISTA_IMPORTE]);
    DatosCAM.montarSelectorAnios(encontrado.indice, mostrarAnios, {
      alEmpezar: Administraciones.mostrarCargando,
      alFallar: Administraciones.mostrarError,
    });
    estado.anios = EstadoUrl.restaurarAnios(parametros, encontrado.indice);
    Administraciones.prepararDatos(encontrado.indice, estado.anios, estado.meta?.generado_en);
    const listados = DatosCAM.cargarSeleccion(estado.anios);
    conResumen = Boolean(resumen) && !EstadoUrl.hayFiltros(parametros)
      && DatosCAM.resumeListados(resumen, estado.anios, estado.meta?.generado_en);
    if (conResumen) mostrarResumen(resumen);
    contratos = await listados;
  } catch (err) {
    console.error(err);
    await window.I18n.listo;
    DatosCAM.mostrarErrorCarga();
    Administraciones.mostrarError();
    mostrarFechaActualizacion(null);
    return;
  }
  // 2. Inicializar filtros con valores únicos del ranking
  // Si ya se ha marcado otra selección, sus contratos llegan por mostrarAnios
  if (contratos) {
    estado.contratos = contratos;
    Administraciones.mostrarAnios(contratos, estado.anios);
    reconstruirRanking();
  }
  mostrarFechaActualizacion(estado.meta);
  actualizarEntradilla();
  // Antes de pintar: la paginación decide después qué botones quedan activos
  if (conResumen) habilitarControles(CONTROLES_CON_LISTADOS, true);

  inicializarFiltros();
  EstadoUrl.restaurarFiltros(parametros, estado.contratosRanking);

  // 3. Renderizado inicial
  aplicarFiltros();

  // 4. Eventos de búsqueda y filtros
  const debouncedFiltrar = debounce(aplicarFiltros, CONFIG.DEBOUNCE_MS);
  document.getElementById('input-busqueda').addEventListener('input', debouncedFiltrar);
  document.getElementById('filtro-tipo').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-categoria').addEventListener('change', () => {
    const cat = document.getElementById('filtro-categoria').value;
    Filtros.filtrarOrganismosPorCategoria(estado.contratosRanking, cat);
    aplicarFiltros();
  });
  document.getElementById('filtro-organismo').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-ute').addEventListener('change', aplicarFiltros);
  document.getElementById('ordenar-por').addEventListener('change', aplicarFiltros);
  document.getElementById(ID_VISTA_IMPORTE).addEventListener('change', recalcularRanking);

  // 4b. Toggle de estimación UTEs
  const toggleUte = document.getElementById('toggle-ute');
  if (toggleUte) {
    toggleUte.addEventListener('change', function () {
      estado.incluirEstimacionUte = this.checked;
      renderizarTabla();
    });
  }

  // 5. Limpiar filtros
  document.getElementById('btn-limpiar').addEventListener('click', () => {
    document.getElementById('aviso-filtros').hidden = true;
    ['input-busqueda', ...SELECTS_FILTRO].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('filtro-ute').value = DatosCAM.FILTRO_UTE_POR_DEFECTO;
    document.getElementById('ordenar-por').value = METRICA.importe;
    const cambiaVista = document.getElementById(ID_VISTA_IMPORTE).value !== DatosCAM.VISTA_IMPORTE_POR_DEFECTO;
    document.getElementById(ID_VISTA_IMPORTE).value = DatosCAM.VISTA_IMPORTE_POR_DEFECTO;
    // Reset toggle UTE
    const toggleUteLimpiar = document.getElementById('toggle-ute');
    if (toggleUteLimpiar) {
      toggleUteLimpiar.checked = false;
      estado.incluirEstimacionUte = false;
    }
    // Volver a lo adjudicado cambia los contratos del ranking
    if (cambiaVista) {
      recalcularRanking();
      return;
    }
    Filtros.filtrarOrganismosPorCategoria(estado.contratosRanking, '');
    aplicarFiltros();
  });

  // 6. Exportar CSV
  document.getElementById('btn-exportar').addEventListener('click', exportarCsv);

  // 7. Paginación
  document.getElementById('btn-anterior').addEventListener('click', () => {
    if (estado.paginaActual > 1) {
      estado.paginaActual--;
      renderizarTabla();
      renderizarPaginacion();
      Presentacion.subirAlInicio();
    }
  });

  document.getElementById('btn-siguiente').addEventListener('click', () => {
    const totalPaginas = Math.ceil(estado.rankingFiltrado.length / TAMANO_PAGINA);
    if (estado.paginaActual < totalPaginas) {
      estado.paginaActual++;
      renderizarTabla();
      renderizarPaginacion();
      Presentacion.subirAlInicio();
    }
  });

  // 8. Modal de empresa
  abrirDialogoDetalle = prepararDialogoDetalle(anularModal);
  inicializarFilas();

  // 10. Toggle de métrica en la gráfica (sincroniza con la ordenación)
  document.querySelectorAll('.chart-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      estado.metricaGrafica = btn.dataset.metric;
      marcarMetrica();

      // Sincronizar el selector de ordenación con la métrica elegida
      const nuevoOrden = btn.dataset.metric;
      const selectOrden = document.getElementById('ordenar-por');
      if (selectOrden.value !== nuevoOrden) {
        selectOrden.value = nuevoOrden;
        // Reordenar la lista y la gráfica
        estado.rankingFiltrado.sort(ORDENADORES[nuevoOrden]);
        estado.paginaActual = 1;
        renderizarTabla();
        renderizarPaginacion();
        actualizarEstadisticas();
        escribirUrl();
      }
      renderizarGrafica();
    });
  });

  // 11. Empresa de la URL, ahora y al ir atrás o adelante
  EstadoUrl.alVolver(actuales => {
    const clave = empresaPedida(actuales);
    if (clave) abrirDesdeUrl(clave);
    else document.getElementById('modal-detalle').close();
  });
  const clave = empresaPedida(parametros);
  if (clave) abrirDesdeUrl(clave);
}

// Arrancar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', init);

})();