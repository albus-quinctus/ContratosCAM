/**
 * scripts/corregir-datos.js
 *
 * Aplica a los contratos almacenados las correcciones pendientes de
 * scripts/correcciones/, en orden. Volver a integrar los mismos datos no
 * basta: una versión ya almacenada no se pisa (ver lib/integrar-lote.js).
 * Cada corrección se aplica una sola vez: la que ya consta en el registro de
 * cargas no se repite. Por eso se anota también la que no modifica ningún
 * contrato: si quedara pendiente, podría cambiar más tarde contratos ya
 * integrados correctamente.
 *
 * Por defecto no escribe nada: muestra cuántos contratos cambia cada
 * corrección. Para corregirlos hay que repetir la orden con --confirmar=N,
 * donde N es el número exacto de contratos distintos que se van a modificar
 * (0 si las pendientes no cambian ninguno y solo hay que anotarlas).
 * Las correcciones quedan en la copia de trabajo y en el registro de cargas,
 * una carga por corrección; se publican con npm run validate && npm run publicar.
 * Si alguna de las que modifican contratos declara `requiereResolver`, antes
 * hay que ejecutar npm run resolve.
 *
 * Uso:
 *   node scripts/corregir-datos.js
 *   node scripts/corregir-datos.js --confirmar=N
 *   node scripts/corregir-datos.js --solo=ID [--confirmar=N]
 *
 * Opciones:
 *   --solo=ID       Solo la corrección con ese id (nombre de su fichero sin .js).
 *                   Se rechaza si quedan pendientes otras de número menor
 *   --confirmar=N   Corrige de verdad; N debe coincidir con los contratos a modificar
 *   --dry-run       Solo muestra qué se corregiría (es lo que se hace sin --confirmar)
 */

import { fileURLToPath } from 'url';
import { leerContratos, guardarContratos, dirVigente, leerIndice, TIPO_CARGA } from './lib/almacen-contratos.js';
import { opcion, leerConfirmacion, CONFIRMACION } from './lib/argumentos.js';
import { CORRECCIONES, CAMPO_ID, idsAplicados, aplicarCorreccion } from './correcciones/index.js';

/** Comienzo de la línea de la simulación que leen otros scripts (ver confirmacionPedida) */
const MARCA_CONFIRMACION = '🔑 Confirmación requerida: ';

/**
 * Opción con la que hay que repetir la orden, según la salida de una simulación.
 * @param {string} salida - Salida de este script sin --confirmar
 * @returns {string|null} "--confirmar=N", o null si no hay nada que confirmar
 */
export function confirmacionPedida(salida) {
  const linea = salida.split('\n').find(l => l.startsWith(MARCA_CONFIRMACION));
  return linea ? linea.slice(MARCA_CONFIRMACION.length).trim() : null;
}

/**
 * Muestra la cabecera de una corrección en el resumen.
 * @param {{ id: string, motivo: string }} correccion
 */
function mostrarCorreccion({ id, motivo }) {
  console.log(`\n📌 ${id}`);
  console.log(`   ${motivo}`);
}

function main() {
  const args = process.argv.slice(2);
  const solo = opcion(args, 'solo');
  const elegidas = CORRECCIONES.filter(c => solo === null || c.id === solo);

  console.log('🛠️  ContratosCAM — Corregir datos');
  console.log('═'.repeat(60));

  if (elegidas.length === 0) {
    console.error(`❌ --solo=${solo} no es válida. Opciones: ${CORRECCIONES.map(c => c.id).join(', ')}`);
    process.exit(1);
  }
  const dir = dirVigente();
  if (!dir) {
    console.error('❌ No hay contratos almacenados.');
    process.exit(1);
  }

  const { cargas = [] } = leerIndice(dir);
  const aplicadas = idsAplicados(cargas);
  if (solo !== null && aplicadas.has(solo)) {
    console.log(`✅ La corrección ${solo} ya se aplicó el ${aplicadas.get(solo)}; no se repite.`);
    return;
  }
  // Cada corrección parte de lo que dejan las anteriores
  const anterioresPendientes = solo === null ? [] : CORRECCIONES
    .slice(0, CORRECCIONES.findIndex(c => c.id === solo))
    .filter(c => !aplicadas.has(c.id))
    .map(c => c.id);
  if (anterioresPendientes.length > 0) {
    console.error(`❌ Antes de --solo=${solo} hay que aplicar: ${anterioresPendientes.join(', ')}`);
    process.exit(1);
  }

  const almacenados = leerContratos();
  console.log(`📋 Total almacenado: ${almacenados.length}`);

  const pasos = [];
  let contratos = almacenados;
  for (const correccion of elegidas) {
    mostrarCorreccion(correccion);
    if (aplicadas.has(correccion.id)) {
      const porMotivo = cargas.some(c => c[CAMPO_ID] === correccion.id) ? '' : ' (reconocida por su motivo)';
      console.log(`   ✅ aplicada el ${aplicadas.get(correccion.id)}${porMotivo}`);
      continue;
    }
    const paso = aplicarCorreccion(contratos, correccion);
    contratos = paso.contratos;
    pasos.push({ correccion, ...paso });
    console.log(`   A modificar: ${paso.modificados}`);
    [...paso.cambios].sort((a, b) => b.total - a.total)
      .forEach(cambio => console.log(`   • ${correccion.describir(cambio)}: ${cambio.total}`));
  }

  if (pasos.length === 0) {
    console.log('\n✅ No hay correcciones pendientes.');
    return;
  }

  // Un contrato que cambian varias correcciones cuenta una sola vez
  const distintos = contratos.filter((contrato, i) => contrato !== almacenados[i]).length;
  const pendientes = pasos.map(p => p.correccion.id).join(', ');
  const confirmacion = leerConfirmacion(args, distintos);
  if (confirmacion === CONFIRMACION.SIMULAR) {
    const siguiente = distintos > 0
      ? `Para corregir ${distintos} contratos`
      : `Las correcciones pendientes (${pendientes}) no modifican ningún contrato. Para anotarlas como aplicadas`;
    console.log(`\n🔍 Sin cambios (simulación). ${siguiente}, repite con --confirmar=${distintos}`);
    console.log(`${MARCA_CONFIRMACION}--confirmar=${distintos}`);
    return;
  }
  if (confirmacion === CONFIRMACION.NO_COINCIDE) {
    console.error(`\n❌ --confirmar=${opcion(args, 'confirmar')} no coincide con los ${distintos} contratos a modificar. No se ha corregido nada.`);
    process.exit(1);
  }

  const fecha = new Date().toISOString();
  for (const { correccion, contratos: corregidos, modificados, cambios } of pasos) {
    guardarContratos(corregidos, {
      tipo: TIPO_CARGA.CORRECCION,
      fecha,
      [CAMPO_ID]: correccion.id,
      motivo: correccion.motivo,
      modificados,
      cambios,
    });
  }

  const resultado = distintos > 0
    ? `Corregidos ${distintos} contratos en la copia de trabajo.`
    : `Anotadas como aplicadas en la copia de trabajo, sin modificar contratos: ${pendientes}.`;
  console.log(`\n✅ ${resultado}`);

  const conResolver = pasos.filter(p => p.correccion.requiereResolver && p.modificados > 0).map(p => p.correccion.id);
  if (conResolver.length > 0) {
    console.log(`⚠️  Hay que volver a resolver las entidades (npm run resolve) por: ${conResolver.join(', ')}`);
  }
  const ordenes = [...(conResolver.length > 0 ? ['npm run resolve'] : []), 'npm run validate', 'npm run publicar'];
  console.log(`💡 Para publicarlo: ${ordenes.join(' && ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
}
