/**
 * scripts/correcciones/004-tipos-contrato.js
 *
 * Corrige los tipos de contrato guardados con las tablas antiguas de
 * transform.js, que no coincidían con las listas oficiales (p. ej. guardaban
 * el código 40, colaboración público-privada, como patrimonial, y el 50,
 * patrimonial, como otros), y rellena `tipo_codigo`.
 *
 * El código no se guardaba. De cada etiqueta guardada se sacan los códigos de
 * los que pudo salir: si con la tabla vigente todos dan el mismo tipo, se
 * guarda ese, y si no, null; el código solo se rellena si era uno.
 *
 * Los contratos que ya traen el código no se tocan. Los que quedan sin él no
 * se distinguen de lo que falte por corregir: scripts/corregir-datos.js la
 * aplica una sola vez.
 */

import { esVacio } from '../lib/integrar-lote.js';
import { FUENTE } from '../lib/fuentes.js';
import { TIPOS_PLACSP, TIPOS_TED } from '../lib/tipos.js';
import { CAMPO_CODIGO, fuenteDelCampo, conCodigo, describirCambioConCodigo } from '../lib/origen-campos.js';

/**
 * Tipo que guardaban las tablas antiguas y que ya no es válido. Es un dato
 * congelado.
 */
export const TIPO_OTROS_ANTIGUO = 'otros';

/**
 * Tabla antigua de PLACSP: código → etiqueta guardada. Es un dato congelado:
 * las etiquetas van como texto porque son las que se guardaron entonces.
 */
export const TIPOS_PLACSP_ANTIGUA = Object.freeze({
  '1': 'suministros',
  '2': 'servicios',
  '3': 'obras',
  '7': 'administrativo_especial',
  '8': 'privado',
  '21': 'concesion_obras',
  '31': 'concesion_servicios',
  '40': 'patrimonial',
  '50': TIPO_OTROS_ANTIGUO,
});

/**
 * Tabla antigua de TED. Con un código que no estaba en ella se recurría a la
 * de PLACSP y, si tampoco, se ponía TIPO_OTROS_ANTIGUO.
 */
export const TIPOS_TED_ANTIGUA = Object.freeze({
  '1': 'obras',
  '2': 'suministros',
  '3': 'servicios',
  '4': 'servicios',
});

/** Texto del tipo corregido cuando queda vacío */
const SIN_TIPO = 'sin tipo';

/**
 * Cómo se guardaban y cómo se traducen ahora los códigos de cada familia de
 * fuentes. `prefijo` distingue sus códigos en el resumen.
 */
const FAMILIAS = Object.freeze([
  {
    fuentes: [FUENTE.PLACSP, FUENTE.PLACSP_AGREGADAS],
    tabla: TIPOS_PLACSP,
    etiquetaAntigua: codigo => TIPOS_PLACSP_ANTIGUA[codigo] ?? null,
    prefijo: '',
  },
  {
    fuentes: [FUENTE.TED],
    tabla: TIPOS_TED,
    etiquetaAntigua: codigo => TIPOS_TED_ANTIGUA[codigo] ?? TIPOS_PLACSP_ANTIGUA[codigo] ?? TIPO_OTROS_ANTIGUO,
    prefijo: 'TED ',
  },
]);

/**
 * Por cada etiqueta que guardaba la tabla antigua de una familia: los códigos
 * de la tabla vigente de los que pudo salir, el código si era uno solo y el
 * tipo vigente si todos dan el mismo.
 * @param {typeof FAMILIAS[number]} familia
 * @returns {Readonly<Record<string, { codigos: string[], codigo: string|null, despues: string|null }>>}
 */
function deducir({ tabla, etiquetaAntigua }) {
  const grupos = new Map();
  for (const codigo of Object.keys(tabla)) {
    const etiqueta = etiquetaAntigua(codigo);
    if (etiqueta !== null) grupos.set(etiqueta, [...(grupos.get(etiqueta) || []), codigo]);
  }
  return Object.freeze(Object.fromEntries([...grupos].map(([etiqueta, codigos]) => {
    const vigentes = new Set(codigos.map(codigo => tabla[codigo]));
    return [etiqueta, Object.freeze({
      codigos,
      codigo: codigos.length === 1 ? codigos[0] : null,
      despues: vigentes.size === 1 ? [...vigentes][0] : null,
    })];
  })));
}

/** Deducción por fuente del tipo: { prefijo, porEtiqueta } */
export const DEDUCCION_POR_FUENTE = Object.freeze(Object.fromEntries(FAMILIAS.flatMap(familia => {
  const deduccion = Object.freeze({ prefijo: familia.prefijo, porEtiqueta: deducir(familia) });
  return familia.fuentes.map(fuente => [fuente, deduccion]);
})));

/**
 * Corrige el tipo de un contrato.
 * @param {object} contrato
 * @returns {object|null} El contrato corregido, o null si no hay nada que corregir
 */
function corregir(contrato) {
  if (!esVacio(contrato[CAMPO_CODIGO.tipo])) return null;
  const porEtiqueta = DEDUCCION_POR_FUENTE[fuenteDelCampo(contrato, 'tipo')]?.porEtiqueta;
  if (!porEtiqueta || !Object.hasOwn(porEtiqueta, contrato.tipo)) return null;

  const { codigo, despues } = porEtiqueta[contrato.tipo];
  if (despues === contrato.tipo && codigo === null) return null;
  return conCodigo(contrato, 'tipo', despues, codigo);
}

export default Object.freeze({
  motivo: 'Tipos de contrato según ContractCode 2.08 (CODICE) y NC_CONTRACT_NATURE de TED (R2.0.9); null donde la etiqueta guardada de TED no permite deducirlo',
  corregir,
  cambio: contrato => {
    const { prefijo, porEtiqueta } = DEDUCCION_POR_FUENTE[fuenteDelCampo(contrato, 'tipo')];
    const { codigos, despues } = porEtiqueta[contrato.tipo];
    return { antes: contrato.tipo, codigo: `${prefijo}${codigos.join('/')}`, despues };
  },
  describir: cambio => describirCambioConCodigo(cambio, SIN_TIPO),
});
