/**
 * scripts/_qa-completitud.js
 *
 * Suite de tests del cálculo de completitud (scripts/lib/completitud.js):
 * qué cuenta como valor, redondeos, umbrales de icono, adjudicados sin NIF
 * (total y por año) y formato de las tablas del informe.
 *
 * Uso: node scripts/_qa-completitud.js
 */

import {
  CAMPOS_COMPLETITUD, CAMPOS_SOLO_INFORME, calcularCompletitud, calcularAdjudicadosSinNif,
  adjudicadosSinNifPorAnio, iconoCompletitud, porcentaje, formatearNumero, formatearPct, tablaMarkdown,
} from './lib/completitud.js';
import { ETIQUETA_SIN_FECHA } from './lib/almacen-contratos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

// ─────────────────────────────────────────────────────────────────────────────
// Campos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Campos');
assert('hay 24 campos de completitud', CAMPOS_COMPLETITUD.length, 24);
assertDeep('los campos van en el orden del informe de validación', CAMPOS_COMPLETITUD.slice(0, 3), ['expediente', 'objeto', 'tipo']);
assert('el último campo es criterios_adjudicacion', CAMPOS_COMPLETITUD.at(-1), 'criterios_adjudicacion');
assertDeep('fecha_formalizacion solo está en el informe', CAMPOS_SOLO_INFORME, ['fecha_formalizacion']);
assert('fecha_formalizacion no está entre los campos de validación', CAMPOS_COMPLETITUD.includes('fecha_formalizacion'), false);

// ─────────────────────────────────────────────────────────────────────────────
// Completitud por campo
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📊 Completitud por campo');
const contratosCampo = [
  { importe: 0, objeto: 'a' },
  { importe: null, objeto: '' },
  { objeto: 'c' },
];
const completitud = calcularCompletitud(contratosCampo, ['importe', 'objeto']);
assertDeep('0 cuenta como valor; null, undefined y cadena vacía no', completitud, {
  importe: { count: 1, pct: 33.3 },
  objeto: { count: 2, pct: 66.7 },
});
assertDeep('se respeta el orden de los campos pedidos', Object.keys(calcularCompletitud(contratosCampo, ['objeto', 'importe'])), ['objeto', 'importe']);
assert('por defecto se calculan todos los campos de completitud', Object.keys(calcularCompletitud(contratosCampo)).length, CAMPOS_COMPLETITUD.length);
assertDeep('sin contratos todo es 0', calcularCompletitud([], ['importe']), { importe: { count: 0, pct: 0 } });

// ─────────────────────────────────────────────────────────────────────────────
// Porcentajes e iconos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n🔢 Porcentajes e iconos');
assert('1/3 = 33.3', porcentaje(1, 3), 33.3);
assert('2/3 = 66.7', porcentaje(2, 3), 66.7);
assert('el total 0 da 0', porcentaje(5, 0), 0);
assert('100 con total completo', porcentaje(4, 4), 100);
assert('90 es ✅', iconoCompletitud(90), '✅');
assert('89.9 es ⚠️', iconoCompletitud(89.9), '⚠️');
assert('50 es ⚠️', iconoCompletitud(50), '⚠️');
assert('49.9 es ❌', iconoCompletitud(49.9), '❌');
assert('0 es ❌', iconoCompletitud(0), '❌');

// ─────────────────────────────────────────────────────────────────────────────
// Adjudicados sin NIF
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n🪪 Adjudicados sin NIF');
const contratosNif = [
  { adjudicatario: 'A', nif_adjudicatario: 'B111', fecha_publicacion: '2025-03-01' },
  { adjudicatario: 'B', nif_adjudicatario: '', fecha_publicacion: '2025-04-01' },
  { adjudicatario: 'C', nif_adjudicatario: null, fecha_publicacion: '2024-01-01' },
  { adjudicatario: 'D', fecha_publicacion: '2024-02-01' },
  { adjudicatario: null, nif_adjudicatario: null, fecha_publicacion: '2024-03-01' },
  { adjudicatario: '', nif_adjudicatario: 'B222', fecha_publicacion: '2024-04-01' },
  { adjudicatario: 'E', nif_adjudicatario: 'B333' },
];
assertDeep(
  'sin adjudicatario queda fuera del denominador; NIF vacío o ausente es sin NIF; NIF sin adjudicatario se ignora',
  calcularAdjudicadosSinNif(contratosNif),
  { adjudicados: 5, sinNif: 3, pct: 60 },
);
assertDeep('sin contratos no hay adjudicados', calcularAdjudicadosSinNif([]), { adjudicados: 0, sinNif: 0, pct: 0 });
assertDeep('por año: del más reciente al más antiguo y sin fecha al final', adjudicadosSinNifPorAnio(contratosNif), [
  { anio: '2025', adjudicados: 2, sinNif: 1, pct: 50 },
  { anio: '2024', adjudicados: 2, sinNif: 2, pct: 100 },
  { anio: ETIQUETA_SIN_FECHA, adjudicados: 1, sinNif: 0, pct: 0 },
]);
assertDeep('el orden por año no depende del de entrada', adjudicadosSinNifPorAnio([...contratosNif].reverse()).map(f => f.anio), ['2025', '2024', ETIQUETA_SIN_FECHA]);

// ─────────────────────────────────────────────────────────────────────────────
// Formato
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n🖋️  Formato');
assert('4 cifras llevan separador de miles', formatearNumero(3410), '3.410');
assert('números pequeños sin separador', formatearNumero(62), '62');
assert('5.9 se muestra con coma y espacio', formatearPct(5.9), '5,9 %');
assert('100 lleva un decimal', formatearPct(100), '100,0 %');
assert(
  'tabla Markdown con cabecera, separador y filas',
  tablaMarkdown(['A', 'B'], [['x', 1], ['y', 2]]),
  '| A | B |\n| --- | --- |\n| x | 1 |\n| y | 2 |',
);

terminar();
