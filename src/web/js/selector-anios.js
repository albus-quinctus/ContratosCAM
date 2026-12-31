/**
 * src/web/js/selector-anios.js
 *
 * Selector de los años cargados, compartido por index.html y ranking.html: un
 * botón que dice qué años se ven y un panel de altura fija con atajos, una
 * barra por año (tan alta como sus contratos) y un deslizador «desde – hasta».
 *
 * La barra de cada año es la etiqueta de su casilla, y las casillas son la
 * fuente de verdad de lo que hay marcado. Las barras y el deslizador solo
 * cambian la selección pendiente, que se aplica con «Ver contratos»; los atajos
 * se aplican al pulsarlos. Cerrar el panel de otra forma (Escape o el propio
 * botón) recupera la selección aplicada.
 */

;(function () {
'use strict';

const SELECTOR_CONTENEDOR = '.selector-anios';
const ID_CASILLAS = 'selector-anios-casillas';
const ID_PANEL = 'anios-panel';
const ID_BOTON_TODOS = 'btn-todos-anios';
// Lo que necesita los listados, para desactivarlo mientras no llegan
const CONTROLES = ['input', '.anios-atajo', '.anios-ver']
  .map(control => SELECTOR_CONTENEDOR + ' ' + control).join(', ');
const TECLA_CANCELAR = 'Escape';
// Alto en píxeles de la barra del año con más contratos y de la más baja
const ALTO_BARRA_MAXIMO = 96;
const ALTO_BARRA_MINIMO = 3;
// Años del atajo que abarca más que el periodo por defecto
const ULTIMOS_AMPLIADO = 5;
const SEPARADOR_SUELTOS = ', ';
const SIN_EXTREMO = '—';

// Atajos, en el orden en que se ven. `conAnio` va del año más antiguo al más reciente
const ATAJOS = Object.freeze([
  { clave: 'anios.esteAnio', elegir: ({ conAnio }) => conAnio.slice(-1) },
  { clave: 'anios.ultimos', elegir: ({ porDefecto }) => porDefecto },
  { clave: 'anios.ultimos', elegir: ({ conAnio }) => conAnio.slice(-ULTIMOS_AMPLIADO) },
  { id: ID_BOTON_TODOS, clave: 'anios.todos', elegir: ({ entradas }) => entradas },
]);

// Los dos extremos del deslizador
const EXTREMOS = Object.freeze(['anios.desde', 'anios.hasta']);

// Selector montado en la página
let montado = null;

/**
 * @param {string} etiqueta
 * @param {Object<string, *>} [propiedades]
 * @param {Array<Node|string>} [hijos]
 * @returns {HTMLElement}
 */
function crear(etiqueta, propiedades = {}, hijos = []) {
  const elemento = Object.assign(document.createElement(etiqueta), propiedades);
  elemento.append(...hijos);
  return elemento;
}

/** @returns {boolean} Si dos listas de entradas del índice tienen las mismas */
const mismas = (unas, otras) => unas.length === otras.length && unas.every(entrada => otras.includes(entrada));

/**
 * Monta el selector en su contenedor, con los años por defecto marcados.
 * Requiere las traducciones cargadas (window.I18n.listo).
 * @param {{ archivos: Array<{archivo: string, anio: string|null, total: number}> }} indice
 * @param {object} opciones
 * @param {object[]} opciones.porDefecto - Entradas marcadas al empezar
 * @param {number} opciones.maxEnumerados - Años sueltos que se nombran en el botón
 * @param {(marcadas: object[]) => Promise<boolean>} opciones.alAplicar - Carga la
 *   selección; resuelve a false si falla
 * @returns {object[]} Entradas marcadas
 */
function montar(indice, { porDefecto, maxEnumerados, alAplicar }) {
  const { t } = window.I18n;
  const contenedor = document.querySelector(SELECTOR_CONTENEDOR);
  // El índice va del año más reciente al más antiguo; las barras, al revés
  const entradas = [...indice.archivos].reverse();
  const conAnio = entradas.filter(entrada => entrada.anio);
  const grupos = { entradas, conAnio, porDefecto };
  const nombre = entrada => entrada.anio || t('anios.sinFecha');
  const textoContratos = contratos => t('anios.contratos', { count: contratos });

  const textoBoton = crear('span', { className: 'anios-boton-texto' });
  const boton = crear('button', { type: 'button', className: 'anios-boton' }, [
    crear('span', { className: 'anios-boton-etiqueta', textContent: t('anios.titulo') }),
    textoBoton,
    crear('span', { className: 'anios-boton-flecha', ariaHidden: 'true', textContent: '▾' }),
  ]);
  boton.setAttribute('aria-controls', ID_PANEL);
  boton.setAttribute('aria-expanded', 'false');

  const atajos = ATAJOS.map(atajo => ({
    ...atajo,
    boton: crear('button', {
      type: 'button',
      className: 'anios-atajo',
      id: atajo.id ?? '',
      textContent: t(atajo.clave, { count: atajo.elegir(grupos).length }),
    }),
  }));

  const maximo = Math.max(1, ...entradas.map(entrada => entrada.total));
  const casillas = new Map(entradas.map(entrada => {
    const descripcion = t('anios.barra', { anio: nombre(entrada), contratos: textoContratos(entrada.total) });
    const casilla = crear('input', {
      type: 'checkbox', value: entrada.archivo, checked: porDefecto.includes(entrada),
    });
    casilla.setAttribute('aria-label', descripcion);
    const barra = crear('i');
    barra.style.height = Math.max(ALTO_BARRA_MINIMO, ALTO_BARRA_MAXIMO * entrada.total / maximo) + 'px';
    const corto = crear('span', {
      ariaHidden: 'true', textContent: entrada.anio ? entrada.anio.slice(-2) : t('anios.sinFechaCorta'),
    });
    return [entrada, { casilla, etiqueta: crear('label', { className: 'anio-barra', title: descripcion }, [casilla, barra, corto]) }];
  }));
  const carril = crear('div', { className: 'anios-carril' }, [
    crear('div', { className: 'anios-barras', id: ID_CASILLAS }, [...casillas.values()].map(c => c.etiqueta)),
  ]);

  const aviso = crear('p', { className: 'anios-aviso' }, [
    crear('span', { className: 'anios-aviso-simbolo', ariaHidden: 'true', textContent: 'i' }),
    crear('span', { textContent: t('anios.aviso') }),
  ]);

  const ultimo = Math.max(0, conAnio.length - 1);
  const [desde, hasta] = EXTREMOS.map(clave => {
    const extremo = crear('input', { type: 'range', min: 0, max: ultimo, step: 1 });
    extremo.setAttribute('aria-label', t(clave));
    return extremo;
  });
  const [textoDesde, textoHasta] = [crear('b'), crear('b')];
  const tramo = crear('div', { className: 'anios-tramo' });
  const deslizador = crear('div', { className: 'anios-deslizador' }, [
    crear('p', { className: 'anios-extremos' }, [
      crear('span', {}, [t(EXTREMOS[0]) + ' ', textoDesde]),
      crear('span', {}, [t(EXTREMOS[1]) + ' ', textoHasta]),
    ]),
    crear('div', { className: 'anios-rango' }, [crear('div', { className: 'anios-pista' }, [tramo]), desde, hasta]),
  ]);

  const resumen = crear('p', { className: 'anios-resumen' });
  resumen.setAttribute('aria-live', 'polite');
  const ver = crear('button', { type: 'button', className: 'btn anios-ver', textContent: t('anios.ver') });

  const panel = crear('div', { className: 'anios-panel', id: ID_PANEL, hidden: true }, [
    crear('div', { className: 'anios-atajos' }, atajos.map(atajo => atajo.boton)),
    carril, aviso, deslizador,
    crear('div', { className: 'anios-pie' }, [resumen, ver]),
  ]);
  contenedor.replaceChildren(boton, panel);

  const marcadas = () => indice.archivos.filter(entrada => casillas.get(entrada).casilla.checked);
  const marcar = elegidas => casillas.forEach(({ casilla }, entrada) => { casilla.checked = elegidas.includes(entrada); });
  let aplicadas = marcadas();
  let cargaFallida = false;

  /** @returns {string} Cómo se nombra una selección en el botón */
  function textoSeleccion(elegidas) {
    if (elegidas.length === 0) return t('anios.ninguno');
    if (elegidas.length === entradas.length) return t('anios.todosElegidos');
    const enOrden = entradas.filter(entrada => elegidas.includes(entrada));
    const primera = conAnio.indexOf(enOrden[0]);
    const seguidos = enOrden.length > 1 && primera >= 0
      && enOrden.every((entrada, i) => entrada === conAnio[primera + i]);
    if (seguidos) return t('anios.tramo', { desde: enOrden[0].anio, hasta: enOrden.at(-1).anio });
    return enOrden.length > maxEnumerados
      ? t('anios.cuantos', { count: enOrden.length })
      : enOrden.map(nombre).join(SEPARADOR_SUELTOS);
  }

  function pintar() {
    const elegidas = marcadas();
    textoBoton.textContent = textoSeleccion(elegidas);
    for (const atajo of atajos) atajo.boton.setAttribute('aria-pressed', String(mismas(atajo.elegir(grupos), elegidas)));
    const posiciones = conAnio.flatMap((entrada, i) => (elegidas.includes(entrada) ? [i] : []));
    const hayTramo = posiciones.length > 0;
    if (hayTramo) {
      desde.value = posiciones[0];
      hasta.value = posiciones.at(-1);
    }
    // Con ambos extremos al final, «Desde» queda encima para poder arrastrarlo
    desde.classList.toggle('encima', Number(desde.value) === ultimo);
    for (const [extremo, texto] of [[desde, textoDesde], [hasta, textoHasta]]) {
      const anio = conAnio[extremo.value]?.anio ?? SIN_EXTREMO;
      texto.textContent = hayTramo ? anio : SIN_EXTREMO;
      extremo.setAttribute('aria-valuetext', anio);
    }
    // Solo se pinta el tramo si los años marcados son seguidos
    const seguidos = hayTramo && posiciones.at(-1) - posiciones[0] === posiciones.length - 1;
    tramo.hidden = !seguidos;
    if (seguidos) {
      tramo.style.left = (100 * posiciones[0] / Math.max(1, ultimo)) + '%';
      tramo.style.width = (100 * (posiciones.length - 1) / Math.max(1, ultimo)) + '%';
    }
    resumen.textContent = elegidas.length > 0
      ? textoContratos(elegidas.reduce((suma, entrada) => suma + entrada.total, 0))
      : t('anios.sinSeleccion');
    ver.disabled = elegidas.length === 0;
  }

  function mostrar(abierto) {
    const teniaElFoco = panel.contains(document.activeElement);
    panel.hidden = !abierto;
    boton.setAttribute('aria-expanded', String(abierto));
    if (abierto) {
      // Si no caben todas las barras, se ven las de los años recientes
      carril.scrollLeft = carril.scrollWidth;
      // Si el panel se abre por debajo del borde de la pantalla, se trae a la vista
      panel.scrollIntoView({ block: 'nearest' });
    } else if (teniaElFoco) boton.focus({ preventScroll: true });
  }

  function cancelar() {
    if (panel.hidden) return;
    marcar(aplicadas);
    pintar();
    mostrar(false);
  }

  function aplicar() {
    const elegidas = marcadas();
    mostrar(false);
    if (!cargaFallida && mismas(elegidas, aplicadas)) return;
    aplicadas = elegidas;
    cargaFallida = false;
    alAplicar(elegidas).then(cargada => { cargaFallida = !cargada; });
  }

  /** Lleva a las casillas el tramo del deslizador; el extremo movido arrastra al otro */
  function moverExtremo(movido) {
    if (Number(desde.value) > Number(hasta.value)) {
      const otro = movido === desde ? hasta : desde;
      otro.value = movido.value;
    }
    marcar(conAnio.slice(Number(desde.value), Number(hasta.value) + 1));
    pintar();
  }

  boton.addEventListener('click', () => (panel.hidden ? mostrar(true) : cancelar()));
  contenedor.addEventListener('keydown', e => {
    if (e.key !== TECLA_CANCELAR || panel.hidden) return;
    e.preventDefault();
    cancelar();
    boton.focus({ preventScroll: true });
  });
  for (const atajo of atajos) {
    atajo.boton.addEventListener('click', () => {
      marcar(atajo.elegir(grupos));
      pintar();
      aplicar();
    });
  }
  carril.addEventListener('change', pintar);
  for (const extremo of [desde, hasta]) extremo.addEventListener('input', () => moverExtremo(extremo));
  ver.addEventListener('click', aplicar);
  pintar();

  montado = {
    cancelar,
    // Las casillas se han marcado desde fuera: pasan a ser la selección aplicada
    sincronizar: () => {
      aplicadas = marcadas();
      pintar();
    },
  };
  return aplicadas;
}

window.SelectorAnios = Object.freeze({
  CONTROLES,
  montar,
  cancelar: () => montado?.cancelar(),
  sincronizar: () => montado?.sincronizar(),
});

})();
