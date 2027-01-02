/**
 * src/web/js/administraciones.js
 *
 * Pestañas de ranking.html y la de administraciones: el reparto de los
 * contratos entre las grandes administraciones y el desglose de cada una por
 * organismos (o por municipios). Los cálculos están en
 * js/administraciones-calculos.js y los años y sus contratos los pasa
 * js/ranking.js.
 *
 * Mientras no llegan los listados, la pestaña se pinta con el resumen
 * precalculado. Nada se pide ni se calcula hasta que se abre.
 */

;(function () {
'use strict';

const { t } = window.I18n;
const { EstadoUrl } = window;
const { ADMINISTRACIONES, CRITERIOS, resumenAdministraciones, porMunicipio, ordenar } = window.AdministracionesCAM;
const { formatearNumero, formatearImporte, esc } = window.Comun;

// Pestañas del ranking y su ancla en la URL; la primera es la de por defecto
const PESTANAS = Object.freeze([
  Object.freeze({ id: 'empresas', ancla: '' }),
  Object.freeze({ id: 'administraciones', ancla: 'administraciones' }),
]);
const PESTANA_ADMINISTRACIONES = PESTANAS[1];
const PREFIJO_ID_PESTANA = 'pestana-';
const PREFIJO_ID_PANEL = 'panel-';
// Sitio del selector de años en cada pestaña
const SELECTOR_HUECO_ANIOS = '[data-hueco-anios]';
const SELECTOR_ANIOS = '.selector-anios';

// Posición a la que lleva cada tecla en la lista de pestañas
const TECLAS_PESTANA = Object.freeze({
  ArrowLeft: (actual, total) => (actual - 1 + total) % total,
  ArrowRight: (actual, total) => (actual + 1) % total,
  Home: () => 0,
  End: (actual, total) => total - 1,
});

// Organismos que se añaden al desglose cada vez
const TAMANO_PAGINA = 25;
// Por debajo de esta parte, el porcentaje se escribe «<1 %»; por encima de la
// otra, cabe escrito dentro de su bloque de la barra
const PARTE_MINIMA_ESCRITA = 0.005;
const PARTE_MINIMA_EN_BARRA = 0.08;

const PREFIJO_CLAVE_BLOQUE = 'administraciones.bloques.';
const PREFIJO_CLASE_COLOR = 'bloque-color--';
// La tabla lleva el criterio elegido: en el móvil solo se ve su cifra
const PREFIJO_CLASE_CRITERIO = 'adm-tabla--';

// Formas de agrupar el desglose. La de por municipio solo la tienen los bloques
// marcados con `porMunicipio`, y en ellos es la de por defecto
const VISTAS = Object.freeze({
  municipio: Object.freeze({
    id: 'municipio',
    columna: 'administraciones.colMunicipio',
    recuento: 'administraciones.numMunicipios',
    nota: 'administraciones.notaMunicipio',
    url: EstadoUrl.urlAyuntamiento,
    disponible: administracion => Boolean(administracion.porMunicipio),
    filas: async bloque => porMunicipio(bloque.organismos, await pedirMunicipios()),
  }),
  organismo: Object.freeze({
    id: 'organismo',
    columna: 'comun.organismo',
    recuento: 'administraciones.numOrganismos',
    nota: null,
    url: EstadoUrl.urlOrganismo,
    disponible: () => true,
    filas: async bloque => bloque.organismos,
  }),
});

const estado = {
  entradas: [],        // Entradas del índice marcadas en el selector de años
  contratos: null,     // Sus contratos; null mientras no llegan
  resumen: null,       // Ver AdministracionesCAM.resumenAdministraciones; null si hay que calcularlo
  generadoEn: null,    // meta.generado_en
  menoresDesde: null,  // Del índice (ver DatosCAM.textoAvisoCobertura)
  criterio: CRITERIOS[0].id,
  bloque: null,        // El elegido; null: el mayor
  vista: null,         // La elegida para ese bloque; null: su primera
  mostrados: TAMANO_PAGINA,
};

const elemento = id => document.getElementById(id);

// ─────────────────────────────────────────────────────────────────────────────
// Pestañas
// ─────────────────────────────────────────────────────────────────────────────

const botonDe = pestana => elemento(PREFIJO_ID_PESTANA + pestana.id);
const panelDe = pestana => elemento(PREFIJO_ID_PANEL + pestana.id);
const estaAbierta = () => !panelDe(PESTANA_ADMINISTRACIONES).hidden;

/** Muestra una pestaña y pasa a ella el selector de años. */
function mostrarPestana(elegida) {
  const selector = document.querySelector(SELECTOR_ANIOS);
  // Al cambiar de sitio, el panel se cierra sin aplicar
  window.SelectorAnios.cancelar();
  for (const pestana of PESTANAS) {
    const activa = pestana === elegida;
    botonDe(pestana).setAttribute('aria-selected', String(activa));
    botonDe(pestana).tabIndex = activa ? 0 : -1;
    panelDe(pestana).hidden = !activa;
  }
  panelDe(elegida).querySelector(SELECTOR_HUECO_ANIOS).append(selector);
  if (estaAbierta()) actualizar();
}

/** Abre una pestaña a petición de quien usa la página: queda en la URL. */
function elegirPestana(pestana) {
  EstadoUrl.escribirAncla(pestana.ancla);
  mostrarPestana(pestana);
}

/** @returns {object|undefined} La pestaña del ancla actual; ninguna si el ancla es de otra cosa */
function pestanaDelAncla() {
  const ancla = location.hash.slice(1);
  return PESTANAS.find(pestana => pestana.ancla === ancla);
}

function inicializarPestanas() {
  PESTANAS.forEach((pestana, posicion) => {
    const boton = botonDe(pestana);
    boton.addEventListener('click', () => elegirPestana(pestana));
    boton.addEventListener('keydown', e => {
      if (!Object.hasOwn(TECLAS_PESTANA, e.key)) return;
      e.preventDefault();
      const destino = PESTANAS[TECLAS_PESTANA[e.key](posicion, PESTANAS.length)];
      elegirPestana(destino);
      botonDe(destino).focus();
    });
  });
  window.addEventListener('hashchange', () => {
    const pestana = pestanaDelAncla();
    if (pestana) mostrarPestana(pestana);
  });
  const inicial = pestanaDelAncla();
  if (inicial) mostrarPestana(inicial);
}

// ─────────────────────────────────────────────────────────────────────────────
// Datos
// ─────────────────────────────────────────────────────────────────────────────

/** Calcula o pide el resumen de los años marcados y lo pinta. */
async function actualizar() {
  // Antes de saber los años marcados no hay nada que pintar (ver prepararDatos)
  if (estado.entradas.length === 0) return;
  if (!estado.resumen && estado.contratos) estado.resumen = resumenAdministraciones(estado.contratos);
  if (!estado.resumen) {
    const entradas = estado.entradas;
    const resumen = await DatosCAM.cargarResumenAdministraciones();
    // Mientras tanto pueden haber llegado los listados u otra selección
    const vale = resumen && !estado.resumen && !estado.contratos && entradas === estado.entradas
      && DatosCAM.resumeListados(resumen, entradas, estado.generadoEn);
    if (!vale) return;
    estado.resumen = resumen;
  }
  await window.I18n.listo;
  pintar();
}

/**
 * Lo que se sabe al abrir la página, antes de que lleguen los listados.
 * @param {{ menoresDesde?: string }} indice
 * @param {object[]} entradas - Años marcados
 * @param {string} [generadoEn] - meta.generado_en
 */
function prepararDatos(indice, entradas, generadoEn) {
  estado.menoresDesde = indice.menoresDesde ?? null;
  estado.entradas = entradas;
  estado.generadoEn = generadoEn ?? null;
  if (estaAbierta()) actualizar();
}

/**
 * @param {object[]} contratos - Contratos de los años marcados
 * @param {object[]} entradas - Sus entradas del índice
 */
function mostrarAnios(contratos, entradas) {
  Object.assign(estado, { contratos, entradas, resumen: null, mostrados: TAMANO_PAGINA });
  if (estaAbierta()) actualizar();
}

/** Deja la pestaña con un solo mensaje, sin cifras. */
function mostrarMensaje(clave) {
  Object.assign(estado, { entradas: [], contratos: null, resumen: null });
  elemento('adm-vista').hidden = true;
  elemento('adm-frase').textContent = t(clave);
}

const mostrarCargando = () => mostrarMensaje('comun.cargandoDatos');

async function mostrarError() {
  await window.I18n.listo;
  mostrarMensaje('comun.errorCargaDatos');
}

// Municipio de cada órgano, pedido al agrupar por municipio por primera vez
let municipiosPedidos = null;

/** @returns {Promise<Object<string, string>>} Ver DatosCAM.cargarMunicipiosDeOrganos */
function pedirMunicipios() {
  if (!municipiosPedidos) {
    municipiosPedidos = DatosCAM.cargarMunicipiosDeOrganos();
    // Si falla, se podrá volver a pedir
    municipiosPedidos.catch(() => { municipiosPedidos = null; });
  }
  return municipiosPedidos;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reparto
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {object} El bloque elegido o, si no hay o no tiene contratos, el mayor por el criterio por defecto */
function bloqueAbierto() {
  return estado.resumen.bloques.find(bloque => bloque.id === estado.bloque)
    ?? ordenar(estado.resumen.bloques, CRITERIOS[0].id)[0];
}

const administracionDelBloque = bloque => ADMINISTRACIONES.find(administracion => administracion.id === bloque.id);
const textoBloque = (bloque, campo) => t(PREFIJO_CLAVE_BLOQUE + bloque.id + '.' + campo);

/** @returns {number} Parte, de 0 a 1, del total que es un valor */
const parteDe = (valor, total) => (total > 0 ? valor / total : 0);

function textoPorcentaje(parte) {
  return parte > 0 && parte < PARTE_MINIMA_ESCRITA
    ? t('administraciones.menosDeUno')
    : Presentacion.formatearPorcentaje(parte);
}

const textoImporte = importe => Presentacion.importeAbreviado(importe, formatearImporte(importe));
const textoContratos = contratos => t('anios.contratos', { count: contratos });

/** @returns {string} La frase con las cifras de todos los bloques */
function textoFrase() {
  const { contratos, importe, organismos } = estado.resumen;
  return t('administraciones.frase', {
    contratos: textoContratos(contratos),
    importe: textoImporte(importe),
    organismos: t('administraciones.numOrganismos', { count: organismos }),
    periodo: DatosCAM.textoAnios(estado.entradas.map(entrada => entrada.anio), DatosCAM.CLAVES_PERIODO),
  });
}

/** @returns {string} Lo que dice del mayor bloque por el criterio elegido */
function textoDestacado(mayor) {
  return t('administraciones.destacado.' + estado.criterio, {
    nombre: textoBloque(mayor, 'nombre'),
    contratos: textoPorcentaje(parteDe(mayor.contratos, estado.resumen.contratos)),
    importe: textoPorcentaje(parteDe(mayor.importe, estado.resumen.importe)),
  });
}

/** Pinta los botones del criterio, la barra, la leyenda y la frase destacada. */
function pintarReparto() {
  const abierto = bloqueAbierto();
  const bloques = ordenar(estado.resumen.bloques, estado.criterio);
  const { campo } = CRITERIOS.find(criterio => criterio.id === estado.criterio);
  const total = estado.resumen[campo];
  const atributos = bloque => ' type="button" data-bloque="' + bloque.id + '" aria-pressed="' + (bloque === abierto) + '"';

  elemento('adm-criterios').innerHTML = CRITERIOS.map(criterio =>
    '<button type="button" data-criterio="' + criterio.id + '" aria-pressed="' + (criterio.id === estado.criterio) + '">' +
    esc(t('administraciones.criterios.' + criterio.id)) + '</button>').join('');

  elemento('adm-reparto').innerHTML = bloques.map(bloque => {
    const parte = parteDe(bloque[campo], total);
    const porcentaje = textoPorcentaje(parte);
    return '<button class="' + PREFIJO_CLASE_COLOR + bloque.id + '"' + atributos(bloque) +
      ' style="flex-grow:' + parte.toFixed(4) + '" aria-label="' +
      esc(t('administraciones.bloqueAria', { nombre: textoBloque(bloque, 'nombre'), porcentaje })) + '">' +
      (parte >= PARTE_MINIMA_EN_BARRA ? '<span>' + esc(porcentaje) + '</span>' : '') + '</button>';
  }).join('');

  elemento('adm-leyenda').innerHTML = bloques.map(bloque =>
    '<li class="' + PREFIJO_CLASE_COLOR + bloque.id + '"><button' + atributos(bloque) + '>' +
    '<span class="reparto-porcentaje">' + esc(textoPorcentaje(parteDe(bloque[campo], total))) + '</span>' +
    '<span>' + esc(textoBloque(bloque, 'nombre')) + '</span>' +
    '<span class="reparto-cifras">' + esc(textoContratos(bloque.contratos) + ' · ' + textoImporte(bloque.importe)) + '</span>' +
    '<span class="reparto-ver">' +
      esc(t(bloque === abierto ? 'administraciones.desgloseAbajo' : 'administraciones.verDesglose')) + '</span>' +
    '</button></li>').join('');

  elemento('adm-destacado').textContent = textoDestacado(bloques[0]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Desglose
// ─────────────────────────────────────────────────────────────────────────────

/** @returns {string} HTML de las filas, con la barra proporcional al criterio */
function htmlFilas(filas, vista, campo, maximo) {
  return filas.map((fila, i) =>
    '<tr>' +
    '<td class="adm-col-pos">' + (i + 1) + '</td>' +
    '<td><a href="' + esc(vista.url(fila.nombre)) + '">' + esc(fila.nombre) + '</a></td>' +
    '<td class="adm-col-barra" aria-hidden="true"><div class="adm-barra"><span style="width:' +
      (parteDe(fila[campo], maximo) * 100).toFixed(1) + '%"></span></div></td>' +
    '<td class="adm-col-cifra adm-col-contratos">' + formatearNumero(fila.contratos) + '</td>' +
    '<td class="adm-col-cifra adm-col-importe" title="' + esc(formatearImporte(fila.importe)) + '">' +
      esc(textoImporte(fila.importe)) + '</td>' +
    '</tr>').join('');
}

/** @returns {string} HTML de la cabecera del desglose y, si hay varias, de sus formas de agrupar */
function htmlCabecera(bloque, vistas, vista, total) {
  const conmutador = vistas.length < 2 ? '' :
    '<div class="adm-vistas">' +
      '<div class="conmutador" role="group" aria-label="' + esc(t('administraciones.vistasAria')) + '">' +
        vistas.map(otra => '<button type="button" data-vista="' + otra.id + '" aria-pressed="' + (otra === vista) + '">' +
          esc(t('administraciones.vistas.' + otra.id)) + '</button>').join('') +
      '</div>' +
      (vista.nota ? '<span>' + esc(t(vista.nota)) + '</span>' : '') +
    '</div>';
  return '<p class="antetitulo">' + esc(t('administraciones.desglose')) + '</p>' +
    '<h3>' + esc(textoBloque(bloque, 'nombre')) + '</h3>' +
    '<p class="adm-desglose-descripcion">' + esc(textoBloque(bloque, 'descripcion')) +
      (total === null ? '' : ' · ' + esc(t(vista.recuento, { count: total }))) + '</p>' +
    conmutador;
}

/** @returns {string} HTML de la tabla y del botón para ver más */
function htmlTabla(bloque, vista, filas) {
  const { campo } = CRITERIOS.find(criterio => criterio.id === estado.criterio);
  const faltan = filas.length - estado.mostrados;
  const columnas = [
    { clase: 'adm-col-pos', texto: '#', etiqueta: t('administraciones.colPosicion') },
    { clase: '', texto: t(vista.columna) },
    { clase: 'adm-col-barra', texto: '' },
    { clase: 'adm-col-cifra adm-col-contratos', texto: t('comun.contratos') },
    { clase: 'adm-col-cifra adm-col-importe', texto: t('administraciones.colAdjudicado') },
  ];
  const cabeceras = columnas.map(({ clase, texto, etiqueta }) => (texto
    ? '<th scope="col" class="' + clase + '"' + (etiqueta ? ' aria-label="' + esc(etiqueta) + '"' : '') + '>' + esc(texto) + '</th>'
    : '<td class="' + clase + '" aria-hidden="true"></td>')).join('');
  return '<table class="adm-tabla ' + PREFIJO_CLASE_CRITERIO + estado.criterio + '">' +
    '<caption class="sr-only">' + esc(t('administraciones.tablaCaption', {
      nombre: textoBloque(bloque, 'nombre'), criterio: t('administraciones.criterios.' + estado.criterio),
    })) + '</caption>' +
    '<thead><tr>' + cabeceras + '</tr></thead>' +
    '<tbody>' + htmlFilas(filas.slice(0, estado.mostrados), vista, campo, filas[0]?.[campo]) + '</tbody>' +
    '</table>' +
    (faltan > 0
      ? '<p class="adm-mas"><button type="button" class="btn" data-ver-mas>' + esc(t('administraciones.verMas', {
        count: Math.min(TAMANO_PAGINA, faltan), faltan: formatearNumero(faltan),
      })) + '</button></p>'
      : '');
}

// Número del último desglose pedido: si mientras llegan sus filas se pide otro,
// la respuesta ya no vale
let ultimoDesglose = 0;

/** Pinta el desglose del bloque abierto. */
async function pintarDesglose() {
  const peticion = ++ultimoDesglose;
  const contenedor = elemento('adm-desglose');
  const bloque = bloqueAbierto();
  const vistas = Object.values(VISTAS).filter(vista => vista.disponible(administracionDelBloque(bloque)));
  const vista = vistas.find(otra => otra.id === estado.vista) ?? vistas[0];
  let filas;
  try {
    filas = ordenar(await vista.filas(bloque), estado.criterio);
  } catch (err) {
    console.error(err);
    if (peticion !== ultimoDesglose) return;
    contenedor.innerHTML = htmlCabecera(bloque, vistas, vista, null) +
      '<p role="alert">' + esc(t('comun.errorCargaDatos')) + '</p>';
    return;
  }
  if (peticion !== ultimoDesglose) return;
  contenedor.innerHTML = htmlCabecera(bloque, vistas, vista, filas.length) + htmlTabla(bloque, vista, filas);
}

/** Pinta la pestaña con el resumen. */
function pintar() {
  elemento('adm-frase').textContent = textoFrase();
  elemento('adm-cobertura').textContent = DatosCAM.textoAvisoCobertura(estado.menoresDesde);
  elemento('adm-vista').hidden = false;
  pintarReparto();
  return pintarDesglose();
}

// ─────────────────────────────────────────────────────────────────────────────
// Eventos
// ─────────────────────────────────────────────────────────────────────────────

/** Cambia lo que se ve y devuelve el foco al botón equivalente, que se ha repintado. */
async function cambiar(cambios, contenedor, selectorFoco) {
  Object.assign(estado, cambios);
  pintarReparto();
  await pintarDesglose();
  contenedor.querySelector(selectorFoco)?.focus({ preventScroll: true });
}

// Qué hace cada botón de la pestaña, por el atributo que lo distingue
const ACCIONES = Object.freeze([
  {
    atributo: 'data-criterio',
    ejecutar: (criterio, contenedor) =>
      cambiar({ criterio }, contenedor, '[data-criterio="' + criterio + '"]'),
  },
  {
    atributo: 'data-bloque',
    ejecutar: async (bloque, contenedor) => {
      await cambiar({ bloque, vista: null, mostrados: TAMANO_PAGINA }, contenedor, '[data-bloque="' + bloque + '"]');
      elemento('adm-desglose').scrollIntoView({ block: 'start' });
    },
  },
  {
    atributo: 'data-vista',
    ejecutar: (vista, contenedor) =>
      cambiar({ vista, mostrados: TAMANO_PAGINA }, contenedor, '[data-vista="' + vista + '"]'),
  },
  {
    atributo: 'data-ver-mas',
    ejecutar: async () => {
      const primeraNueva = estado.mostrados;
      estado.mostrados += TAMANO_PAGINA;
      await pintarDesglose();
      elemento('adm-desglose').querySelectorAll('tbody a')[primeraNueva]?.focus();
    },
  },
]);

function inicializarAcciones() {
  panelDe(PESTANA_ADMINISTRACIONES).addEventListener('click', e => {
    for (const { atributo, ejecutar } of ACCIONES) {
      const boton = e.target.closest('button[' + atributo + ']');
      if (!boton) continue;
      ejecutar(boton.getAttribute(atributo), boton.closest('[id]'));
      return;
    }
  });
}

window.Administraciones = Object.freeze({
  prepararDatos,
  mostrarAnios,
  mostrarCargando,
  mostrarError,
});

document.addEventListener('DOMContentLoaded', () => {
  inicializarPestanas();
  inicializarAcciones();
});

})();
