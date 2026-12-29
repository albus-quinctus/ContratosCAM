/**
 * src/web/js/datos-pagina.js
 *
 * Página de datos (datos.html): la tabla de descargas por año y la fecha de
 * corte, del índice que genera scripts/build-web.js; la cita sugerida y el
 * diccionario de las columnas del CSV (Comun.CAMPOS_CSV).
 */

;(function () {
'use strict';

const { t, formatearNumero, urlRaiz } = window.I18n;
const DatosCAM = window.DatosCAM;
const { CAMPOS_CSV, PREFIJO_CLAVE_COLUMNA, textoFechaDatos } = window.Comun;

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

async function init() {
  const [descargas] = await Promise.all([DatosCAM.cargarDescargas(), window.I18n.listo]);
  pintarDiccionario();
  pintarFechaYCita(descargas);
  pintarDescargas(descargas);
}

document.addEventListener('DOMContentLoaded', init);

})();
