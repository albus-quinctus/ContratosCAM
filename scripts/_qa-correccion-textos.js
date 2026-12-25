/**
 * scripts/_qa-correccion-textos.js
 *
 * Suite de tests de la limpieza de los textos guardados
 * (lib/correccion-textos.js y scripts/correcciones/006-limpieza-textos.js).
 *
 * Uso: node scripts/_qa-correccion-textos.js
 */

import { corregirTextosDeContrato, MOTIVO_LIMPIEZA_TEXTOS } from './lib/correccion-textos.js';
import limpieza from './correcciones/006-limpieza-textos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/**
 * Contrato almacenado de prueba, con todos los textos limpios.
 * @param {string} id
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(id, cambios = {}) {
  return {
    id,
    expediente: 'QA/2026/1',
    objeto: 'Servicio de limpieza',
    organismo: 'Consejería de Pruebas',
    adjudicatario: 'Empresa de Pruebas, S.L.',
    adjudicatario_original: 'Empresa de Pruebas, S.L.',
    lotes: null,
    fecha_publicacion: '2026-09-01',
    ...cambios,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: lib/correccion-textos.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: limpieza de los textos guardados');

{
  const sucio = almacenado('qa-1', { objeto: 'Servicio de limpieza&#xD;\nde edificios' });
  const { contrato, cambios } = corregirTextosDeContrato(sucio);
  assert('limpia un objeto con «&#xD;»', contrato.objeto, 'Servicio de limpieza de edificios');
  assertDeep('…y dice qué cambia', cambios,
    [{ campo: 'objeto', antes: sucio.objeto, despues: 'Servicio de limpieza de edificios' }]);
  assert('…sin modificar el contrato que recibe', sucio.objeto.includes('&#xD;'), true);
  assert('…ni el orden de los campos', Object.keys(contrato).join(), Object.keys(sucio).join());
}

{
  const limpio = almacenado('qa-2');
  const { contrato, cambios } = corregirTextosDeContrato(limpio);
  assert('no toca un contrato limpio', contrato === limpio, true);
  assert('…y no anota cambios', cambios.length, 0);
}

{
  const raro = almacenado('qa-3', { objeto: null, organismo: 7, adjudicatario: undefined });
  delete raro.expediente;
  const { contrato } = corregirTextosDeContrato(raro);
  assert('lo que es null, no es texto o falta se deja tal cual', contrato === raro, true);
}

{
  const { contrato, cambios } = corregirTextosDeContrato(almacenado('qa-4', {
    expediente: 'QA\t2026  1',
    organismo: 'Consejería  de Pruebas ',
    adjudicatario: 'Empresa&nbsp;Uno',
    adjudicatario_original: 'Empresa&nbsp;Uno',
    lotes: [
      { lote: '1', adjudicatario: 'Empresa\tUno', importe: 1 },
      { lote: '2', adjudicatario: 'Empresa Dos', importe: 2 },
      { lote: '3', adjudicatario: null, importe: 3 },
    ],
  }));
  assertDeep('limpia expediente, organismo, adjudicatario y el nombre original',
    [contrato.expediente, contrato.organismo, contrato.adjudicatario, contrato.adjudicatario_original],
    ['QA 2026 1', 'Consejería de Pruebas', 'Empresa Uno', 'Empresa Uno']);
  assertDeep('limpia el adjudicatario de los lotes y conserva el resto', contrato.lotes, [
    { lote: '1', adjudicatario: 'Empresa Uno', importe: 1 },
    { lote: '2', adjudicatario: 'Empresa Dos', importe: 2 },
    { lote: '3', adjudicatario: null, importe: 3 },
  ]);
  assert('…y lo anota', cambios.some(c => c.campo === 'lotes[].adjudicatario'), true);
}

{
  const { contrato } = corregirTextosDeContrato(almacenado('qa-5', {
    objeto: ' &nbsp; ', adjudicatario: ' - ', organismo: '&#xD;', expediente: 'N/A\t',
  }));
  assertDeep('un resultado vacío pasa a null',
    [contrato.objeto, contrato.adjudicatario, contrato.organismo, contrato.expediente],
    [null, null, null, null]);
}

{
  const { contrato } = corregirTextosDeContrato(almacenado('qa-6', { organismo: '-', objeto: '-' }));
  assertDeep('el organismo, como en transform.js, solo pasa a null si queda vacío',
    [contrato.organismo, contrato.objeto], ['-', null]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: correcciones/006-limpieza-textos.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: corrección 006 (limpieza de textos)');

{
  assert('el motivo es el de la limpieza', limpieza.motivo, MOTIVO_LIMPIEZA_TEXTOS);
  assert('un contrato limpio no se corrige', limpieza.corregir(almacenado('qa-1')), null);
  const sucio = almacenado('qa-2', { expediente: 'A\t1', lotes: [{ adjudicatario: 'A  B' }] });
  const corregido = limpieza.corregir(sucio);
  assertDeep('devuelve el contrato corregido, también en los lotes',
    [corregido.expediente, corregido.lotes], ['A 1', [{ adjudicatario: 'A B' }]]);
  assert('…sin modificar el que recibe', sucio.expediente, 'A\t1');
  assertDeep('dice qué campos cambian', limpieza.cambio(sucio), { campos: ['expediente', 'lotes[].adjudicatario'] });
  assert('una segunda pasada no cambia nada', limpieza.corregir(corregido), null);
}

terminar();
