/**
 * scripts/lib/empresas-conocidas.js
 *
 * Datos de empresas que el resolver de entidades (entity-resolver.js)
 * necesita conocer de antemano.
 */

/**
 * Nombres que nunca se asignan a una empresa por el nombre: en los datos
 * aparecen publicados con el NIF de otra empresa, así que el nombre no
 * identifica al titular de ese NIF y un contrato sin NIF (o con un NIF no
 * fiable) con este nombre no debe atribuirse a nadie. Se comparan por
 * claveEmpresa, de modo que sirven todas las variantes de puntuación y
 * mayúsculas.
 *
 * Casos confirmados en plans/informe-riesgos.md (B2):
 * ARBITRADE CENTRO (publicada con el NIF de Gestión de Máquinas), «UTE OPS -
 * AXIAL» (con el de EULEN), «GUTHERSA S.A.» y «OFIPAPEL CENTER» (con el de
 * COPYPOC) y «DISPAL ASTUR» (con el de Seidor).
 *
 * El contenido está pendiente de revisión del responsable de los datos.
 * @type {ReadonlyArray<string>}
 */
export const NOMBRES_SIN_ASIGNAR = Object.freeze([
  'ARBITRADE CENTRO SAU',
  'ARBITRADE CENTRO',
  'UTE OPS - AXIAL',
  'GUTHERSA S.A.',
  'OFIPAPEL CENTER',
  'DISPAL ASTUR',
]);
