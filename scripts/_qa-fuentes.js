/**
 * scripts/_qa-fuentes.js
 *
 * Suite de tests de los identificadores de fuente (scripts/lib/fuentes.js).
 *
 * Comprueba que cada feed de PLACSP tiene su prioridad y sus periodos del
 * histórico, que meta.json, que se escribe al publicar, lista las fuentes que
 * hay en los contratos y que import-db.js lleva todos los contratos a SQLite.
 * Ejecuta import-db de verdad sobre una copia de los scripts en una carpeta
 * temporal, con datos de prueba.
 *
 * Uso: node scripts/_qa-fuentes.js
 */

import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';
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
// Tests: meta.json y base de datos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fuentes en meta.json y base de datos (import-db.js)');

{
  const RAIZ = crearEntornoTemporal();

  // Un contrato solo de PLACSP, otro que aportan PLACSP y TED y un menor; dos comparten expediente
  const almacen = await import(path.join(RAIZ, 'scripts/lib/almacen-contratos.js'));
  const contrato = (id, expediente, fuentes) => ({
    id, expediente, objeto: `Contrato ${id}`, fecha_publicacion: '2026-09-01', fuente: fuentes[0], fuentes,
  });
  almacen.guardarContratos([
    contrato('a', 'QA-1', [FUENTE.PLACSP]),
    contrato('b', 'QA-2', [FUENTE.PLACSP, FUENTE.TED]),
    contrato('c', 'QA-1', [FUENTE.PLACSP_MENORES]),
  ]);

  /** Filas de una consulta sobre la base de datos generada */
  const SQL = await initSqlJs();
  const consultar = sql => {
    const db = new SQL.Database(fs.readFileSync(path.join(RAIZ, 'data/db/contratos.db')));
    const filas = db.exec(sql)[0]?.values ?? [];
    db.close();
    return filas;
  };
  const ids = () => consultar('SELECT id FROM contratos ORDER BY id').flat();

  assert('import-db termina sin errores', ejecutarEnEntorno(RAIZ, 'import-db.js').status, 0);
  assertDeep('la base de datos conserva los contratos que comparten expediente', ids(), ['a', 'b', 'c']);
  assert('…y import-db no escribe meta.json', fs.existsSync(path.join(RAIZ, 'data/processed/meta.json')), false);

  almacen.marcarTrabajoValidado();
  almacen.publicarTrabajo();
  const meta = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/processed/meta.json'), 'utf-8'));
  assertDeep('meta.json lista cada fuente una vez y ordenadas', meta.fuentes, [FUENTE.PLACSP, FUENTE.PLACSP_MENORES, FUENTE.TED].sort());

  almacen.guardarContratos([contrato('d', 'QA-4', [FUENTE.PLACSP])]);
  assert('una segunda importación termina sin errores', ejecutarEnEntorno(RAIZ, 'import-db.js').status, 0);
  assertDeep('…y la base de datos se crea de cero', ids(), ['d']);
}

terminar();
