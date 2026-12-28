/**
 * scripts/lib/qa.js
 *
 * Utilidades de test compartidas por las suites scripts/_qa-*.js.
 * Cada suite llama a las aserciones y, al final, a terminar().
 */

import { inspect, isDeepStrictEqual } from 'util';

let totalTests = 0;
let pasados = 0;
let fallidos = 0;

function registrar(descripcion, ok, esperado, obtenido) {
  totalTests++;
  if (ok) {
    pasados++;
    console.log(`  ✅ ${descripcion}`);
  } else {
    fallidos++;
    console.error(`  ❌ ${descripcion}`);
    console.error(`     Esperado: ${esperado}`);
    console.error(`     Obtenido: ${obtenido}`);
  }
}

export function assert(descripcion, obtenido, esperado) {
  registrar(descripcion, obtenido === esperado, JSON.stringify(esperado), JSON.stringify(obtenido));
}

export function assertDeep(descripcion, obtenido, esperado) {
  // Las copias dejan de lado el contexto de origen: lo que sale de node:vm
  // (lib/calculos-web.js) tiene sus propios prototipos
  const iguales = isDeepStrictEqual(structuredClone(obtenido), structuredClone(esperado));
  registrar(descripcion, iguales, inspect(esperado, { depth: null }), inspect(obtenido, { depth: null }));
}

export function assertApprox(descripcion, obtenido, esperado, tolerancia = 0.01) {
  registrar(descripcion, Math.abs(obtenido - esperado) <= tolerancia, `~${esperado} (±${tolerancia})`, obtenido);
}

/**
 * Muestra el resumen y termina con código 1 si algún test ha fallado o si no
 * se ha comprobado nada.
 */
export function terminar() {
  console.log('\n' + '═'.repeat(60));
  console.log(`📊 Resultado: ${pasados}/${totalTests} tests pasados`);
  if (totalTests === 0) {
    console.log('❌ No se ha ejecutado ninguna comprobación');
    process.exit(1);
  } else if (fallidos > 0) {
    console.log(`❌ ${fallidos} tests fallidos`);
    process.exit(1);
  } else {
    console.log('✅ Todos los tests pasaron correctamente');
  }
}
