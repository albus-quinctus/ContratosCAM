/**
 * scripts/_qa-memorizar.js
 *
 * Suite de tests de la memorización de funciones puras (scripts/lib/memorizar.js)
 * y de que las funciones memorizadas dan lo mismo en la primera llamada y en
 * las siguientes.
 *
 * Uso: node scripts/_qa-memorizar.js
 */

import { memorizar } from './lib/memorizar.js';
import { claveEmpresa, claveOrganismo } from './lib/entity-resolver.js';
import { enmascararDatos } from './lib/enmascarar-nif.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

console.log('\n📋 Tests: memorizar()');

{
  let llamadas = 0;
  const doble = memorizar(numero => { llamadas += 1; return numero * 2; });
  assert('la primera llamada calcula el resultado', doble(21), 42);
  assert('la segunda llamada con el mismo argumento da lo mismo', doble(21), 42);
  assert('con el mismo argumento solo se calcula una vez', llamadas, 1);
  assert('otro argumento se calcula aparte', doble(5), 10);
  assert('cada argumento distinto se calcula una vez', llamadas, 2);
}

{
  let llamadas = 0;
  const vacio = memorizar(() => { llamadas += 1; return undefined; });
  vacio('a');
  vacio('a');
  assert('un resultado undefined también se guarda', llamadas, 1);
}

console.log('\n📋 Tests: funciones memorizadas, igual en la primera llamada que en las siguientes');

assert('claveEmpresa repetida', claveEmpresa('RECIO, S. L.'), claveEmpresa('RECIO, S. L.'));
assert('claveEmpresa repetida da la clave esperada', claveEmpresa('RECIO, S. L.'), 'recio sl');
assert('claveOrganismo repetida', claveOrganismo('Ayuntamiento de Móstoles'), 'ayuntamiento de mostoles');
assert('claveOrganismo repetida, segunda vez', claveOrganismo('Ayuntamiento de Móstoles'), 'ayuntamiento de mostoles');

{
  const contrato = { nif_adjudicatario: '12345678Z', adjudicatario: 'Persona' };
  const primera = enmascararDatos(contrato);
  assertDeep('enmascararDatos repetido da lo mismo', enmascararDatos(contrato), primera);
  assert('enmascararDatos repetido sigue enmascarando el NIF', enmascararDatos(contrato).nif_adjudicatario, '***4567**');
}

{
  const textoSinCifras = 'Servicio de limpieza de colegios';
  assert('un texto sin cifras no cambia', enmascararDatos({ objeto: textoSinCifras }).objeto, textoSinCifras);
  assert('un DNI en el texto se enmascara', enmascararDatos({ objeto: 'Pago a 12345678Z' }).objeto, 'Pago a ***4567**');
}

terminar();
