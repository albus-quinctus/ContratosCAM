/**
 * scripts/import-db.js
 *
 * Importa los contratos vigentes (data/trabajo/contratos/ si hay cambios sin
 * publicar, si no data/processed/contratos/)
 * a la base de datos SQLite en data/db/contratos.db.
 *
 * Usa sql.js (SQLite compilado a WebAssembly) — no requiere Visual Studio
 * ni compilación nativa. Funciona en cualquier plataforma sin configuración.
 *
 * Uso: node scripts/import-db.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import initSqlJs from 'sql.js';
import { dirVigente, leerContratos } from './lib/almacen-contratos.js';
import { FUENTE } from './lib/fuentes.js';
import { fuentesDe } from './lib/integrar-lote.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PROCESSED_DIR = path.join(__dirname, '../data/processed');
const DB_DIR = path.join(__dirname, '../data/db');
const DB_PATH = path.join(DB_DIR, 'contratos.db');
const META_PATH = path.join(PROCESSED_DIR, 'meta.json');

// ─────────────────────────────────────────────────────────────────────────────
// Esquema de la base de datos
// ─────────────────────────────────────────────────────────────────────────────

/** Nombres de las tablas */
const TABLA = Object.freeze({
  CONTRATOS: 'contratos',
  IMPORTACIONES: 'importaciones',
  BUSQUEDA: 'contratos_busqueda',
});

const SQL_CREAR_TABLAS = `
  CREATE TABLE IF NOT EXISTS ${TABLA.CONTRATOS} (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    expediente              TEXT UNIQUE,
    objeto                  TEXT NOT NULL,
    tipo                    TEXT,
    procedimiento           TEXT,
    organismo               TEXT,
    importe                 REAL,
    importe_iva             REAL,
    adjudicatario           TEXT,
    nif_adjudicatario       TEXT,
    fecha_publicacion       TEXT,
    fecha_adjudicacion      TEXT,
    fecha_formalizacion     TEXT,
    url_origen              TEXT,
    fuente                  TEXT DEFAULT '${FUENTE.PLACSP}',
    num_ofertas             INTEGER,
    ted_publication_number  TEXT,
    created_at              TEXT DEFAULT (datetime('now')),
    updated_at              TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_organismo
    ON ${TABLA.CONTRATOS}(organismo);

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_tipo
    ON ${TABLA.CONTRATOS}(tipo);

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_fecha_publicacion
    ON ${TABLA.CONTRATOS}(fecha_publicacion);

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_importe
    ON ${TABLA.CONTRATOS}(importe);

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_adjudicatario
    ON ${TABLA.CONTRATOS}(adjudicatario);

  CREATE INDEX IF NOT EXISTS idx_${TABLA.CONTRATOS}_fuente
    ON ${TABLA.CONTRATOS}(fuente);

  CREATE TABLE IF NOT EXISTS ${TABLA.IMPORTACIONES} (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha        TEXT DEFAULT (datetime('now')),
    registros    INTEGER,
    insertados   INTEGER,
    errores      INTEGER DEFAULT 0
  );
`;

// SQL para crear tabla de búsqueda de texto (alternativa a FTS5)
// Nota: sql.js (WebAssembly) no incluye el módulo FTS5.
// Cuando se migre a Turso/better-sqlite3 (Fase 6), se activará FTS5 real.
// Por ahora, usamos una tabla auxiliar con texto concatenado para búsqueda LIKE.
const SQL_CREAR_BUSQUEDA = `
  DROP TABLE IF EXISTS ${TABLA.BUSQUEDA};

  CREATE TABLE ${TABLA.BUSQUEDA} (
    contrato_id  INTEGER PRIMARY KEY,
    texto        TEXT NOT NULL
  );

  INSERT INTO ${TABLA.BUSQUEDA} (contrato_id, texto)
    SELECT id,
      LOWER(
        COALESCE(objeto, '') || ' ' ||
        COALESCE(organismo, '') || ' ' ||
        COALESCE(adjudicatario, '') || ' ' ||
        COALESCE(expediente, '')
      )
    FROM ${TABLA.CONTRATOS};

  CREATE INDEX IF NOT EXISTS idx_busqueda_texto
    ON ${TABLA.BUSQUEDA}(texto);
`;

// ─────────────────────────────────────────────────────────────────────────────
// Función principal
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🗄️  ContratosCAM — Importación a base de datos');
  console.log('═'.repeat(50));

  // Verificar que existe el JSON normalizado
  if (!dirVigente()) {
    console.error('❌ No se encontraron contratos en data/processed/contratos/');
    console.error('   Ejecuta primero: npm run transform');
    process.exit(1);
  }

  // Crear directorio de BD si no existe
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }

  // Leer datos normalizados
  console.log('\n📂 Leyendo datos normalizados...');
  const contratos = leerContratos();
  console.log(`   Registros a importar: ${contratos.length}`);

  // Inicializar sql.js
  console.log('\n⚙️  Inicializando SQLite (sql.js)...');
  const SQL = await initSqlJs();

  // Cargar BD existente o crear nueva
  let db;
  if (fs.existsSync(DB_PATH)) {
    console.log('   Cargando base de datos existente...');
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    console.log('   Creando nueva base de datos...');
    db = new SQL.Database();
  }

  // Crear tablas e índices
  console.log('\n🏗️  Creando tablas e índices...');
  db.run(SQL_CREAR_TABLAS);

  // Importar registros
  console.log('\n⬆️  Importando registros...');

  let procesados = 0;
  let errores = 0;

  // Usar transacción para mayor velocidad
  db.run('BEGIN TRANSACTION');

  const camposInsert = [
    'expediente', 'objeto', 'tipo', 'procedimiento', 'organismo',
    'importe', 'importe_iva', 'adjudicatario', 'nif_adjudicatario',
    'fecha_publicacion', 'fecha_adjudicacion', 'fecha_formalizacion',
    'url_origen', 'fuente', 'num_ofertas', 'ted_publication_number',
  ];

  for (const contrato of contratos) {
    try {
      // Asegurarse de que objeto no sea null (campo NOT NULL)
      if (!contrato.objeto) {
        contrato.objeto = contrato.expediente || 'Sin descripción';
      }

      const params = camposInsert.map(campo => contrato[campo] ?? null);

      if (contrato.expediente) {
        // UPSERT: INSERT con ON CONFLICT maneja inserción y actualización atómicamente
        db.run(`
          INSERT INTO ${TABLA.CONTRATOS} (
            expediente, objeto, tipo, procedimiento, organismo,
            importe, importe_iva, adjudicatario, nif_adjudicatario,
            fecha_publicacion, fecha_adjudicacion, fecha_formalizacion,
            url_origen, fuente, num_ofertas, ted_publication_number, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(expediente) DO UPDATE SET
            objeto                = excluded.objeto,
            tipo                  = excluded.tipo,
            procedimiento         = excluded.procedimiento,
            organismo             = excluded.organismo,
            importe               = excluded.importe,
            importe_iva           = excluded.importe_iva,
            adjudicatario         = excluded.adjudicatario,
            nif_adjudicatario     = excluded.nif_adjudicatario,
            fecha_publicacion     = excluded.fecha_publicacion,
            fecha_adjudicacion    = excluded.fecha_adjudicacion,
            fecha_formalizacion   = excluded.fecha_formalizacion,
            url_origen            = excluded.url_origen,
            fuente                = excluded.fuente,
            num_ofertas           = excluded.num_ofertas,
            ted_publication_number = excluded.ted_publication_number,
            updated_at            = datetime('now')
        `, params);
      } else {
        // Sin expediente: insertar sin clave única (no se puede deduplicar)
        db.run(`
          INSERT INTO ${TABLA.CONTRATOS} (
            expediente, objeto, tipo, procedimiento, organismo,
            importe, importe_iva, adjudicatario, nif_adjudicatario,
            fecha_publicacion, fecha_adjudicacion, fecha_formalizacion,
            url_origen, fuente, num_ofertas, ted_publication_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, params);
      }

      procesados++;
    } catch (err) {
      errores++;
      if (errores <= 5) {
        console.error(`  ⚠️  Error en registro: ${err.message}`);
      }
    }
  }

  db.run('COMMIT');

  // Registrar la importación
  db.run(
    `INSERT INTO ${TABLA.IMPORTACIONES} (registros, insertados, errores) VALUES (?, ?, ?)`,
    [contratos.length, procesados, errores]
  );

  // Crear tabla auxiliar de búsqueda de texto
  console.log('\n🔍 Creando índice de búsqueda de texto...');
  db.run(SQL_CREAR_BUSQUEDA);
  const searchCount = db.exec(`SELECT COUNT(*) FROM ${TABLA.BUSQUEDA}`)[0]?.values[0][0] ?? 0;
  console.log(`   Registros indexados para búsqueda: ${searchCount}`);

  // Estadísticas finales
  const totalEnBD = db.exec(`SELECT COUNT(*) FROM ${TABLA.CONTRATOS}`)[0]?.values[0][0] ?? 0;
  const organismos = db.exec(`SELECT COUNT(DISTINCT organismo) FROM ${TABLA.CONTRATOS}`)[0]?.values[0][0] ?? 0;
  const importeRow = db.exec(`SELECT SUM(importe) FROM ${TABLA.CONTRATOS}`)[0]?.values[0][0];

  // Guardar la BD en disco
  console.log('\n💾 Guardando base de datos en disco...');
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
  db.close();

  // Escribir meta.json con metadatos de la última actualización
  const meta = {
    generado_en: new Date().toISOString(),
    total_contratos: procesados,
    // Fuentes que han aportado algún contrato de los datos importados
    fuentes: [...new Set(contratos.flatMap(fuentesDe))].sort(),
  };
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2), 'utf-8');
  console.log(`\n📋 Metadatos escritos en: ${path.basename(META_PATH)}`);

  console.log('\n' + '═'.repeat(50));
  console.log('✅ Importación completada.');
  console.log(`   Procesados:   ${procesados}`);
  if (errores > 0) console.log(`   Errores:      ${errores}`);
  console.log('\n📊 Estado de la base de datos:');
  console.log(`   Total contratos: ${Number(totalEnBD).toLocaleString('es-ES')}`);
  console.log(`   Organismos:      ${Number(organismos).toLocaleString('es-ES')}`);
  if (importeRow) {
    console.log(`   Importe total:   ${Number(importeRow).toLocaleString('es-ES', {
      style: 'currency', currency: 'EUR',
    })}`);
  }
  console.log(`\n📁 Base de datos: ${DB_PATH}`);
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
