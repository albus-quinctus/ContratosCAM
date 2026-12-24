/**
 * scripts/_qa-correccion-textos.js
 *
 * Suite de tests de la limpieza de los textos guardados
 * (lib/correccion-textos.js y scripts/corregir-textos.js, que se ejecuta de
 * verdad sobre una copia de los scripts en una carpeta temporal, sin tocar los
 * datos del proyecto).
 *
 * Uso: node scripts/_qa-correccion-textos.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { corregirTextos, corregirTextosDeContrato } from './lib/correccion-textos.js';
import { TIPO_CARGA } from './lib/almacen-contratos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

{
  const contratos = [
    almacenado('qa-1', { objeto: 'Uno&#xD;dos' }),
    almacenado('qa-2'),
    almacenado('qa-3', { lotes: [{ adjudicatario: 'A  B' }, { adjudicatario: 'C  D' }] }),
  ];
  const primera = corregirTextos(contratos);
  assert('cuenta los contratos que cambian', primera.corregidos, 2);
  assertDeep('…y, por campo, contratos y no lotes', primera.cambios,
    [{ campo: 'objeto', total: 1 }, { campo: 'lotes[].adjudicatario', total: 1 }]);
  assertDeep('…con ejemplos de antes y después',
    primera.muestra.map(m => [m.id, m.antes, m.despues]),
    [['qa-1', 'Uno&#xD;dos', 'Uno dos'], ['qa-3', 'A  B', 'A B']]);
  assert('conserva los contratos, en el mismo orden', primera.contratos.map(c => c.id).join(), 'qa-1,qa-2,qa-3');
  const segunda = corregirTextos(primera.contratos);
  assert('una segunda pasada no cambia nada', segunda.corregidos, 0);
  assertDeep('…y deja los contratos igual', segunda.contratos, primera.contratos);
  assert('la muestra tiene como máximo 10 ejemplos',
    corregirTextos(Array.from({ length: 25 }, (_, i) => almacenado(`qa-${i}`, { objeto: 'a  b' }))).muestra.length, 10);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: scripts/corregir-textos.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: corregir-textos.js');

{
  const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(RAIZ, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(RAIZ, 'scripts'), { recursive: true });
  const publicado = path.join(RAIZ, 'data/processed/contratos');
  const trabajo = path.join(RAIZ, 'data/trabajo/contratos');
  const ejecutar = (args = []) => spawnSync(process.execPath, [path.join(RAIZ, 'scripts/corregir-textos.js'), ...args], { cwd: RAIZ, encoding: 'utf-8' });

  const contratos = [
    almacenado('qa-1', { objeto: 'Uno&#xD;dos' }),
    almacenado('qa-2', { expediente: 'A\t1' }),
    almacenado('qa-3'),
  ];
  fs.mkdirSync(publicado, { recursive: true });
  fs.writeFileSync(path.join(publicado, '2026.json'), JSON.stringify(contratos), 'utf-8');
  fs.writeFileSync(path.join(publicado, 'indice.json'),
    JSON.stringify({ total: contratos.length, archivos: [{ anio: '2026', archivo: '2026.json', total: contratos.length }], cargas: [] }), 'utf-8');

  const simulacion = ejecutar();
  assert('sin --confirmar termina sin errores', simulacion.status, 0);
  assert('…dice cuántos contratos cambian', simulacion.stdout.includes('A modificar: 2'), true);
  assert('…y no escribe nada', fs.existsSync(trabajo), false);
  assert('con --dry-run tampoco escribe', [ejecutar(['--dry-run', '--confirmar=2']).status, fs.existsSync(trabajo)].join(), '0,false');
  assert('un número que no coincide se rechaza', ejecutar(['--confirmar=3']).status, 1);
  assert('…sin escribir nada', fs.existsSync(trabajo), false);

  const correccion = ejecutar(['--confirmar=2']);
  assert('con el número exacto termina sin errores', correccion.status, 0);
  assert('…y recuerda resolver las entidades', correccion.stdout.includes('npm run resolve'), true);
  const corregidos = JSON.parse(fs.readFileSync(path.join(trabajo, '2026.json'), 'utf-8'));
  assertDeep('corrige en la copia de trabajo',
    corregidos.map(c => [c.objeto, c.expediente]),
    [['Uno dos', 'QA/2026/1'], ['Servicio de limpieza', 'A 1'], ['Servicio de limpieza', 'QA/2026/1']]);
  const carga = JSON.parse(fs.readFileSync(path.join(trabajo, 'indice.json'), 'utf-8')).cargas.at(-1);
  assertDeep('anota la corrección en el registro de cargas', [carga.tipo, carga.modificados], [TIPO_CARGA.CORRECCION, 2]);
  assert('no toca lo publicado', JSON.parse(fs.readFileSync(path.join(publicado, '2026.json'), 'utf-8'))[0].objeto, 'Uno&#xD;dos');
  const repeticion = ejecutar(['--confirmar=2']);
  assertDeep('repetirla no cambia nada', [repeticion.status, repeticion.stdout.includes('No hay textos que corregir')], [0, true]);
}

terminar();
