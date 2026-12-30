/**
 * src/web/js/datos-pagina.js
 *
 * Página de datos y metodología (datos.html): la tabla de descargas por año y
 * la fecha de corte, del índice que genera scripts/build-web.js; la cita
 * sugerida y el diccionario de las columnas del CSV (Comun.CAMPOS_CSV); la
 * tabla de completitud (en cuántos contratos consta cada dato, en total o en un
 * año, de completitud.json), la cobertura y el periodo de los datos, los
 * umbrales para publicar los indicadores y el botón de avisos.
 */

;(function () {
'use strict';

const { t, formatearNumero, urlRaiz } = window.I18n;
const DatosCAM = window.DatosCAM;
const { COBERTURA_MINIMA_PCT, MINIMO_CONTRATOS_EVALUABLES } = window.CalculosCAM;
const { CAMPOS_CSV, PREFIJO_CLAVE_COLUMNA, textoFechaDatos, prepararAvisos } = window.Comun;

const FORMATO_PORCENTAJE = Object.freeze({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
// completitud.json da los porcentajes sobre 100; Intl los espera sobre 1
const BASE_PORCENTAJE = 100;
const FORMATO_UMBRAL = Object.freeze({ style: 'percent', maximumFractionDigits: 0 });

const textoPorcentaje = pct => formatearNumero(pct / BASE_PORCENTAJE, FORMATO_PORCENTAJE);

// Unidades de los tamaños, de mayor a menor: se usa la primera que se alcanza
const UNIDADES_TAMANO = Object.freeze([
  { bytes: 1024 * 1024, unidad: 'megabyte' },
  { bytes: 1024, unidad: 'kilobyte' },
  { bytes: 1, unidad: 'byte' },
]);

// Ficheros descargables de cada año, en el orden de las columnas de la tabla.
// `clave`: la del índice de descargas
const FORMATOS = Object.freeze([
  { clave: 'csv', nombre: 'CSV' },
  { clave: 'json', nombre: 'JSON' },
]);

function textoTamano(bytes) {
  const { bytes: tamanoUnidad, unidad } =
    UNIDADES_TAMANO.find(u => bytes >= u.bytes) ?? UNIDADES_TAMANO[UNIDADES_TAMANO.length - 1];
  return formatearNumero(bytes / tamanoUnidad, { style: 'unit', unit: unidad, maximumFractionDigits: 1 });
}

function crearCelda(etiqueta, ...contenido) {
  const celda = document.createElement(etiqueta);
  celda.append(...contenido);
  return celda;
}

/** Fila cuya primera celda es su encabezado. */
function crearFila(encabezado, ...celdas) {
  const th = crearCelda('th', encabezado);
  th.scope = 'row';
  const fila = document.createElement('tr');
  fila.append(th, ...celdas);
  return fila;
}

function crearEnlace({ ruta, bytes }, formato) {
  const enlace = document.createElement('a');
  enlace.href = urlRaiz + ruta;
  enlace.download = '';
  enlace.textContent = t('datos.descargar', { formato, tamano: textoTamano(bytes) });
  return enlace;
}

function filaDescarga(entrada) {
  return crearFila(
    entrada.anio || t('anios.sinFecha'),
    crearCelda('td', formatearNumero(entrada.filas)),
    ...FORMATOS.map(({ clave, nombre }) => crearCelda('td', crearEnlace(entrada[clave], nombre))),
  );
}

function pintarDiccionario() {
  document.querySelector('#tabla-diccionario tbody').replaceChildren(...CAMPOS_CSV.map(campo => {
    const nombre = document.createElement('code');
    nombre.textContent = campo;
    return crearFila(nombre, crearCelda('td', t(PREFIJO_CLAVE_COLUMNA + campo)));
  }));
}

/**
 * Fecha de corte y cita sugerida, con la URL pública de la página (su og:url).
 * @param {object|null} descargas - Índice de las descargas
 */
function pintarFechaYCita(descargas) {
  const fecha = textoFechaDatos(descargas);
  const url = document.querySelector('meta[property="og:url"]').content;
  document.getElementById('fecha-corte').textContent = fecha
    ? t('datos.fechaCorte', { fecha }) : t('datos.fechaDesconocida');
  document.getElementById('cita-sugerida').textContent = fecha
    ? t('datos.cita', { fecha, url }) : t('datos.citaSinFecha', { url });
}

function pintarDescargas(descargas) {
  const estado = document.getElementById('estado-descargas');
  if (!descargas) {
    estado.textContent = t('datos.errorCarga');
    return;
  }
  estado.hidden = true;
  document.querySelector('#tabla-descargas tbody').replaceChildren(...descargas.archivos.map(filaDescarga));
}

/**
 * Fila de un dato: su nombre, en cuántos contratos consta y qué porcentaje son.
 * @param {string} campo
 * @param {{ contratos: number, campos: object }} ambito
 * @param {boolean} pendiente - Se completará al volver a cargar los datos
 * @returns {HTMLTableRowElement}
 */
function filaCompletitud(campo, ambito, pendiente) {
  const { count, pct } = ambito.campos[campo];
  const nombre = t('completitud.campos.' + campo);
  return crearFila(
    pendiente ? nombre + ' (' + t('completitud.pendiente') + ')' : nombre,
    crearCelda('td', t('completitud.nDeM', { n: formatearNumero(count), m: formatearNumero(ambito.contratos) })),
    crearCelda('td', textoPorcentaje(pct)),
  );
}

function pintar(datos, ambito) {
  document.querySelector('#tabla-completitud tbody').replaceChildren(
    ...datos.tabla.map(campo => filaCompletitud(campo, ambito, datos.pendientes.includes(campo))));
  const { adjudicados, sinNif, pct } = ambito.nif;
  document.getElementById('nif-completitud').textContent = t('completitud.nif', {
    sinNif: formatearNumero(sinNif),
    adjudicados: formatearNumero(adjudicados),
    pct: textoPorcentaje(pct),
  });
}

/** Monta el selector de año (el total y cada año) y pinta el total. */
function montar(datos) {
  const ambitos = [
    { etiqueta: t('completitud.anioTodos'), ...datos.total },
    ...datos.porAnio.map(entrada => ({ etiqueta: entrada.anio || t('anios.sinFecha'), ...entrada })),
  ];
  const selector = document.getElementById('anio-completitud');
  selector.replaceChildren(...ambitos.map(({ etiqueta }, i) => new Option(etiqueta, i)));
  selector.addEventListener('change', () => pintar(datos, ambitos[selector.selectedIndex]));
  selector.disabled = false;
  pintar(datos, ambitos[0]);
}

function mostrarUmbrales() {
  document.getElementById('umbral-indicadores').textContent = t('indicadores.umbral', {
    umbral: formatearNumero(COBERTURA_MINIMA_PCT / BASE_PORCENTAJE, FORMATO_UMBRAL),
    minimo: formatearNumero(MINIMO_CONTRATOS_EVALUABLES),
  });
}

/**
 * Escribe el aviso de cobertura y el periodo de los datos; sin índice se queda
 * el texto general.
 */
async function mostrarAvisoCobertura() {
  try {
    const [{ indice }] = await Promise.all([DatosCAM.cargarIndice(), window.I18n.listo]);
    document.getElementById('aviso-cobertura').textContent = DatosCAM.textoAvisoCobertura(indice.menoresDesde);
    DatosCAM.mostrarPeriodo(indice);
  } catch (err) {
    console.error(err);
  }
}

async function mostrarDescargas() {
  const [descargas] = await Promise.all([DatosCAM.cargarDescargas(), window.I18n.listo]);
  pintarDiccionario();
  pintarFechaYCita(descargas);
  pintarDescargas(descargas);
}

/** El botón de avisos del feed con todos los contratos nuevos. */
async function mostrarAvisos() {
  await window.I18n.listo;
  prepararAvisos(document.getElementById('avisos-contratos'),
    { titulo: t('avisos.tituloGeneral'), url: DatosCAM.URL_FEED_GLOBAL });
}

async function mostrarCompletitud() {
  const [datos] = await Promise.all([DatosCAM.cargarCompletitud(), window.I18n.listo]);
  if (datos) montar(datos);
  else document.getElementById('nif-completitud').textContent = t('completitud.errorCarga');
}

// Lo que hace quien se desplaza por la página o elige dónde mirar
const EVENTOS_DESPLAZAMIENTO = Object.freeze(['wheel', 'touchstart', 'pointerdown', 'keydown']);

/** @returns {() => boolean} Si el usuario ha interactuado desde esta llamada */
function vigilarDesplazamiento() {
  let desplazado = false;
  for (const evento of EVENTOS_DESPLAZAMIENTO) {
    addEventListener(evento, () => { desplazado = true; }, { once: true, passive: true });
  }
  return () => desplazado;
}

/**
 * Vuelve al apartado de la URL: lo que se pinta por encima de él al cargar los
 * datos lo desplaza de donde lo dejó el navegador.
 */
function irAlAncla() {
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

async function init() {
  const usuarioDesplazado = vigilarDesplazamiento();
  window.I18n.listo.then(mostrarUmbrales);
  await Promise.all([mostrarDescargas(), mostrarCompletitud(), mostrarAvisoCobertura(), mostrarAvisos()]);
  if (!usuarioDesplazado()) irAlAncla();
}

document.addEventListener('DOMContentLoaded', init);

})();
