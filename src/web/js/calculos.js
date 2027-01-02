/**
 * src/web/js/calculos.js
 *
 * Cálculos sobre los contratos del listado: importes, periodo, concentración,
 * cifras, series de las gráficas, orden y primera página de la tabla, criterios
 * de los indicadores que se miran contrato a contrato. Y la
 * lectura de los ficheros por columnas en que se publica el listado.
 *
 * Fuente única para el navegador y para Node: el build lo ejecuta (ver
 * scripts/lib/calculos-web.js) para generar el resumen de la portada, así que
 * no usa el DOM ni las traducciones, y las series llevan códigos sin traducir.
 *
 * Qué se suma: ver scripts/lib/marcas-importe.js y datos.html.
 */

;(function () {
'use strict';

// Valores de `dir` al ordenar la tabla, y orden al abrir la página
const DIRECCION_ASCENDENTE = 'asc';
const DIRECCION_DESCENDENTE = 'desc';
const ORDEN_POR_DEFECTO = Object.freeze({ col: 'fecha_publicacion', dir: DIRECCION_DESCENDENTE });
// Valor de aria-sort de la cabecera que ordena, según la dirección
const ARIA_SORT = Object.freeze({
  [DIRECCION_ASCENDENTE]: 'ascending',
  [DIRECCION_DESCENDENTE]: 'descending',
});

// Idioma con el que se comparan los textos al ordenar. El comparador se crea una
// sola vez: hacerlo en cada comparación es mucho más lento
const IDIOMA_ORDEN = 'es';
const compararTextos = new Intl.Collator(IDIOMA_ORDEN).compare;

// Contratos por página de la tabla
const TAMANO_PAGINA = 25;

// Organismos de la gráfica de los que más contratos publican
const TOP_ORGANISMOS = 10;

// Caracteres del mes (AAAA-MM) dentro de una fecha ISO
const LARGO_MES = 7;

/**
 * Importes que puede sumar el ranking: lo adjudicado o el techo de gasto de
 * los acuerdos marco, que no es gasto y no se mezcla con lo adjudicado. La
 * primera es la de por defecto. Sus textos están en js/datos.js.
 * @type {ReadonlyArray<{ valor: string, admite: (c: object) => boolean }>}
 */
const VISTAS_IMPORTE = Object.freeze([
  Object.freeze({ valor: 'adjudicado', admite: c => !c.acuerdo_marco }),
  Object.freeze({ valor: 'techo', admite: c => Boolean(c.acuerdo_marco) }),
]);

/** Claves de los indicadores de competencia (ver scripts/lib/indicadores.js) */
const INDICADOR = Object.freeze({
  NO_COMPETITIVOS: 'no_competitivos',
  OFERTA_UNICA: 'oferta_unica',
  CONCENTRACION: 'concentracion',
});

/** Cobertura por debajo de la cual un indicador no se publica (umbral provisional) */
const COBERTURA_MINIMA_PCT = 50;
/** Contratos evaluables (el universo del indicador) por debajo de los cuales tampoco se publica */
const MINIMO_CONTRATOS_EVALUABLES = 20;

// Valores de `estado` y `procedimiento` que miran los criterios. Deben coincidir
// con scripts/lib/estados.js y procedimientos.js (lo comprueba
// scripts/_qa-indicadores.js)
const ESTADO_ANULADO = 'anulado';
// Estados en los que un contrato sin adjudicatario aún puede adjudicarse
const ESTADOS_ABIERTOS = Object.freeze(['en_licitacion', 'publicado', 'en_evaluacion', 'pre_adjudicado']);
// Procedimientos que adjudican sin anunciar la licitación
const PROCEDIMIENTOS_NO_COMPETITIVOS = Object.freeze(['negociado_sin_publicidad']);
// Procedimientos de los que no se sabe si hubo publicidad
const PROCEDIMIENTOS_SIN_DATO_PUBLICIDAD = Object.freeze(['negociado']);
// Procedimientos en los que cualquier empresa puede presentar oferta o pedir participar
const PROCEDIMIENTOS_CON_CONCURRENCIA = Object.freeze([
  'abierto', 'abierto_simplificado', 'abierto_simplificado_abreviado', 'restringido',
]);
// Número de ofertas de una adjudicación sin competencia
const OFERTAS_UNICA = 1;

/**
 * Criterios de los indicadores que cuentan contratos: qué contratos son su
 * universo, de cuáles consta el dato y cuáles cuentan.
 */
const CRITERIOS_CONTRATO = Object.freeze({
  [INDICADOR.NO_COMPETITIVOS]: Object.freeze({
    enUniverso: c => c.estado !== ESTADO_ANULADO && !c.acuerdo_marco,
    tieneDato: c => c.procedimiento != null && !PROCEDIMIENTOS_SIN_DATO_PUBLICIDAD.includes(c.procedimiento),
    cumple: c => PROCEDIMIENTOS_NO_COMPETITIVOS.includes(c.procedimiento),
  }),
  [INDICADOR.OFERTA_UNICA]: Object.freeze({
    enUniverso: c => PROCEDIMIENTOS_CON_CONCURRENCIA.includes(c.procedimiento) && Boolean(c.adjudicatario),
    tieneDato: c => c.num_ofertas != null,
    cumple: c => c.num_ofertas === OFERTAS_UNICA,
  }),
});

/**
 * @param {string} clave - Indicador de CRITERIOS_CONTRATO
 * @param {object} c - Contrato completo
 * @returns {boolean} Si el contrato cuenta en ese indicador
 */
function cumpleCriterio(clave, c) {
  const { enUniverso, tieneDato, cumple } = CRITERIOS_CONTRATO[clave];
  return enUniverso(c) && tieneDato(c) && cumple(c);
}

/**
 * Pone en unas filas las columnas de un fichero del listado (formato en
 * scripts/lib/datos-web.js). Un valor null no se pone: el contrato no lo tiene.
 * En una columna con diccionario, el valor es la posición en él, y todas las
 * filas comparten la misma cadena.
 * @param {object[]} filas - En el orden de las columnas
 * @param {{ columnas: Object<string, Array>, diccionarios?: Object<string, Array> }} datos
 * @returns {object[]} Las mismas filas
 */
function completarFilas(filas, { columnas, diccionarios = {} }) {
  for (const [campo, columna] of Object.entries(columnas)) {
    const diccionario = diccionarios[campo];
    for (let i = 0; i < columna.length; i++) {
      const valor = columna[i];
      if (valor !== null) filas[i][campo] = diccionario ? diccionario[valor] : valor;
    }
  }
  return filas;
}

/**
 * @param {{ total: number, columnas: object, diccionarios?: object }} datos - Listado de un año
 * @returns {object[]} Un objeto por contrato
 */
function filasDeColumnas(datos) {
  return completarFilas(Array.from({ length: datos.total }, () => ({})), datos);
}

/**
 * Importe de un contrato (o de su parte) que entra en las sumas: el
 * publicado, salvo el de un contrato anulado, sin adjudicación (desierto,
 * desistido o renunciado) o fuera de las sumas (error evidente de la fuente,
 * importe que no es gasto o copia de otra publicación), que se muestra pero no
 * se suma.
 * @param {object} c - Contrato del listado
 * @param {number|null|undefined} importe - El del contrato o el de su parte (sin importe: 0)
 * @returns {number}
 */
function importeSumable(c, importe) {
  return c.fuera_de_totales || c.sin_adjudicacion || c.estado === ESTADO_ANULADO ? 0 : (importe || 0);
}

/**
 * Resumen de los importes de unos contratos: por separado, lo adjudicado (con
 * adjudicatario), lo que no lo tiene y aún está abierto (`enLicitacion`, ver
 * ESTADOS_ABIERTOS), lo que no lo tiene y ya está cerrado
 * (`cerradosSinAdjudicatario`) y el techo de los acuerdos marco; y cuántos no
 * suman. Las copias de otra publicación solo se cuentan en `duplicados`, y los
 * anulados (`anulados`) y los que acabaron sin adjudicación (`sinAdjudicacion`)
 * no entran en ninguna suma.
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ adjudicado: number, enLicitacion: number, cerradosSinAdjudicatario: number, techo: number,
 *   acuerdosMarco: number, anulados: number, sinAdjudicacion: number, sinImporte: number,
 *   fueraDeTotales: number, duplicados: number }}
 */
function resumenImportes(contratos) {
  const resumen = {
    adjudicado: 0, enLicitacion: 0, cerradosSinAdjudicatario: 0, techo: 0, acuerdosMarco: 0, anulados: 0,
    sinAdjudicacion: 0, sinImporte: 0, fueraDeTotales: 0, duplicados: 0,
  };
  for (const c of contratos) {
    if (c.duplicado_de) {
      resumen.duplicados++;
      continue;
    }
    if (c.importe == null) resumen.sinImporte++;
    if (c.fuera_de_totales) resumen.fueraDeTotales++;
    if (c.estado === ESTADO_ANULADO) {
      resumen.anulados++;
      continue;
    }
    if (c.sin_adjudicacion) {
      resumen.sinAdjudicacion++;
      continue;
    }
    if (c.acuerdo_marco) {
      resumen.techo += importeSumable(c, c.importe);
      resumen.acuerdosMarco++;
    } else if (c.adjudicatario) {
      resumen.adjudicado += importeSumable(c, c.importe);
    } else if (ESTADOS_ABIERTOS.includes(c.estado)) {
      resumen.enLicitacion += importeSumable(c, c.importe);
    } else {
      resumen.cerradosSinAdjudicatario += importeSumable(c, c.importe);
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
 * cuenta en su principal. Un adjudicatario genérico («Varios adjudicatarios»)
 * no es una empresa: solo cuentan las de sus lotes, si constan.
 * @param {object} c - Contrato del listado
 * @returns {Array<{ empresa: object, importe: number }>} Vacío si no hay a quién atribuirlo o es una copia
 */
function participaciones(c) {
  if (!c.adjudicatario || c.duplicado_de) return [];
  const importePropio = c.reparto_lotes ? c.reparto_lotes.importe_propio : c.importe;
  const propia = c.adjudicatario_generico ? [] : [{ empresa: c, importe: importeSumable(c, importePropio) }];
  const otras = c.reparto_lotes ? c.reparto_lotes.otros : [];
  return propia.concat(otras.map(empresa => ({ empresa, importe: importeSumable(c, empresa.importe) })));
}

// Adjudicatarios que se miran para medir la concentración del importe
const TOP_CONCENTRACION = 10;

/**
 * Lo que reúnen los adjudicatarios que más suman y el importe adjudicado, que
 * es el de las cifras de la portada y de las fichas (ver resumenImportes).
 * @param {object[]} contratos - Contratos del listado
 * @param {(nombre: string) => string} [normalizarNombre] - Para agrupar por nombre (ver claveEntidad)
 * @returns {{ numero: number, suma: number, adjudicado: number }} `numero`: cuántos
 *   se cuentan (TOP_CONCENTRACION como máximo, solo los que suman algo)
 */
function mayoresAdjudicatarios(contratos, normalizarNombre) {
  const porEmpresa = new Map();
  for (const contrato of contratos.filter(c => !c.acuerdo_marco)) {
    for (const { empresa, importe } of participaciones(contrato)) {
      const clave = claveEntidad(empresa, normalizarNombre);
      porEmpresa.set(clave, (porEmpresa.get(clave) || 0) + importe);
    }
  }
  const mayores = [...porEmpresa.values()].filter(importe => importe > 0)
    .sort((a, b) => b - a).slice(0, TOP_CONCENTRACION);
  const { adjudicado } = resumenImportes(contratos);
  // Con lotes que suman más que su contrato, las partes pueden pasar del total
  const suma = Math.min(adjudicado, mayores.reduce((s, importe) => s + importe, 0));
  return { numero: mayores.length, suma, adjudicado };
}

/**
 * Qué parte del importe adjudicado reúnen los adjudicatarios que más suman.
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ numero: number, cuota: number }} Cuántos se cuentan y su parte (de 0 a 1)
 */
function concentracionAdjudicado(contratos) {
  const { numero, suma, adjudicado } = mayoresAdjudicatarios(contratos);
  return { numero, cuota: adjudicado > 0 ? suma / adjudicado : 0 };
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

/** Compara números, o textos cuyo orden es el de sus caracteres (fechas ISO). */
function compararDirecto(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// Columna del fin del plazo de presentación de ofertas (ver fin_plazo en
// scripts/lib/datos-web.js)
const COLUMNA_PLAZO = 'fin_plazo';

// Columnas que no se comparan como texto
const COLUMNAS_DIRECTAS = Object.freeze(new Set(['fecha_publicacion', 'importe', COLUMNA_PLAZO]));

/**
 * @param {Date} fecha
 * @returns {string} Su día en la hora local, AAAA-MM-DD
 */
function diaLocal(fecha) {
  return [fecha.getFullYear(), fecha.getMonth() + 1, fecha.getDate()]
    .map(parte => String(parte).padStart(2, '0')).join('-');
}

/**
 * @param {{ fin_plazo?: string }} c - Contrato del listado
 * @param {string} hoy - AAAA-MM-DD
 * @returns {boolean} Si está en licitación y aún admite ofertas ese día
 */
function plazoAbierto(c, hoy) {
  return Boolean(c.fin_plazo) && c.fin_plazo >= hoy;
}

/** @returns {boolean} Si el contrato no trae ese valor */
function sinValor(valor) {
  return valor === null || valor === undefined || valor === '';
}

/**
 * Valor de cada contrato por el que se ordena una columna. En las de texto es
 * el puesto de su texto entre los distintos: se ordenan una sola vez (muchos
 * contratos comparten organismo o adjudicatario) y después se comparan números.
 * @param {object[]} contratos
 * @param {string} col
 * @returns {Array<*>}
 */
function clavesDeOrden(contratos, col) {
  const valores = contratos.map(c => c[col]);
  if (COLUMNAS_DIRECTAS.has(col)) return valores;
  const distintos = [...new Set(valores.filter(valor => !sinValor(valor)))].sort(compararTextos);
  const puestos = new Map();
  let puesto = 0;
  distintos.forEach((texto, i) => {
    // Los que se comparan como iguales comparten puesto
    if (i > 0 && compararTextos(distintos[i - 1], texto) !== 0) puesto++;
    puestos.set(texto, puesto);
  });
  return valores.map(valor => (sinValor(valor) ? valor : puestos.get(valor)));
}

/**
 * Ordena contratos por una columna, como la tabla. Los contratos sin ese valor
 * van siempre al final, en las dos direcciones, y los empatados conservan su
 * orden.
 * @param {object[]} contratos - No se modifica
 * @param {string} col - Campo del contrato
 * @param {string} dir - DIRECCION_ASCENDENTE o DIRECCION_DESCENDENTE
 * @returns {object[]}
 */
function ordenarContratos(contratos, col, dir) {
  const claves = clavesDeOrden(contratos, col);
  const signo = dir === DIRECCION_ASCENDENTE ? 1 : -1;
  return contratos.map((_, i) => i)
    .sort((i, j) => {
      const a = claves[i];
      const b = claves[j];
      if (sinValor(a) || sinValor(b)) return sinValor(a) - sinValor(b);
      return signo * compararDirecto(a, b);
    })
    .map(i => contratos[i]);
}

/**
 * Orden que resulta de pulsar una cabecera: la que ya ordena cambia de
 * dirección y otra empieza en ascendente.
 * @param {{ col: string, dir: string }} orden - El actual
 * @param {string} col - Columna pulsada
 * @returns {{ col: string, dir: string }}
 */
function alternarOrden(orden, col) {
  const invertir = orden.col === col && orden.dir === DIRECCION_ASCENDENTE;
  return { col, dir: invertir ? DIRECCION_DESCENDENTE : DIRECCION_ASCENDENTE };
}

/**
 * Primera página de la tabla con el orden por defecto.
 * @param {object[]} contratos - Contratos del listado (no se modifica)
 * @returns {object[]}
 */
function primeraPagina(contratos) {
  return ordenarContratos(contratos, ORDEN_POR_DEFECTO.col, ORDEN_POR_DEFECTO.dir)
    .slice(0, TAMANO_PAGINA);
}

/**
 * Cuántos valores distintos (no vacíos) tiene un campo.
 * @param {object[]} contratos
 * @param {string} campo
 * @returns {number}
 */
function contarDistintos(contratos, campo) {
  return new Set(contratos.map(c => c[campo]).filter(Boolean)).size;
}

/**
 * Cifras destacadas de unos contratos.
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ total: number, importes: ReturnType<typeof resumenImportes>, organismos: number, adjudicatarios: number }}
 */
function cifrasPortada(contratos) {
  return {
    total: contratos.length,
    importes: resumenImportes(contratos),
    organismos: contarDistintos(contratos, 'organismo'),
    adjudicatarios: contarDistintos(contratos.filter(c => !c.adjudicatario_generico), 'adjudicatario'),
  };
}

/**
 * Cuenta las apariciones de cada clave, en orden de primera aparición.
 * @param {Array<*>} claves
 * @returns {Array<[*, number]>}
 */
function contarPorClave(claves) {
  const recuento = new Map();
  for (const clave of claves) recuento.set(clave, (recuento.get(clave) || 0) + 1);
  return [...recuento];
}

/**
 * Recuentos de las gráficas, con los códigos sin traducir (null: sin valor).
 * @param {object[]} contratos - Contratos del listado
 * @returns {{
 *   tipos: Array<[string|null, number]>,
 *   organismos: Array<[string, number]>,
 *   meses: Array<[string, number]>,
 *   procedimientos: Array<[string|null, number]>
 * }} `organismos`: los TOP_ORGANISMOS con más contratos; `meses`: AAAA-MM en orden
 */
function seriesGraficas(contratos) {
  return {
    tipos: contarPorClave(contratos.map(c => c.tipo || null)),
    organismos: contarPorClave(contratos.map(c => c.organismo).filter(Boolean))
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_ORGANISMOS),
    meses: contarPorClave(contratos.map(c => c.fecha_publicacion).filter(Boolean)
      .map(fecha => fecha.slice(0, LARGO_MES)))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    procedimientos: contarPorClave(contratos.map(c => c.procedimiento || null)),
  };
}

globalThis.CalculosCAM = Object.freeze({
  VISTAS_IMPORTE,
  INDICADOR,
  COBERTURA_MINIMA_PCT,
  MINIMO_CONTRATOS_EVALUABLES,
  CRITERIOS_CONTRATO,
  cumpleCriterio,
  completarFilas,
  filasDeColumnas,
  importeSumable,
  resumenImportes,
  claveEntidad,
  participaciones,
  TOP_CONCENTRACION,
  mayoresAdjudicatarios,
  concentracionAdjudicado,
  periodoReciente,
  DIRECCION_ASCENDENTE,
  DIRECCION_DESCENDENTE,
  ORDEN_POR_DEFECTO,
  ARIA_SORT,
  compararTextos,
  ordenarContratos,
  alternarOrden,
  COLUMNA_PLAZO,
  diaLocal,
  plazoAbierto,
  TAMANO_PAGINA,
  primeraPagina,
  cifrasPortada,
  seriesGraficas,
});

})();
