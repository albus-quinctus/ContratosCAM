/**
 * src/web/js/administraciones-calculos.js
 *
 * Cálculos del ranking de administraciones: a qué gran administración
 * pertenece cada contrato y cuántos contratos e importe reúne cada bloque, cada
 * organismo y cada ayuntamiento.
 *
 * Fuente única para ranking.html (js/administraciones.js) y para el build, que
 * lo ejecuta (ver scripts/lib/calculos-web.js) para precalcular ese resumen: no
 * usa el DOM ni las traducciones. Usa CalculosCAM (js/calculos.js), que va
 * antes. Como en las fichas de los organismos, el número de contratos cuenta
 * todas las publicaciones y el importe adjudicado sigue las reglas de
 * CalculosCAM.resumenImportes.
 */

;(function () {
'use strict';

const { resumenImportes, compararTextos } = window.CalculosCAM;

/**
 * Grandes administraciones y las categorías de organismo (locales: categorias)
 * que reúne cada una. Sus textos están en locales: administraciones.bloques.
 * La marcada con `recibeSinCategoria` se queda además con los contratos sin
 * categoría; en la marcada con `porMunicipio` los organismos también se pueden
 * ver agrupados por ayuntamiento.
 */
const ADMINISTRACIONES = Object.freeze([
  { id: 'comunidad', categorias: ['consejerias', 'salud', 'entes_cam'] },
  { id: 'ayuntamientoMadrid', categorias: ['ayto_madrid', 'distritos_madrid'] },
  {
    id: 'restoAyuntamientos',
    categorias: ['aytos_pleno', 'aytos_junta', 'aytos_alcaldia', 'aytos_otros', 'empresas_municipales', 'mancomunidades'],
    porMunicipio: true,
  },
  { id: 'universidades', categorias: ['universidades'] },
  { id: 'estado', categorias: ['estado_central'] },
  { id: 'otros', categorias: ['investigacion', 'desarrollo_rural', 'ferroviario', 'otros'], recibeSinCategoria: true },
].map(Object.freeze));

/**
 * Criterios por los que se ordena y se reparte, con el campo que miden. El
 * primero es el de por defecto.
 */
const CRITERIOS = Object.freeze([
  Object.freeze({ id: 'contratos', campo: 'contratos' }),
  Object.freeze({ id: 'importe', campo: 'importe' }),
]);

const POR_CATEGORIA = new Map(ADMINISTRACIONES.flatMap(admin => admin.categorias.map(categoria => [categoria, admin.id])));
const ID_SIN_CATEGORIA = ADMINISTRACIONES.find(admin => admin.recibeSinCategoria).id;

/**
 * @param {string|null|undefined} categoria - categoria_organismo
 * @returns {string} Id de su gran administración
 */
function administracionDe(categoria) {
  return POR_CATEGORIA.get(categoria) ?? ID_SIN_CATEGORIA;
}

/**
 * @param {object[]} elementos
 * @param {(elemento: object) => *} clave
 * @returns {Map<*, object[]>} Los elementos de cada clave
 */
function agrupar(elementos, clave) {
  const grupos = new Map();
  for (const elemento of elementos) {
    const valor = clave(elemento);
    if (!grupos.has(valor)) grupos.set(valor, []);
    grupos.get(valor).push(elemento);
  }
  return grupos;
}

/** @returns {{ contratos: number, importe: number }} Cifras de unos contratos */
function cifras(contratos) {
  return { contratos: contratos.length, importe: resumenImportes(contratos).adjudicado };
}

/**
 * @param {object[]} contratos - Contratos del listado
 * @returns {{ contratos: number, importe: number, organismos: number, bloques: Array<{ id: string,
 *   contratos: number, importe: number, organismos: Array<{ nombre: string, contratos: number, importe: number }> }> }}
 *   `bloques`: solo los que tienen contratos, en el orden de ADMINISTRACIONES.
 *   Los contratos sin organismo cuentan en su bloque, pero en ningún organismo
 */
function resumenAdministraciones(contratos) {
  const porBloque = agrupar(contratos, c => administracionDe(c.categoria_organismo));
  const bloques = ADMINISTRACIONES.filter(({ id }) => porBloque.has(id)).map(({ id }) => {
    const suyos = porBloque.get(id);
    return {
      id,
      ...cifras(suyos),
      organismos: [...agrupar(suyos.filter(c => c.organismo), c => c.organismo)]
        .map(([nombre, delOrganismo]) => ({ nombre, ...cifras(delOrganismo) })),
    };
  });
  return {
    ...cifras(contratos),
    organismos: new Set(contratos.map(c => c.organismo).filter(Boolean)).size,
    bloques,
  };
}

/**
 * Suma las filas de los órganos de cada ayuntamiento. Las de los demás
 * organismos (empresas, mancomunidades…) se quedan fuera.
 * @param {Array<{ nombre: string, contratos: number, importe: number }>} organismos
 * @param {Object<string, string>} municipioDe - Municipio de cada órgano, por su nombre
 * @returns {Array<{ nombre: string, contratos: number, importe: number }>} Una fila por municipio
 */
function porMunicipio(organismos, municipioDe) {
  const organos = organismos.filter(fila => Object.hasOwn(municipioDe, fila.nombre));
  return [...agrupar(organos, fila => municipioDe[fila.nombre])].map(([nombre, filas]) => ({
    nombre,
    contratos: filas.reduce((suma, fila) => suma + fila.contratos, 0),
    importe: filas.reduce((suma, fila) => suma + fila.importe, 0),
  }));
}

/**
 * @param {Array<{ contratos: number, importe: number, nombre?: string, id?: string }>} filas - No se modifica
 * @param {string} idCriterio - De CRITERIOS
 * @returns {object[]} De más a menos según el criterio; a igualdad, por el otro y por nombre
 */
function ordenar(filas, idCriterio) {
  const { campo } = CRITERIOS.find(criterio => criterio.id === idCriterio);
  const resto = CRITERIOS.filter(criterio => criterio.id !== idCriterio);
  return [...filas].sort((a, b) => b[campo] - a[campo]
    || resto.reduce((signo, otro) => signo || b[otro.campo] - a[otro.campo], 0)
    || compararTextos(a.nombre ?? a.id, b.nombre ?? b.id));
}

window.AdministracionesCAM = Object.freeze({
  ADMINISTRACIONES,
  CRITERIOS,
  administracionDe,
  resumenAdministraciones,
  porMunicipio,
  ordenar,
});

})();
