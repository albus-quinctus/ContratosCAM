/**
 * src/web/js/app.js
 *
 * Lógica principal del frontend de ContratosCAM.
 *
 * Carga los datos por años desde JSON estáticos, gestiona búsqueda, filtros,
 * paginación, ordenación, modal de detalle, exportación CSV y gráficas.
 *
 * Al abrir, la portada se pinta con el resumen precalculado. Cuando llegan los
 * listados solo se vuelve a pintar si hay filtros o si no hubo resumen. Las
 * funciones «pintar…» reciben los valores ya calculados (ver js/calculos.js) y
 * sirven para los dos casos.
 *
 * El objeto de los contratos llega después que el listado: mientras, la tabla
 * lo indica en su celda, y la búsqueda y la ordenación por objeto esperan para
 * no dar resultados incompletos.
 */

;(function () {
'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// Configuración
// ─────────────────────────────────────────────────────────────────────────────

// Traducción al idioma de la página (ver js/i18n.js)
const { t } = window.I18n;

const {
  DIRECCION_ASCENDENTE, DIRECCION_DESCENDENTE, ORDEN_POR_DEFECTO, ARIA_SORT, ordenarContratos, alternarOrden, TAMANO_PAGINA,
  cifrasPortada, seriesGraficas, COLUMNA_PLAZO, diaLocal, plazoAbierto,
} = window.CalculosCAM;

// Cada letra con los signos sueltos que la siguen: un texto descompuesto se
// normaliza igual que entero (la ñ sigue siendo ñ)
const PATRON_LETRA_COMPLETA = /\P{M}\p{M}*|\p{M}+/gu;

const CONFIG = Object.freeze({
  DEBOUNCE_MS: 300,
  ANIMACION_GRAFICAS_MS: 300,
});

// Columna que ordena por el objeto, y celdas de la tabla que aún no lo tienen
const COLUMNA_OBJETO = 'objeto';
const SELECTOR_SIN_OBJETO = '#tabla-body [data-sin-objeto]';
// Botón que vuelve a pedir los objetos, junto al aviso de que han fallado
const ID_BOTON_REINTENTAR = 'btn-reintentar-objetos';

// El día de hoy en el navegador, para saber qué plazos siguen abiertos
const HOY = diaLocal(new Date());
// Selector del filtro por plazo y botón que lo activa
const ID_FILTRO_PLAZO = 'filtro-plazo';
const ID_BOTON_ABIERTAS = 'btn-abiertas';

// Unidades de la duración que publica la fuente (las de UNIDAD_DURACION en
// scripts/lib/duracion.js) y el texto de cada una
const TEXTOS_UNIDAD_DURACION = Object.freeze({
  ANN: 'duracion.anios',
  MON: 'duracion.meses',
  DAY: 'duracion.dias',
});
// Unidad de duracion_meses, lo único que hay en los contratos cargados antes de
// que se guardara la unidad
const UNIDAD_DURACION_EN_MESES = 'MON';

// Comienzo del nombre del CSV exportado
const PREFIJO_CSV = 'contratoscam';

// Cabeceras de la tabla que ordenan
const SELECTOR_CABECERAS_ORDEN = '.contratos-table th.sortable';
// Botón de cada fila que abre la ficha del contrato
const SELECTOR_BOTON_FICHA = '.btn-ficha';

// Controles que se desactivan mientras la portada se ve con el resumen: todos
// necesitan los listados
const CONTROLES_CON_LISTADOS = Object.freeze([
  '#input-busqueda',
  '#btn-filtros',
  '#selector-anios-casillas input',
  '#btn-todos-anios',
  SELECTOR_CABECERAS_ORDEN + ' button',
  '#btn-anterior',
  '#btn-siguiente',
  '#btn-exportar',
  '#orden-movil',
  '#' + ID_BOTON_ABIERTAS,
]);

// Columnas por las que se ordena la tabla, con las direcciones en el orden en
// que las ofrece el selector «Ordenar por» del móvil (la cabecera, que es su
// control en el escritorio, se oculta ahí). Sus textos, en locales (indice.orden)
const COLUMNAS_ORDEN = Object.freeze([
  { col: 'fecha_publicacion', direcciones: [DIRECCION_DESCENDENTE, DIRECCION_ASCENDENTE] },
  { col: 'importe',           direcciones: [DIRECCION_DESCENDENTE, DIRECCION_ASCENDENTE] },
  { col: 'organismo',         direcciones: [DIRECCION_ASCENDENTE, DIRECCION_DESCENDENTE] },
  { col: 'objeto',            direcciones: [DIRECCION_ASCENDENTE, DIRECCION_DESCENDENTE] },
  { col: COLUMNA_PLAZO,       direcciones: [DIRECCION_ASCENDENTE] },
]);
const ID_SELECTOR_ORDEN = 'orden-movil';
const SEPARADOR_ORDEN = ':';
const valorOrden = (col, dir) => col + SEPARADOR_ORDEN + dir;

// Caracteres del nombre de un organismo en la etiqueta de su barra
const LARGO_ETIQUETA_ORGANISMO = 35;

const { COLORES, COLOR_PRINCIPAL, COLOR_RELLENO, COLOR_FONDO } = window.Presentacion;
const { htmlTermino } = window.Terminos;
const { Filtros, EstadoUrl } = window;
const {
  SIN_DATO, CLASE_BADGE_DEFECTO,
  formatearNumero, formatearImporte, formatearFecha, esc, sanitizarUrl, debounce, badgeClass,
  textoFechaDatos, mostrarFechaActualizacion, CAMPOS_CSV, filasContratosCsv, descargarCsv,
  prepararDialogoDetalle,
  urlAvisarError, mostrarEstadoModal,
  normalizarTexto, contieneTerminos, variantesTermino, TEMAS, temaDeDivision,
  prepararPorTandas, alPulsarFila, habilitarControles, marcarCabecerasOrden,
} = window.Comun;

// Cómo se calcula cada gráfica (se indica en su pie), por id de su canvas
const CALCULO_GRAFICAS = Object.freeze({
  'chart-tipos':          'indice.graficas.calculo.tipos',
  'chart-organismos':     'indice.graficas.calculo.organismos',
  'chart-evolucion':      'indice.graficas.calculo.evolucion',
  'chart-procedimientos': 'indice.graficas.calculo.procedimientos',
});

// Titulares de la portada, en orden de prioridad (ver Presentacion.elegirTitular)
const REGLAS_TITULAR = Object.freeze([
  Presentacion.reglaConcentracion('indice.titulares.concentracion'),
]);

// Textos de la etiqueta de la cifra de contratos (ver DatosCAM.textoAnios)
const CLAVES_ETIQUETA_CONTRATOS = Object.freeze({
  sinAnio: 'indice.statContratosSinFecha',
  lista: 'indice.statContratos',
  intervalo: 'indice.statContratosRango',
});

// Clase CSS de cada estado, en el orden del ciclo de vida (la etiqueta sale de
// locales/*.json → estados.<estado>). Las claves son los ESTADOS_VALIDOS del ETL
// (scripts/lib/estados.js; lo comprueba scripts/_qa-datos-web.js).
const CLASE_ESTADO = Object.freeze({
  en_licitacion:         'badge--estado-licitacion',
  en_evaluacion:         'badge--estado-evaluacion',
  pre_adjudicado:        'badge--estado-evaluacion',
  adjudicado:            'badge--estado-adjudicado',
  formalizado:           'badge--estado-formalizado',
  resuelto:              'badge--estado-resuelto',
  anulado:               'badge--estado-anulado',
  posiblemente_resuelto: 'badge--estado-posible',
  publicado:             'badge--estado-licitacion',
});

// Estados en el orden en que se ofrecen en el selector
const ORDEN_ESTADOS = Object.freeze(Object.keys(CLASE_ESTADO));

// Selectores de filtro cuyas opciones salen de los contratos cargados
const SELECTS_FILTRO = Object.freeze([
  'filtro-tipo', 'filtro-categoria', 'filtro-organismo', 'filtro-procedimiento', 'filtro-estado',
]);

// Campos del filtro de importe
const IDS_IMPORTE = Object.freeze(['filtro-importe-min', 'filtro-importe-max']);

// Campos que solo buscan en los años marcados
const CAMPOS_FUERA_DE_ANIOS = Object.freeze(['input-busqueda', 'filtro-fecha-desde', 'filtro-fecha-hasta']);

// Valor sin elegir de la búsqueda y de los filtros (el de la primera opción de
// cada selector), y los controles cuyo valor por defecto es otro
const VALOR_SIN_ELEGIR = '';
const VALORES_POR_DEFECTO = Object.freeze({
  'filtro-ute': DatosCAM.FILTRO_UTE_POR_DEFECTO,
});

// Campos del panel de filtros (el buscador queda fuera: siempre está a la vista)
const CAMPOS_FILTRO = Object.freeze([
  ...SELECTS_FILTRO,
  'filtro-tema',
  'filtro-ute',
  ID_FILTRO_PLAZO,
  ...IDS_IMPORTE, 'filtro-fecha-desde', 'filtro-fecha-hasta',
]);

// ─────────────────────────────────────────────────────────────────────────────
// Estado de la aplicación
// ─────────────────────────────────────────────────────────────────────────────

const estado = {
  datos: [],
  coincidentes: [], // Los que pasan los filtros, en el orden de los datos
  filtrados: [],    // Los mismos, en el orden de la tabla
  paginaActual: 1,
  ordenCol: ORDEN_POR_DEFECTO.col,
  ordenDir: ORDEN_POR_DEFECTO.dir,
  terminosBusqueda: [],  // Como se han escrito, para mostrarlos
  patronResaltado: null, // Los mismos normalizados, para resaltarlos en la tabla
  anios: [],     // Entradas del índice marcadas en el selector de años
  meta: null,    // Contenido de meta.json
  pendiente: false, // Si los resultados esperan a que lleguen los objetos
  aniosSinObjetos: null, // Los años marcados cuyos objetos no se han podido cargar
};

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Devuelve la clase CSS y el texto legible para el badge de estado.
 * @param {string|null} estado
 * @returns {{cls: string, label: string}}
 */
function badgeEstado(estadoVal) {
  if (!estadoVal) return { cls: CLASE_BADGE_DEFECTO, label: SIN_DATO };
  return {
    cls: CLASE_ESTADO[estadoVal] || CLASE_BADGE_DEFECTO,
    label: t('estados.' + estadoVal, { defaultValue: estadoVal }),
  };
}

/**
 * Escapa HTML y resalta con <mark> los términos de búsqueda, sin distinguir
 * mayúsculas ni tildes.
 * @param {string} str - Texto a mostrar
 * @returns {string} HTML seguro con términos resaltados
 */
function resaltar(str) {
  if (!str) return '';
  if (!estado.patronResaltado) return esc(str);

  // Se busca en el texto normalizado, anotando de qué posición del original
  // sale cada carácter, y se marca en el original
  let normalizado = '';
  const origen = [];
  let posicion = 0;
  for (const letra of str.match(PATRON_LETRA_COMPLETA)) {
    for (const caracter of normalizarTexto(letra)) {
      normalizado += caracter;
      origen.push(posicion);
    }
    posicion += letra.length;
  }

  let html = '';
  let hecho = 0;
  for (const coincidencia of normalizado.matchAll(estado.patronResaltado)) {
    const inicio = origen[coincidencia.index];
    const fin = origen[coincidencia.index + coincidencia[0].length] ?? str.length;
    html += esc(str.slice(hecho, inicio)) + '<mark class="search-highlight">' + esc(str.slice(inicio, fin)) + '</mark>';
    hecho = fin;
  }
  return html + esc(str.slice(hecho));
}

/**
 * @param {string[]} terminos - Ya normalizados (ver Comun.normalizarTexto)
 * @returns {RegExp|null} Patrón que encuentra cualquiera de ellos, o null si no hay
 */
function patronDeTerminos(terminos) {
  if (terminos.length === 0) return null;
  const escapados = terminos.flatMap(variantesTermino).map(termino => termino.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escapados.join('|'), 'g');
}

function otrosAdjudicatarios(c) {
  return c.reparto_lotes ? c.reparto_lotes.otros : [];
}

// Texto en el que se busca cada contrato: se prepara una vez
const textosBusqueda = new WeakMap();

/**
 * Texto de un contrato en el que se busca, normalizado. Incluye NIF, nombre
 * original de la fuente, miembros de UTE y adjudicatarios de los lotes.
 * @param {object} c - Contrato del listado
 * @returns {string}
 */
function textoBusqueda(c) {
  let texto = textosBusqueda.get(c);
  if (texto === undefined) {
    texto = normalizarTexto([c.objeto, c.organismo, c.adjudicatario, c.adjudicatario_original, c.nif_adjudicatario,
      c.expediente, ...(c.miembros_ute || []),
      ...otrosAdjudicatarios(c).flatMap(e => [e.adjudicatario, e.nif_adjudicatario])].join(' '));
    textosBusqueda.set(c, texto);
  }
  return texto;
}

// Cuántas veces se ha pedido preparar la búsqueda: solo sigue la última
let generacionBusqueda = 0;

/**
 * Adelanta los textos de búsqueda, por tandas, para que la primera
 * búsqueda no tenga que prepararlos todos. Abandona la preparación anterior.
 * @param {object[]} contratos - Con su objeto
 * @param {() => void} alTerminar - Se llama cuando están todos
 */
function prepararBusqueda(contratos, alTerminar) {
  const generacion = ++generacionBusqueda;
  prepararPorTandas(contratos, textoBusqueda, () => generacion === generacionBusqueda, alTerminar);
}

/**
 * @param {string} id - De la búsqueda o de un filtro
 * @returns {string} El valor que tiene sin elegir nada
 */
function valorPorDefecto(id) {
  return VALORES_POR_DEFECTO[id] ?? VALOR_SIN_ELEGIR;
}

// ─────────────────────────────────────────────────────────────────────────────
// Filtrado y ordenación
// ─────────────────────────────────────────────────────────────────────────────

function obtenerFiltros() {
  return {
    busqueda: document.getElementById('input-busqueda').value.trim().toLowerCase(),
    tipo: document.getElementById('filtro-tipo').value,
    tema: document.getElementById('filtro-tema').value,
    categoria: document.getElementById('filtro-categoria').value,
    organismo: document.getElementById('filtro-organismo').value,
    procedimiento: document.getElementById('filtro-procedimiento').value,
    estadoFiltro: document.getElementById('filtro-estado').value,
    ute: document.getElementById('filtro-ute').value,
    plazo: document.getElementById(ID_FILTRO_PLAZO).value,
    importeMin: parseFloat(document.getElementById('filtro-importe-min').value) || null,
    importeMax: parseFloat(document.getElementById('filtro-importe-max').value) || null,
    fechaDesde: document.getElementById('filtro-fecha-desde').value || null,
    fechaHasta: document.getElementById('filtro-fecha-hasta').value || null,
  };
}

/**
 * Avisa si el importe mínimo supera al máximo. Mientras es así no se aplica el
 * filtro de importe.
 * @param {{importeMin: number|null, importeMax: number|null}} f
 * @returns {boolean} true si el rango es válido
 */
function validarRangoImporte(f) {
  const invalido = f.importeMin !== null && f.importeMax !== null && f.importeMin > f.importeMax;
  const aviso = document.getElementById('aviso-importe');
  aviso.textContent = invalido ? t('filtros.importeRangoInvalido') : '';
  aviso.hidden = !invalido;
  for (const id of IDS_IMPORTE) {
    const input = document.getElementById(id);
    if (invalido) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
  return !invalido;
}

/** @returns {boolean} Si lo que se pide necesita objetos que aún no han llegado */
function faltanObjetos() {
  const loNecesita = document.getElementById('input-busqueda').value.trim() !== ''
    || estado.ordenCol === COLUMNA_OBJETO;
  return loNecesita && !DatosCAM.hayObjetos(estado.anios);
}

/** @returns {boolean} Si no se han podido cargar los objetos de los años mostrados */
function objetosFallidos() {
  return estado.aniosSinObjetos === estado.anios;
}

/**
 * Pone o quita, tras el recuento, el botón que vuelve a pedir los objetos.
 * @param {boolean} visible
 */
function mostrarReintento(visible) {
  const actual = document.getElementById(ID_BOTON_REINTENTAR);
  if (!visible) {
    actual?.remove();
    return;
  }
  if (actual) return;
  const recuento = document.getElementById('results-count');
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.id = ID_BOTON_REINTENTAR;
  boton.className = 'btn btn--enlace';
  boton.textContent = t('comun.reintentar');
  boton.addEventListener('click', () => {
    reintentarObjetos();
    // El botón desaparece: el foco pasa al aviso
    recuento.tabIndex = -1;
    recuento.focus();
  });
  recuento.after(boton);
}

/** @param {boolean} pendiente - Si los resultados esperan a los objetos */
function marcarPendiente(pendiente) {
  if (!pendiente && !estado.pendiente) return;
  estado.pendiente = pendiente;
  const fallidos = pendiente && objetosFallidos();
  document.getElementById('tabla-contratos').setAttribute('aria-busy', String(pendiente && !fallidos));
  document.getElementById('btn-exportar').disabled = pendiente;
  if (pendiente) {
    document.getElementById('results-count').textContent =
      t(fallidos ? 'indice.errorObjetos' : 'indice.esperandoObjetos');
  }
  mostrarReintento(fallidos);
}

// Años cuyos objetos se han pedido ya (su lista de entradas del índice)
let aniosConObjetosPedidos = null;

/**
 * Pide los objetos de los años mostrados, si no se han pedido ya. Tras un fallo
 * no se repite solo: hace falta reintentarlo o cambiar los años.
 */
function pedirObjetos() {
  const anios = estado.anios;
  if (aniosConObjetosPedidos === anios) return;
  aniosConObjetosPedidos = anios;
  DatosCAM.cargarObjetos(anios).then(
    () => { if (anios === estado.anios) alLlegarObjetos(); },
    err => {
      console.error(err);
      if (anios !== estado.anios) return;
      estado.aniosSinObjetos = anios;
      avisarSinObjetos();
    });
}

/** Vuelve a pedir los objetos que han fallado. */
function reintentarObjetos() {
  estado.aniosSinObjetos = null;
  aniosConObjetosPedidos = null;
  pintarCeldasSinObjeto();
  marcarPendiente(estado.pendiente);
  pedirObjetos();
}

/**
 * @param {HTMLElement} celda - Celda de la tabla
 * @returns {object} El contrato de su fila
 */
function contratoDeCelda(celda) {
  return filasPintadas.pagina[Number(celda.closest('tr').dataset.idx) - filasPintadas.inicio];
}

/**
 * @param {object} c - Contrato sin objeto
 * @returns {string} Lo que dice su celda: que está llegando o que no ha podido cargarse
 */
function textoSinObjeto(c) {
  return objetosFallidos()
    ? t('indice.objetoNoDisponible')
    : t('indice.cargandoObjeto', { expediente: c.expediente || SIN_DATO });
}

function pintarCeldasSinObjeto() {
  document.querySelectorAll(SELECTOR_SIN_OBJETO).forEach(celda => {
    celda.textContent = textoSinObjeto(contratoDeCelda(celda));
  });
}

/**
 * Completa la tabla y prepara la búsqueda; lo que esperaba se aplica después,
 * para no preparar todos los textos de golpe.
 */
function alLlegarObjetos() {
  document.querySelectorAll(SELECTOR_SIN_OBJETO).forEach(celda => {
    const c = contratoDeCelda(celda);
    celda.innerHTML = resaltar(c.objeto) || '—';
    celda.removeAttribute('data-sin-objeto');
  });
  prepararBusqueda(estado.datos, () => {
    if (estado.pendiente) aplicarFiltros();
  });
}

function avisarSinObjetos() {
  pintarCeldasSinObjeto();
  marcarPendiente(estado.pendiente);
}

function aplicarFiltros() {
  const f = obtenerFiltros();
  if (!validarRangoImporte(f)) {
    f.importeMin = null;
    f.importeMax = null;
  }

  // Búsqueda multi-término: dividir por espacios, todos deben coincidir (AND)
  estado.terminosBusqueda = f.busqueda.split(/\s+/).filter(Boolean);
  const buscados = estado.terminosBusqueda.map(normalizarTexto).filter(Boolean);
  estado.patronResaltado = patronDeTerminos(buscados);

  // Sin los objetos, los resultados estarían incompletos
  marcarPendiente(faltanObjetos());
  if (estado.pendiente) {
    escribirUrl();
    pedirObjetos();
    return;
  }

  estado.coincidentes = estado.datos.filter(c => {
    if (buscados.length > 0 && !contieneTerminos(textoBusqueda(c), buscados)) return false;
    if (f.tipo && c.tipo !== f.tipo) return false;
    if (f.tema && temaDeDivision(c.cpv_division) !== f.tema) return false;
    if (f.categoria && c.categoria_organismo !== f.categoria) return false;
    if (f.organismo && c.organismo !== f.organismo) return false;
    if (f.procedimiento && c.procedimiento !== f.procedimiento) return false;
    if (f.estadoFiltro && c.estado !== f.estadoFiltro) return false;
    if (!DatosCAM.admiteFiltroUte(f.ute, c.es_ute)) return false;
    if (!DatosCAM.admiteFiltroPlazo(f.plazo, c, HOY)) return false;
    if (f.importeMin !== null && (c.importe == null || c.importe < f.importeMin)) return false;
    if (f.importeMax !== null && (c.importe == null || c.importe > f.importeMax)) return false;
    if (f.fechaDesde && (!c.fecha_publicacion || c.fecha_publicacion < f.fechaDesde)) return false;
    if (f.fechaHasta && (!c.fecha_publicacion || c.fecha_publicacion > f.fechaHasta)) return false;
    return true;
  });

  ordenar();
  renderizarTerminosBusqueda();
  actualizarBotonFiltros();
  actualizarBotonAbiertas();
  renderizarTabla();
  renderizarPaginacion();
  actualizarEstadisticas();
  pintarGraficas(seriesGraficas(estado.filtrados));
  escribirUrl();
}

/** Ordena los resultados como pide la tabla y vuelve a la primera página. */
function ordenar() {
  estado.filtrados = ordenarContratos(estado.coincidentes, estado.ordenCol, estado.ordenDir);
  estado.paginaActual = 1;
}

/** Al cambiar solo el orden, los filtros, las cifras y las gráficas no cambian. */
function ordenarYPintar() {
  if (estado.pendiente || faltanObjetos()) {
    aplicarFiltros();
    return;
  }
  ordenar();
  renderizarTabla();
  renderizarPaginacion();
  escribirUrl();
}

/** Lleva a la URL los años, los filtros y el orden. */
function escribirUrl() {
  EstadoUrl.escribir({ anios: estado.anios, extra: ordenParaUrl() });
}

/** @returns {Object<string, string>} Orden de la tabla, si no es el de por defecto */
function ordenParaUrl() {
  if (estado.ordenCol === ORDEN_POR_DEFECTO.col && estado.ordenDir === ORDEN_POR_DEFECTO.dir) return {};
  return { [EstadoUrl.PARAMETRO.COLUMNA]: estado.ordenCol, [EstadoUrl.PARAMETRO.DIRECCION]: estado.ordenDir };
}

/**
 * Muestra chips con los términos de búsqueda activos.
 */
function renderizarTerminosBusqueda() {
  const container = document.getElementById('search-terms');
  if (!container) return;

  const terminos = estado.terminosBusqueda;
  if (terminos.length === 0) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }

  container.hidden = false;
  container.innerHTML =
    '<span class="search-terms-label">' + esc(t('indice.buscando')) + '</span> ' +
    terminos.map(termino =>
      '<span class="search-term-chip">' + esc(termino) + '</span>'
    ).join(' ') +
    '<span class="search-terms-mode">' + esc(t('indice.modoBusqueda')) + '</span>';
}

/**
 * Muestra u oculta el panel de filtros.
 */
function alternarPanelFiltros() {
  const boton = document.getElementById('btn-filtros');
  const panel = document.getElementById(boton.getAttribute('aria-controls'));
  panel.hidden = !panel.hidden;
  boton.setAttribute('aria-expanded', String(!panel.hidden));
}

/**
 * Indica en el botón de filtros cuántos hay aplicados, para que se vean
 * aunque el panel esté cerrado.
 */
function actualizarBotonFiltros() {
  const activos = CAMPOS_FILTRO.filter(id => document.getElementById(id).value !== '').length;
  document.getElementById('btn-filtros-texto').textContent =
    activos === 0 ? t('filtros.boton') : t('filtros.botonActivos', { count: activos });
}

// ─────────────────────────────────────────────────────────────────────────────
// Licitaciones abiertas
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {boolean} Si se están viendo solo las licitaciones abiertas */
function viendoAbiertas() {
  return document.getElementById(ID_FILTRO_PLAZO).value === DatosCAM.FILTRO_PLAZO_ABIERTO;
}

/** Pone en el botón cuántas hay entre los contratos cargados y si está activo. */
function actualizarBotonAbiertas() {
  const boton = document.getElementById(ID_BOTON_ABIERTAS);
  const abiertas = estado.datos.filter(c => plazoAbierto(c, HOY)).length;
  boton.textContent = t('indice.abiertasBoton', { total: formatearNumero(abiertas) });
  boton.setAttribute('aria-pressed', String(viendoAbiertas()));
}

/**
 * Las licitaciones abiertas se ven por fecha límite, la más próxima primero; al
 * dejar de verlas vuelve el orden por defecto.
 */
function ordenarSegunPlazo() {
  if (viendoAbiertas()) {
    estado.ordenCol = COLUMNA_PLAZO;
    estado.ordenDir = DIRECCION_ASCENDENTE;
  } else if (estado.ordenCol === COLUMNA_PLAZO) {
    estado.ordenCol = ORDEN_POR_DEFECTO.col;
    estado.ordenDir = ORDEN_POR_DEFECTO.dir;
  }
  marcarOrden();
}

function alCambiarPlazo() {
  ordenarSegunPlazo();
  aplicarFiltros();
}

function inicializarAbiertas() {
  const selector = document.getElementById(ID_FILTRO_PLAZO);
  selector.addEventListener('change', alCambiarPlazo);
  document.getElementById(ID_BOTON_ABIERTAS).addEventListener('click', () => {
    selector.value = viendoAbiertas() ? valorPorDefecto(ID_FILTRO_PLAZO) : DatosCAM.FILTRO_PLAZO_ABIERTO;
    alCambiarPlazo();
  });
}

/**
 * @param {object} c
 * @returns {string} La fecha límite de una licitación abierta, bajo la de publicación
 */
function htmlPlazoFila(c) {
  return plazoAbierto(c, HOY)
    ? '<span class="cell-plazo">' + esc(t('indice.plazoHasta', { fecha: formatearFecha(c.fin_plazo) })) + '</span>'
    : '';
}

/**
 * @param {object} c - Contrato completo
 * @returns {string} Su duración como la publica la fuente, o vacío si no consta
 */
function textoDuracion(c) {
  const [valor, unidad] = c.duracion_valor > 0 && TEXTOS_UNIDAD_DURACION[c.duracion_unidad]
    ? [c.duracion_valor, c.duracion_unidad]
    : [c.duracion_meses, UNIDAD_DURACION_EN_MESES];
  return valor > 0 ? t(TEXTOS_UNIDAD_DURACION[unidad], { count: valor }) : '';
}

/**
 * @param {string} claveEtiqueta
 * @param {string} texto
 * @returns {string} Un dato de la ficha, o vacío si no hay texto
 */
function htmlDato(claveEtiqueta, texto) {
  return texto
    ? '<div class="modal-field"><div class="modal-field-label">' + esc(t(claveEtiqueta)) + '</div>' +
      '<div class="modal-field-value">' + esc(texto) + '</div></div>'
    : '';
}

// ─────────────────────────────────────────────────────────────────────────────
// Renderizado de tabla
// ─────────────────────────────────────────────────────────────────────────────

function htmlOtrosAdjudicatarios(c) {
  const otros = otrosAdjudicatarios(c);
  if (otros.length === 0) return '';
  return '<div class="adjudicatarios-mas" title="' + esc(otros.map(e => e.adjudicatario).join(', ')) + '">' +
    esc(t('indice.adjudicatariosMas', { count: otros.length })) + '</div>';
}

/**
 * Marcas del importe bajo la cifra de una fila (la fila ya abre la ficha,
 * así que van sin enlace).
 * @param {object} c
 * @returns {string}
 */
function htmlMarcasFila(c) {
  const marcas = Presentacion.htmlMarcasImporte(c, esc);
  return marcas ? '<div class="marcas-importe">' + marcas + '</div>' : '';
}

/**
 * Badge de un estado, explicado.
 * @param {string|null} estadoVal
 * @param {{ cls: string, label: string }} badge - Ver badgeEstado
 * @returns {string} HTML
 */
function htmlEstado(estadoVal, { cls, label }) {
  return htmlTermino('estado.' + estadoVal, '<span class="badge ' + cls + '">' + esc(label) + '</span>');
}

/**
 * Línea bajo el objeto de una fila: el tipo de contrato y la marca de datos
 * europeos.
 * @param {object} c
 * @returns {string}
 */
function htmlTipoFila(c) {
  const partes = [
    c.tipo ? esc(Filtros.etiquetaValor('tipo', c.tipo)) : '',
    c.ted ? htmlTermino('ted', '<span class="badge badge--ted">TED</span>') : '',
  ].filter(Boolean);
  return partes.length > 0 ? '<div class="cell-tipo">' + partes.join(' · ') + '</div>' : '';
}

/**
 * Texto de una etiqueta de la ficha, explicado.
 * @param {string} clave - Traducción de la etiqueta
 * @param {string} termino - De Terminos.TERMINOS
 * @returns {string} HTML
 */
const htmlEtiqueta = (clave, termino) => htmlTermino(termino, esc(t(clave)));

/**
 * Marcas del importe en la ficha, cada una con enlace a su explicación.
 * @param {object} c
 * @returns {string}
 */
function htmlMarcasFicha(c) {
  const marcas = Presentacion.htmlMarcasImporte(c, esc, { conEnlace: true });
  return marcas
    ? '<div class="modal-field"><div class="modal-field-label">' +
        (c.acuerdo_marco
          ? htmlEtiqueta('indice.detalle.marcasImporte', 'acuerdoMarco')
          : esc(t('indice.detalle.marcasImporte'))) + '</div>' +
      '<div class="modal-field-value marcas-importe">' + marcas + '</div></div>'
    : '';
}

/**
 * Avisos sobre las fechas en la ficha, cada uno con enlace a su explicación.
 * @param {object} c - Contrato completo
 * @returns {string} Vacío si no tiene avisos
 */
function htmlAvisosFecha(c) {
  const avisos = DatosCAM.marcasFecha(c)
    .map(({ texto, url }) => '<a class="badge badge--marca" href="' + esc(url) + '">' + esc(texto) + '</a>')
    .join(' ');
  return avisos
    ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.sobreLaFecha')) + '</div>' +
      '<div class="modal-field-value marcas-importe">' + avisos + '</div></div>'
    : '';
}

/**
 * Otras publicaciones del mismo contrato: en una copia, la principal (con el
 * caso de la copia); en la principal, sus copias. Cada una con su fecha y el
 * enlace a su anuncio.
 * @param {object} c - Contrato completo
 * @returns {string} Vacío si no se publicó más veces
 */
function htmlPublicaciones(c) {
  const otras = (c.otras_publicaciones || []).filter(p => !c.duplicado_de || p.id === c.duplicado_de);
  if (otras.length === 0) return '';
  const titulo = c.duplicado_de
    ? t('indice.detalle.copiaDe') + ' · ' + t('casosDuplicado.' + c.caso_duplicado)
    : t('indice.detalle.publicadoTambienComo');
  return '<div class="modal-field"><div class="modal-field-label">' + esc(titulo) + '</div>' +
    '<div class="modal-field-value"><ul class="ute-miembros-list">' +
    otras.map(p => {
      const url = sanitizarUrl(p.url_origen);
      return '<li>' + formatearFecha(p.fecha_publicacion) +
        (url
          ? ' · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(t('indice.detalle.verAnuncio')) + '</a>'
          : '') +
        '</li>';
    }).join('') +
    '</ul></div></div>';
}

/**
 * Objeto de una fila, o el aviso de que aún no ha llegado o no ha podido cargarse.
 * @param {object} c
 * @returns {string}
 */
function htmlObjetoFila(c) {
  if (c.objeto === undefined && !DatosCAM.hayObjetos(estado.anios)) {
    return '<span class="cell-objeto" data-sin-objeto>' + esc(textoSinObjeto(c)) + '</span>';
  }
  return '<span class="cell-objeto">' + (resaltar(c.objeto) || '—') + '</span>';
}

// Lo que hay pintado en la tabla, para abrir la ficha de la fila que se pulse
let filasPintadas = { pagina: [], inicio: 0, contratoDe: c => c };

/** Atiende los clics en las filas de la tabla (ver Comun.alPulsarFila). */
function inicializarFilas() {
  alPulsarFila(document.getElementById('tabla-body'), (posicion, fila) => {
    const { pagina, inicio, contratoDe } = filasPintadas;
    abrirModal(contratoDe(pagina[posicion - inicio]), fila.querySelector(SELECTOR_BOTON_FICHA));
  });
}

/**
 * Pinta las filas de una página de la tabla.
 * @param {object[]} pagina - Contratos de la página
 * @param {number} inicio - Posición del primero entre todos los resultados
 * @param {(c: object) => object|Promise<object>} [contratoDe] - Contrato del
 *   listado cuya ficha abre cada fila (por defecto, el de la propia fila)
 */
function pintarFilas(pagina, inicio, contratoDe = c => c) {
  const tbody = document.getElementById('tabla-body');
  filasPintadas = { pagina, inicio, contratoDe };
  tbody.innerHTML = pagina.map((c, i) => {
    const est = badgeEstado(c.estado);
    return '<tr data-idx="' + (inicio + i) + '">' +
    '<td class="col-objeto"><button type="button" class="btn-ficha" aria-haspopup="dialog">' +
      htmlObjetoFila(c) + '</button>' +
      htmlTipoFila(c) + '</td>' +
    '<td class="col-organismo"><div class="cell-organismo">' + (resaltar(c.organismo) || '—') + '</div></td>' +
    '<td class="col-estado">' + htmlEstado(c.estado, est) + '</td>' +
    '<td class="col-importe"><span class="cell-importe">' + formatearImporte(c.importe) + '</span>' +
      htmlMarcasFila(c) + '</td>' +
    '<td class="col-fecha"><span class="cell-fecha">' + formatearFecha(c.fecha_publicacion) + '</span>' +
      htmlPlazoFila(c) + '</td>' +
    '<td class="col-adjudicatario"><div class="cell-adjudicatario">' + (resaltar(c.adjudicatario) || '—') + (c.es_ute ? ' ' + htmlTermino('ute', '<span class="badge badge--ute">UTE</span>') : '') + '</div>' +
      htmlOtrosAdjudicatarios(c) + '</td>' +
    '</tr>';
  }).join('');
}

function renderizarTabla() {
  const tbody = document.getElementById('tabla-body');
  const inicio = (estado.paginaActual - 1) * TAMANO_PAGINA;
  const pagina = estado.filtrados.slice(inicio, inicio + TAMANO_PAGINA);
  const total = estado.filtrados.length;

  // Mientras se esperan los objetos, la cabecera lo dice
  if (!estado.pendiente) {
    Presentacion.mostrarRecuentoResultados(document.getElementById('results-count'),
      viendoAbiertas() ? 'indice.tituloAbiertas' : 'indice.tituloResultados', total);
  }

  if (pagina.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="' + DatosCAM.columnasTabla(tbody) + '"><div class="empty-state">' +
      '<p>' + esc(t('indice.sinContratos')) + '</p>' +
      '</div></td></tr>';
    Filtros.sugerirTodosLosAnios(tbody.querySelector('.empty-state'), CAMPOS_FUERA_DE_ANIOS);
    return;
  }

  pintarFilas(pagina, inicio);
}

/**
 * Botón de la fila que ahora muestra un contrato.
 * @param {object} c - Contrato del listado
 * @returns {HTMLElement|null} null si no está en la página que se ve
 */
function botonFicha(c) {
  return document.querySelector(
    '#tabla-body tr[data-idx="' + estado.filtrados.indexOf(c) + '"] ' + SELECTOR_BOTON_FICHA);
}

// ─────────────────────────────────────────────────────────────────────────────
// Paginación
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {number} total - Resultados
 * @returns {number} Páginas de la tabla
 */
function contarPaginas(total) {
  return Math.ceil(total / TAMANO_PAGINA);
}

/** @param {number} [total] - Resultados; por defecto, los filtrados */
function renderizarPaginacion(total = estado.filtrados.length) {
  const totalPaginas = contarPaginas(total);
  document.getElementById('btn-anterior').disabled = estado.paginaActual <= 1;
  document.getElementById('btn-siguiente').disabled = estado.paginaActual >= totalPaginas;
  document.getElementById('pagination-info').textContent =
    totalPaginas > 0
      ? t('paginacion.pagina', { actual: estado.paginaActual, total: totalPaginas })
      : t('comun.sinResultados');
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal de detalle
// ─────────────────────────────────────────────────────────────────────────────

// Número de la última ficha pedida: si mientras se carga su detalle se abre
// otra ficha o se cierra el modal, la respuesta ya no vale
let ultimaFicha = 0;

// Abre el diálogo de la ficha (ver Comun.prepararDialogo); se prepara en init
let abrirDialogoDetalle;

/**
 * HTML de la ficha de un contrato completo (listado y detalle).
 * @param {object} c
 * @param {string} urlFicha - Enlace a esta ficha, para avisar de un error
 * @returns {string}
 */
function htmlFicha(c, urlFicha) {
  const estadoBadge = badgeEstado(c.estado);
  return (
    '<div class="modal-field">' +
    '<div class="modal-field-label">' + esc(t('indice.colObjeto')) + '</div>' +
    '<div class="modal-field-value modal-field-value--large">' +
    (DatosCAM.faltaObjeto(c) ? esc(t('indice.objetoNoDisponible')) : esc(c.objeto) || '—') + '</div>' +
    '</div>' +
    '<hr class="modal-divider" />' +
    '<div class="modal-grid">' +
    '<div class="modal-field"><div class="modal-field-label">' + htmlEtiqueta('indice.detalle.importeSinIva', 'importe') + '</div>' +
    '<div class="modal-field-value modal-field-value--importe">' + formatearImporte(c.importe) + '</div></div>' +
    htmlDato('indice.detalle.duracion', textoDuracion(c)) +
    (c.importe_iva
      ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.importeConIva')) + '</div>' +
        '<div class="modal-field-value modal-field-value--importe">' + formatearImporte(c.importe_iva) + '</div></div>'
      : '') +
    (c.valor_estimado
      ? '<div class="modal-field"><div class="modal-field-label">' +
        htmlEtiqueta('indice.detalle.valorEstimado', 'valorEstimado') + '</div>' +
        '<div class="modal-field-value modal-field-value--importe">' + formatearImporte(c.valor_estimado) + '</div></div>'
      : '') +
    '</div>' +
    htmlMarcasFicha(c) +
    Presentacion.htmlParaRevisar(c, esc) +
    '<div class="modal-grid">' +
    '<div class="modal-field"><div class="modal-field-label">' + htmlEtiqueta('comun.organismo', 'organoContratacion') + '</div>' +
    '<div class="modal-field-value">' +
    (c.organismo
      ? '<a class="enlace-organismo" href="' + esc(EstadoUrl.urlOrganismo(c.organismo)) + '">' + esc(c.organismo) + '</a>'
      : '—') +
    '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.tipo')) + '</div>' +
    '<div class="modal-field-value">' + htmlTermino('tipo.' + c.tipo, '<span class="badge ' + badgeClass(c.tipo) + '">' +
      (esc(c.tipo && Filtros.etiquetaValor('tipo', c.tipo)) || '—') + '</span>') + '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.estado')) + '</div>' +
    '<div class="modal-field-value">' + htmlEstado(c.estado, estadoBadge) + '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.procedimiento')) + '</div>' +
    '<div class="modal-field-value">' + htmlTermino('procedimiento.' + c.procedimiento,
      esc(c.procedimiento && Filtros.etiquetaValor('procedimiento', c.procedimiento)) || '—') + '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + htmlEtiqueta('indice.detalle.expediente', 'expediente') + '</div>' +
    '<div class="modal-field-value">' + (esc(c.expediente) || '—') + '</div></div>' +
    '</div>' +
    '<hr class="modal-divider" />' +
    '<div class="modal-grid">' +
    '<div class="modal-field"><div class="modal-field-label">' + htmlEtiqueta('comun.adjudicatario', 'adjudicatario') + '</div>' +
    '<div class="modal-field-value">' + (esc(c.adjudicatario) || '—') +
      (c.es_ute ? ' ' + htmlTermino('ute', '<span class="badge badge--ute">UTE</span>') : '') + '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + htmlEtiqueta('comun.nif', 'nif') + '</div>' +
    '<div class="modal-field-value">' + (esc(c.nif_adjudicatario) || '—') + '</div></div>' +
    '</div>' +
    (c.es_ute && c.miembros_ute && c.miembros_ute.length > 0
      ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('comun.miembrosUte')) + '</div>' +
        '<div class="modal-field-value"><ul class="ute-miembros-list">' +
        c.miembros_ute.map(function(m) { return '<li>' + esc(m) + '</li>'; }).join('') +
        '</ul></div></div>'
      : '') +
    '<div class="modal-grid">' +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.fechaPublicacion')) + '</div>' +
    '<div class="modal-field-value">' + formatearFecha(c.fecha_publicacion) + '</div></div>' +
    htmlDato('indice.detalle.finPlazo', c.fin_plazo ? formatearFecha(c.fin_plazo) : '') +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.fechaAdjudicacion')) + '</div>' +
    '<div class="modal-field-value">' + formatearFecha(c.fecha_adjudicacion) + '</div></div>' +
    '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.fechaFormalizacion')) + '</div>' +
    '<div class="modal-field-value">' + formatearFecha(c.fecha_formalizacion) + '</div></div>' +
    (c.num_ofertas != null
      ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.ofertas')) + '</div>' +
        '<div class="modal-field-value">' + c.num_ofertas + '</div></div>'
      : '') +
    '</div>' +
    htmlAvisosFecha(c) +
    // Sección de datos enriquecidos TED-UE (solo si hay datos)
    ((c.criterios_adjudicacion || c.ted_publication_number)
      ? '<hr class="modal-divider" />' +
        '<div class="modal-field"><div class="modal-field-label">' +
        htmlTermino('ted', '<span class="badge badge--ted">' + esc(t('indice.detalle.tedBadge')) + '</span>') + '</div></div>' +
        '<div class="modal-grid">' +
        (c.ted_publication_number
          ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.numTed')) + '</div>' +
            '<div class="modal-field-value"><a href="https://ted.europa.eu/es/notice/' + esc(c.ted_publication_number) + '/html" target="_blank" rel="noopener noreferrer">' + esc(c.ted_publication_number) + ' ↗</a></div></div>'
          : '') +
        '</div>' +
        (c.criterios_adjudicacion
          ? '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.criterios')) + '</div>' +
            '<div class="modal-field-value">' + esc(c.criterios_adjudicacion) + '</div></div>'
          : '')
      : '') +
    htmlPublicaciones(c) +
    // Antes de la fuente: el enlace al anuncio queda como último de la ficha
    '<div class="modal-field"><div class="modal-field-value">' +
    '<a href="' + esc(urlAvisarError(c, urlFicha)) + '" target="_blank" rel="noopener noreferrer">' + esc(t('indice.detalle.avisarError')) + '</a></div></div>' +
    (sanitizarUrl(c.url_origen)
      ? '<hr class="modal-divider" />' +
        '<div class="modal-field"><div class="modal-field-label">' + esc(t('indice.detalle.fuente')) + '</div>' +
        '<div class="modal-field-value"><a href="' + esc(sanitizarUrl(c.url_origen)) + '" target="_blank" rel="noopener noreferrer">' + esc(t('indice.detalle.verAnuncio')) + '</a></div></div>'
      : ''));
}

/**
 * Abre la ficha de un contrato: el modal aparece enseguida y, cuando llega su
 * detalle, se pinta la ficha.
 * @param {object|Promise<object>} contrato - Contrato del listado, o su promesa
 *   si los listados aún no han llegado
 * @param {HTMLElement} disparador - Recibe el foco al cerrar
 */
async function abrirModal(contrato, disparador) {
  const peticion = ++ultimaFicha;
  const contenido = document.getElementById('modal-content');

  mostrarEstadoModal(contenido, t('comun.cargandoDetalle'), true);
  contenido.setAttribute('aria-busy', 'true');
  abrirDialogoDetalle(disparador);

  let ficha;
  try {
    const c = await contrato;
    // Si al llegar los listados se ha repintado la tabla, el foco vuelve a la fila nueva
    if (peticion === ultimaFicha && !disparador.isConnected) abrirDialogoDetalle(botonFicha(c));
    const anio = { [EstadoUrl.PARAMETRO.ANIO_CONTRATO]: EstadoUrl.anioDeEntrada(DatosCAM.entradaDe(c)) };
    if (peticion === ultimaFicha) EstadoUrl.abrirEnUrl(EstadoUrl.PARAMETRO.CONTRATO, c.id, anio);
    ficha = htmlFicha(await DatosCAM.cargarDetalle(c),
      EstadoUrl.urlFicha(EstadoUrl.PARAMETRO.CONTRATO, c.id, anio));
  } catch (err) {
    console.error(err);
    if (peticion !== ultimaFicha) return;
    mostrarEstadoModal(contenido, t('comun.errorCargaDetalle'));
    contenido.removeAttribute('aria-busy');
    return;
  }
  if (peticion !== ultimaFicha) return;
  contenido.innerHTML = ficha;
  contenido.removeAttribute('aria-busy');
}

/** Al cerrar el diálogo, la ficha que se esté cargando deja de valer. */
function anularFicha() {
  ultimaFicha++;
  EstadoUrl.cerrarEnUrl(EstadoUrl.PARAMETRO.CONTRATO);
}

/**
 * Abre la ficha del contrato que pide la URL; si no está en los años cargados,
 * lo dice en el diálogo.
 * @param {string} id
 */
function abrirDesdeUrl(id) {
  const buscador = document.getElementById('input-busqueda');
  const contrato = estado.datos.find(c => c.id === id);
  if (contrato) {
    abrirModal(contrato, botonFicha(contrato) || buscador);
    return;
  }
  ultimaFicha++;
  abrirDialogoDetalle(buscador);
  mostrarEstadoModal(document.getElementById('modal-content'), t('comun.enlaceNoEncontrado'));
}

// ─────────────────────────────────────────────────────────────────────────────
// Exportar CSV
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Exporta a CSV los contratos filtrados. Algunas columnas están en el detalle,
 * así que primero se piden los trozos que haga falta, avisándolo en el botón;
 * si falla, el botón lo indica y pulsarlo de nuevo reintenta.
 */
async function exportarCsv() {
  const boton = document.getElementById('btn-exportar');
  const contratos = [...estado.filtrados];

  boton.disabled = true;
  boton.textContent = t('comun.preparandoCsv');
  try {
    const completos = await DatosCAM.cargarDetalles(contratos);
    // Un CSV sin los objetos estaría incompleto
    if (completos.some(DatosCAM.faltaObjeto)) throw new Error('Faltan objetos de los contratos a exportar');
    boton.textContent = t('comun.exportarCsv');
    descargarCsv(PREFIJO_CSV, CAMPOS_CSV, filasContratosCsv(completos));
  } catch (err) {
    console.error(err);
    boton.textContent = t('comun.errorCsv');
  } finally {
    boton.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Estadísticas y gráficas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Etiqueta de la cifra de contratos, con los años marcados.
 * @param {Array<{anio: string|null}>} marcadas - Entradas del índice
 * @returns {string}
 */
function etiquetaContratos(marcadas) {
  return DatosCAM.textoAnios(marcadas.map(a => a.anio), CLAVES_ETIQUETA_CONTRATOS);
}

/**
 * @param {{ numero: number, cuota: number }} concentracion - De los años
 *   marcados (ver CalculosCAM.concentracionAdjudicado)
 */
function pintarTitular(concentracion) {
  const titular = document.getElementById('apertura-titular');
  Presentacion.mostrarTitular(titular, REGLAS_TITULAR, { concentracion }, titular.dataset.i18n);
}

/**
 * Titular y entradilla con cifras. Salen de los años marcados, sin filtros,
 * para que no cambien con cada búsqueda.
 */
function actualizarEntradilla() {
  Presentacion.mostrarEntradillaCifras(
    document.getElementById('entradilla-cifras'), estado.datos, estado.meta?.generado_en);
  pintarTitular(DatosCAM.concentracionAdjudicado(estado.datos));
}

/**
 * Pinta las cifras destacadas.
 * @param {ReturnType<typeof cifrasPortada>} cifras
 * @param {Array<{anio: string|null}>} marcadas - Entradas del índice de esos contratos
 */
function pintarCifras(cifras, marcadas) {
  document.getElementById('stat-total').textContent = formatearNumero(cifras.total);
  document.getElementById('stat-total-etiqueta').textContent = etiquetaContratos(marcadas);

  // Lo adjudicado y el techo de los acuerdos marco no se mezclan (ver datos.html)
  const { importes } = cifras;
  Presentacion.mostrarImporteDestacado(
    document.getElementById('stat-importe'), importes.adjudicado, formatearImporte(importes.adjudicado));
  Presentacion.mostrarImporteDestacado(
    document.getElementById('stat-pendiente'), importes.pendiente, formatearImporte(importes.pendiente));
  Presentacion.mostrarTecho(document.getElementById('stat-techo'), importes.techo, formatearImporte);
  Presentacion.mostrarNotaCifras(document.getElementById('nota-cifras'), importes, formatearImporte);

  document.getElementById('stat-organismos').textContent = formatearNumero(cifras.organismos);
  document.getElementById('stat-adjudicatarios').textContent = formatearNumero(cifras.adjudicatarios);
  DatosCAM.mostrarCobertura(marcadas.map(a => a.anio), estado.menoresDesde);
}

function actualizarEstadisticas() {
  pintarCifras(cifrasPortada(estado.filtrados), estado.anios);
}

/**
 * @param {string} canvasId
 * @param {string} tipo - Tipo de gráfica de Chart.js
 * @param {object} data
 * @param {object} opciones
 * @param {{ columnas: [string, string], filas: Array<[string, string]> }} tabla - Datos en texto
 */
function crearOActualizarChart(canvasId, tipo, data, opciones, tabla) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const opcionesCompletas = Object.assign(
    {
      responsive: true,
      maintainAspectRatio: false,
      animation: Presentacion.animacionGraficas(CONFIG.ANIMACION_GRAFICAS_MS),
    },
    opciones
  );

  Presentacion.crearOActualizarGrafica(canvas, { type: tipo, data, options: opcionesCompletas });
  Presentacion.describirGrafica(canvas, tabla.columnas, tabla.filas);
  Presentacion.mostrarPieGrafica(canvas, CALCULO_GRAFICAS[canvasId], textoFechaDatos(estado.meta));
}

/**
 * Filas de la tabla de una gráfica a partir de sus pares etiqueta-recuento.
 * @param {Array<[string, number]>} pares
 * @returns {Array<[string, string]>}
 */
function filasRecuento(pares) {
  return pares.map(([etiqueta, recuento]) => [etiqueta, formatearNumero(recuento)]);
}

/**
 * Cambia las claves de una serie por sus etiquetas.
 * @param {Array<[string|null, number]>} serie
 * @param {(clave: string|null) => string} etiqueta
 * @returns {Array<[string, number]>}
 */
function etiquetarSerie(serie, etiqueta) {
  return serie.map(([clave, recuento]) => [etiqueta(clave), recuento]);
}

/** @param {ReturnType<typeof seriesGraficas>} series */
function pintarGraficas(series) {
  // Gráfica 1: Contratos por tipo (donut)
  const tipos = etiquetarSerie(series.tipos,
    tipo => (tipo ? Filtros.etiquetaValor('tipo', tipo) : t('comun.sinClasificar')));
  crearOActualizarChart('chart-tipos', 'doughnut', {
    labels: tipos.map(([etiqueta]) => etiqueta),
    datasets: [{ data: tipos.map(([, v]) => v), backgroundColor: COLORES, borderWidth: 2, borderColor: COLOR_FONDO }],
  }, { plugins: { legend: { position: 'right', labels: { font: { size: 11 } } } } },
  { columnas: [t('comun.tipo'), t('comun.contratos')], filas: filasRecuento(tipos) });

  // Gráfica 2: Top 10 organismos (barras horizontales)
  const topOrg = series.organismos;
  crearOActualizarChart('chart-organismos', 'bar', {
    labels: topOrg.map(([k]) => (k.length > LARGO_ETIQUETA_ORGANISMO
      ? k.substring(0, LARGO_ETIQUETA_ORGANISMO) + '…' : k)),
    datasets: [{ label: t('comun.contratos'), data: topOrg.map(([, v]) => v), backgroundColor: COLOR_PRINCIPAL }],
  }, {
    indexAxis: 'y',
    plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false } }, y: { ticks: { font: { size: 10 } } } },
  }, { columnas: [t('comun.organismo'), t('comun.contratos')], filas: filasRecuento(topOrg) });

  // Gráfica 3: Evolución mensual (línea)
  const meses = etiquetarSerie(series.meses, m => { const [a, mo] = m.split('-'); return mo + '/' + a; });
  crearOActualizarChart('chart-evolucion', 'line', {
    labels: meses.map(([etiqueta]) => etiqueta),
    datasets: [{
      label: t('indice.graficas.contratosPublicados'),
      data: meses.map(([, v]) => v),
      borderColor: COLOR_PRINCIPAL,
      backgroundColor: COLOR_RELLENO,
      fill: true,
      tension: 0,
      pointRadius: 0,
    }],
  }, {
    plugins: { legend: { display: false } },
    scales: { x: { ticks: { maxTicksLimit: 12, font: { size: 10 } } }, y: { beginAtZero: true } },
  }, {
    columnas: [t('indice.graficas.mes'), t('comun.contratos')],
    filas: filasRecuento(meses),
  });

  // Gráfica 4: Distribución por procedimiento (donut)
  const procedimientos = etiquetarSerie(series.procedimientos,
    p => (p ? Filtros.etiquetaValor('procedimiento', p) : t('comun.sinEspecificar')));
  crearOActualizarChart('chart-procedimientos', 'doughnut', {
    labels: procedimientos.map(([etiqueta]) => etiqueta),
    datasets: [{ data: procedimientos.map(([, v]) => v), backgroundColor: COLORES.slice(1), borderWidth: 2, borderColor: COLOR_FONDO }],
  }, { plugins: { legend: { position: 'right', labels: { font: { size: 11 } } } } },
  { columnas: [t('comun.procedimiento'), t('comun.contratos')], filas: filasRecuento(procedimientos) });
}

// ─────────────────────────────────────────────────────────────────────────────
// Inicialización de selectores
// ─────────────────────────────────────────────────────────────────────────────

/** Puebla los selectores salvo el de organismos, que depende de la categoría elegida. */
function inicializarFiltros() {
  Filtros.poblarSelect('filtro-tipo', Filtros.valoresUnicos(estado.datos, 'tipo'),
    v => Filtros.etiquetaValor('tipo', v));
  Filtros.poblarSelectCategoria(estado.datos);
  Filtros.poblarSelect('filtro-procedimiento', Filtros.valoresUnicos(estado.datos, 'procedimiento'),
    v => Filtros.etiquetaValor('procedimiento', v));

  // Poblar selector de estado con etiquetas legibles (en orden lógico del ciclo de vida)
  const estadosPresentes = new Set(estado.datos.map(d => d.estado).filter(Boolean));
  const estadosOrdenados = ORDEN_ESTADOS.filter(e => estadosPresentes.has(e));
  // Añadir cualquier estado no previsto al final
  estadosPresentes.forEach(e => { if (!ORDEN_ESTADOS.includes(e)) estadosOrdenados.push(e); });

  const selectEstado = document.getElementById('filtro-estado');
  const primeraOpcion = selectEstado.querySelector('option');
  selectEstado.innerHTML = '';
  selectEstado.appendChild(primeraOpcion);
  Filtros.agregarOpciones(selectEstado, estadosOrdenados.map(v => ({ valor: v, texto: badgeEstado(v).label })));
}

/**
 * Vuelve a poblar los filtros con los contratos cargados, conservando lo
 * elegido si sigue disponible.
 */
function repoblarFiltros() {
  Filtros.repoblarConservando(SELECTS_FILTRO, valores => {
    inicializarFiltros();
    Filtros.filtrarOrganismosPorCategoria(estado.datos, valores.get('filtro-categoria').valor);
  });
}

/**
 * Muestra los contratos de los años marcados en el selector de años.
 * @param {Array} datos
 * @param {Array} marcadas - Entradas del índice de esos años
 */
function mostrarAnios(datos, marcadas) {
  estado.datos = datos;
  estado.anios = marcadas;
  actualizarEntradilla();
  repoblarFiltros();
  aplicarFiltros();
  pedirObjetos();
}

/**
 * Rellena el selector de orden con cada columna y dirección; el de por defecto,
 * primero. La fecha límite solo se ofrece cuando se están viendo las
 * licitaciones abiertas (o se ordena ya por ella).
 */
function poblarSelectorOrden() {
  const porDefecto = valorOrden(ORDEN_POR_DEFECTO.col, ORDEN_POR_DEFECTO.dir);
  const conPlazo = viendoAbiertas() || estado.ordenCol === COLUMNA_PLAZO;
  const opciones = COLUMNAS_ORDEN.filter(({ col }) => conPlazo || col !== COLUMNA_PLAZO)
    .flatMap(({ col, direcciones }) => direcciones.map(
      dir => new Option(t('indice.orden.' + col + '.' + dir), valorOrden(col, dir))));
  opciones.sort((a, b) => Number(b.value === porDefecto) - Number(a.value === porDefecto));
  document.getElementById(ID_SELECTOR_ORDEN).replaceChildren(...opciones);
}

/** Marca el orden de la tabla en el selector y, con aria-sort, en la cabecera. */
function marcarOrden() {
  poblarSelectorOrden();
  document.getElementById(ID_SELECTOR_ORDEN).value = valorOrden(estado.ordenCol, estado.ordenDir);
  marcarCabecerasOrden(
    document.querySelectorAll(SELECTOR_CABECERAS_ORDEN), estado.ordenCol, ARIA_SORT[estado.ordenDir]);
}

/** @param {URLSearchParams} parametros - Toma de ellos el orden de la tabla, si es válido */
function restaurarOrden(parametros) {
  const col = parametros.get(EstadoUrl.PARAMETRO.COLUMNA);
  const dir = parametros.get(EstadoUrl.PARAMETRO.DIRECCION);
  if (!COLUMNAS_ORDEN.some(columna => columna.col === col) || !Object.hasOwn(ARIA_SORT, dir)) return;
  estado.ordenCol = col;
  estado.ordenDir = dir;
}

function inicializarOrdenacion() {
  const selector = document.getElementById(ID_SELECTOR_ORDEN);
  selector.addEventListener('change', () => {
    [estado.ordenCol, estado.ordenDir] = selector.value.split(SEPARADOR_ORDEN);
    marcarOrden();
    ordenarYPintar();
  });
  document.querySelectorAll(SELECTOR_CABECERAS_ORDEN).forEach(th => {
    th.querySelector('button').addEventListener('click', () => {
      const orden = alternarOrden({ col: estado.ordenCol, dir: estado.ordenDir }, th.dataset.col);
      estado.ordenCol = orden.col;
      estado.ordenDir = orden.dir;
      marcarOrden();
      ordenarYPintar();
    });
  });
  marcarOrden();
}

// ─────────────────────────────────────────────────────────────────────────────
// Portada con el resumen, antes de que lleguen los listados
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pinta la portada con el resumen y desactiva lo que necesita los listados.
 * @param {object} resumen - De los años marcados
 * @param {Promise<object[]>} listados - Contratos de esos años, ya pedidos
 */
function mostrarResumen(resumen, listados) {
  const { cifras, periodo, concentracion, graficas, primeraPagina } = resumen;
  mostrarFechaActualizacion(estado.meta);
  pintarCifras(cifras, estado.anios);
  pintarTitular(concentracion);
  Presentacion.mostrarEntradillaPeriodo(document.getElementById('entradilla-cifras'), periodo);
  document.getElementById('results-count').textContent = t('indice.cargandoResto');
  marcarOrden();
  // Los contratos del resumen no sirven para pedir el detalle: la ficha se abre
  // con el del listado
  pintarFilas(primeraPagina, 0,
    c => listados.then(contratos => contratos.find(otro => otro.id === c.id)));
  renderizarPaginacion(cifras.total);
  habilitarControles(CONTROLES_CON_LISTADOS, false);
  pintarGraficas(graficas);
}

/**
 * @returns {boolean} Si no hay nada escrito ni elegido en la búsqueda y los
 *   filtros (el navegador puede restaurarlos al recargar)
 */
function sinFiltrosElegidos() {
  return ['input-busqueda', ...CAMPOS_FILTRO]
    .every(id => document.getElementById(id).value === valorPorDefecto(id));
}

/**
 * Con los listados delante de una portada que ya pinta lo mismo (la del
 * resumen), no se recalcula ni se repinta: solo se preparan los resultados y lo
 * que depende de ellos.
 */
function adoptarListados() {
  estado.coincidentes = estado.datos;
  ordenar();
  Presentacion.mostrarRecuentoResultados(
    document.getElementById('results-count'), 'indice.tituloResultados', estado.filtrados.length);
  renderizarPaginacion();
  actualizarBotonAbiertas();
  escribirUrl();
}

// ─────────────────────────────────────────────────────────────────────────────
// Punto de entrada
// ─────────────────────────────────────────────────────────────────────────────

async function init() {
  // 1. Cargar índice, metadatos, resumen y traducciones; pintar con el resumen
  // y cargar los años por defecto
  let datosRaw;
  let resumen;
  let conResumen;
  // Antes de que cualquier cambio reescriba la URL
  const parametros = EstadoUrl.leer();
  DatosCAM.adelantarListados(indice => EstadoUrl.entradasPedidas(parametros, indice));
  try {
    let encontrado;
    [encontrado, estado.meta, resumen] = await Promise.all([
      DatosCAM.cargarIndice(), DatosCAM.cargarMeta(), DatosCAM.cargarResumen(), window.I18n.listo,
    ]);
    estado.menoresDesde = encontrado.indice.menoresDesde;
    DatosCAM.montarSelectorAnios(encontrado.indice, mostrarAnios);
    DatosCAM.poblarFiltroUte('filtro-ute');
    DatosCAM.poblarFiltroPlazo(ID_FILTRO_PLAZO);
    Filtros.poblarSelect('filtro-tema', TEMAS.map(tema => tema.id), id => t('temas.' + id));
    poblarSelectorOrden();
    EstadoUrl.preparar();
    estado.anios = EstadoUrl.restaurarAnios(parametros, encontrado.indice);
    // Los diálogos sirven ya con la portada del resumen
    abrirDialogoDetalle = prepararDialogoDetalle(anularFicha);
    inicializarFilas();
    const listados = DatosCAM.cargarSeleccion(estado.anios);
    conResumen = Boolean(resumen) && !EstadoUrl.hayFiltros(parametros)
      && DatosCAM.resumeListados(resumen, estado.anios, estado.meta?.generado_en);
    if (conResumen) mostrarResumen(resumen, listados);
    datosRaw = await listados;
  } catch (err) {
    console.error(err);
    await window.I18n.listo;
    DatosCAM.mostrarErrorCarga();
    mostrarFechaActualizacion(null);
    return;
  }
  // Si ya se ha marcado otra selección, sus contratos llegan por mostrarAnios
  if (datosRaw) estado.datos = datosRaw;
  mostrarFechaActualizacion(estado.meta);

  // 2. Inicializar UI
  // Antes de pintar: la paginación decide después qué botones quedan activos
  if (conResumen) habilitarControles(CONTROLES_CON_LISTADOS, true);
  inicializarFiltros();
  EstadoUrl.restaurarFiltros(parametros, estado.datos);
  restaurarOrden(parametros);
  inicializarOrdenacion();
  // Ya cargados, se vuelve a comparar: pueden ser de otra publicación que el índice
  if (conResumen && datosRaw && sinFiltrosElegidos()
    && DatosCAM.resumeListados(resumen, estado.anios, estado.meta?.generado_en)) {
    adoptarListados();
  } else {
    aplicarFiltros(); // También actualiza estadísticas y gráficas
    actualizarEntradilla();
  }
  pedirObjetos();

  // 3. Eventos de búsqueda y filtros
  const debouncedFiltrar = debounce(aplicarFiltros, CONFIG.DEBOUNCE_MS);
  document.getElementById('input-busqueda').addEventListener('input', debouncedFiltrar);
  document.getElementById('filtro-tipo').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-tema').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-categoria').addEventListener('change', () => {
    const cat = document.getElementById('filtro-categoria').value;
    Filtros.filtrarOrganismosPorCategoria(estado.datos, cat);
    aplicarFiltros();
  });
  document.getElementById('filtro-organismo').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-procedimiento').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-estado').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-ute').addEventListener('change', aplicarFiltros);
  inicializarAbiertas();
  document.getElementById('filtro-importe-min').addEventListener('input', debouncedFiltrar);
  document.getElementById('filtro-importe-max').addEventListener('input', debouncedFiltrar);
  document.getElementById('filtro-fecha-desde').addEventListener('change', aplicarFiltros);
  document.getElementById('filtro-fecha-hasta').addEventListener('change', aplicarFiltros);

  // 4. Mostrar u ocultar el panel de filtros, y limpiarlos
  document.getElementById('btn-filtros').addEventListener('click', alternarPanelFiltros);
  document.getElementById('btn-limpiar').addEventListener('click', () => {
    document.getElementById('aviso-filtros').hidden = true;
    ['input-busqueda', ...CAMPOS_FILTRO]
      .forEach(id => { document.getElementById(id).value = valorPorDefecto(id); });
    Filtros.filtrarOrganismosPorCategoria(estado.datos, '');
    alCambiarPlazo();
  });

  // 5. Paginación
  document.getElementById('btn-anterior').addEventListener('click', () => {
    if (estado.paginaActual > 1) {
      estado.paginaActual--;
      renderizarTabla();
      renderizarPaginacion();
      Presentacion.subirAlInicio();
    }
  });

  document.getElementById('btn-siguiente').addEventListener('click', () => {
    const totalPaginas = contarPaginas(estado.filtrados.length);
    if (estado.paginaActual < totalPaginas) {
      estado.paginaActual++;
      renderizarTabla();
      renderizarPaginacion();
      Presentacion.subirAlInicio();
    }
  });

  // 6. Exportar CSV
  document.getElementById('btn-exportar').addEventListener('click', exportarCsv);

  // 7. Ficha de la URL, ahora y al ir atrás o adelante
  EstadoUrl.alVolver(actuales => {
    const id = actuales.get(EstadoUrl.PARAMETRO.CONTRATO);
    if (id) abrirDesdeUrl(id);
    else document.getElementById('modal-detalle').close();
  });
  const id = parametros.get(EstadoUrl.PARAMETRO.CONTRATO);
  if (id) abrirDesdeUrl(id);
}

// Arrancar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', init);

})();
