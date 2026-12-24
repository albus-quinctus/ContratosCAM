/**
 * scripts/correcciones/003-estado-xml-pre-adjudicado.js
 *
 * Corrige el `estado_xml` guardado para el código PRE con un valor que ya no
 * se genera: pasa al valor vigente de lib/estados.js.
 */

import { CODIGO_ESTADO_XML, ESTADOS_XML } from '../lib/estados.js';

/** Valor que se guardaba para el código PRE. Es un dato congelado. */
const ESTADO_XML_PRE_ANTIGUO = 'pre_adjudicacion';

/** Valor vigente para el código PRE */
const ESTADO_XML_PRE = ESTADOS_XML[CODIGO_ESTADO_XML.PRE];

export default Object.freeze({
  motivo: `Estado XML del código ${CODIGO_ESTADO_XML.PRE}: ${ESTADO_XML_PRE_ANTIGUO} pasa a ${ESTADO_XML_PRE}`,
  corregir: contrato => (contrato.estado_xml === ESTADO_XML_PRE_ANTIGUO
    ? { ...contrato, estado_xml: ESTADO_XML_PRE }
    : null),
  cambio: original => ({ antes: original.estado_xml, despues: ESTADO_XML_PRE }),
  describir: ({ antes, despues }) => `${antes} → ${despues}`,
});
