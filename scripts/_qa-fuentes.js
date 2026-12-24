/**
 * scripts/_qa-fuentes.js
 *
 * Suite de tests de los identificadores de fuente (scripts/lib/fuentes.js).
 *
 * Comprueba que meta.json, que escribe import-db.js, lista las fuentes que
 * hay en los contratos. Ejecuta import-db de verdad sobre una copia de los
 * scripts en una carpeta temporal, con datos de prueba.
 *
 * Uso: node scripts/_qa-fuentes.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { FUENTE } from './lib/fuentes.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fuentes en meta.json
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fuentes en meta.json (import-db.js)');

{
  const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(RAIZ, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(RAIZ, 'scripts'), { recursive: true });
  // import-db.js necesita sql.js
  fs.symlinkSync(path.join(__dirname, '../node_modules'), path.join(RAIZ, 'node_modules'), 'dir');
  // En el repositorio data/processed/ existe siempre: ahí se publica meta.json
  fs.mkdirSync(path.join(RAIZ, 'data/processed'), { recursive: true });

  // Un contrato solo de PLACSP y otro que aportan PLACSP y TED
  const { guardarContratos } = await import(path.join(RAIZ, 'scripts/lib/almacen-contratos.js'));
  guardarContratos([
    { expediente: 'QA-1', objeto: 'Solo PLACSP', fecha_publicacion: '2026-09-01', fuente: FUENTE.PLACSP, fuentes: [FUENTE.PLACSP] },
    { expediente: 'QA-2', objeto: 'PLACSP y TED', fecha_publicacion: '2026-09-02', fuente: FUENTE.PLACSP, fuentes: [FUENTE.PLACSP, FUENTE.TED] },
  ]);

  const importacion = spawnSync(process.execPath, [path.join(RAIZ, 'scripts/import-db.js')], { cwd: RAIZ, encoding: 'utf-8' });
  assert('import-db termina sin errores', importacion.status, 0);

  const meta = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/processed/meta.json'), 'utf-8'));
  assertDeep('meta.json lista cada fuente una vez y ordenadas', meta.fuentes, [FUENTE.PLACSP, FUENTE.TED].sort());
}

terminar();
