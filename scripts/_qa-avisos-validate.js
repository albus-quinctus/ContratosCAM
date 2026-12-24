/**
 * scripts/_qa-avisos-validate.js
 *
 * Suite de tests de los avisos de validate.js que no bloquean la publicación:
 * posibles duplicados (lib/clave-contrato.js, claveDuplicado) y estados del
 * XML desconocidos (lib/estados.js, ESTADOS_XML_CONOCIDOS). Ejecuta de verdad
 * validate.js sobre una copia de los scripts en una carpeta temporal, sin
 * tocar los datos del proyecto.
 *
 * Uso: node scripts/_qa-avisos-validate.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { claveDuplicado } from './lib/clave-contrato.js';
import { ESTADO, CODIGO_ESTADO_XML, ESTADOS_XML } from './lib/estados.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Código de estado que no está en la lista de CODICE */
const CODIGO_DESCONOCIDO = 'XYZ';

/**
 * Contrato almacenado de prueba, válido para validate.js.
 * @param {string} id
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(id, cambios = {}) {
  return {
    id,
    expediente: `EXP-${id}`,
    objeto: `Servicio de prueba ${id}`,
    estado: ESTADO.ADJUDICADO,
    estado_xml: ESTADOS_XML[CODIGO_ESTADO_XML.ADJ],
    organismo: 'Ayuntamiento de Prueba',
    url_origen: `https://contrataciondelestado.es/qa/${id}`,
    fuente: FUENTE.PLACSP,
    fuentes: [FUENTE.PLACSP],
    fecha_publicacion: '2026-09-01',
    fecha_actualizacion: '2026-10-05T07:00:00.000Z',
    ...cambios,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: clave de posible duplicado
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: claveDuplicado()');

{
  const base = almacenado('qa-1', { expediente: '300/2018/01370', objeto: 'Limpieza viaria' });
  assert('ignora puntuación, mayúsculas y tildes',
    claveDuplicado(almacenado('qa-2', { expediente: '300/2018/01370.', objeto: 'LIMPIEZA, VIARIA', organismo: 'Ayuntamiento de prueba' })),
    claveDuplicado(base));
  assert('otro expediente da otra clave',
    claveDuplicado(almacenado('qa-3', { expediente: '300/2018/01371', objeto: 'Limpieza viaria' })) === claveDuplicado(base), false);
  assert('otro organismo da otra clave',
    claveDuplicado({ ...base, organismo: 'Ayuntamiento de Otro' }) === claveDuplicado(base), false);
  assert('sin expediente no hay clave', claveDuplicado({ ...base, expediente: null }), null);
  assert('un expediente solo de puntuación tampoco', claveDuplicado({ ...base, expediente: '..' }), null);
  assert('sin organismo no hay clave', claveDuplicado({ ...base, organismo: '' }), null);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: avisos de validate.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: avisos de validate.js');

{
  const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(RAIZ, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(RAIZ, 'scripts'), { recursive: true });
  const publicado = path.join(RAIZ, 'data/processed/contratos');
  fs.mkdirSync(publicado, { recursive: true });

  /**
   * Publica unos contratos en la carpeta temporal y ejecuta validate.js.
   * @param {object[]} contratos
   * @returns {import('child_process').SpawnSyncReturns<string>}
   */
  const validar = (contratos) => {
    fs.writeFileSync(path.join(publicado, '2026.json'), JSON.stringify(contratos), 'utf-8');
    fs.writeFileSync(path.join(publicado, 'indice.json'),
      JSON.stringify({ total: contratos.length, archivos: [{ anio: '2026', archivo: '2026.json', total: contratos.length }], cargas: [] }), 'utf-8');
    return spawnSync(process.execPath, [path.join(RAIZ, 'scripts/validate.js')], { cwd: RAIZ, encoding: 'utf-8' });
  };

  const limpio = validar([almacenado('qa-1'), almacenado('qa-2')]);
  assert('sin duplicados ni estados raros termina sin errores', limpio.status, 0);
  assert('…dice que no hay duplicados', limpio.stdout.includes('No se encontraron duplicados'), true);
  assert('…y que los estados del XML son conocidos', limpio.stdout.includes('Todos los estados del XML son conocidos'), true);

  const conAvisos = validar([
    almacenado('qa-1', { expediente: 'EXP-1', objeto: 'Obra' }),
    almacenado('qa-2', { expediente: 'EXP-1.', objeto: 'obra' }),
    almacenado('qa-3', { estado_xml: CODIGO_DESCONOCIDO }),
  ]);
  assert('los avisos no bloquean la publicación', conAvisos.status, 0);
  assert('avisa de un grupo de dos posibles duplicados', conAvisos.stdout.includes('1 grupos de posibles duplicados (2 contratos'), true);
  assert('…con sus ids como ejemplo', conAvisos.stdout.includes('qa-1, qa-2'), true);
  assert('avisa del estado del XML desconocido, con su valor',
    conAvisos.stdout.includes(`1 contratos con estado XML desconocido "${CODIGO_DESCONOCIDO}"`), true);
}

terminar();
