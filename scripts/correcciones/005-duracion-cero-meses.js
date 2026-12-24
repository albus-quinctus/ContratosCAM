/**
 * scripts/correcciones/005-duracion-cero-meses.js
 *
 * Quita la duración de 0 meses guardada: eran plazos de menos de 15 días
 * redondeados a meses (ver lib/duracion.js). No rellena `duracion_valor` ni
 * `duracion_unidad`: lo que publicó la fuente no se guardaba y de los meses
 * guardados no se puede deducir.
 */

/** Meses que se guardaban para un plazo que no llegaba a medio mes. Es un dato congelado. */
const MESES_SIN_DURACION = 0;

export default Object.freeze({
  motivo: 'Duración de 0 meses: eran plazos de menos de 15 días redondeados a meses, cuyo valor no se guardó; pasa a no constar',
  corregir: contrato => (contrato.duracion_meses === MESES_SIN_DURACION
    ? { ...contrato, duracion_meses: null }
    : null),
  cambio: original => ({ antes: original.duracion_meses, despues: null }),
  describir: ({ antes }) => `${antes} meses → sin duración`,
});
