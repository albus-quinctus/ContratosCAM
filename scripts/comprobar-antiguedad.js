/**
 * scripts/comprobar-antiguedad.js
 *
 * Vigía de los datos publicados (vigia-datos.yml): termina con código 1 si la
 * última carga es demasiado antigua, porque la actualización semanal está
 * deshabilitada o falla.
 *
 * Uso: node scripts/comprobar-antiguedad.js
 */

import fs from 'fs';
import { META_FILE } from './lib/almacen-contratos.js';
import { avisoDeAntiguedad } from './lib/salud-lote.js';

const { generado_en: fechaCarga } = JSON.parse(fs.readFileSync(META_FILE, 'utf-8'));
const aviso = avisoDeAntiguedad(fechaCarga, new Date());
if (aviso) {
  console.error(`❌ ${aviso}`);
  process.exit(1);
}
console.log(`✅ Última carga: ${fechaCarga}`);
