/**
 * scripts/_qa-fuentes.js
 *
 * Suite de tests de los identificadores de fuente (scripts/lib/fuentes.js).
 *
 * Comprueba que cada feed de PLACSP tiene su prioridad y sus periodos del
 * histórico, y que meta.json, que escribe import-db.js, lista las fuentes que
 * hay en los contratos. Ejecuta import-db de verdad sobre una copia de los
 * scripts en una carpeta temporal, con datos de prueba.
 *
 * Uso: node scripts/_qa-fuentes.js
 */

import fs from 'fs';
import path from 'path';
import { FUENTE, prioridadDe } from './lib/fuentes.js';
import { FEEDS_HISTORICO, feedPorClave, periodosDeFeed, primerAnioDeFeed } from './lib/feeds-placsp.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno } from './lib/entorno-temporal.js';

// ─────────────────────────────────────────────────────────────────────────────
// Tests: feeds de PLACSP
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: feeds de PLACSP (prioridad y periodos del histórico)');

{
  for (const { clave, fuente } of FEEDS_HISTORICO) {
    assert(`la fuente del feed ${clave} tiene prioridad`, prioridadDe(fuente) > 0, true);
  }
  assert('los menores tienen la misma prioridad que los perfiles', prioridadDe(FUENTE.PLACSP_MENORES), prioridadDe(FUENTE.PLACSP));

  const hoy = new Date('2026-03-15T12:00:00Z');
  const menores = feedPorClave('menores');
  assert('un rango que empieza antes del primer año del feed se recorta', primerAnioDeFeed(menores, 2017), menores.primerAnio);
  assert('un rango que empieza después del primer año no cambia', primerAnioDeFeed(menores, 2020), 2020);
  assert('un feed sin primer año empieza en el pedido', primerAnioDeFeed(feedPorClave('perfiles'), 2017), 2017);
  assertDeep('no pide periodos anteriores al primer año del feed', periodosDeFeed(menores, 2017, 2018, hoy), ['2018']);
  assertDeep('un rango anterior al primer año no tiene periodos', periodosDeFeed(menores, 2017, 2017, hoy), []);
  assertDeep('un feed sin primer año pide todo el rango', periodosDeFeed(feedPorClave('perfiles'), 2017, 2018, hoy), ['2017', '2018']);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fuentes en meta.json
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fuentes en meta.json (import-db.js)');

{
  const RAIZ = crearEntornoTemporal();
  // En el repositorio data/processed/ existe siempre: ahí se publica meta.json
  fs.mkdirSync(path.join(RAIZ, 'data/processed'), { recursive: true });

  // Un contrato solo de PLACSP, otro que aportan PLACSP y TED y un menor
  const { guardarContratos } = await import(path.join(RAIZ, 'scripts/lib/almacen-contratos.js'));
  guardarContratos([
    { expediente: 'QA-1', objeto: 'Solo PLACSP', fecha_publicacion: '2026-09-01', fuente: FUENTE.PLACSP, fuentes: [FUENTE.PLACSP] },
    { expediente: 'QA-2', objeto: 'PLACSP y TED', fecha_publicacion: '2026-09-02', fuente: FUENTE.PLACSP, fuentes: [FUENTE.PLACSP, FUENTE.TED] },
    { expediente: 'QA-3', objeto: 'Menor', fecha_publicacion: '2026-09-03', fuente: FUENTE.PLACSP_MENORES, fuentes: [FUENTE.PLACSP_MENORES] },
  ]);

  const importacion = ejecutarEnEntorno(RAIZ, 'import-db.js');
  assert('import-db termina sin errores', importacion.status, 0);

  const meta = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/processed/meta.json'), 'utf-8'));
  assertDeep('meta.json lista cada fuente una vez y ordenadas', meta.fuentes, [FUENTE.PLACSP, FUENTE.PLACSP_MENORES, FUENTE.TED].sort());
}

terminar();
