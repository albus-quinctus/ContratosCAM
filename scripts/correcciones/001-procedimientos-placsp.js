/**
 * scripts/correcciones/001-procedimientos-placsp.js
 *
 * Corrige los procedimientos de PLACSP guardados con la tabla antigua y
 * rellena `procedimiento_codigo` (ver lib/correccion-procedimientos.js).
 */

import { CORRECCION_PLACSP, describirCambioDeProcedimiento } from '../lib/correccion-procedimientos.js';

export default Object.freeze({
  motivo: 'Procedimientos según la lista CODICE 2.13 (SyndicationTenderingProcessCode)',
  corregir: CORRECCION_PLACSP.corregir,
  cambio: CORRECCION_PLACSP.cambio,
  describir: describirCambioDeProcedimiento,
});
