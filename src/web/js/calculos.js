/**
 * src/web/js/calculos.js
 *
 * Cálculos sobre los contratos del listado: importes, periodo, concentración,
 * cifras, series de las gráficas, orden y primera página de la tabla.
 *
 * Fuente única para el navegador y para Node: el build lo ejecuta (ver
 * scripts/lib/calculos-web.js) para generar el resumen de la portada, así que
 * no usa el DOM ni las traducciones, y las series llevan códigos sin traducir.
 *
 * Qué se suma: ver scripts/lib/marcas-importe.js y sobre.html.
 */

;(function () {
'use strict';

// Valores de `dir` al ordenar la tabla, y orden al abrir la página
const DIRECCION_ASCENDENTE = 'asc';
const DIRECCION_DESCENDENTE = 'desc';
const ORDEN_POR_DEFECTO = Object.freeze({ col: 'fecha_publicacion', dir: DIRECCION_DESCENDENTE });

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

// Columnas que no se comparan como texto
const COMPARADOR_POR_COLUMNA = Object.freeze({
  fecha_publicacion: compararDirecto,
  importe: compararDirecto,
});

/** @returns {boolean} Si el contrato no trae ese valor */
function sinValor(valor) {
  return valor === null || valor === undefined || valor === '';
}

/**
 * Comparador de contratos por una columna, como ordena la tabla. Los contratos
 * sin ese valor van siempre al final, en las dos direcciones.
 * @param {string} col - Campo del contrato
 * @param {string} dir - DIRECCION_ASCENDENTE o DIRECCION_DESCENDENTE
 * @returns {(a: object, b: object) => number}
 */
function compararContratos(col, dir) {
  const comparar = COMPARADOR_POR_COLUMNA[col] ?? compararTextos;
  const signo = dir === DIRECCION_ASCENDENTE ? 1 : -1;
  return (a, b) => {
    const va = a[col];
    const vb = b[col];
    if (sinValor(va) || sinValor(vb)) return sinValor(va) - sinValor(vb);
    return signo * comparar(va, vb);
  };
}

/**
 * Primera página de la tabla con el orden por defecto.
 * @param {object[]} contratos - Contratos del listado (no se modifica)
 * @returns {object[]}
 */
function primeraPagina(contratos) {
  return [...contratos]
    .sort(compararContratos(ORDEN_POR_DEFECTO.col, ORDEN_POR_DEFECTO.dir))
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
    adjudicatarios: contarDistintos(contratos, 'adjudicatario'),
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
  importeSumable,
  resumenImportes,
  claveEntidad,
  participaciones,
  concentracionAdjudicado,
  periodoReciente,
  DIRECCION_ASCENDENTE,
  DIRECCION_DESCENDENTE,
  ORDEN_POR_DEFECTO,
  compararTextos,
  compararContratos,
  TAMANO_PAGINA,
  primeraPagina,
  cifrasPortada,
  seriesGraficas,
});

})();
