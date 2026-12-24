/**
 * scripts/correcciones/002-procedimientos-ted.js
 *
 * Corrige los procedimientos de TED guardados con la tabla antigua (ver
 * lib/correccion-procedimientos-ted.js): los que no se pueden deducir de la
 * etiqueta pasan a null.
 */

import { describirCambioDeProcedimiento } from '../lib/correccion-procedimientos.js';
import { CORRECCION_TED } from '../lib/correccion-procedimientos-ted.js';

export default Object.freeze({
  motivo: 'Procedimientos de TED según la lista PR_PROC (TED_EXPORT R2.0.9); null donde la etiqueta guardada no permite deducirlo',
  corregir: CORRECCION_TED.corregir,
  cambio: CORRECCION_TED.cambio,
  describir: describirCambioDeProcedimiento,
});
