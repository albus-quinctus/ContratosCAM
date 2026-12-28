/**
 * src/web/js/ranking.js
 *
 * Lógica de la página de ranking de adjudicatarios de ContratosCAM.
 *
 * Carga los datos por años desde JSON estáticos, agrega por adjudicatario y
 * presenta un ranking interactivo con filtros, gráfica y modal de detalle.
 */

;(function () {
'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

// Traducción al idioma de la página (ver js/i18n.js)
const { t } = window.I18n;

const CONFIG = Object.freeze({
  PAGE_SIZE: 50,
  DEBOUNCE_MS: 300,
  TOP_CHART: 10,
  ANIMACION_GRAFICA_MS: 400,
});

// Contratos que lista el modal de una empresa (los de mayor importe)
const MAX_CONTRATOS_MODAL = 20;
// Texto de la celda del enlace al anuncio cuando no hay enlace
const SIN_ENLACE = '—';
// Comienzo del nombre del CSV exportado
const PREFIJO_CSV = 'ranking-adjudicatarios';
// Botón de cada fila que abre el detalle de la empresa
const SELECTOR_BOTON_DETALLE = '.btn-detalle';

const { COLOR_PRINCIPAL } = window.Presentacion;
const { Filtros, EstadoUrl } = window;
const { compararTextos } = window.CalculosCAM;
const {
  formatearNumero, formatearImporte, formatearFecha, esc, sanitizarUrl, debounce, badgeClass,
  textoFechaDatos, mostrarFechaActualizacion, descargarCsv, inicializarModalSobre, prepararDialogoDetalle,
  mostrarEstadoModal,
  normalizarTexto, terminosDe, contieneTerminos, claveNombre, alPulsarFila,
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

// Mapa de criterio de ordenación → función comparadora
const ORDENADORES = {
  importe:   (a, b) => b.importeTotal  - a.importeTotal,
  contratos: (a, b) => b.numContratos  - a.numContratos,
  media:     (a, b) => b.importeMedio  - a.importeMedio,
  nombre:    (a, b) => compararTextos(a.nombre, b.nombre),
};

// Campo numérico que corresponde a cada criterio de ordenación
// (usado para escalar la barra de progreso de cada fila)
const CAMPO_METRICA = {
  importe:   'importeTotal',
  contratos: 'numContratos',
  media:     'importeMedio',
  nombre:    'importeTotal', // al ordenar por nombre la barra muestra importe
};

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

// ─────────────────────────────────────────────────────────────────────────────
// Agregación: construir ranking desde contratos
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Indica si un contrato con lotes de varias empresas no atribuye a nadie
 * ninguna parte de su importe (ningún lote trae importe).
 * @param {object} c - Contrato del listado
 * @returns {boolean}
 */
function quedaSinRepartir(c) {
  return Boolean(c.reparto_lotes) && c.importe > 0
    && c.reparto_lotes.importe_propio == null
    && c.reparto_lotes.otros.every(empresa => empresa.importe == null);
}

/**
 * Contratos que cuentan en la vista de importes elegida.
 * @returns {object[]}
 */
function contratosDeLaVista() {
  const vista = DatosCAM.vistaImporte(document.getElementById(ID_VISTA_IMPORTE).value);
  return estado.contratos.filter(vista.admite);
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

/**
 * Agrupa los contratos por adjudicatario y calcula métricas por empresa.
 *
 * Estrategia de agrupación (en orden de preferencia):
 *   1. Si el contrato tiene `entity_id` (asignado por resolve-entities.js)
 *      → agrupa por entity_id. Máxima precisión.
 *   2. Fallback: `nif_adjudicatario` → agrupa por NIF.
 *   3. Sin NIF ni entity_id → agrupa por nombre normalizado (lowercase, sin
 *      tildes, sin puntuación societaria).
 *
 * El nombre mostrado es el más frecuente dentro del grupo (empate → más largo).
 * Solo incluye contratos con adjudicatario definido. Un contrato con lotes
 * adjudicados a varias empresas cuenta en cada una con el importe de sus lotes.
 *
 * @param {Array} contratos
 * @returns {Array} ranking ordenado por importe total desc
 */
function construirRanking(contratos) {
  const mapa = new Map();

  for (const c of contratos) {
    for (const { empresa, importe } of DatosCAM.participaciones(c)) {
      const clave = DatosCAM.claveEntidad(empresa, claveNombre);

      if (!mapa.has(clave)) {
        mapa.set(clave, {
          clave,
          nif: empresa.nif_adjudicatario || null,
          frecuenciaNombres: new Map(),
          contratos: [],
          importePorContrato: new Map(),
          importeTotal: 0,
          tipos: new Set(),
          organismos: new Set(),
          categorias: new Set(),
          esUte: false,
          miembrosUte: [],
        });
      }

      const entrada = mapa.get(clave);
      entrada.importeTotal += importe;

      // Una empresa con varios lotes del mismo contrato cuenta el contrato una vez
      if (entrada.importePorContrato.has(c)) {
        entrada.importePorContrato.set(c, entrada.importePorContrato.get(c) + importe);
        continue;
      }
      entrada.importePorContrato.set(c, importe);

      if (!entrada.nif && empresa.nif_adjudicatario) entrada.nif = empresa.nif_adjudicatario;
      if (empresa.es_ute) {
        entrada.esUte = true;
        if (empresa.miembros_ute && empresa.miembros_ute.length > 0 && entrada.miembrosUte.length === 0) {
          entrada.miembrosUte = empresa.miembros_ute;
        }
      }

      const nombreLimpio = empresa.adjudicatario.trim();
      entrada.frecuenciaNombres.set(
        nombreLimpio,
        (entrada.frecuenciaNombres.get(nombreLimpio) || 0) + 1
      );

      entrada.contratos.push(c);
      if (c.tipo) entrada.tipos.add(c.tipo);
      if (c.organismo) entrada.organismos.add(c.organismo);
      if (c.categoria_organismo) entrada.categorias.add(c.categoria_organismo);
    }
  }

  const ranking = [...mapa.values()].map(entrada => {
    const n = entrada.contratos.length;
    const [nombreCanónico] = [...entrada.frecuenciaNombres.entries()]
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);

    return {
      clave: entrada.clave,
      nombre: nombreCanónico[0],
      nif: entrada.nif,
      textoBusqueda: normalizarTexto([nombreCanónico[0], entrada.nif || '', ...entrada.miembrosUte].join(' ')),
      numContratos: n,
      importeTotal: entrada.importeTotal,
      importeMedio: n > 0 ? entrada.importeTotal / n : 0,
      tipos: [...entrada.tipos].sort(),
      organismos: [...entrada.organismos].sort(),
      categorias: [...entrada.categorias].sort(),
      contratos: entrada.contratos,
      importePorContrato: entrada.importePorContrato,
      esUte: entrada.esUte,
      miembrosUte: entrada.miembrosUte,
      // Participaciones en UTEs (se calcula después)
      participacionesUte: [],
      numContratosUte: 0,
      importeUteEstimado: 0,
    };
  });

  // ── Calcular participaciones en UTEs para cada empresa ──────────────────
  // Para cada UTE con miembros conocidos, buscar las empresas miembro en el ranking
  // y añadir la participación (contrato + importe dividido entre miembros)
  const rankingPorNombre = new Map();
  for (const r of ranking) {
    rankingPorNombre.set(claveNombre(r.nombre), r);
  }

  for (const r of ranking) {
    if (!r.esUte || r.miembrosUte.length === 0) continue;
    const numMiembros = r.miembrosUte.length;
    const importePorMiembro = r.importeTotal / numMiembros;

    for (const miembro of r.miembrosUte) {
      const entradaMiembro = rankingPorNombre.get(claveNombre(miembro));
      if (entradaMiembro) {
        entradaMiembro.participacionesUte.push({
          nombreUte: r.nombre,
          numContratos: r.numContratos,
          importeTotal: r.importeTotal,
          importeEstimado: importePorMiembro,
          numMiembros: numMiembros,
        });
        entradaMiembro.numContratosUte += r.numContratos;
        entradaMiembro.importeUteEstimado += importePorMiembro;
      }
    }
  }

  ranking.sort(ORDENADORES.importe);
  return ranking;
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
  const hayFiltroContrato = !!(f.tipo || f.categoria || f.organismo);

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
  const inicio = (estado.paginaActual - 1) * CONFIG.PAGE_SIZE;
  const pagina = estado.rankingFiltrado.slice(inicio, inicio + CONFIG.PAGE_SIZE);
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
  const valorMax = estado.rankingFiltrado.length > 0
    ? estado.rankingFiltrado[0][campoMetrica]
    : 1;

  tbody.innerHTML = pagina.map((entrada, i) => {
    const posicion  = inicio + i + 1;
    const porcentaje = valorMax > 0 ? (entrada[campoMetrica] / valorMax) * 100 : 0;
    const tiposBadges = entrada.tipos
      .slice(0, 3)
      .map(tipo => '<span class="badge ' + badgeClass(tipo) + '">' + esc(Filtros.etiquetaValor('tipo', tipo)) + '</span>')
      .join(' ');
    const numUtes = entrada.participacionesUte.length;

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
          (entrada.esUte ? ' <span class="badge badge--ute" title="' + esc(t('comun.ute')) + '">UTE</span>' : '') +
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

function renderizarPaginacion() {
  const totalPaginas = Math.ceil(estado.rankingFiltrado.length / CONFIG.PAGE_SIZE) || 0;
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
 * @param {object[]} contratos - Contratos distintos
 * @returns {{ total: number, resumen: object, sinRepartir: number, importeSinRepartir: number }}
 */
function cifrasDeContratos(contratos) {
  const sinRepartir = contratos.filter(quedaSinRepartir);
  return {
    total: contratos.length,
    resumen: DatosCAM.resumenImportes(contratos),
    sinRepartir: sinRepartir.length,
    importeSinRepartir: sinRepartir.reduce((s, c) => s + c.importe, 0),
  };
}

function actualizarEstadisticas() {
  const datos = estado.rankingFiltrado;

  document.getElementById('stat-total-adj').textContent = formatearNumero(datos.length);

  const cifras = estado.rankingCompleto
    ? estado.cifrasRanking
    : cifrasDeContratos([...new Set(datos.flatMap(e => e.contratosFiltrados || e.contratos))]);
  document.getElementById('stat-total-contratos').textContent = formatearNumero(cifras.total);

  const importeTotal = datos.reduce((s, e) => s + e.importeTotal, 0);
  Presentacion.mostrarImporteDestacado(
    document.getElementById('stat-importe-total'), importeTotal, formatearImporte(importeTotal));
  const vista = DatosCAM.vistaImporte(document.getElementById(ID_VISTA_IMPORTE).value);
  document.getElementById('stat-importe-etiqueta').textContent = t(vista.etiqueta);
  mostrarNotaCifras(cifras);

  const nombre = datos.length > 0 ? datos[0].nombre : null;
  document.getElementById('stat-top-empresa').textContent = nombre
    ? (nombre.length > 22 ? nombre.substring(0, 22) + '…' : nombre)
    : '—';
}

/**
 * Nota de lo que no está sumado en el ranking. En la vista de lo adjudicado,
 * recuerda además que los acuerdos marco de estos años se ven en su vista. Las
 * copias de otra publicación no entran en el ranking: se cuentan las de la
 * vista.
 * @param {ReturnType<typeof cifrasDeContratos>} cifras - De los contratos del ranking filtrado
 */
function mostrarNotaCifras({ resumen, sinRepartir, importeSinRepartir }) {
  Presentacion.mostrarNotaCifras(document.getElementById('nota-cifras'), {
    ...estado.notaVista,
    fueraDeTotales: resumen.fueraDeTotales,
    sinImporte: resumen.sinImporte,
    sinRepartir,
    importeSinRepartir,
  }, formatearImporte);
}

// ─────────────────────────────────────────────────────────────────────────────
// Gráfica Top 10
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {object} Lo que cambia en la gráfica con la métrica elegida (ver GRAFICA_METRICA) */
function metricaElegida() {
  return GRAFICA_METRICA[estado.metricaGrafica];
}

function renderizarGrafica() {
  const canvas = document.getElementById('chart-top10');
  if (!canvas) return;
  const metrica  = metricaElegida();
  const top10    = estado.rankingFiltrado.slice(0, CONFIG.TOP_CHART);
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
 * cada uno. Si falla, deja las celdas sin enlace y lo avisa bajo la tabla.
 * @param {object[]} contratos - Contratos del listado, en el orden de las filas
 * @param {number} peticion - Número del modal que los pide (ver ultimoModal)
 */
async function rellenarEnlaces(contratos, peticion) {
  const contenido = document.getElementById('modal-content');
  const celdas = [...contenido.querySelectorAll('td.modal-contrato-link')];
  let completos;
  try {
    completos = await DatosCAM.cargarDetalles(contratos);
  } catch (err) {
    console.error(err);
  }
  if (peticion !== ultimoModal) return;
  celdas.forEach((celda, i) => {
    celda.innerHTML = completos ? htmlEnlace(completos[i].url_origen) : SIN_ENLACE;
    celda.removeAttribute('aria-busy');
    celda.removeAttribute('title');
  });
  if (!completos) {
    const nota = document.createElement('p');
    nota.className = 'modal-more-note';
    nota.textContent = t('comun.errorCargaDetalle');
    contenido.querySelector('.modal-tabla-wrapper').after(nota);
  }
}

/**
 * @param {object} entrada - Empresa del ranking
 * @param {HTMLElement} disparador - Recibe el foco al cerrar
 */
function abrirModal(entrada, disparador) {
  EstadoUrl.abrirEnUrl(EstadoUrl.PARAMETRO.EMPRESA, entrada.clave);
  const peticion = ++ultimoModal;
  const contenido = document.getElementById('modal-content');

  // Actualizar el título accesible del modal con el nombre real de la empresa
  document.getElementById('modal-heading').textContent = entrada.nombre;

  // Si hay filtros activos, usar los contratos filtrados; si no, todos
  const contratosRelevantes = entrada.contratosFiltrados || entrada.contratos;
  const contratosOrdenados = [...contratosRelevantes].sort((a, b) => importeDe(entrada, b) - importeDe(entrada, a));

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

  // Tabla de contratos (los de mayor importe). El enlace al anuncio está en el
  // detalle, que se pide después (ver rellenarEnlaces)
  const contratosModal = contratosOrdenados.slice(0, MAX_CONTRATOS_MODAL);
  const marcas = c => Presentacion.htmlMarcasImporte(c, esc, { conEnlace: true });
  const contratosHtml = contratosModal.map(c => {
    return (
      '<tr>' +
      '<td class="modal-contrato-objeto">'   + esc(c.objeto   || '—') +
        (marcas(c) ? '<div class="marcas-importe">' + marcas(c) + '</div>' : '') + '</td>' +
      '<td class="modal-contrato-organismo">' + esc(c.organismo || '—') + '</td>' +
      // Un importe que no se suma se muestra tal como lo publica la fuente
      '<td class="modal-contrato-importe">'  + formatearImporte(c.fuera_de_totales ? c.importe : importeDe(entrada, c)) + '</td>' +
      '<td class="modal-contrato-fecha">'    + formatearFecha(c.fecha_publicacion) + '</td>' +
      '<td class="modal-contrato-link" aria-busy="true" title="' + esc(t('comun.cargandoDetalle')) + '">…</td>' +
      '</tr>'
    );
  }).join('');

  const masContratos = contratosOrdenados.length > MAX_CONTRATOS_MODAL
    ? '<p class="modal-more-note">' +
      esc(t('ranking.detalle.masContratos', { total: contratosOrdenados.length })) + '</p>'
    : '';

  // Sección de miembros UTE (si es UTE con miembros conocidos)
  var uteHtml = '';
  if (entrada.esUte && entrada.miembrosUte.length > 0) {
    uteHtml =
      '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.miembrosUte')) + '</div>' +
      '<div class="modal-field-value"><ul class="ute-miembros-list">' +
      entrada.miembrosUte.map(function(m) { return '<li>' + esc(m) + '</li>'; }).join('') +
      '</ul></div></div>';
  }

  // Sección de participaciones en UTEs (si la empresa participa en UTEs)
  var participacionesHtml = '';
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
        (entrada.esUte ? ' <span class="badge badge--ute">UTE</span>' : '') +
      '</div>' +
      (entrada.nif ? '<div class="modal-empresa-nif">' + esc(t('comun.nif')) + ': ' + esc(entrada.nif) + '</div>' : '') +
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
        entrada.organismos.map(o => '<span class="modal-organismo-tag">' + esc(o) + '</span>').join('') +
      '</div>' +
    '</div>' +
    participacionesHtml +
    '<hr class="modal-divider" />' +

    '<div class="modal-field">' +
      '<div class="modal-field-label">' + esc(t('ranking.detalle.contratosIndividuales')) + '</div>' +
      '<div class="modal-tabla-wrapper">' +
        '<table class="modal-contratos-table">' +
          '<caption class="sr-only">' + esc(t('ranking.detalle.contratosIndividuales')) + '</caption>' +
          '<thead><tr>' +
            ['ranking.detalle.colObjeto', 'comun.organismo', 'comun.importe', 'comun.fecha', 'ranking.detalle.colEnlace']
              .map(clave => '<th>' + esc(t(clave)) + '</th>').join('') +
          '</tr></thead>' +
          '<tbody>' + contratosHtml + '</tbody>' +
        '</table>' +
      '</div>' +
      masContratos +
    '</div>';

  abrirDialogoDetalle(disparador);
  rellenarEnlaces(contratosModal, peticion);
}

/** Al cerrar el diálogo, los enlaces que se estén cargando dejan de valer. */
function anularModal() {
  ultimoModal++;
  EstadoUrl.cerrarEnUrl(EstadoUrl.PARAMETRO.EMPRESA);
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
  const vista = document.getElementById(ID_VISTA_IMPORTE).value;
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
  const titular = document.getElementById('apertura-titular');
  Presentacion.mostrarTitular(titular, REGLAS_TITULAR, {
    concentracion: DatosCAM.concentracionAdjudicado(estado.contratos),
  }, titular.dataset.i18n);
}

/**
 * Construye el ranking con los contratos de la vista de importes elegida, y lo
 * que depende solo de la vista y de los años, para no recalcularlo con cada
 * búsqueda.
 */
function reconstruirRanking() {
  const contratos = contratosDeLaVista();
  estado.ranking = construirRanking(contratos);
  // Distintos: uno que reparte lotes entre varias empresas está en varias entradas
  estado.contratosRanking = [...new Set(estado.ranking.flatMap(e => e.contratos))];
  estado.cifrasRanking = cifrasDeContratos(estado.contratosRanking);
  const vista = document.getElementById(ID_VISTA_IMPORTE).value;
  estado.notaVista = {
    duplicados: DatosCAM.resumenImportes(contratos.filter(c => c.adjudicatario)).duplicados,
    acuerdosMarcoAparte: vista === DatosCAM.VISTA_IMPORTE_POR_DEFECTO
      ? estado.contratos.filter(c => c.acuerdo_marco && c.adjudicatario && !c.duplicado_de).length
      : 0,
  };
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
  // 1. Cargar índice, metadatos y traducciones, y los años por defecto
  let contratos;
  // Antes de que cualquier cambio reescriba la URL
  const parametros = EstadoUrl.leer();
  DatosCAM.adelantarListados(indice => EstadoUrl.entradasPedidas(parametros, indice));
  try {
    let encontrado;
    [encontrado, estado.meta] = await Promise.all([DatosCAM.cargarIndice(), DatosCAM.cargarMeta(), window.I18n.listo]);
    DatosCAM.mostrarPeriodo(encontrado.indice);
    // Antes que los años: al cambiarlos, el ranking lee la vista de importes
    DatosCAM.poblarVistaImporte(ID_VISTA_IMPORTE);
    DatosCAM.poblarFiltroUte('filtro-ute');
    EstadoUrl.preparar();
    EstadoUrl.restaurarControles(parametros, [ID_VISTA_IMPORTE]);
    DatosCAM.montarSelectorAnios(encontrado.indice, mostrarAnios);
    estado.anios = EstadoUrl.restaurarAnios(parametros, encontrado.indice);
    contratos = await DatosCAM.cargarSeleccion(estado.anios);
  } catch (err) {
    console.error(err);
    await window.I18n.listo;
    DatosCAM.mostrarErrorCarga();
    mostrarFechaActualizacion(null);
    return;
  }
  // 2. Inicializar filtros con valores únicos del ranking
  // Si ya se ha marcado otra selección, sus contratos llegan por mostrarAnios
  if (contratos) {
    estado.contratos = contratos;
    reconstruirRanking();
  }
  mostrarFechaActualizacion(estado.meta);
  actualizarEntradilla();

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
    const totalPaginas = Math.ceil(estado.rankingFiltrado.length / CONFIG.PAGE_SIZE);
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

  // 9. Modal "Sobre los datos"
  inicializarModalSobre();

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
    const clave = actuales.get(EstadoUrl.PARAMETRO.EMPRESA);
    if (clave) abrirDesdeUrl(clave);
    else document.getElementById('modal-detalle').close();
  });
  const clave = parametros.get(EstadoUrl.PARAMETRO.EMPRESA);
  if (clave) abrirDesdeUrl(clave);
}

// Arrancar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', init);

})();