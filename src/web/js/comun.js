/**
 * src/web/js/comun.js
 *
 * Utilidades compartidas por index.html (app.js) y ranking.html (ranking.js):
 * formato de importes y fechas, escapado de HTML y URLs, normalización de
 * textos para buscar y agrupar, clase del badge de tipo, filas de tabla, fecha
 * de actualización, columnas y formato del CSV (que también usa el build, ver
 * scripts/lib/calculos-web.js), su descarga, el diálogo de la ficha de detalle y
 * el botón para recibir avisos de contratos nuevos (también en organismo.html y
 * datos.html).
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
const formatoFechaActualizacion = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' });

// Prefijo del entity_id de las personas físicas. El mismo que PREFIJO_ID_PERSONA
// de scripts/lib/entity-resolver.js (lo comprueba scripts/_qa-organismos-web.js)
const PREFIJO_ID_PERSONA = 'pf-';
// Un NIF enmascarado (solo se enmascaran los de personas físicas) empieza por
// este carácter. El mismo que CARACTER_OCULTO de scripts/lib/enmascarar-nif.js
// (lo comprueba scripts/_qa-organismos-web.js)
const CARACTER_OCULTO = '*';

/**
 * Siglas societarias que se escriben separadas ("S. L.", "S L U") y que
 * claveNombre junta. Las más largas van primero para que "s a u" no quede en
 * "sa u". Las mismas que en scripts/lib/entity-resolver.js.
 */
const SIGLAS_SOCIETARIAS = Object.freeze(['slne', 'sau', 'slu', 'slp', 'sll', 'sal', 'scl', 'aie', 'ute', 'sa', 'sl', 'sc']);

/** Cada sigla escrita letra a letra, como palabra suelta que no abre el nombre */
const PATRONES_SIGLA_SEPARADA = Object.freeze(SIGLAS_SOCIETARIAS.map(sigla => Object.freeze({
  patron: new RegExp(`(?<= )${[...sigla].join(' ')}(?![a-z0-9])`, 'g'),
  sigla,
})));

/** Guiones que no unen dos partes de una palabra: con un espacio o un extremo a algún lado */
const PATRON_GUION_SUELTO = /(?<=^|\s)[-–—]+|[-–—]+(?=\s|$)/g;

// Letras latinas precompuestas (Latin-1, Extended-A y B y Extended Additional):
// las que se descomponen en letra y signo se comparan sin él; las demás (ø, ł,
// æ) se quedan igual. Y los signos sueltos de textos que ya llegan descompuestos
const PATRON_LETRA_CON_SIGNO = /[\u00c0-\u024f\u1e00-\u1eff]/g;
const PATRON_SIGNOS_SUELTOS = /[\u0300-\u036f]/g;
// La ñ es una letra distinta de la n: al buscar no se pliega
const ENIE = 'ñ';
const PATRON_ENIE = /ñ/g;
const PATRON_ENIE_DESCOMPUESTA = /n\u0303/g;

// Milisegundos que se trabaja seguido antes de ceder el hilo (ver prepararPorTandas)
const MS_POR_TANDA = 10;

// Espera antes de liberar el CSV descargado: hacerlo justo tras el clic puede
// cancelar la descarga en Firefox y Safari
const MS_ANTES_DE_LIBERAR_CSV = 10000;

// Filas de las tablas que abren una ficha
const SELECTOR_FILA = 'tr[data-idx]';

// CSV: separador de columnas, de filas y de los valores de una columna con varios
const SEPARADOR_CSV = ';';
const FIN_FILA_CSV = '\r\n';
const SEPARADOR_LISTA_CSV = ' | ';
// Marca de orden de bytes: Excel abre el CSV como UTF-8
const BOM = '\uFEFF';

/**
 * Temas por los que filtra la portada, cada uno con las divisiones del CPV 2008
 * (las dos primeras cifras del código, Reglamento (CE) 213/2008) que agrupa.
 * Cada división está en un solo tema; sus nombres, en locales (temas)
 */
const TEMAS = Object.freeze([
  { id: 'obras',         divisiones: ['14', '43', '44', '45'] },
  { id: 'sanidad',       divisiones: ['33', '85'] },
  { id: 'limpieza',      divisiones: ['77', '90'] },
  { id: 'transporte',    divisiones: ['34', '60', '63'] },
  { id: 'informatica',   divisiones: ['30', '32', '48', '64', '72'] },
  { id: 'educacion',     divisiones: ['22', '37', '80', '92'] },
  { id: 'alimentacion',  divisiones: ['03', '15', '55'] },
  { id: 'energia',       divisiones: ['09', '31', '41', '65', '76'] },
  { id: 'seguridad',     divisiones: ['35'] },
  { id: 'mantenimiento', divisiones: ['50', '51'] },
  { id: 'consultoria',   divisiones: ['71', '73', '79'] },
  { id: 'suministros',   divisiones: ['16', '18', '19', '24', '38', '39', '42'] },
  { id: 'finanzas',      divisiones: ['66', '70'] },
  { id: 'otros',         divisiones: ['75', '98'] },
].map(tema => Object.freeze({ ...tema, divisiones: Object.freeze(tema.divisiones) })));

const TEMA_POR_DIVISION = new Map(TEMAS.flatMap(({ id, divisiones }) =>
  divisiones.map(division => [division, id])));

/**
 * @param {string|undefined} division - División del CPV de un contrato
 * @returns {string|null} El id de su tema, o null si no consta
 */
function temaDeDivision(division) {
  return TEMA_POR_DIVISION.get(division) ?? null;
}

/**
 * Columnas del CSV de contratos, en orden (también son las claves de cada
 * contrato). Cada una tiene su descripción en los locales.
 */
const CAMPOS_CSV = Object.freeze([
  'id', 'expediente', 'objeto', 'tipo', 'procedimiento', 'estado', 'organismo', 'categoria_organismo', 'cpv',
  'importe', 'importe_iva', 'valor_estimado', 'acuerdo_marco', 'avisos_importe',
  'duplicado_de', 'fuera_de_totales', 'sin_adjudicacion',
  'adjudicatario', 'nif_adjudicatario', 'reparto_lotes',
  'fecha_publicacion', 'fecha_adjudicacion', 'url_origen',
]);
// Columnas cuyo valor no se escribe tal cual está en el contrato
const FORMATOS_CSV = Object.freeze({ reparto_lotes: textosReparto });
// Prefijo de la traducción de la descripción de cada columna (locales: datos.columnas)
const PREFIJO_CLAVE_COLUMNA = 'datos.columnas.';

// Repositorio del proyecto, y plantilla y título (el `title:` de la plantilla,
// en .github/ISSUE_TEMPLATE/) de las issues de errores en los datos
const URL_REPOSITORIO = 'https://github.com/albus-quinctus/ContratosCAM';
const PLANTILLA_ERROR = 'error-en-datos.md';
const TITULO_ERROR = 'Error en los datos: ';

// Aviso de contratos nuevos (ver prepararAvisos): prefijo del id de cada panel,
// tecla que lo cierra, marca del hueco del enlace en la nota y cuánto se ve que
// la dirección se ha copiado
const PREFIJO_ID_AVISOS = 'avisos-panel-';
const TECLA_CERRAR = 'Escape';
const MARCA_ENLACE = '\u0000';
const MS_DIRECCION_COPIADA = 3000;

// Qué se dice al pulsar «Copiar», según se haya podido copiar o no: texto del
// botón, mensaje que se anuncia y si el mensaje además se ve
const RESULTADOS_COPIA = Object.freeze({
  copiada: Object.freeze({ claveBoton: 'avisos.copiada', claveEstado: 'avisos.direccionCopiada', visible: false }),
  fallida: Object.freeze({ claveBoton: 'avisos.copiar', claveEstado: 'avisos.copiaManual', visible: true }),
});

// Paneles de avisos ya creados, para que sus ids no se repitan
let panelesAvisos = 0;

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

/** @returns {string} La letra sin tilde ni otros signos, salvo la ñ */
function letraSinSigno(letra) {
  return letra === ENIE ? letra : letra.normalize('NFD')[0];
}

/**
 * Texto en minúsculas y sin tildes ni diéresis, pero con su ñ, para buscar y
 * comparar. Se descompone letra a letra: normalizar el texto entero lo deja
 * ocupando el doble de memoria y hace más lenta la búsqueda.
 * @param {string} texto
 * @returns {string}
 */
function normalizarTexto(texto) {
  return texto.toLowerCase()
    .replace(PATRON_ENIE_DESCOMPUESTA, ENIE)
    .replace(PATRON_LETRA_CON_SIGNO, letraSinSigno)
    .replace(PATRON_SIGNOS_SUELTOS, '');
}

/**
 * Términos de una búsqueda, normalizados (ver normalizarTexto).
 * @param {string} busqueda
 * @returns {string[]}
 */
function terminosDe(busqueda) {
  return normalizarTexto(busqueda).split(/\s+/).filter(Boolean);
}

/**
 * Cómo pasar de un término al otro número (singular y plural españoles). Cada
 * patrón exige una raíz mínima para que no quede un trozo que esté en
 * cualquier palabra. Del singular al plural en -s o -es no hace falta regla:
 * el plural ya contiene al singular
 */
const VARIANTES_NUMERO = Object.freeze([
  // ambulancias → ambulancia
  { patron: /^([a-zñ]{3,}[aeiou])s$/, reemplazo: '$1' },
  // comedores → comedor, hospitales → hospital
  { patron: /^([a-zñ]{2,}[aeiou][lnrdj])es$/, reemplazo: '$1' },
  // autobuses → autobus, intereses → interes
  { patron: /^([a-zñ]{3,}[aeiou]s)es$/, reemplazo: '$1' },
  // luces → luz
  { patron: /^([a-zñ]*[aeiou])ces$/, reemplazo: '$1z' },
  // luz → luces
  { patron: /^([a-zñ]+[aeiou])z$/, reemplazo: '$1ces' },
]);

/**
 * @param {string} termino - Ya normalizado (ver normalizarTexto)
 * @returns {string[]} El término, primero, y las formas en que también se busca
 */
function variantesTermino(termino) {
  return [termino, ...VARIANTES_NUMERO.filter(({ patron }) => patron.test(termino))
    .map(({ patron, reemplazo }) => termino.replace(patron, reemplazo))];
}

/**
 * Criterio de búsqueda de la web: deben aparecer todos los términos (AND), en
 * singular o en plural.
 * @param {string} texto - Ya normalizado (ver normalizarTexto)
 * @param {string[]} terminos - Ver terminosDe
 * @returns {boolean}
 */
function contieneTerminos(texto, terminos) {
  return terminos.every(termino => variantesTermino(termino).some(variante => texto.includes(variante)));
}

/**
 * Normaliza un nombre de empresa para compararlo (minúsculas, sin tildes ni ñ,
 * puntuación societaria ni guiones sueltos, y con las siglas societarias
 * juntas). Misma normalización que `claveEmpresa`
 * (scripts/lib/entity-resolver.js), con la que el ETL crea el entity_id
 * provisional de las empresas sin NIF.
 * @param {string} nombre
 * @returns {string}
 */
function claveNombre(nombre) {
  const limpio = normalizarTexto(nombre)
    .replace(PATRON_ENIE, 'n')
    .replace(/[.,;]/g, '')
    .replace(PATRON_GUION_SUELTO, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return PATRONES_SIGLA_SEPARADA.reduce((clave, { patron, sigla }) => clave.replace(patron, sigla), limpio);
}

/**
 * @param {string} clave - Clave de agrupación de un adjudicatario (ver CalculosCAM.claveEntidad)
 * @returns {boolean} Si es la de una persona física, que no tiene ficha propia
 */
function esPersonaFisica(clave) {
  // Al principio: un nombre usado como clave puede llevar el carácter en medio
  return clave.startsWith(PREFIJO_ID_PERSONA) || clave.startsWith(CARACTER_OCULTO);
}

/**
 * Aplica `preparar` a cada elemento por tandas cortas, cediendo el hilo entre
 * ellas, para adelantar trabajo sin bloquear la página. No usa
 * requestIdleCallback: puede tardar en ejecutarse y Safari no lo tiene.
 * @param {Array<*>} elementos
 * @param {(elemento: *) => void} preparar
 * @param {() => boolean} vigente - Cuando devuelve false se abandona el trabajo
 * @param {() => void} [alTerminar] - Se llama al acabar con todos
 */
function prepararPorTandas(elementos, preparar, vigente, alTerminar = () => {}) {
  let siguiente = 0;
  const tanda = () => {
    if (!vigente()) return;
    const limite = performance.now() + MS_POR_TANDA;
    while (siguiente < elementos.length && performance.now() < limite) preparar(elementos[siguiente++]);
    if (siguiente < elementos.length) setTimeout(tanda);
    else alTerminar();
  };
  setTimeout(tanda);
}

/**
 * Activa o desactiva unos controles.
 * @param {ReadonlyArray<string>} selectores
 * @param {boolean} activos
 */
function habilitarControles(selectores, activos) {
  document.querySelectorAll(selectores.join(', ')).forEach(control => {
    control.disabled = !activos;
  });
}

/**
 * Atiende los clics en las filas de una tabla con un solo listener, que sigue
 * valiendo al repintarlas. Enter o Espacio en el botón de una fila generan un
 * clic que llega igual.
 * @param {HTMLTableSectionElement} tbody
 * @param {(posicion: number, fila: HTMLTableRowElement) => void} alPulsar - Recibe el data-idx de la fila
 */
function alPulsarFila(tbody, alPulsar) {
  tbody.addEventListener('click', e => {
    const fila = e.target.closest(SELECTOR_FILA);
    if (fila) alPulsar(Number(fila.dataset.idx), fila);
  });
}

/**
 * Marca con aria-sort la cabecera que ordena una tabla y se lo quita a las demás.
 * @param {Iterable<HTMLElement>} cabeceras - Con su columna en data-col
 * @param {string} col - Columna que ordena
 * @param {string} ariaSort - Ver CalculosCAM.ARIA_SORT
 */
function marcarCabecerasOrden(cabeceras, col, ariaSort) {
  for (const th of cabeceras) {
    if (th.dataset.col === col) th.setAttribute('aria-sort', ariaSort);
    else th.removeAttribute('aria-sort');
  }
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
  return formatoFechaActualizacion.format(new Date(meta.generado_en));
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
 * Texto de un CSV con la cabecera y las filas dadas, con su BOM.
 * @param {ReadonlyArray<string>} cabecera - Nombres de las columnas
 * @param {Array<Array<*>>} filas - Valores de cada fila, en el orden de la cabecera
 * @returns {string}
 */
function textoCsv(cabecera, filas) {
  const lineas = [cabecera, ...filas].map(fila => fila.map(escaparCsv).join(SEPARADOR_CSV));
  return BOM + lineas.join(FIN_FILA_CSV);
}

/**
 * Lo que corresponde a cada empresa de un contrato con lotes de varias (ver
 * repartoLotes en scripts/lib/datos-web.js), la del contrato primero.
 * @param {object} contrato - Contrato completo
 * @returns {string[]|undefined} «Nombre (NIF): importe», sin lo que no consta;
 *   undefined si no hay reparto
 */
function textosReparto(contrato) {
  const reparto = contrato.reparto_lotes;
  if (!reparto) return undefined;
  const { adjudicatario, nif_adjudicatario } = contrato;
  return [{ adjudicatario, nif_adjudicatario, importe: reparto.importe_propio }, ...reparto.otros]
    .map(empresa => empresa.adjudicatario
      + (empresa.nif_adjudicatario ? ` (${empresa.nif_adjudicatario})` : '')
      + (empresa.importe == null ? '' : `: ${empresa.importe}`));
}

/**
 * @param {object[]} contratos - Contratos completos
 * @returns {Array<Array<*>>} La fila de cada uno, con los valores de CAMPOS_CSV
 */
function filasContratosCsv(contratos) {
  return contratos.map(contrato => CAMPOS_CSV.map(campo =>
    (FORMATOS_CSV[campo] ? FORMATOS_CSV[campo](contrato) : contrato[campo])));
}

/**
 * Descarga un CSV con la cabecera y las filas dadas. El fichero se llama
 * `<prefijo>-<AAAA-MM-DD>.csv`.
 * @param {string} prefijo - Comienzo del nombre del fichero
 * @param {string[]} cabecera - Nombres de las columnas
 * @param {Array<Array<*>>} filas - Valores de cada fila, en el orden de la cabecera
 */
function descargarCsv(prefijo, cabecera, filas) {
  const blob = new Blob([textoCsv(cabecera, filas)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = prefijo + '-' + new Date().toISOString().split('T')[0] + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), MS_ANTES_DE_LIBERAR_CSV);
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
 * @param {string} url - La del feed
 * @returns {string} HTML de la nota que dice qué es la dirección, con su enlace
 */
function htmlNotaAvisos(url) {
  const enlace = '<a href="' + esc(url) + '">' + esc(t('avisos.fuenteAtom')) + '</a>';
  return esc(t('avisos.nota', { enlace: MARCA_ENLACE })).replace(MARCA_ENLACE, enlace);
}

/**
 * @param {string} titulo
 * @param {string} url - La del feed
 * @returns {string} HTML del panel: los pasos para recibir los avisos
 */
function htmlPanelAvisos(titulo, url) {
  return '<h3 class="avisos-titulo">' + esc(titulo) + '</h3>' +
    '<p class="avisos-texto">' + esc(t('avisos.intro')) + '</p>' +
    '<ol class="avisos-pasos">' +
      '<li>' + esc(t('avisos.pasoAplicacion')) + '</li>' +
      '<li>' + esc(t('avisos.pasoDireccion')) +
        '<div class="avisos-direccion">' +
          '<input type="text" class="filter-input" readonly value="' + esc(url) + '" aria-label="' +
            esc(t('avisos.direccion')) + '" />' +
          '<button type="button" class="btn avisos-copiar">' + esc(t('avisos.copiar')) + '</button>' +
        '</div>' +
        '<p role="status"></p>' +
      '</li>' +
    '</ol>' +
    '<p class="avisos-texto">' + htmlNotaAvisos(url) + '</p>';
}

/**
 * Hace que «Copiar» lleve la dirección al portapapeles y diga cómo ha ido. Si
 * no se puede, la deja seleccionada para copiarla a mano.
 * @param {HTMLElement} panel - Ver htmlPanelAvisos
 */
function prepararCopia(panel) {
  const campo = panel.querySelector('input');
  const boton = panel.querySelector('.avisos-copiar');
  const estado = panel.querySelector('[role="status"]');
  let espera;
  const decir = ({ claveBoton, claveEstado, visible }) => {
    boton.textContent = t(claveBoton);
    estado.textContent = t(claveEstado);
    estado.className = visible ? 'avisos-texto' : 'sr-only';
  };
  boton.addEventListener('click', async () => {
    clearTimeout(espera);
    try {
      await navigator.clipboard.writeText(campo.value);
    } catch {
      campo.select();
      decir(RESULTADOS_COPIA.fallida);
      return;
    }
    decir(RESULTADOS_COPIA.copiada);
    espera = setTimeout(() => {
      boton.textContent = t('avisos.copiar');
      estado.textContent = '';
    }, MS_DIRECCION_COPIADA);
  });
}

/**
 * Pone en un contenedor el botón para recibir avisos de contratos nuevos, el
 * primero, y al final su panel, cerrado. El botón lo abre y lo cierra; Escape
 * también lo cierra.
 * @param {HTMLElement} contenedor - Con la clase «avisos»
 * @param {{ titulo: string, url: string }} avisos - Título del panel y URL
 *   absoluta del feed
 */
function prepararAvisos(contenedor, { titulo, url }) {
  const panel = document.createElement('div');
  panel.id = PREFIJO_ID_AVISOS + ++panelesAvisos;
  panel.className = 'avisos-panel';
  panel.hidden = true;
  panel.innerHTML = htmlPanelAvisos(titulo, url);

  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'btn avisos-boton';
  boton.textContent = t('avisos.boton');
  boton.setAttribute('aria-controls', panel.id);

  const mostrar = abierto => {
    panel.hidden = !abierto;
    boton.setAttribute('aria-expanded', String(abierto));
  };
  // Con el panel abierto, Escape solo lo cierra a él: no el diálogo que lo contenga
  const alTeclear = e => {
    if (e.key !== TECLA_CERRAR || panel.hidden) return;
    e.preventDefault();
    mostrar(false);
    boton.focus();
  };
  boton.addEventListener('click', () => mostrar(panel.hidden));
  boton.addEventListener('keydown', alTeclear);
  panel.addEventListener('keydown', alTeclear);
  mostrar(false);
  prepararCopia(panel);

  contenedor.prepend(boton);
  contenedor.append(panel);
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
  normalizarTexto,
  terminosDe,
  contieneTerminos,
  variantesTermino,
  TEMAS,
  temaDeDivision,
  claveNombre,
  PREFIJO_ID_PERSONA,
  CARACTER_OCULTO,
  esPersonaFisica,
  prepararPorTandas,
  habilitarControles,
  alPulsarFila,
  marcarCabecerasOrden,
  badgeClass,
  textoFechaDatos,
  mostrarFechaActualizacion,
  CAMPOS_CSV,
  PREFIJO_CLAVE_COLUMNA,
  textoCsv,
  filasContratosCsv,
  descargarCsv,
  urlAvisarError,
  mostrarEstadoModal,
  prepararDialogo,
  prepararDialogoDetalle,
  prepararAvisos,
});

})();
