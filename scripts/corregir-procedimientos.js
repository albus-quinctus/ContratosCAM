/**
 * scripts/corregir-procedimientos.js
 *
 * Corrige los procedimientos guardados con la tabla antigua de
 * PROCEDIMIENTOS_PLACSP, que no coincidía con la lista oficial de CODICE, y
 * rellena `procedimiento_codigo` (ver lib/correccion-procedimientos.js).
 * Volver a integrar los mismos datos no basta: una versión ya almacenada no
 * se pisa (ver lib/integrar-lote.js).
 *
 * Por defecto no escribe nada: muestra cuántos contratos cambian, por
 * etiqueta. Para corregirlos hay que repetir la orden con --confirmar=N, donde
 * N es el número exacto de contratos que se van a modificar. La corrección
 * queda en la copia de trabajo y en el registro de cargas; se publica con
 * npm run validate && npm run publicar.
 *
 * Uso:
 *   node scripts/corregir-procedimientos.js
 *   node scripts/corregir-procedimientos.js --confirmar=N
 *
 * Opciones:
 *   --confirmar=N   Corrige de verdad; N debe coincidir con los contratos a modificar
 *   --dry-run       Solo muestra qué se corregiría (es lo que se hace sin --confirmar)
 */

import { leerContratos, guardarContratos, dirVigente, TIPO_CARGA } from './lib/almacen-contratos.js';
import { opcion, leerConfirmacion, CONFIRMACION } from './lib/argumentos.js';
import { corregirProcedimientos } from './lib/correccion-procedimientos.js';

/** Motivo que queda en el registro de cargas */
const MOTIVO = 'Procedimientos según la lista CODICE 2.13 (SyndicationTenderingProcessCode)';

function main() {
  const args = process.argv.slice(2);

  console.log('🛠️  ContratosCAM — Corregir procedimientos');
  console.log('═'.repeat(60));

  if (!dirVigente()) {
    console.error('❌ No hay contratos almacenados.');
    process.exit(1);
  }

  const almacenados = leerContratos();
  const { contratos, corregidos, cambios } = corregirProcedimientos(almacenados);
  const cambianEtiqueta = cambios.filter(c => c.antes !== c.despues).reduce((suma, c) => suma + c.total, 0);

  console.log(`📋 Total almacenado: ${almacenados.length} · A modificar: ${corregidos} · Cambian de procedimiento: ${cambianEtiqueta}`);
  cambios.sort((a, b) => b.total - a.total).forEach(c => {
    const accion = c.antes === c.despues ? 'solo se añade el código' : `→ ${c.despues}`;
    console.log(`   • ${c.antes} (código ${c.codigo}) ${accion}: ${c.total}`);
  });

  if (corregidos === 0) {
    console.log('\n✅ No hay procedimientos que corregir.');
    return;
  }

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

  console.log(`\n✅ Corregidos ${corregidos} contratos en la copia de trabajo (${cambianEtiqueta} cambian de procedimiento).`);
  console.log('💡 Para publicarlo: npm run validate && npm run publicar');
}

main();
