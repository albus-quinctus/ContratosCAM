/**
 * src/web/js/buscador-ayuntamiento.js
 *
 * «Busca tu ayuntamiento», en la portada y en la ficha: un campo que sugiere
 * los municipios con ficha y lleva a la de su ayuntamiento. No distingue
 * mayúsculas, tildes ni guiones y basta con parte del nombre; si casan varios,
 * los enlaza para elegir.
 */

;(function () {
'use strict';

const { t } = window.I18n;
const { EstadoUrl, DatosCAM } = window;
const { normalizarTexto } = window.Comun;

/** @returns {string} El nombre como se compara */
const comparable = texto => normalizarTexto(texto).replace(/[\s-]+/g, ' ').trim();

/**
 * @param {string[]} municipios
 * @param {string} busqueda
 * @returns {string[]} El que se llama justo así o, si ninguno, los que contienen la búsqueda
 */
function coincidentes(municipios, busqueda) {
  const buscado = comparable(busqueda);
  if (!buscado) return [];
  const exacto = municipios.find(municipio => comparable(municipio) === buscado);
  return exacto ? [exacto] : municipios.filter(municipio => comparable(municipio).includes(buscado));
}

/** @returns {HTMLAnchorElement} */
function enlaceA(municipio) {
  const enlace = document.createElement('a');
  enlace.href = EstadoUrl.urlAyuntamiento(municipio);
  enlace.textContent = municipio;
  return enlace;
}

async function init() {
  const formulario = document.getElementById('form-ayuntamiento');
  const campo = document.getElementById('input-ayuntamiento');
  const resultado = document.getElementById('resultado-ayuntamiento');
  const pedidos = Promise.all([DatosCAM.cargarMunicipios(), window.I18n.listo]).then(([municipios]) => municipios);

  formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    if (!comparable(campo.value)) return;
    let municipios;
    try {
      municipios = await pedidos;
    } catch (err) {
      console.error(err);
      resultado.textContent = t('ayuntamiento.error');
      return;
    }
    const encontrados = coincidentes(municipios, campo.value);
    if (encontrados.length === 1) {
      location.assign(EstadoUrl.urlAyuntamiento(encontrados[0]));
    } else if (encontrados.length === 0) {
      resultado.textContent = t('ayuntamiento.ninguno');
    } else {
      resultado.replaceChildren(t('ayuntamiento.varios') + ' ', ...encontrados.map(enlaceA));
    }
  });
  campo.addEventListener('input', () => resultado.replaceChildren());

  try {
    document.getElementById('lista-municipios').replaceChildren(...(await pedidos).map(municipio => {
      const opcion = document.createElement('option');
      opcion.value = municipio;
      return opcion;
    }));
  } catch (err) {
    // Al enviar el formulario se avisa
    console.error(err);
  }
}

document.addEventListener('DOMContentLoaded', init);

})();
