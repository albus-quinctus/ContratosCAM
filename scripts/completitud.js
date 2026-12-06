/**
 * scripts/completitud.js
 *
 * Informe de completitud de los datos en Markdown: porcentaje de contratos con
 * valor en cada campo y adjudicados sin NIF (total y por año). Es de solo
 * lectura: escribe únicamente en la salida estándar.
 *
 * Por defecto mide los datos publicados (data/processed/contratos/).
 *
 * Uso: node scripts/completitud.js [--dir=RUTA]
 */

import { opcion } from './lib/argumentos.js';
import { PUBLICADO_DIR, hayContratosEn, leerIndice, leerContratosDe } from './lib/almacen-contratos.js';
import {
  CAMPOS_COMPLETITUD, CAMPOS_SOLO_INFORME, calcularCompletitud, calcularAdjudicadosSinNif,
  adjudicadosSinNifPorAnio, iconoCompletitud, formatearNumero, formatearPct, tablaMarkdown,
} from './lib/completitud.js';

/** Fecha (AAAA-MM-DD) de la última carga del índice, o null si no hay registro */
function fechaUltimaCarga(indice) {
  const ultima = indice.cargas?.at(-1);
  return ultima ? ultima.fecha.substring(0, 10) : null;
}

function main() {
  const dir = opcion(process.argv.slice(2), 'dir') ?? PUBLICADO_DIR;
  if (!hayContratosEn(dir)) {
    console.error(`❌ No se encontraron contratos en: ${dir}`);
    process.exit(1);
  }

  const indice = leerIndice(dir);
  const contratos = leerContratosDe(dir);
  const ultimaCarga = fechaUltimaCarga(indice);

  console.log(`# Completitud de los datos (${formatearNumero(contratos.length)} contratos)\n`);
  console.log(`Carpeta: \`${dir}\`. Última carga del índice: ${ultimaCarga ?? 'sin registro'}.\n`);

  const completitud = calcularCompletitud(contratos, [...CAMPOS_COMPLETITUD, ...CAMPOS_SOLO_INFORME]);
  console.log('## Campos con valor\n');
  console.log(tablaMarkdown(
    ['Campo', 'Contratos', '%', ''],
    Object.entries(completitud).map(([campo, { count, pct }]) =>
      [`\`${campo}\``, formatearNumero(count), formatearPct(pct), iconoCompletitud(pct)]),
  ));

  const { adjudicados, sinNif, pct } = calcularAdjudicadosSinNif(contratos);
  console.log('\n## NIF sobre contratos adjudicados\n');
  console.log(tablaMarkdown(
    ['Adjudicados', 'Sin NIF', '% sin NIF'],
    [[formatearNumero(adjudicados), formatearNumero(sinNif), formatearPct(pct)]],
  ));

  console.log('\n## Adjudicados sin NIF por año de publicación\n');
  console.log(tablaMarkdown(
    ['Año', 'Adjudicados', 'Sin NIF', '% sin NIF'],
    adjudicadosSinNifPorAnio(contratos).map(f =>
      [f.anio, formatearNumero(f.adjudicados), formatearNumero(f.sinNif), formatearPct(f.pct)]),
  ));
}

main();
