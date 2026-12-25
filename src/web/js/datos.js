/**
 * src/web/js/datos.js
 *
 * Carga de los datos estáticos de ContratosCAM, compartida por index.html
 * (app.js) y ranking.html (ranking.js). Los contratos se cargan por años:
 * al abrir la página, los más recientes, y el resto al marcarlos en el
 * selector de años. De cada año se carga el listado (lo que necesitan la
 * tabla, los filtros y el ranking); el resto de campos de un contrato
 * (detalle) se pide en trozos solo cuando hace falta: al abrir su ficha o
 * exportar el CSV.
 *
 * Si los contratos no se pueden cargar, no se inventan datos: la página
 * muestra un mensaje de error en la tabla (ver mostrarErrorCarga).
 */

;(function () {
'use strict';

// Rutas posibles a cada JSON (se prueban en orden)
// - Producción (GitHub Pages): data/ está en la raíz del sitio (también desde /en/)
// - Desarrollo local (serve desde raíz): data/ está en la raíz del proyecto
//
// Los datos de los contratos los genera scripts/build-web.js (formato en
// scripts/lib/datos-web.js); indice.json dice qué listados y trozos de detalle
// hay. Esta ruta debe coincidir con RUTA_DATOS_WEB de esa librería (lo
// comprueba scripts/_qa-datos-web.js).
const RUTA_DATOS_WEB = 'data/web/';
const DATOS_WEB_DIRS = Object.freeze([
  window.I18n.urlRaiz + RUTA_DATOS_WEB,
  '/' + RUTA_DATOS_WEB,
]);
const INDICE_ARCHIVO = 'indice.json';
const META_URLS = Object.freeze([
  window.I18n.urlRaiz + 'data/processed/meta.json',
  '/data/processed/meta.json',
]);

/**
 * Devuelve el primer JSON que cumpla `esValido` de entre las URLs dadas.
 * @param {string[]} urls
 * @param {(json: *) => boolean} esValido
 * @returns {Promise<{url: string, json: *}|null>} URL que ha respondido y su JSON, o null si ninguna responde
 */
async function cargarPrimeraUrl(urls, esValido) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      if (esValido(json)) return { url, json };
    } catch {
      // Intentar la siguiente URL
    }
  }
  return null;
}

// Años que se cargan al abrir la página: los más recientes del índice
const ANIOS_POR_DEFECTO = 2;

// Índice de contratos ya pedido (se pide una sola vez por página)
let indicePedido = null;

// Listados y trozos de detalle ya pedidos (su promesa), por ruta
const peticionesPorArchivo = new Map();

// De dónde salió cada contrato del listado: su entrada del índice y su
// posición en el listado de ese año (ver cargarDetalle)
const ubicaciones = new WeakMap();

/**
 * Busca el índice de los datos de la web en las rutas posibles.
 * @returns {Promise<{dir: string, indice: object}>} Carpeta donde está y su contenido
 * @throws {Error} Si no se encuentra el índice o no tiene ficheros
 */
function cargarIndice() {
  if (!indicePedido) {
    indicePedido = cargarPrimeraUrl(
      DATOS_WEB_DIRS.map(dir => dir + INDICE_ARCHIVO),
      json => Array.isArray(json && json.archivos) && json.archivos.length > 0
        && Number.isInteger(json.tamanoTrozo))
      .then(encontrado => {
        if (!encontrado) throw new Error('No se encontró el índice de contratos');
        return { dir: encontrado.url.slice(0, -INDICE_ARCHIVO.length), indice: encontrado.json };
      });
  }
  return indicePedido;
}

/**
 * Ficheros del índice que se cargan por defecto: los años más recientes, sin
 * contar el de los contratos sin fecha.
 * @param {object} indice
 * @returns {Array<{anio: string|null, archivo: string, total: number}>}
 */
function archivosPorDefecto(indice) {
  return indice.archivos.filter(a => a.anio).slice(0, ANIOS_POR_DEFECTO);
}

/**
 * Pide un fichero de datos. Cada fichero se pide una sola vez: se guarda su
 * promesa, así que pedirlo de nuevo (o a la vez) no lo descarga otra vez.
 * @param {string} dir - Carpeta de los datos (la del índice)
 * @param {string} archivo - Ruta del fichero dentro de esa carpeta
 * @param {(json: *) => *} [alLlegar] - Transforma el JSON recibido (se guarda ya transformado)
 * @returns {Promise<*>}
 * @throws {Error} Si falla la descarga
 */
function pedirArchivo(dir, archivo, alLlegar = json => json) {
  if (!peticionesPorArchivo.has(archivo)) {
    const pedido = fetch(dir + archivo).then(res => {
      if (!res.ok) throw new Error(`No se pudo cargar ${archivo}: HTTP ${res.status}`);
      return res.json();
    }).then(alLlegar);
    // Si falla, se podrá volver a pedir
    pedido.catch(() => peticionesPorArchivo.delete(archivo));
    peticionesPorArchivo.set(archivo, pedido);
  }
  return peticionesPorArchivo.get(archivo);
}

/**
 * Carga los listados de contratos de los ficheros del índice indicados, y
 * anota de dónde sale cada contrato para poder pedir luego su detalle.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice
 * @returns {Promise<Array>}
 * @throws {Error} Si falla algún fichero
 */
async function cargarContratos(archivos) {
  const { dir } = await cargarIndice();
  const porArchivo = await Promise.all(archivos.map(entrada =>
    pedirArchivo(dir, entrada.archivo, listado => {
      listado.forEach((contrato, posicion) => ubicaciones.set(contrato, { entrada, posicion }));
      return listado;
    })));
  return porArchivo.flat();
}

/**
 * Carga el contrato completo: su listado más los campos del detalle, que se
 * piden en el trozo donde está (un trozo se pide una sola vez aunque lo
 * necesiten varios contratos).
 * @param {object} contrato - Contrato del listado devuelto por cargarSeleccion
 * @returns {Promise<object>}
 * @throws {Error} Si el contrato no viene del listado, o no se puede cargar su trozo o no está en él
 */
async function cargarDetalle(contrato) {
  const ubicacion = ubicaciones.get(contrato);
  if (!ubicacion) throw new Error(`El contrato ${contrato.id} no viene de un listado cargado`);
  const { dir, indice } = await cargarIndice();
  const trozo = ubicacion.entrada.detalle[Math.floor(ubicacion.posicion / indice.tamanoTrozo)];
  if (!trozo) throw new Error(`No hay trozo de detalle para ${contrato.id} en ${ubicacion.entrada.archivo}`);
  const detalles = await pedirArchivo(dir, trozo);
  if (!Object.hasOwn(detalles, contrato.id)) throw new Error(`${trozo} no tiene el contrato ${contrato.id}`);
  return { ...contrato, ...detalles[contrato.id] };
}

/**
 * Carga los contratos completos de varios contratos del listado.
 * @param {object[]} contratos
 * @returns {Promise<object[]>} Los contratos completos, en el mismo orden
 * @throws {Error} Si falla alguno (ver cargarDetalle)
 */
function cargarDetalles(contratos) {
  return Promise.all(contratos.map(cargarDetalle));
}

// Número de la última selección de años pedida (ver cargarSeleccion)
let ultimaSeleccion = 0;

/**
 * Carga los contratos de una selección de años. Si mientras se descargan se
 * pide otra selección, esta ya no vale y devuelve null.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice
 * @returns {Promise<Array|null>}
 * @throws {Error} Si falla algún fichero
 */
async function cargarSeleccion(archivos) {
  const seleccion = ++ultimaSeleccion;
  const contratos = await cargarContratos(archivos);
  return seleccion === ultimaSeleccion ? contratos : null;
}

/**
 * Carga los metadatos de la última actualización.
 * @returns {Promise<object|null>} Metadatos o null si no están disponibles
 */
async function cargarMeta() {
  const encontrado = await cargarPrimeraUrl(META_URLS, () => true);
  return encontrado && encontrado.json;
}

/**
 * Número de columnas de una tabla, según su cabecera (para los colspan).
 * @param {HTMLTableSectionElement} tbody
 * @returns {number}
 */
function columnasTabla(tbody) {
  return tbody.closest('table').tHead.rows[0].cells.length;
}

/**
 * Sustituye el contenido de la tabla por un mensaje de error de carga.
 * Requiere las traducciones cargadas (window.I18n.listo).
 */
function mostrarErrorCarga() {
  const { t } = window.I18n;
  document.getElementById('results-count').textContent = t('comun.datosNoDisponibles');
  const tbody = document.getElementById('tabla-body');
  tbody.innerHTML =
    '<tr><td colspan="' + columnasTabla(tbody) + '"><div class="empty-state">' +
    '<p></p>' +
    '</div></td></tr>';
  tbody.querySelector('.empty-state p').textContent = t('comun.errorCargaDatos');
}

/**
 * Carga los contratos de los años marcados en el selector de años, mostrando
 * que se están cargando o, si falla, el error de carga.
 * @param {Array<{archivo: string}>} archivos - Entradas del índice marcadas
 * @param {(contratos: Array, marcadas: Array<object>) => void} alCargar - Recibe los contratos
 *   cargados y las entradas marcadas
 */
async function cargarAniosMarcados(archivos, alCargar) {
  document.getElementById('results-count').textContent = window.I18n.t('comun.cargandoDatos');
  let contratos;
  try {
    contratos = await cargarSeleccion(archivos);
  } catch (err) {
    console.error(err);
    mostrarErrorCarga();
    return;
  }
  // Si se ha marcado otra selección mientras tanto, se descarta esta
  if (contratos) alCargar(contratos, archivos);
}

/**
 * Monta el selector de años: una casilla por fichero del índice (marcadas las
 * de archivosPorDefecto) y el botón "Todos". No deja desmarcar el último año.
 * Al cambiar los años marcados, carga sus contratos y se los pasa a alCargar.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} indice
 * @param {(contratos: Array, marcadas: Array<object>) => void} alCargar - Recibe los contratos
 *   de los años marcados y sus entradas del índice
 * @returns {Array} Entradas del índice marcadas al empezar
 */
function montarSelectorAnios(indice, alCargar) {
  const { t } = window.I18n;
  const contenedor = document.getElementById('selector-anios-casillas');
  const porDefecto = new Set(archivosPorDefecto(indice).map(a => a.archivo));

  contenedor.innerHTML = '';
  const casillas = indice.archivos.map(entrada => {
    const casilla = document.createElement('input');
    casilla.type = 'checkbox';
    casilla.checked = porDefecto.has(entrada.archivo);
    const etiqueta = document.createElement('label');
    etiqueta.className = 'anio-chip';
    etiqueta.title = t('anios.contratos', { count: entrada.total });
    etiqueta.append(casilla, entrada.anio || t('anios.sinFecha'));
    contenedor.appendChild(etiqueta);
    return casilla;
  });
  const marcadas = () => indice.archivos.filter((_, i) => casillas[i].checked);

  casillas.forEach(casilla => casilla.addEventListener('change', () => {
    if (marcadas().length === 0) {
      casilla.checked = true;
      return;
    }
    cargarAniosMarcados(marcadas(), alCargar);
  }));
  document.getElementById('btn-todos-anios').addEventListener('click', () => {
    if (casillas.every(c => c.checked)) return;
    casillas.forEach(c => { c.checked = true; });
    cargarAniosMarcados(marcadas(), alCargar);
  });

  return marcadas();
}

// Caracteres de la fecha (AAAA-MM-DD) dentro de una fecha ISO, y del año en ella
const LARGO_FECHA = 10;
const LARGO_ANIO = 4;

/**
 * Cuántas fechas son de un año y no posteriores al corte.
 * @param {string[]} fechas - AAAA-MM-DD
 * @param {number} anio
 * @param {string} corte - AAAA-MM-DD
 * @returns {number}
 */
function contarHasta(fechas, anio, corte) {
  const prefijo = String(anio);
  return fechas.filter(f => f.startsWith(prefijo) && f <= corte).length;
}

/**
 * Periodo del año más reciente de unos contratos: del 1 de enero a la última
 * fecha de publicación de ese año, sin pasar de la fecha de los datos (las
 * fechas futuras son errores de la fuente).
 * @param {object[]} contratos - Contratos del listado
 * @param {string} [generadoEn] - meta.generado_en (fecha ISO de los datos)
 * @returns {{ anio: number, corte: string, actual: number }|null} null si ninguno tiene fecha
 */
function periodoReciente(contratos, generadoEn) {
  const fechas = contratos.map(contrato => contrato.fecha_publicacion).filter(Boolean);
  const limite = generadoEn ? generadoEn.slice(0, LARGO_FECHA) : null;
  const mayor = (a, b) => (a > b ? a : b);
  const pasadas = fechas.filter(f => !limite || f <= limite);
  if (pasadas.length === 0) return null;
  const anio = Number(pasadas.reduce(mayor).slice(0, LARGO_ANIO));
  const ultima = fechas.filter(f => f.startsWith(String(anio))).reduce(mayor);
  const corte = limite && ultima > limite ? limite : ultima;
  return { anio, corte, actual: contarHasta(fechas, anio, corte) };
}

/**
 * Indica en "Sobre los datos" el periodo que cubren los datos publicados.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} indice
 */
function mostrarPeriodo(indice) {
  const el = document.getElementById('sobre-periodo');
  const anios = indice.archivos.map(a => a.anio).filter(Boolean).sort();
  if (!el || anios.length === 0) return;
  el.textContent = window.I18n.t('sobre.periodo', { desde: anios[0], hasta: anios[anios.length - 1] });
}

/**
 * Opciones del filtro de UTEs, compartidas por index.html y ranking.html. La
 * primera es la de por defecto; el valor '' significa "sin filtrar", como en
 * el resto de filtros.
 * @type {ReadonlyArray<{ valor: string, clave: string, admite: (esUte: boolean) => boolean }>}
 */
const OPCIONES_FILTRO_UTE = Object.freeze([
  { valor: '', clave: 'filtros.uteIncluir', admite: () => true },
  { valor: 'solo', clave: 'filtros.uteSolo', admite: esUte => esUte },
  { valor: 'excluir', clave: 'filtros.uteExcluir', admite: esUte => !esUte },
]);

// Valor del filtro de UTEs cuando no se ha elegido nada
const FILTRO_UTE_POR_DEFECTO = OPCIONES_FILTRO_UTE[0].valor;

/**
 * Rellena un selector con unas opciones traducidas.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {string} id - Id del <select>
 * @param {ReadonlyArray<{ valor: string, clave: string }>} opciones
 */
function poblarOpciones(id, opciones) {
  const select = document.getElementById(id);
  select.innerHTML = '';
  for (const { valor, clave } of opciones) {
    const opt = document.createElement('option');
    opt.value = valor;
    opt.textContent = window.I18n.t(clave);
    select.appendChild(opt);
  }
}

/**
 * Rellena el selector del filtro de UTEs con sus opciones traducidas.
 * @param {string} id - Id del <select>
 */
function poblarFiltroUte(id) {
  poblarOpciones(id, OPCIONES_FILTRO_UTE);
}

/**
 * Indica si una entrada pasa el filtro de UTEs.
 * @param {string} valor - Valor elegido en el selector
 * @param {boolean} esUte - Si la entrada es una UTE
 * @returns {boolean}
 */
function admiteFiltroUte(valor, esUte) {
  return OPCIONES_FILTRO_UTE.find(opcion => opcion.valor === valor).admite(!!esUte);
}

// ─────────────────────────────────────────────────────────────────────────────
// Importes: qué se suma (ver scripts/lib/marcas-importe.js y sobre.html)
// ─────────────────────────────────────────────────────────────────────────────

// Apartado de sobre.html que explica cómo leer las cifras, y prefijo del ancla
// de cada aviso de importe dentro de él
const PAGINA_CIFRAS = 'sobre.html';
const ANCLA_COMO_LEER_CIFRAS = 'como-leer-cifras';
const URL_COMO_LEER_CIFRAS = PAGINA_CIFRAS + '#' + ANCLA_COMO_LEER_CIFRAS;
const ANCLA_ACUERDO_MARCO = 'acuerdo-marco';
const PREFIJO_ANCLA_AVISO = 'aviso-';
const ANCLA_DUPLICADOS = 'duplicados';
// Prefijo de la traducción del nombre de cada aviso (locales: avisosImporte)
const PREFIJO_CLAVE_AVISO = 'avisosImporte.';

/**
 * Importes que puede sumar el ranking: lo adjudicado o el techo de gasto de
 * los acuerdos marco, que no es gasto y no se mezcla con lo adjudicado. La
 * primera es la de por defecto. `etiqueta`: cómo se llama su suma.
 * @type {ReadonlyArray<{ valor: string, clave: string, etiqueta: string, admite: (c: object) => boolean }>}
 */
const OPCIONES_VISTA_IMPORTE = Object.freeze([
  { valor: 'adjudicado', clave: 'filtros.vistaAdjudicado', etiqueta: 'comun.importeAdjudicado', admite: c => !c.acuerdo_marco },
  { valor: 'techo', clave: 'filtros.vistaTecho', etiqueta: 'comun.techoAcuerdosMarco', admite: c => Boolean(c.acuerdo_marco) },
]);

// Vista de importes cuando no se ha elegido nada
const VISTA_IMPORTE_POR_DEFECTO = OPCIONES_VISTA_IMPORTE[0].valor;

/**
 * Rellena el selector de la vista de importes con sus opciones traducidas.
 * @param {string} id - Id del <select>
 */
function poblarVistaImporte(id) {
  poblarOpciones(id, OPCIONES_VISTA_IMPORTE);
}

/**
 * Opción de la vista de importes con un valor.
 * @param {string} valor - Valor elegido en el selector
 * @returns {{ valor: string, clave: string, etiqueta: string, admite: (c: object) => boolean }}
 */
function vistaImporte(valor) {
  return OPCIONES_VISTA_IMPORTE.find(opcion => opcion.valor === valor);
}

/**
 * Importe de un contrato (o de su parte) que entra en las sumas: el
 * publicado, salvo el de un contrato fuera de las sumas (error evidente de la
 * fuente, importe que no es gasto o copia de otra publicación), que se muestra
 * pero no se suma.
 * @param {object} c - Contrato del listado
 * @param {number|null|undefined} importe - El del contrato o el de su parte (sin importe: 0)
 * @returns {number}
 */
function importeSumable(c, importe) {
  return c.fuera_de_totales ? 0 : (importe || 0);
}

/**
 * Resumen de los importes de unos contratos: lo adjudicado y el techo de los
 * acuerdos marco por separado, y cuántos no suman. Las copias de otra
 * publicación solo se cuentan en `duplicados`.
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ adjudicado: number, techo: number, acuerdosMarco: number, sinImporte: number, fueraDeTotales: number, duplicados: number }}
 */
function resumenImportes(contratos) {
  const resumen = { adjudicado: 0, techo: 0, acuerdosMarco: 0, sinImporte: 0, fueraDeTotales: 0, duplicados: 0 };
  for (const c of contratos) {
    if (c.duplicado_de) {
      resumen.duplicados++;
      continue;
    }
    if (c.importe == null) resumen.sinImporte++;
    if (c.fuera_de_totales) resumen.fueraDeTotales++;
    if (c.acuerdo_marco) {
      resumen.techo += importeSumable(c, c.importe);
      resumen.acuerdosMarco++;
    } else {
      resumen.adjudicado += importeSumable(c, c.importe);
    }
  }
  return resumen;
}

/**
 * Clave de agrupación de una empresa adjudicataria: entity_id > NIF > nombre.
 * @param {{ entity_id?: string, nif_adjudicatario?: string, adjudicatario: string }} empresa
 * @param {(nombre: string) => string} [normalizarNombre] - Para agrupar por nombre
 * @returns {string}
 */
function claveEntidad(empresa, normalizarNombre = nombre => nombre) {
  return empresa.entity_id || empresa.nif_adjudicatario || normalizarNombre(empresa.adjudicatario);
}

/**
 * Empresas a las que se atribuye un contrato y el importe de cada una. Un
 * contrato sin reparto de lotes es de su adjudicatario por entero; con
 * reparto, cada empresa recibe solo lo que suman sus lotes (lo que no consta
 * no se atribuye a nadie). La copia de otra publicación no se atribuye: ya
 * cuenta en su principal.
 * @param {object} c - Contrato del listado
 * @returns {Array<{ empresa: object, importe: number }>} Vacío si no tiene adjudicatario o es una copia
 */
function participaciones(c) {
  if (!c.adjudicatario || c.duplicado_de) return [];
  if (!c.reparto_lotes) return [{ empresa: c, importe: importeSumable(c, c.importe) }];
  return [
    { empresa: c, importe: importeSumable(c, c.reparto_lotes.importe_propio) },
    ...c.reparto_lotes.otros.map(empresa => ({ empresa, importe: importeSumable(c, empresa.importe) })),
  ];
}

// Adjudicatarios que se miran para medir la concentración del importe
const TOP_CONCENTRACION = 10;

/**
 * Qué parte del importe adjudicado reúnen los adjudicatarios que más suman.
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ numero: number, cuota: number }} Cuántos se cuentan y su parte (de 0 a 1)
 */
function concentracionAdjudicado(contratos) {
  const porEmpresa = new Map();
  for (const contrato of contratos.filter(c => !c.acuerdo_marco)) {
    for (const { empresa, importe } of participaciones(contrato)) {
      const clave = claveEntidad(empresa);
      porEmpresa.set(clave, (porEmpresa.get(clave) || 0) + importe);
    }
  }
  const mayores = [...porEmpresa.values()].sort((a, b) => b - a).slice(0, TOP_CONCENTRACION);
  const { adjudicado } = resumenImportes(contratos);
  const suma = mayores.reduce((s, importe) => s + importe, 0);
  return { numero: mayores.length, cuota: adjudicado > 0 ? suma / adjudicado : 0 };
}

/**
 * Marcas del importe de un contrato, con su texto y el ancla de sobre.html que
 * las explica: primero si es un acuerdo marco, después sus avisos y si es una
 * copia de otra publicación.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {object} c - Contrato del listado
 * @returns {Array<{ texto: string, url: string }>}
 */
function marcasImporte(c) {
  const { t } = window.I18n;
  return [
    ...(c.acuerdo_marco ? [{ texto: t('comun.acuerdoMarco'), url: PAGINA_CIFRAS + '#' + ANCLA_ACUERDO_MARCO }] : []),
    ...(c.avisos_importe || []).map(aviso => ({
      texto: t(PREFIJO_CLAVE_AVISO + aviso),
      url: PAGINA_CIFRAS + '#' + PREFIJO_ANCLA_AVISO + aviso,
    })),
    ...(c.duplicado_de ? [{ texto: t('comun.copiaPublicacion'), url: PAGINA_CIFRAS + '#' + ANCLA_DUPLICADOS }] : []),
  ];
}

/**
 * Valores elegidos en unos selectores, con el texto de la opción elegida.
 * @param {string[]} ids - Ids de los <select>
 * @returns {Map<string, {valor: string, texto: string}>} Elección de cada selector, por id
 */
function leerValores(ids) {
  return new Map(ids.map(id => {
    const select = document.getElementById(id);
    const opcion = select.selectedOptions[0];
    return [id, { valor: select.value, texto: opcion ? opcion.textContent : '' }];
  }));
}

/**
 * Vuelve a elegir en cada selector el valor guardado con leerValores, si sigue
 * entre sus opciones; si no, la primera opción ("todos").
 * @param {Map<string, {valor: string, texto: string}>} valores
 * @returns {Array<{id: string, texto: string}>} Selectores con una elección que ya no existe
 */
function restaurarValores(valores) {
  const perdidos = [];
  for (const [id, { valor, texto }] of valores) {
    const select = document.getElementById(id);
    select.value = valor;
    if (select.value !== valor) {
      select.selectedIndex = 0;
      perdidos.push({ id, texto });
    }
  }
  return perdidos;
}

window.DatosCAM = Object.freeze({
  cargarIndice,
  cargarSeleccion,
  cargarDetalle,
  cargarDetalles,
  cargarMeta,
  montarSelectorAnios,
  mostrarPeriodo,
  periodoReciente,
  columnasTabla,
  mostrarErrorCarga,
  leerValores,
  restaurarValores,
  FILTRO_UTE_POR_DEFECTO,
  poblarFiltroUte,
  admiteFiltroUte,
  URL_COMO_LEER_CIFRAS,
  VISTA_IMPORTE_POR_DEFECTO,
  poblarVistaImporte,
  vistaImporte,
  importeSumable,
  resumenImportes,
  claveEntidad,
  participaciones,
  concentracionAdjudicado,
  marcasImporte,
});

})();
