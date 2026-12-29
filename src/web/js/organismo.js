/**
 * src/web/js/organismo.js
 *
 * Ficha de un organismo (organismo.html?organismo=<nombre>) o de un
 * ayuntamiento (organismo.html?ayuntamiento=<municipio>): sus cifras, a quién
 * adjudica, sus indicadores para revisar, el reparto por procedimiento y sus
 * contratos recientes. La de un ayuntamiento suma sus órganos de contratación
 * y los lista, con sus entes vinculados. Las cifras las genera
 * scripts/build-web.js (un fichero por ficha, en organismos/ y
 * ayuntamientos/); los contratos recientes salen de los listados de los años
 * que la web carga por defecto.
 */

;(function () {
'use strict';

const { t } = window.I18n;
const { ordenarContratos, ORDEN_POR_DEFECTO, INDICADOR } = window.CalculosCAM;
const { Filtros, EstadoUrl, Presentacion, DatosCAM } = window;
const {
  SIN_DATO, formatearNumero, formatearImporte, formatearFecha, esc, mostrarFechaActualizacion,
  inicializarModalSobre,
} = window.Comun;

// Tipo de los feeds de contratos nuevos
const TIPO_ATOM = 'application/atom+xml';
// Contratos que se listan, los publicados más recientemente
const MAX_RECIENTES = 20;
// Indicadores de la ficha, en orden, y cómo se escriben sus cifras
const INDICADORES_FICHA = Object.freeze([
  Object.freeze({ clave: INDICADOR.NO_COMPETITIVOS, formatear: formatearNumero }),
  Object.freeze({ clave: INDICADOR.OFERTA_UNICA, formatear: formatearNumero }),
  Object.freeze({ clave: INDICADOR.CONCENTRACION, formatear: formatearImporte }),
]);

/**
 * Las dos clases de ficha, cada una con su parámetro de la URL, los textos que
 * cambian (claves de los locales) y lo que solo tiene ella.
 */
const TIPOS_FICHA = Object.freeze([
  Object.freeze({
    parametro: EstadoUrl.PARAMETRO.AYUNTAMIENTO,
    cargar: DatosCAM.cargarAyuntamiento,
    claves: Object.freeze({
      antetitulo: 'ayuntamiento.antetitulo', cifrasAria: 'ayuntamiento.cifrasAria',
      noEncontrado: 'ayuntamiento.noEncontrado', noEncontradoTexto: 'ayuntamiento.noEncontradoTexto',
    }),
    titulo: ficha => t('ayuntamiento.nombre', { municipio: ficha.nombre }),
    subtitulo: ficha => t('ayuntamiento.queSuma', { count: ficha.organos.length }),
    organismos: ficha => ficha.organos.map(organo => organo.nombre),
    completar: pintarVinculados,
  }),
  Object.freeze({
    parametro: EstadoUrl.PARAMETRO.ORGANISMO,
    cargar: DatosCAM.cargarOrganismo,
    claves: Object.freeze({
      antetitulo: 'organismo.antetitulo', cifrasAria: 'organismo.cifrasAria',
      noEncontrado: 'organismo.noEncontrado', noEncontradoTexto: 'organismo.noEncontradoTexto',
    }),
    titulo: ficha => ficha.nombre,
    subtitulo: ficha => Filtros.etiquetaCategoria(ficha.categoria || Filtros.CATEGORIA_SIN_CLASIFICAR),
    organismos: ficha => [ficha.nombre],
    completar: pintarEnlacesDeOrganismo,
  }),
]);

/**
 * @param {URLSearchParams} parametros
 * @returns {{ tipo: (typeof TIPOS_FICHA)[number], nombre: string|null }} La
 *   ficha que pide la URL; sin parámetro, la de un organismo sin nombre
 */
function fichaPedida(parametros) {
  const tipo = TIPOS_FICHA.find(({ parametro }) => parametros.has(parametro)) ?? TIPOS_FICHA.at(-1);
  return { tipo, nombre: parametros.get(tipo.parametro) };
}

/** Sustituye el título y la ficha por un mensaje. */
function mostrarMensaje(titulo, texto) {
  const encabezado = document.getElementById('organismo-nombre');
  encabezado.textContent = titulo;
  const mensaje = document.getElementById('organismo-mensaje');
  const enlace = document.createElement('a');
  enlace.href = EstadoUrl.PAGINA.CONTRATOS;
  enlace.textContent = t('organismo.irContratos');
  mensaje.replaceChildren(texto + ' ', enlace);
  mensaje.hidden = false;
}

function pintarCabecera(tipo, ficha) {
  const titulo = tipo.titulo(ficha);
  document.title = t('organismo.tituloDocumento', { nombre: titulo });
  document.getElementById('organismo-nombre').textContent = titulo;
  document.getElementById('organismo-antetitulo').textContent = t(tipo.claves.antetitulo);
  document.getElementById('cifras-ficha').setAttribute('aria-label', t(tipo.claves.cifrasAria));
  const subtitulo = document.getElementById('organismo-categoria');
  subtitulo.textContent = tipo.subtitulo(ficha);
  subtitulo.hidden = false;
}

/**
 * @param {object} organismo
 * @param {{ archivos: Array<{anio: string|null}>, menoresDesde: string|null }} indice
 */
function pintarCifras(organismo, { menoresDesde }) {
  const { importes } = organismo;
  document.getElementById('stat-contratos').textContent = formatearNumero(organismo.contratos);
  [
    ['stat-adjudicado', importes.adjudicado], ['stat-pendiente', importes.pendiente], ['stat-techo', importes.techo],
  ].forEach(([id, valor]) => {
    Presentacion.mostrarImporteDestacado(document.getElementById(id), valor, formatearImporte(valor));
  });
  Presentacion.mostrarNotaCifras(document.getElementById('nota-cifras'), importes, formatearImporte);
  DatosCAM.mostrarCobertura(organismo.aniosConContratos, menoresDesde);
}

/**
 * Los enlaces propios de la ficha de un organismo: todos sus contratos y, si es
 * un órgano municipal, la ficha del ayuntamiento.
 * @param {object} organismo
 * @param {{ archivos: Array<{anio: string|null}> }} indice
 */
function pintarEnlacesDeOrganismo(organismo, { archivos: entradas }) {
  // Todos sus contratos: con los años en los que tiene alguno
  const suyos = new Set(organismo.aniosConContratos.map(anio => EstadoUrl.anioDeEntrada({ anio })));
  const enlace = document.getElementById('enlace-contratos');
  enlace.href = EstadoUrl.urlPagina(EstadoUrl.PAGINA.CONTRATOS, {
    [EstadoUrl.PARAMETRO.ORGANISMO]: organismo.nombre,
    [EstadoUrl.PARAMETRO.ANIOS]: EstadoUrl.listaAnios(
      entradas.filter(entrada => suyos.has(EstadoUrl.anioDeEntrada(entrada)))),
  });
  document.getElementById('accion-contratos').hidden = false;

  if (!organismo.ayuntamiento) return;
  const alAyuntamiento = document.getElementById('enlace-ayuntamiento');
  alAyuntamiento.href = EstadoUrl.urlAyuntamiento(organismo.ayuntamiento);
  alAyuntamiento.textContent = t('ayuntamiento.verTodo', { municipio: organismo.ayuntamiento });
  alAyuntamiento.parentElement.hidden = false;
}

/**
 * @param {string} idSeccion
 * @param {Array<{ nombre: string, contratos: number, adjudicado: number }>} organismos
 */
function pintarTablaOrganismos(idSeccion, organismos) {
  const seccion = document.getElementById(idSeccion);
  seccion.hidden = organismos.length === 0;
  seccion.querySelector('tbody').innerHTML = organismos.map(o =>
    '<tr><th scope="row"><a href="' + esc(EstadoUrl.urlOrganismo(o.nombre)) + '">' + esc(o.nombre) + '</a></th>' +
    '<td>' + formatearNumero(o.contratos) + '</td><td>' + formatearImporte(o.adjudicado) + '</td></tr>').join('');
}

/** Los órganos que suma la ficha de un ayuntamiento y sus entes vinculados. */
function pintarVinculados(ayuntamiento) {
  pintarTablaOrganismos('seccion-organos', ayuntamiento.organos);
  pintarTablaOrganismos('seccion-entes', ayuntamiento.entes);
}

/**
 * Enlaza su feed de contratos nuevos, a la vista y para los lectores de feeds.
 * @param {{ nombre: string, feed: string }} organismo
 */
function pintarFeed({ nombre, feed }) {
  document.getElementById('enlace-feed').href = feed;
  const alternativo = document.createElement('link');
  alternativo.rel = 'alternate';
  alternativo.type = TIPO_ATOM;
  alternativo.title = nombre;
  alternativo.href = feed;
  document.head.append(alternativo);
}

/**
 * Nombre de un adjudicatario de la lista: enlaza a su ficha del ranking, salvo
 * si es una persona física, que no tiene. El ranking se abre con los años por
 * defecto; si ninguno de sus contratos es de ellos, con el más reciente.
 * @param {object} primero - Ver resumenOrganismosWeb
 * @param {Set<string>} aniosPorDefecto
 * @returns {string} HTML
 */
function htmlAdjudicatario(primero, aniosPorDefecto) {
  if (primero.esPersonaFisica) return '<span>' + esc(primero.nombre) + '</span>';
  const anio = EstadoUrl.anioDeEntrada(primero);
  const url = EstadoUrl.urlPagina(EstadoUrl.PAGINA.RANKING, {
    [EstadoUrl.PARAMETRO.EMPRESA]: primero.clave,
    ...(aniosPorDefecto.has(anio) ? {} : { [EstadoUrl.PARAMETRO.ANIOS]: anio }),
  });
  return '<a href="' + esc(url) + '">' + esc(primero.nombre) + '</a>';
}

/**
 * @param {object} organismo
 * @param {Set<string>} aniosPorDefecto
 */
function pintarAdjudicatarios(organismo, aniosPorDefecto) {
  document.getElementById('sin-adjudicatarios').hidden = organismo.primeros.length > 0;
  document.getElementById('lista-adjudicatarios').innerHTML = organismo.primeros.map(primero =>
    '<li><div class="organismo-adjudicatario">' + htmlAdjudicatario(primero, aniosPorDefecto) +
    '<span>' + formatearImporte(primero.importe) + '</span></div></li>').join('');
}

/**
 * @param {(typeof INDICADORES_FICHA)[number]} indicador
 * @param {object} resultado - Ver evaluar en scripts/lib/indicadores.js
 * @returns {string} HTML de su cifra, o de que no hay datos suficientes
 */
function htmlCifraIndicador({ clave, formatear }, resultado) {
  if (!resultado.publicable || resultado.denominador === 0) {
    return '<p class="indicador-cifra indicador-cifra--sin-datos">' + esc(t('indicadores.sinDatos')) + '</p>';
  }
  return '<p class="indicador-cifra"><strong>' + esc(Presentacion.formatearPorcentajeIndicador(resultado.pct)) +
    '</strong> <span>' + esc(t(Presentacion.claveTextoIndicador(clave, 'cifras'), {
      count: resultado.numero,
      numerador: formatear(resultado.numerador),
      denominador: formatear(resultado.denominador),
    })) + '</span></p>';
}

function pintarIndicadores(organismo) {
  document.getElementById('lista-indicadores').innerHTML = INDICADORES_FICHA.map(indicador => {
    const { clave } = indicador;
    const resultado = organismo.indicadores[clave];
    const { conDato, universo, pct } = resultado.cobertura;
    return '<li class="indicador" data-indicador="' + esc(clave) + '">' +
      '<h3>' + esc(t(Presentacion.claveTextoIndicador(clave, 'nombre'))) + '</h3>' +
      htmlCifraIndicador(indicador, resultado) +
      '<p>' + esc(t('indicadores.cobertura', {
        porcentaje: Presentacion.formatearPorcentajeIndicador(pct),
        conDato: formatearNumero(conDato),
        universo: formatearNumero(universo),
      })) + '</p>' +
      '<p>' + esc(t('indicadores.formula', { formula: t(Presentacion.claveTextoIndicador(clave, 'formula')) })) + ' ' +
      '<a href="' + esc(DatosCAM.urlSobre(Presentacion.anclaIndicador(clave))) + '">' +
      esc(t('indicadores.comoSeCalcula')) + '</a></p></li>';
  }).join('');
}

function pintarProcedimientos(organismo) {
  document.querySelector('#tabla-procedimientos tbody').innerHTML = organismo.procedimientos.map(p =>
    '<tr><th scope="row">' +
    esc(p.procedimiento ? Filtros.etiquetaValor('procedimiento', p.procedimiento) : t('comun.sinEspecificar')) +
    '</th><td>' + formatearNumero(p.contratos) + '</td><td>' + formatearImporte(p.adjudicado) + '</td></tr>').join('');
}

/**
 * @param {object} c - Contrato del listado
 * @returns {string} Fila de la tabla de contratos recientes
 */
function htmlReciente(c) {
  const url = EstadoUrl.urlPagina(EstadoUrl.PAGINA.CONTRATOS, {
    [EstadoUrl.PARAMETRO.CONTRATO]: c.id,
    [EstadoUrl.PARAMETRO.ANIO_CONTRATO]: EstadoUrl.anioDeEntrada(DatosCAM.entradaDe(c)),
  });
  const marcas = Presentacion.htmlMarcasImporte(c, esc, { conEnlace: true });
  return '<tr>' +
    '<td class="col-objeto"><a href="' + esc(url) + '">' + esc(c.objeto || t('indice.objetoNoDisponible')) + '</a></td>' +
    '<td class="col-importe"><span class="cell-importe">' + formatearImporte(c.importe) + '</span>' +
      (marcas ? '<div class="marcas-importe">' + marcas + '</div>' : '') + '</td>' +
    '<td class="col-fecha"><span class="cell-fecha">' + formatearFecha(c.fecha_publicacion) + '</span></td>' +
    '<td class="col-adjudicatario"><div class="cell-adjudicatario">' + (esc(c.adjudicatario) || SIN_DATO) + '</div></td>' +
    '</tr>';
}

/**
 * Carga los listados de los años por defecto y pinta los contratos más
 * recientes de la ficha.
 * @param {Set<string>} nombres - De los organismos que suma
 * @param {object} indice
 */
async function pintarRecientes(nombres, indice) {
  const estado = document.getElementById('estado-recientes');
  let recientes;
  try {
    const contratos = await DatosCAM.cargarSeleccion(
      EstadoUrl.entradasPedidas(new URLSearchParams(), indice));
    recientes = ordenarContratos(contratos.filter(c => nombres.has(c.organismo)),
      ORDEN_POR_DEFECTO.col, ORDEN_POR_DEFECTO.dir).slice(0, MAX_RECIENTES);
  } catch (err) {
    console.error(err);
    estado.textContent = t('comun.errorCargaDatos');
    return;
  }
  if (recientes.length === 0) {
    estado.textContent = t('organismo.sinRecientes');
    return;
  }
  // Sin los objetos la tabla se muestra igual, avisándolo en cada fila
  try {
    await DatosCAM.cargarObjetos([...new Set(recientes.map(DatosCAM.entradaDe))]);
  } catch (err) {
    console.error(err);
  }
  document.getElementById('tabla-recientes').innerHTML = recientes.map(htmlReciente).join('');
  document.getElementById('recientes').hidden = false;
  estado.hidden = true;
}

async function init() {
  inicializarModalSobre();
  const { tipo, nombre } = fichaPedida(EstadoUrl.leer());
  let indice;
  let ficha;
  let meta;
  try {
    let encontrado;
    [encontrado, meta] = await Promise.all([DatosCAM.cargarIndice(), DatosCAM.cargarMeta(), window.I18n.listo]);
    indice = encontrado.indice;
    ficha = nombre ? await tipo.cargar(nombre) : null;
  } catch (err) {
    console.error(err);
    await window.I18n.listo;
    mostrarFechaActualizacion(null);
    mostrarMensaje(t('comun.datosNoDisponibles'), t('comun.errorCargaDatos'));
    return;
  }
  mostrarFechaActualizacion(meta);
  DatosCAM.mostrarPeriodo(indice);

  if (!nombre) {
    mostrarMensaje(t('organismo.sinNombre'), t('organismo.sinNombreTexto'));
    return;
  }
  if (!ficha) {
    mostrarMensaje(t(tipo.claves.noEncontrado), t(tipo.claves.noEncontradoTexto));
    return;
  }

  const aniosPorDefecto = new Set(EstadoUrl.entradasPedidas(new URLSearchParams(), indice)
    .map(EstadoUrl.anioDeEntrada));
  pintarCabecera(tipo, ficha);
  document.getElementById('organismo-ficha').hidden = false;
  pintarCifras(ficha, indice);
  pintarFeed({ nombre: tipo.titulo(ficha), feed: ficha.feed });
  tipo.completar(ficha, indice);
  pintarAdjudicatarios(ficha, aniosPorDefecto);
  pintarIndicadores(ficha);
  pintarProcedimientos(ficha);
  await pintarRecientes(new Set(tipo.organismos(ficha)), indice);
}

document.addEventListener('DOMContentLoaded', init);

})();
