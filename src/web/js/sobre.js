/**
 * src/web/js/sobre.js
 *
 * Tabla de completitud de sobre.html: en cuántos contratos consta cada dato,
 * en total o en un año, y cuántos adjudicados no tienen NIF. Las cifras las
 * genera scripts/build-web.js (completitud.json). Y los umbrales para publicar
 * los indicadores en su metodología.
 */

;(function () {
'use strict';

const { t, formatearNumero } = window.I18n;
const DatosCAM = window.DatosCAM;
const { COBERTURA_MINIMA_PCT, MINIMO_CONTRATOS_EVALUABLES } = window.CalculosCAM;

const FORMATO_PORCENTAJE = Object.freeze({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
// completitud.json da los porcentajes sobre 100; Intl los espera sobre 1
const BASE_PORCENTAJE = 100;
const FORMATO_UMBRAL = Object.freeze({ style: 'percent', maximumFractionDigits: 0 });

const textoPorcentaje = pct => formatearNumero(pct / BASE_PORCENTAJE, FORMATO_PORCENTAJE);

function crearCelda(etiqueta, texto) {
  const celda = document.createElement(etiqueta);
  celda.textContent = texto;
  return celda;
}

/**
 * Fila de un dato: su nombre, en cuántos contratos consta y qué porcentaje son.
 * @param {string} campo
 * @param {{ contratos: number, campos: object }} ambito
 * @param {boolean} pendiente - Se completará al volver a cargar los datos
 * @returns {HTMLTableRowElement}
 */
function crearFila(campo, ambito, pendiente) {
  const { count, pct } = ambito.campos[campo];
  const nombre = crearCelda('th', t('completitud.campos.' + campo));
  nombre.scope = 'row';
  if (pendiente) nombre.append(' (' + t('completitud.pendiente') + ')');
  const fila = document.createElement('tr');
  fila.append(
    nombre,
    crearCelda('td', t('completitud.nDeM', { n: formatearNumero(count), m: formatearNumero(ambito.contratos) })),
    crearCelda('td', textoPorcentaje(pct)),
  );
  return fila;
}

function pintar(datos, ambito) {
  document.querySelector('#tabla-completitud tbody').replaceChildren(
    ...datos.tabla.map(campo => crearFila(campo, ambito, datos.pendientes.includes(campo))));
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

/** Escribe el aviso de cobertura; sin índice se queda el texto general. */
async function mostrarAvisoCobertura() {
  try {
    const [{ indice }] = await Promise.all([DatosCAM.cargarIndice(), window.I18n.listo]);
    document.getElementById('aviso-cobertura').textContent = DatosCAM.textoAvisoCobertura(indice.menoresDesde);
  } catch (err) {
    console.error(err);
  }
}

async function init() {
  window.I18n.listo.then(mostrarUmbrales);
  mostrarAvisoCobertura();
  const [datos] = await Promise.all([DatosCAM.cargarCompletitud(), window.I18n.listo]);
  if (datos) montar(datos);
  else document.getElementById('nif-completitud').textContent = t('completitud.errorCarga');
}

document.addEventListener('DOMContentLoaded', init);

})();
