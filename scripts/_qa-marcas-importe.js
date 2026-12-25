/**
 * scripts/_qa-marcas-importe.js
 *
 * Suite de tests unitarios de las marcas de importe (scripts/lib/marcas-importe.js):
 * acuerdos marco, avisos de importe y qué se queda fuera de las sumas.
 *
 * Uso: node scripts/_qa-marcas-importe.js
 */

import {
  esAcuerdoMarco, avisosImporte, fueraDeTotales, AVISO_IMPORTE, UMBRAL_IMPORTE, REGLAS_AVISO_IMPORTE,
} from './lib/marcas-importe.js';
import { PROCEDIMIENTO } from './lib/procedimientos.js';
import { TIPO } from './lib/tipos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

console.log('\n📋 Tests: esAcuerdoMarco()');

{
  const conObjeto = (objeto, procedimiento = PROCEDIMIENTO.ABIERTO) => esAcuerdoMarco({ objeto, procedimiento });
  assert('El objeto dice «acuerdo marco»', conObjeto('Acuerdo marco para el suministro de papel'), true);
  assert('Plural, mayúsculas y tildes no cambian nada', conObjeto('ACUERDOS MÁRCO de obras'), true);
  assert('Con signos entre palabras', conObjeto('Establecimiento del «acuerdo-marco» de limpieza'), true);
  assert('Sin mención, no lo es', conObjeto('Suministro de papel'), false);
  assert('«Marco» solo no basta', conObjeto('Obras en el marco del plan regional'), false);
  assert('Sin objeto, no lo es', esAcuerdoMarco({ objeto: null, procedimiento: PROCEDIMIENTO.ABIERTO }), false);
  assert('Con el procedimiento de los basados, no lo es',
    conObjeto('Acuerdo marco de suministro', PROCEDIMIENTO.BASADO_ACUERDO_MARCO), false);
  assert('«Contrato basado en el acuerdo marco», no lo es',
    conObjeto('Contrato basado en el acuerdo marco 2024/006 de ecógrafos'), false);
  assert('«Contrato basado 4 para…» lejos de la mención, no lo es',
    conObjeto('Contrato basado 4 para el suministro de material sanitario fungible del lote 1 del acuerdo marco'), false);
  assert('«Derivado de acuerdo marco», no lo es', conObjeto('Contrato derivado de acuerdo marco de mobiliario'), false);
  assert('«Lote N del acuerdo marco», no lo es',
    conObjeto('Suministro de papel correspondiente al lote 2, del acuerdo marco 20/2023'), false);
  assert('Un acuerdo marco con lotes sí lo es', conObjeto('Acuerdo marco de obras (5 lotes)'), true);
  assert('Se describe a sí mismo aunque hable de sus contratos basados',
    conObjeto('El presente acuerdo marco tiene por objeto fijar las condiciones de los contratos basados'), true);
  assert('«Objeto del acuerdo marco» con contratos derivados',
    conObjeto('Constituye el objeto del acuerdo marco regular los contratos derivados de limpieza'), true);
  assert('Se describe, pero con el procedimiento de los basados no lo es',
    conObjeto('Este acuerdo marco tiene por objeto el suministro', PROCEDIMIENTO.BASADO_ACUERDO_MARCO), false);
  assert('Sin mención, hablar de «la determinación de las condiciones» no basta',
    conObjeto('La determinación de las condiciones de los contratos basados en el sistema'), false);
}

console.log('\n📋 Tests: avisosImporte() y fueraDeTotales()');

{
  const contrato = cambios => ({ importe: 1000, valor_estimado: 1000, lotes: null, ...cambios });
  assertDeep('Importe normal: sin avisos', avisosImporte(contrato()), []);
  assert('Importe normal: se suma', fueraDeTotales(contrato()), false);
  assertDeep('Sin importe: sin avisos', avisosImporte(contrato({ importe: null })), []);

  const escala = contrato({ importe: 4492492136, valor_estimado: 44924921.36 });
  assertDeep('100 veces el valor estimado: error de escala', avisosImporte(escala), [AVISO_IMPORTE.ERROR_ESCALA]);
  assert('El error de escala no se suma', fueraDeTotales(escala), true);
  assertDeep('1.000 veces: error de escala',
    avisosImporte(contrato({ importe: 5000000, valor_estimado: 5000 })), [AVISO_IMPORTE.ERROR_ESCALA]);
  assertDeep('10 veces exactas no es error de escala (puede ser casualidad), solo supera',
    avisosImporte(contrato({ importe: 700000, valor_estimado: 70000 })), [AVISO_IMPORTE.SUPERA_VALOR_ESTIMADO]);
  assertDeep('Casi 100 veces, fuera de la tolerancia, solo supera',
    avisosImporte(contrato({ importe: 101000000, valor_estimado: 1000000 })), [AVISO_IMPORTE.SUPERA_VALOR_ESTIMADO]);

  const supera = contrato({ importe: 300000, valor_estimado: 100000 });
  assertDeep('Triple del valor estimado con exceso de 200.000 €: supera', avisosImporte(supera), [AVISO_IMPORTE.SUPERA_VALOR_ESTIMADO]);
  assert('Supera el valor estimado pero se suma', fueraDeTotales(supera), false);
  assertDeep('Triple pero con poco exceso: sin aviso',
    avisosImporte(contrato({ importe: 30000, valor_estimado: 10000 })), []);
  assertDeep('Justo el doble: sin aviso',
    avisosImporte(contrato({ importe: 400000, valor_estimado: 200000 })), []);
  assertDeep('Valor estimado de relleno (céntimos): no se compara',
    avisosImporte(contrato({ importe: 49920, valor_estimado: 0.02 })), []);

  assertDeep('Importe de menos de 10 €: simbólico', avisosImporte(contrato({ importe: 0.01, valor_estimado: null })), [AVISO_IMPORTE.SIMBOLICO]);
  assertDeep(`${UMBRAL_IMPORTE.IMPORTE_SIMBOLICO} € justos no es simbólico`,
    avisosImporte(contrato({ importe: UMBRAL_IMPORTE.IMPORTE_SIMBOLICO, valor_estimado: null })), []);

  const lotes = importes => contrato({ lotes: importes.map((importe, i) => ({ lote: i + 1, importe })) });
  assertDeep('Lotes que suman más que el importe', avisosImporte(lotes([800, 400])), [AVISO_IMPORTE.LOTES_SUPERAN]);
  assertDeep('Lotes que suman el importe (con redondeo): sin aviso', avisosImporte(lotes([600, 405])), []);
  assertDeep('Lotes sin importe: sin aviso', avisosImporte(lotes([null, null])), []);

  assertDeep('Varios avisos a la vez, en el orden de las reglas',
    avisosImporte({ importe: 5, valor_estimado: null, lotes: [{ lote: 1, importe: 8 }] }),
    [AVISO_IMPORTE.SIMBOLICO, AVISO_IMPORTE.LOTES_SUPERAN]);
}

console.log('\n📋 Tests: importes que no son gasto');

{
  const contrato = cambios => ({
    importe: 500000, valor_estimado: null, lotes: null, tipo: TIPO.PATRIMONIAL, ...cambios,
  });
  const avisos = cambios => avisosImporte(contrato(cambios));
  const NO_ES_GASTO = [AVISO_IMPORTE.NO_ES_GASTO];

  const enajenacion = contrato({ objeto: 'Enajenación de la parcela municipal 4' });
  assertDeep('Patrimonial de enajenación', avisosImporte(enajenacion), NO_ES_GASTO);
  assert('Lo que no es gasto no se suma', fueraDeTotales(enajenacion), true);
  assertDeep('Privado de préstamo',
    avisos({ tipo: TIPO.PRIVADO, objeto: 'Concertación de un préstamo a largo plazo' }), NO_ES_GASTO);
  assertDeep('Concesión demanial',
    avisos({ objeto: 'Concesión demanial para la explotación de un quiosco' }), NO_ES_GASTO);
  assertDeep('Venta de viviendas', avisos({ objeto: 'Venta de viviendas municipales' }), NO_ES_GASTO);
  assertDeep('Venta con artículo y en singular',
    avisos({ objeto: 'Venta de la parcela 1 del sector industrial' }), NO_ES_GASTO);
  assertDeep('Venta mediante subasta pública',
    avisos({ objeto: 'Venta mediante subasta pública de parcelas municipales' }), NO_ES_GASTO);

  assertDeep('Un arrendamiento es gasto', avisos({ objeto: 'Arrendamiento de un local para oficinas' }), []);
  assertDeep('Un seguro es gasto', avisos({ tipo: TIPO.PRIVADO, objeto: 'Seguro decenal de daños' }), []);
  assertDeep('«Servicio para la enajenación…» es gasto',
    avisos({ tipo: TIPO.PRIVADO, objeto: 'Servicio para la enajenación de baterías' }), []);
  assertDeep('Un contrato de servicios con préstamo en el objeto es gasto',
    avisos({ tipo: TIPO.SERVICIOS, objeto: 'Préstamo de libros en bibliotecas' }), []);
  assertDeep('Sin importe no hay aviso', avisos({ importe: null, objeto: 'Enajenación de parcela' }), []);
}

console.log('\n📋 Tests: configuración de las reglas');

{
  assertDeep('Cada aviso tiene una regla, en el orden de AVISO_IMPORTE',
    REGLAS_AVISO_IMPORTE.map(regla => regla.aviso), Object.values(AVISO_IMPORTE));
  assertDeep('Solo el error de escala y lo que no es gasto se quedan fuera de las sumas',
    REGLAS_AVISO_IMPORTE.filter(regla => regla.fueraDeTotales).map(regla => regla.aviso),
    [AVISO_IMPORTE.ERROR_ESCALA, AVISO_IMPORTE.NO_ES_GASTO]);
}

terminar();
