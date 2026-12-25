/**
 * scripts/correcciones/008-importe-iva-incoherente.js
 *
 * Quita el importe con IVA que es menor que el importe sin IVA (la misma regla
 * con la que validate.js lo rechaza, ver lib/importes.js): no puede ser el
 * total y no se sabe cuál es.
 */

import { ivaMenorQueImporte } from '../lib/importes.js';

export default Object.freeze({
  motivo: 'Importe con IVA menor que el importe sin IVA: no puede ser correcto; pasa a no constar',
  corregir: contrato => (ivaMenorQueImporte(contrato)
    ? { ...contrato, importe_iva: null }
    : null),
  cambio: original => ({ antes: original.importe_iva, despues: null }),
  describir: ({ antes }) => `importe con IVA ${antes} → sin importe con IVA`,
});
