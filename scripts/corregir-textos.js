/**
 * scripts/corregir-textos.js
 *
 * Limpia los textos libres (objeto, adjudicatario, organismo, expediente) de
 * los contratos guardados antes de que transform.js los limpiara, o con una
 * limpieza anterior (ver lib/correccion-textos.js). Volver a integrar los
 * mismos datos no basta: una versión ya almacenada no se pisa (ver
 * lib/integrar-lote.js).
 *
 * Por defecto no escribe nada: muestra cuántos contratos cambian, por campo, y
 * unos ejemplos. Para corregirlos hay que repetir la orden con --confirmar=N,
 * donde N es el número exacto de contratos que se van a modificar. La
 * corrección queda en la copia de trabajo y en el registro de cargas. Como
 * cambian nombres de adjudicatarios, después hay que ejecutar npm run resolve
 * (recalcula entity_id y miembros_ute) y publicar con
 * npm run validate && npm run publicar.
 *
 * Uso:
 *   node scripts/corregir-textos.js
 *   node scripts/corregir-textos.js --confirmar=N
 *
 * Opciones:
 *   --confirmar=N   Corrige de verdad; N debe coincidir con los contratos a modificar
 *   --dry-run       Solo muestra qué se corregiría (es lo que se hace sin --confirmar)
 */

import { leerContratos, guardarContratos, dirVigente, TIPO_CARGA } from './lib/almacen-contratos.js';
import { opcion, leerConfirmacion, CONFIRMACION } from './lib/argumentos.js';
import { corregirTextos } from './lib/correccion-textos.js';

/** Motivo que queda en el registro de cargas */
const MOTIVO = 'Limpieza de los textos libres guardados (entidades HTML, «&» rotos, etiquetas HTML, mojibake, saltos de línea y espacios)';

function main() {
  const args = process.argv.slice(2);

  console.log('🛠️  ContratosCAM — Corregir textos');
  console.log('═'.repeat(60));

  if (!dirVigente()) {
    console.error('❌ No hay contratos almacenados.');
    process.exit(1);
  }

  const almacenados = leerContratos();
  const { contratos, corregidos, cambios, muestra } = corregirTextos(almacenados);

  console.log(`📋 Total almacenado: ${almacenados.length} · A modificar: ${corregidos}`);
  cambios.sort((a, b) => b.total - a.total).forEach(c => {
    console.log(`   • ${c.campo}: ${c.total}`);
  });

  if (corregidos === 0) {
    console.log('\n✅ No hay textos que corregir.');
    return;
  }

  // Con JSON.stringify se ven los saltos de línea y tabuladores
  console.log('\n🔎 Ejemplos:');
  muestra.forEach(({ id, campo, antes, despues }) => {
    console.log(`   • ${id} ${campo}\n       antes:   ${JSON.stringify(antes)}\n       después: ${JSON.stringify(despues)}`);
  });

  const confirmacion = leerConfirmacion(args, corregidos);
  if (confirmacion === CONFIRMACION.SIMULAR) {
    console.log(`\n🔍 Sin cambios (simulación). Para corregir ${corregidos} contratos, repite con --confirmar=${corregidos}`);
    return;
  }
  if (confirmacion === CONFIRMACION.NO_COINCIDE) {
    console.error(`\n❌ --confirmar=${opcion(args, 'confirmar')} no coincide con los ${corregidos} contratos a modificar. No se ha corregido nada.`);
    process.exit(1);
  }

  guardarContratos(contratos, {
    tipo: TIPO_CARGA.CORRECCION,
    fecha: new Date().toISOString(),
    motivo: MOTIVO,
    modificados: corregidos,
    cambios,
  });

  console.log(`\n✅ Corregidos ${corregidos} contratos en la copia de trabajo.`);
  console.log('💡 Siguiente paso: npm run resolve (recalcula entity_id y miembros_ute)');
  console.log('💡 Para publicarlo: npm run validate && npm run publicar');
}

main();
