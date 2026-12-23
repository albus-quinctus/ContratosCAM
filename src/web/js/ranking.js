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

// Traducción y locale del idioma de la página (ver js/i18n.js)
const { t, locale } = window.I18n;

const CONFIG = Object.freeze({
  PAGE_SIZE: 50,
  DEBOUNCE_MS: 300,
  TOP_CHART: 10,
});

// Contratos que lista el modal de una empresa (los de mayor importe)
const MAX_CONTRATOS_MODAL = 20;
// Texto de la celda del enlace al anuncio cuando no hay enlace
const SIN_ENLACE = '—';

const { COLOR_PRINCIPAL } = window.Presentacion;
const { Filtros } = window;

// Mapa de criterio de ordenación → función comparadora
const ORDENADORES = {
  importe:   (a, b) => b.importeTotal  - a.importeTotal,
  contratos: (a, b) => b.numContratos  - a.numContratos,
  media:     (a, b) => b.importeMedio  - a.importeMedio,
  nombre:    (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
};

// Campo numérico que corresponde a cada criterio de ordenación
// (usado para escalar la barra de progreso de cada fila)
const CAMPO_METRICA = {
  importe:   'importeTotal',
  contratos: 'numContratos',
  media:     'importeMedio',
  nombre:    'importeTotal', // al ordenar por nombre la barra muestra importe
};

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
  ranking: [],            // Array de entradas agregadas por adjudicatario
  rankingFiltrado: [],    // Subconjunto tras aplicar filtros/búsqueda
  contratosRanking: [],   // Contratos distintos del ranking (alimentan los selectores de filtro)
  paginaActual: 1,
  metricaGrafica: 'importe',  // 'importe' | 'contratos'
  chartTop10: null,
  incluirEstimacionUte: false, // Toggle para incluir importes estimados de UTEs
};

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

function formatearImporte(valor) {
  if (valor === null || valor === undefined || isNaN(valor)) return '—';
  return valor.toLocaleString(locale, {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  });
}

function formatearFecha(fecha) {
  if (!fecha) return '—';
  const partes = fecha.split('-');
  if (partes.length !== 3) return fecha;
  return partes[2] + '/' + partes[1] + '/' + partes[0];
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

/** Devuelve la URL solo si tiene protocolo http/https; cadena vacía si no. */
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

function badgeClass(tipo) {
  if (!tipo) return 'badge--default';
  const t = tipo.toLowerCase();
  if (t.includes('obra'))       return 'badge--obras';
  if (t.includes('servicio'))   return 'badge--servicios';
  if (t.includes('suministro')) return 'badge--suministros';
  return 'badge--default';
}

function medalla(posicion) {
  if (posicion <= 3)  return '<span class="medal medal--gold"   role="img" aria-label="Top 3"></span>';
  if (posicion <= 10) return '<span class="medal medal--silver" role="img" aria-label="Top 10"></span>';
  if (posicion <= 25) return '<span class="medal medal--bronze" role="img" aria-label="Top 25"></span>';
  return '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Carga de datos (ver js/datos.js)
// ─────────────────────────────────────────────────────────────────────────────

function mostrarFechaActualizacion(meta) {
  const el = document.getElementById('data-update-date');
  if (!el) return;
  if (!meta || !meta.generado_en) {
    el.textContent = t('actualizacion.desconocida');
    return;
  }
  const fecha = new Date(meta.generado_en);
  const opciones = { year: 'numeric', month: 'long', day: 'numeric' };
  el.textContent = t('actualizacion.fecha', { fecha: fecha.toLocaleDateString(locale, opciones) });
}

// ─────────────────────────────────────────────────────────────────────────────
// Agregación: construir ranking desde contratos
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normaliza un nombre de empresa para compararlo (minúsculas, sin tildes ni
 * puntuación societaria). Misma normalización que `claveEmpresa`
 * (scripts/lib/entity-resolver.js), con la que el ETL crea el entity_id
 * provisional de las empresas sin NIF.
 * @param {string} nombre
 * @returns {string}
 */
function claveNombre(nombre) {
  return nombre.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clave de agrupación de una empresa adjudicataria: entity_id > NIF > nombre
 * normalizado.
 * @param {{ entity_id?: string, nif_adjudicatario?: string, adjudicatario: string }} empresa
 * @returns {string}
 */
function claveEntidad(empresa) {
  return empresa.entity_id || empresa.nif_adjudicatario || claveNombre(empresa.adjudicatario);
}

/**
 * Empresas a las que se atribuye un contrato y el importe de cada una. Un
 * contrato sin reparto de lotes es de su adjudicatario por entero; con
 * reparto, cada empresa recibe solo lo que suman sus lotes (lo que no consta
 * no se atribuye a nadie).
 * @param {object} c - Contrato del listado
 * @returns {Array<{ empresa: object, importe: number }>} Vacío si no tiene adjudicatario
 */
function participaciones(c) {
  if (!c.adjudicatario) return [];
  if (!c.reparto_lotes) return [{ empresa: c, importe: DatosCAM.importeSumable(c, c.importe) }];
  return [
    { empresa: c, importe: DatosCAM.importeSumable(c, c.reparto_lotes.importe_propio) },
    ...c.reparto_lotes.otros.map(empresa => ({ empresa, importe: DatosCAM.importeSumable(c, empresa.importe) })),
  ];
}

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
    for (const { empresa, importe } of participaciones(c)) {
      const clave = claveEntidad(empresa);

      if (!mapa.has(clave)) {
        mapa.set(clave, {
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
      nombre: nombreCanónico[0],
      nif: entrada.nif,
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
    rankingPorNombre.set(r.nombre.toLowerCase().trim(), r);
  }

  for (const r of ranking) {
    if (!r.esUte || r.miembrosUte.length === 0) continue;
    const numMiembros = r.miembrosUte.length;
    const importePorMiembro = r.importeTotal / numMiembros;

    for (const miembro of r.miembrosUte) {
      const claveMiembro = miembro.toLowerCase().trim();
      const entradaMiembro = rankingPorNombre.get(claveMiembro);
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
    busqueda:   document.getElementById('input-busqueda').value.trim().toLowerCase(),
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

  const resultado = estado.ranking.filter(entrada => {
    if (f.busqueda) {
      let texto = (entrada.nombre + ' ' + (entrada.nif || '')).toLowerCase();
      // Incluir miembros de UTE en la búsqueda
      if (entrada.miembrosUte && entrada.miembrosUte.length > 0) {
        texto += ' ' + entrada.miembrosUte.join(' ').toLowerCase();
      }
      if (!texto.includes(f.busqueda)) return false;
    }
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
    });
  } else {
    rankingRecalculado = resultado;
  }

  rankingRecalculado.sort(ORDENADORES[f.ordenarPor] || ORDENADORES.importe);

  estado.rankingFiltrado = rankingRecalculado;
  estado.paginaActual = 1;

  // Sincronizar la métrica de la gráfica con el criterio de ordenación
  if (f.ordenarPor === 'contratos') {
    estado.metricaGrafica = 'contratos';
  } else {
    estado.metricaGrafica = 'importe';
  }
  // Actualizar visualmente los botones toggle de la gráfica
  document.querySelectorAll('.chart-toggle-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.metric === estado.metricaGrafica);
  });

  renderizarTabla();
  renderizarPaginacion();
  actualizarEstadisticas();
  renderizarGrafica();
}

// ─────────────────────────────────────────────────────────────────────────────
// Renderizado de la tabla de ranking
// ─────────────────────────────────────────────────────────────────────────────

function renderizarTabla() {
  const tbody = document.getElementById('tabla-body');
  const inicio = (estado.paginaActual - 1) * CONFIG.PAGE_SIZE;
  const pagina = estado.rankingFiltrado.slice(inicio, inicio + CONFIG.PAGE_SIZE);
  const total  = estado.rankingFiltrado.length;

  document.getElementById('results-count').textContent =
    total === 0
      ? t('comun.sinResultados')
      : t('ranking.adjudicatariosEncontrados', { count: total });

  if (pagina.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7"><div class="empty-state">' +
      '<p>' + esc(t('ranking.sinAdjudicatarios')) + '</p>' +
      '</div></td></tr>';
    Filtros.sugerirTodosLosAnios(tbody.querySelector('.empty-state'), CAMPOS_FUERA_DE_ANIOS);
    return;
  }

  // La barra de progreso refleja la métrica de ordenación activa
  const f = obtenerFiltros();
  const campoMetrica = CAMPO_METRICA[f.ordenarPor] || 'importeTotal';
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
      '<tr data-idx="' + (inicio + i) + '" tabindex="0" role="button" aria-label="' + esc(t('ranking.verDetalleDe', { nombre: entrada.nombre })) + '">' +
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
        '<span class="num-contratos">' + entrada.numContratos.toLocaleString(locale) + '</span>' +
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
        // El botón dispara el mismo evento que el click en la fila (delegación)
        '<button class="btn btn--sm btn--secondary btn-detalle" type="button" aria-label="' + esc(t('ranking.verContratosDe', { nombre: entrada.nombre })) + '">' + esc(t('ranking.ver')) + '</button>' +
      '</td>' +
      '</tr>'
    );
  }).join('');

  // Un único querySelectorAll: el click en el botón burbujea hasta la fila
  tbody.querySelectorAll('tr[data-idx]').forEach(fila => {
    const idx   = parseInt(fila.dataset.idx);
    const abrir = () => abrirModal(estado.rankingFiltrado[idx]);
    fila.addEventListener('click', abrir);
    fila.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
    });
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

function actualizarEstadisticas() {
  const datos = estado.rankingFiltrado;

  document.getElementById('stat-total-adj').textContent =
    datos.length.toLocaleString(locale);

  const contratos = new Set(datos.flatMap(e => e.contratosFiltrados || e.contratos));
  document.getElementById('stat-total-contratos').textContent = contratos.size.toLocaleString(locale);

  const importeTotal = datos.reduce((s, e) => s + e.importeTotal, 0);
  Presentacion.mostrarImporteDestacado(
    document.getElementById('stat-importe-total'), importeTotal, formatearImporte(importeTotal));
  const vista = DatosCAM.vistaImporte(document.getElementById(ID_VISTA_IMPORTE).value);
  document.getElementById('stat-importe-etiqueta').textContent = t(vista.etiqueta);
  mostrarNotaCifras(contratos, vista);

  const nombre = datos.length > 0 ? datos[0].nombre : null;
  document.getElementById('stat-top-empresa').textContent = nombre
    ? (nombre.length > 22 ? nombre.substring(0, 22) + '…' : nombre)
    : '—';
}

/**
 * Nota de lo que no está sumado en el ranking. En la vista de lo adjudicado,
 * recuerda además que los acuerdos marco de estos años se ven en su vista.
 * @param {Set<object>} contratos - Contratos del ranking filtrado
 * @param {{ valor: string }} vista - Vista de importes elegida
 */
function mostrarNotaCifras(contratos, vista) {
  const lista = [...contratos];
  const sinRepartir = lista.filter(quedaSinRepartir);
  const resumen = DatosCAM.resumenImportes(lista);
  Presentacion.mostrarNotaCifras(document.getElementById('nota-cifras'), {
    fueraDeTotales: resumen.fueraDeTotales,
    sinImporte: resumen.sinImporte,
    sinRepartir: sinRepartir.length,
    importeSinRepartir: sinRepartir.reduce((s, c) => s + c.importe, 0),
    acuerdosMarcoAparte: vista.valor === DatosCAM.VISTA_IMPORTE_POR_DEFECTO
      ? estado.contratos.filter(c => c.acuerdo_marco && c.adjudicatario).length
      : 0,
  }, formatearImporte);
}

// ─────────────────────────────────────────────────────────────────────────────
// Gráfica Top 10
// ─────────────────────────────────────────────────────────────────────────────

function renderizarGrafica() {
  const canvas = document.getElementById('chart-top10');
  if (!canvas || !Presentacion.graficasDisponibles(canvas.closest('section'))) return;

  const esContratos = estado.metricaGrafica === 'contratos';
  const top10       = estado.rankingFiltrado.slice(0, CONFIG.TOP_CHART);
  const labels      = top10.map(e => e.nombre.length > 30 ? e.nombre.substring(0, 30) + '…' : e.nombre);
  const valores     = top10.map(e => esContratos ? e.numContratos : e.importeTotal);
  const labelEje    = esContratos ? t('ranking.ejeContratos') : t('ranking.ejeImporte');
  const formatTick  = val => esContratos ? val.toLocaleString(locale) : formatearImporte(val);

  if (estado.chartTop10) {
    estado.chartTop10.destroy();
    estado.chartTop10 = null;
  }

  Presentacion.aplicarEstiloGraficas();
  estado.chartTop10 = new Chart(canvas, {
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
      animation: { duration: 400 },
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => esContratos
              ? t('ranking.tooltipContratos', { count: ctx.parsed.x })
              : formatearImporte(ctx.parsed.x),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { font: { size: 10 }, callback: formatTick },
        },
        y: { ticks: { font: { size: 11 } } },
      },
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal de detalle de empresa
// ─────────────────────────────────────────────────────────────────────────────

// Número del último modal abierto: si mientras se cargan los enlaces de sus
// contratos se abre otro modal o se cierra, la respuesta ya no vale
let ultimoModal = 0;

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

function abrirModal(entrada) {
  const peticion = ++ultimoModal;
  const overlay   = document.getElementById('modal-overlay');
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
        '<div class="modal-metrica-valor">' + entrada.numContratos.toLocaleString(locale) + '</div>' +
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
          '<thead><tr>' +
            ['ranking.detalle.colObjeto', 'comun.organismo', 'comun.importe', 'comun.fecha', 'ranking.detalle.colEnlace']
              .map(clave => '<th>' + esc(t(clave)) + '</th>').join('') +
          '</tr></thead>' +
          '<tbody>' + contratosHtml + '</tbody>' +
        '</table>' +
      '</div>' +
      masContratos +
    '</div>';

  overlay.hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('modal-close').focus();
  rellenarEnlaces(contratosModal, peticion);
}

function cerrarModal() {
  ultimoModal++;
  document.getElementById('modal-overlay').hidden = true;
  document.body.style.overflow = '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Exportar CSV del ranking
// ─────────────────────────────────────────────────────────────────────────────

function exportarCsv() {
  function escaparCsv(valor) {
    let v = String(valor ?? '');
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
    if (v.includes(';') || v.includes('"') || v.includes('\n') || v.includes('\r')) {
      return '"' + v.replace(/"/g, '""') + '"';
    }
    return v;
  }

  const cabecera = ['posicion', 'adjudicatario', 'nif', 'num_contratos', 'importe_total', 'importe_medio', 'importe_de', 'tipos', 'organismos'];
  const vista = document.getElementById(ID_VISTA_IMPORTE).value;
  const filas = [
    cabecera.join(';'),
    ...estado.rankingFiltrado.map((e, i) =>
      [
        i + 1,
        e.nombre,
        e.nif || '',
        e.numContratos,
        e.importeTotal.toFixed(2),
        e.importeMedio.toFixed(2),
        vista,
        e.tipos.join(' | '),
        e.organismos.join(' | '),
      ].map(escaparCsv).join(';')
    ),
  ];

  const blob = new Blob(['\uFEFF' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = 'ranking-adjudicatarios-' + new Date().toISOString().split('T')[0] + '.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ─────────────────────────────────────────────────────────────────────────────
// Inicialización de selectores de filtro
// ─────────────────────────────────────────────────────────────────────────────

function inicializarFiltros() {
  // Contratos distintos del ranking: uno que reparte lotes entre varias empresas está en varias entradas
  estado.contratosRanking = [...new Set(estado.ranking.flatMap(e => e.contratos))];

  Filtros.poblarSelect('filtro-tipo', Filtros.valoresUnicos(estado.contratosRanking, 'tipo'),
    v => Filtros.etiquetaValor('tipo', v));
  Filtros.poblarSelectCategoria(estado.contratosRanking);
  Filtros.poblarSelectOrganismoConOptgroup(estado.contratosRanking);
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
function mostrarAnios(contratos) {
  estado.contratos = contratos;
  recalcularRanking();
}

/**
 * Recalcula el ranking con los contratos de la vista de importes elegida y
 * vuelve a aplicar los filtros.
 */
function recalcularRanking() {
  estado.ranking = construirRanking(contratosDeLaVista());
  repoblarFiltros();
  aplicarFiltros();
}

// ─────────────────────────────────────────────────────────────────────────────
// Punto de entrada
// ─────────────────────────────────────────────────────────────────────────────

async function init() {
  // 1. Cargar índice, metadatos y traducciones, y los años por defecto
  let contratos, meta;
  try {
    let encontrado;
    [encontrado, meta] = await Promise.all([DatosCAM.cargarIndice(), DatosCAM.cargarMeta(), window.I18n.listo]);
    DatosCAM.mostrarPeriodo(encontrado.indice);
    // Antes que los años: al cambiarlos, el ranking lee la vista de importes
    DatosCAM.poblarVistaImporte(ID_VISTA_IMPORTE);
    contratos = await DatosCAM.cargarSeleccion(DatosCAM.montarSelectorAnios(encontrado.indice, mostrarAnios));
  } catch (err) {
    console.error(err);
    await window.I18n.listo;
    DatosCAM.mostrarErrorCarga();
    mostrarFechaActualizacion(null);
    return;
  }
  // 2. Inicializar filtros con valores únicos del ranking
  DatosCAM.poblarFiltroUte('filtro-ute');

  // Si ya se ha marcado otra selección, sus contratos llegan por mostrarAnios
  if (contratos) {
    estado.contratos = contratos;
    estado.ranking = construirRanking(contratosDeLaVista());
  }
  estado.rankingFiltrado = [...estado.ranking];
  mostrarFechaActualizacion(meta);

  inicializarFiltros();

  // 3. Renderizado inicial
  renderizarTabla();
  renderizarPaginacion();
  actualizarEstadisticas();
  renderizarGrafica();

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
    ['input-busqueda', 'filtro-tipo', 'filtro-categoria', 'filtro-organismo'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('filtro-ute').value = DatosCAM.FILTRO_UTE_POR_DEFECTO;
    document.getElementById('ordenar-por').value = 'importe';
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('btn-siguiente').addEventListener('click', () => {
    const totalPaginas = Math.ceil(estado.rankingFiltrado.length / CONFIG.PAGE_SIZE);
    if (estado.paginaActual < totalPaginas) {
      estado.paginaActual++;
      renderizarTabla();
      renderizarPaginacion();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  // 8. Modal de empresa
  document.getElementById('modal-close').addEventListener('click', cerrarModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) cerrarModal();
  });

  // 9. Modal "Sobre los datos"
  const btnSobre = document.getElementById('btn-sobre-datos');
  const overlayS = document.getElementById('modal-sobre-overlay');
  const closeS   = document.getElementById('modal-sobre-close');
  if (btnSobre && overlayS && closeS) {
    const abrirSobre  = () => { overlayS.hidden = false; document.body.style.overflow = 'hidden'; closeS.focus(); };
    const cerrarSobre = () => { overlayS.hidden = true;  document.body.style.overflow = ''; };
    btnSobre.addEventListener('click', abrirSobre);
    closeS.addEventListener('click', cerrarSobre);
    overlayS.addEventListener('click', e => { if (e.target === e.currentTarget) cerrarSobre(); });
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      cerrarModal();
      const overlayS2 = document.getElementById('modal-sobre-overlay');
      if (overlayS2 && !overlayS2.hidden) { overlayS2.hidden = true; document.body.style.overflow = ''; }
    }
  });

  // 10. Toggle de métrica en la gráfica (sincroniza con la ordenación)
  document.querySelectorAll('.chart-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.chart-toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      estado.metricaGrafica = btn.dataset.metric;

      // Sincronizar el selector de ordenación con la métrica elegida
      const nuevoOrden = btn.dataset.metric === 'contratos' ? 'contratos' : 'importe';
      const selectOrden = document.getElementById('ordenar-por');
      if (selectOrden.value !== nuevoOrden) {
        selectOrden.value = nuevoOrden;
        // Reordenar la lista y la gráfica
        estado.rankingFiltrado.sort(ORDENADORES[nuevoOrden]);
        estado.paginaActual = 1;
        renderizarTabla();
        renderizarPaginacion();
        actualizarEstadisticas();
      }
      renderizarGrafica();
    });
  });
}

// Arrancar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', init);

})();