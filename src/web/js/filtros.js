/**
 * src/web/js/filtros.js
 *
 * Selectores de filtro compartidos por index.html (app.js) y ranking.html
 * (ranking.js): etiquetas legibles de los valores del ETL (tipo,
 * procedimiento y categoría de organismo) y relleno de los <select>.
 */

;(function () {
'use strict';

const { t, locale } = window.I18n;
const { compararTextos } = window.CalculosCAM;

// Categoría de los contratos cuyo organismo no está clasificado (la misma que asigna el ETL)
const CATEGORIA_SIN_CLASIFICAR = 'otros';

// Campo del contrato → sección de locales/*.json con las etiquetas de sus valores
const ESPACIO_ETIQUETAS = Object.freeze({
  tipo: 'tipos',
  procedimiento: 'procedimientos',
  categoria_organismo: 'categorias',
});

/**
 * Etiqueta legible del valor de un campo del contrato (locales/*.json).
 * Si el valor no tiene traducción se muestra tal cual.
 * @param {string} campo - Clave de ESPACIO_ETIQUETAS
 * @param {string} valor
 * @returns {string}
 */
function etiquetaValor(campo, valor) {
  return t(ESPACIO_ETIQUETAS[campo] + '.' + valor, { defaultValue: valor });
}

/**
 * Etiqueta legible de una categoría de organismo.
 * @param {string} cat
 * @returns {string}
 */
function etiquetaCategoria(cat) {
  return etiquetaValor('categoria_organismo', cat);
}

/**
 * Valores distintos (no vacíos) de un campo, ordenados.
 * @param {object[]} contratos
 * @param {string} campo
 * @returns {string[]}
 */
function valoresUnicos(contratos, campo) {
  return [...new Set(contratos.map(c => c[campo]).filter(Boolean))].sort();
}

/**
 * Deja el <select> solo con su primera opción («Todos…»).
 * @param {HTMLSelectElement} select
 */
function vaciarSelect(select) {
  const primera = select.querySelector('option');
  select.innerHTML = '';
  select.appendChild(primera);
}

/**
 * Añade opciones a un <select> o a un <optgroup> de una sola vez.
 * @param {HTMLElement} destino
 * @param {Array<{valor: string, texto: string}>} opciones
 */
function agregarOpciones(destino, opciones) {
  const fragmento = document.createDocumentFragment();
  for (const { valor, texto } of opciones) {
    const opt = document.createElement('option');
    opt.value = valor;
    opt.textContent = texto;
    fragmento.appendChild(opt);
  }
  destino.appendChild(fragmento);
}

/** @returns {Array<{valor: string, texto: string}>} Opciones de unos organismos, en orden alfabético */
function opcionesOrganismos(organismos) {
  return [...organismos].sort(compararTextos).map(org => ({ valor: org, texto: org }));
}

/**
 * Puebla un <select> con los valores dados. Con `etiqueta`, el texto de cada
 * opción es la etiqueta y las opciones se ordenan por ella.
 * @param {string} id
 * @param {string[]} valores
 * @param {(valor: string) => string} [etiqueta]
 */
function poblarSelect(id, valores, etiqueta) {
  const select = document.getElementById(id);
  vaciarSelect(select);
  const opciones = valores.map(valor => ({ valor, texto: etiqueta ? etiqueta(valor) : valor }));
  if (etiqueta) opciones.sort((a, b) => a.texto.localeCompare(b.texto, locale));
  agregarOpciones(select, opciones);
}

/**
 * Categorías ordenadas por su etiqueta, con la de sin clasificar al final.
 * @param {string[]} categorias
 * @returns {string[]}
 */
function ordenarCategorias(categorias) {
  const ordenadas = categorias
    .filter(k => k !== CATEGORIA_SIN_CLASIFICAR)
    .sort((a, b) => etiquetaCategoria(a).localeCompare(etiquetaCategoria(b), locale));
  if (categorias.includes(CATEGORIA_SIN_CLASIFICAR)) ordenadas.push(CATEGORIA_SIN_CLASIFICAR);
  return ordenadas;
}

/**
 * Puebla el selector de organismos con optgroups agrupados por categoría.
 * @param {object[]} contratos
 */
function poblarSelectOrganismoConOptgroup(contratos) {
  const select = document.getElementById('filtro-organismo');
  vaciarSelect(select);

  const mapaCat = {};
  for (const c of contratos) {
    if (!c.organismo) continue;
    const cat = c.categoria_organismo || CATEGORIA_SIN_CLASIFICAR;
    if (!mapaCat[cat]) mapaCat[cat] = new Set();
    mapaCat[cat].add(c.organismo);
  }

  const grupos = document.createDocumentFragment();
  for (const cat of ordenarCategorias(Object.keys(mapaCat))) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = etiquetaCategoria(cat);
    agregarOpciones(optgroup, opcionesOrganismos(mapaCat[cat]));
    grupos.appendChild(optgroup);
  }
  select.appendChild(grupos);
}

/**
 * Puebla el selector de categorías con las presentes en los contratos, cada
 * una con el número de contratos que tiene.
 * @param {object[]} contratos
 */
function poblarSelectCategoria(contratos) {
  const select = document.getElementById('filtro-categoria');
  vaciarSelect(select);

  const conteo = {};
  for (const c of contratos) {
    const cat = c.categoria_organismo || CATEGORIA_SIN_CLASIFICAR;
    conteo[cat] = (conteo[cat] || 0) + 1;
  }

  agregarOpciones(select, ordenarCategorias(Object.keys(conteo))
    .map(cat => ({ valor: cat, texto: etiquetaCategoria(cat) + ' (' + conteo[cat] + ')' })));
}

/**
 * Filtra el selector de organismos cuando se selecciona una categoría. Sin
 * categoría, muestra todos los organismos agrupados.
 * @param {object[]} contratos
 * @param {string} categoriaSeleccionada
 */
function filtrarOrganismosPorCategoria(contratos, categoriaSeleccionada) {
  if (!categoriaSeleccionada) {
    poblarSelectOrganismoConOptgroup(contratos);
    return;
  }
  const select = document.getElementById('filtro-organismo');
  const valorActual = select.value;
  vaciarSelect(select);

  const organismos = new Set();
  for (const c of contratos) {
    if (c.organismo && (c.categoria_organismo || CATEGORIA_SIN_CLASIFICAR) === categoriaSeleccionada) {
      organismos.add(c.organismo);
    }
  }
  agregarOpciones(select, opcionesOrganismos(organismos));

  // Si el valor anterior ya no existe en las opciones, resetear
  if (valorActual && !select.querySelector('option[value="' + CSS.escape(valorActual) + '"]')) {
    select.value = '';
  }
}

/**
 * Avisa de los filtros que se han quitado porque ya no hay contratos con su
 * valor en los años elegidos. Sin filtros quitados, oculta el aviso.
 * @param {Array<{id: string, texto: string}>} perdidos
 */
function avisarFiltrosQuitados(perdidos) {
  const aviso = document.getElementById('aviso-filtros');
  const lista = perdidos
    .filter(({ texto }) => texto)
    .map(({ id, texto }) => document.querySelector('label[for="' + id + '"]').textContent + ': ' + texto);
  aviso.textContent = lista.length > 0 ? t('filtros.quitados', { count: lista.length, lista: lista.join('; ') }) : '';
  aviso.hidden = lista.length === 0;
}

/**
 * Repuebla unos selectores conservando lo elegido; avisa de lo que ya no existe.
 * @param {string[]} ids - Ids de los <select>
 * @param {(valores: Map<string, {valor: string, texto: string}>) => void} repoblar - Recibe la elección anterior
 */
function repoblarConservando(ids, repoblar) {
  const valores = DatosCAM.leerValores(ids);
  repoblar(valores);
  avisarFiltrosQuitados(DatosCAM.restaurarValores(valores));
}

/**
 * Si hay búsqueda o fechas y quedan años sin marcar, añade al aviso de «sin
 * resultados» una pista y un botón para buscar en todos los años.
 * @param {Element} contenedor - El .empty-state
 * @param {string[]} idsCampos - Campos que solo buscan en los años marcados
 */
function sugerirTodosLosAnios(contenedor, idsCampos) {
  const hayCampo = idsCampos.some(id => document.getElementById(id).value);
  const hayAniosSinMarcar = document.querySelector('#selector-anios-casillas input:not(:checked)') !== null;
  if (!hayCampo || !hayAniosSinMarcar) return;
  const pista = document.createElement('p');
  pista.textContent = t('comun.fueraDeAnios');
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'btn btn--secondary btn--sm';
  boton.textContent = t('comun.buscarTodosAnios');
  boton.addEventListener('click', () => document.getElementById('btn-todos-anios').click());
  contenedor.append(pista, boton);
}

window.Filtros = Object.freeze({
  CATEGORIA_SIN_CLASIFICAR,
  etiquetaValor,
  etiquetaCategoria,
  valoresUnicos,
  agregarOpciones,
  poblarSelect,
  poblarSelectOrganismoConOptgroup,
  poblarSelectCategoria,
  filtrarOrganismosPorCategoria,
  avisarFiltrosQuitados,
  repoblarConservando,
  sugerirTodosLosAnios,
});

})();
