/**
 * scripts/resolve-entities.js
 *
 * Resuelve la identidad de adjudicatarios y organismos en los contratos normalizados.
 * Usa el módulo entity-resolver.js con un registro maestro (entities.json).
 *
 * Pipeline:
 *   1. Carga los contratos normalizados (lib/almacen-contratos.js)
 *   2. Carga o genera entities.json (registro maestro)
 *   3. Aplica resolución de entidades (asigna entity_id, unifica nombres y
 *      conserva el nombre de la fuente en adjudicatario_original)
 *   4. Guarda contratos actualizados y registro actualizado
 *
 * Los NIF no fiables (control erróneo, formato desconocido o de relleno) no
 * se usan para aprender nombres; el contrato se agrupa por nombre solo si
 * apunta a un único NIF fiable. Los que no se pueden resolver con seguridad
 * quedan anotados para revisión.
 *
 * Uso:
 *   node scripts/resolve-entities.js                      → resolución normal
 *   node scripts/resolve-entities.js --rebuild            → regenera el registro desde cero
 *   node scripts/resolve-entities.js --dry-run            → todo en memoria: muestra los cambios y las filas de
 *                                                           revisión (con NIF) sin escribir nada
 *   node scripts/resolve-entities.js --listado=RUTA.json  → además guarda { cambios, revision } en ese fichero
 *                                                           (no puede estar dentro de data/)
 *
 * Entrada:  data/trabajo/contratos/ si hay cambios sin publicar, si no data/processed/contratos/
 * Salida:   data/trabajo/contratos/ (se publica con npm run validate && npm run publicar)
 *           data/processed/entities.json (registro maestro)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  EntityResolver,
  construirRegistro,
  aplicarResolucion,
  categorizarOrganismo,
  marcarUTE,
  MOTIVO_REVISION,
  VIA_RESOLUCION,
} from './lib/entity-resolver.js';
import { dirVigente, leerContratos, guardarContratos, tamanoContratosKb, TRABAJO_DIR, PUBLICADO_DIR } from './lib/almacen-contratos.js';
import { opcion } from './lib/argumentos.js';
import { RAIZ } from './lib/comprobaciones.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTITIES_FILE = path.join(__dirname, '../data/processed/entities.json');
const DATA_DIR = path.join(RAIZ, 'data');

/** Opciones de línea de comandos */
const FLAG_REBUILD = '--rebuild';
const FLAG_DRY_RUN = '--dry-run';
const OPCION_LISTADO = 'listado';

/** Líneas que se muestran como máximo de cada sección del informe */
const MAX_LINEAS_LISTADO = 50;

// ─────────────────────────────────────────────────────────────────────────────
// Tabla de organismos conocidos (migrada desde transform.js)
// ─────────────────────────────────────────────────────────────────────────────

const ORGANISMOS_CONOCIDOS = {
  consejeria_sanidad: {
    nombre_canonico: 'Consejería de Sanidad',
    aliases: [
      'Consejeria de Sanidad',
      'CONSEJERÍA DE SANIDAD',
      'Consejería de Sanidad de la Comunidad de Madrid',
      'Consejería de Sanidad Comunidad de Madrid',
      'Consejería de Sanidad, Secretaría General Técnica',
      'Comunidad de Madrid, Consejería de Sanidad, Hospital General Universitario Gregorio Marañón',
    ],
  },
  consejeria_educacion: {
    nombre_canonico: 'Consejería de Educación, Ciencia y Universidades',
    aliases: [
      'Consejeria de Educación, Ciencia y Universidades',
      'CONSEJERÍA DE EDUCACIÓN, CIENCIA Y UNIVERSIDADES',
      'Consejería de Educación y Juventud',
      'Consejeria de Educacion',
      'Consejería de Educación, Juventud y Deporte de la Comunidad de Madrid, Dirección General de Infraestructuras y Servicios',
      'Consejería de Educación, Juventud y Deporte de la Comunidad de Madrid. Dirección General de Infraestructuras y Servicios',
      'Consejería de Educación, Juventud y Deporte, Secretaría General Técnica',
    ],
  },
  consejeria_transportes: {
    nombre_canonico: 'Consejería de Transportes, Vivienda e Infraestructuras',
    aliases: [
      'Consejeria de Transportes, Movilidad e Infraestructuras',
      'CONSEJERÍA DE TRANSPORTES, MOVILIDAD E INFRAESTRUCTURAS',
      'Consejería de Transportes e Infraestructuras',
      'Consejería de Transportes, Movilidad e Infraestructuras',
      'Consejería de Transportes, Vivienda e Infraestrestructuras',
    ],
  },
  consejeria_hacienda: {
    nombre_canonico: 'Consejería de Hacienda y Función Pública',
    aliases: [
      'Consejeria de Hacienda y Función Pública',
      'CONSEJERÍA DE HACIENDA Y FUNCIÓN PÚBLICA',
      'Consejería de Hacienda',
    ],
  },
  consejeria_medio_ambiente: {
    nombre_canonico: 'Consejería de Medio Ambiente, Agricultura e Interior',
    aliases: [
      'Consejeria de Medio Ambiente, Agricultura e Interior',
      'CONSEJERÍA DE MEDIO AMBIENTE, AGRICULTURA E INTERIOR',
      'Consejería de Medio Ambiente y Ordenación del Territorio',
      'Comunidad de Madrid, Consejería de Medio Ambiente, Administración Local y Ordenación del Territorio',
    ],
  },
  consejeria_presidencia: {
    nombre_canonico: 'Consejería de Presidencia, Justicia y Portavocía del Gobierno',
    aliases: [
      'Consejeria de Presidencia, Justicia y Administración Local',
      'CONSEJERÍA DE PRESIDENCIA, JUSTICIA Y ADMINISTRACIÓN LOCAL',
      'Consejería de Presidencia, Justicia y Administración Local',
      'Consejería de Presidencia, Justicia y Portavocía del Gobierno',
      'Comunidad de Madrid, Consejería de Presidencia, Justicia y Portavocía del Gobierno',
      'Comunidad de Madrid-Consejería de Presidencia, Justicia y Portavocía del Gobierno',
    ],
  },
  consejeria_economia: {
    nombre_canonico: 'Consejería de Economía, Hacienda y Empleo',
    aliases: [
      'Consejeria de Economía, Hacienda y Empleo',
      'CONSEJERÍA DE ECONOMÍA, HACIENDA Y EMPLEO',
      'Consejería de Economía, Empleo y Hacienda',
    ],
  },
  consejeria_politicas_sociales: {
    nombre_canonico: 'Consejería de Políticas Sociales y Familia',
    aliases: [
      'Consejería de Políticas Sociales y Familia',
    ],
  },
  canal_isabel_ii: {
    nombre_canonico: 'Canal de Isabel II',
    aliases: [
      'Canal de Isabel II, S.A.',
      'Canal de Isabel II SA',
      'CANAL DE ISABEL II',
      'Canal Isabel II',
    ],
  },
  amas: {
    nombre_canonico: 'Agencia Madrileña de Atención Social',
    aliases: [
      'Agencia Madrileña de Atención Social (AMAS)',
      'AGENCIA MADRILEÑA DE ATENCIÓN SOCIAL',
    ],
  },
  adif_alta_velocidad: {
    nombre_canonico: 'Adif, Alta Velocidad',
    aliases: [
      'ADI, Alta Velocidad',
      'ADIF-Alta Velocidad',
      'Administrador de Infraestructuras Ferroviarias',
      'Entidad Pública Empresarial Administrador de Infraestructuras Ferroviarias',
    ],
  },
  agencia_vivienda_social: {
    nombre_canonico: 'Agencia de Vivienda Social de la Comunidad de Madrid',
    aliases: [
      'Agencia de Vivienda Social',
    ],
  },
  agencia_digital: {
    nombre_canonico: 'Agencia para la Administración Digital de la Comunidad de Madrid',
    aliases: [
      'Agencia para la Administración Digital de la CM',
    ],
  },
  sermas: {
    nombre_canonico: 'Servicio Madrileño de Salud',
    aliases: [
      'Servicio Madrileño de Salud, Consejería de Sanidad',
      'Servicio Madrileño de la Salud, Hospital Universitario Ramón y Cajal',
      'Servicio Madrileño de Salud, Subdirección General de Contratación y Compras de Medicamentos y Productos Sanitarios, Servicio de Contratación Administrativa',
    ],
  },
  hospital_12_octubre: {
    nombre_canonico: 'Servicio Madrileño de Salud, Hospital Universitario 12 de Octubre',
    aliases: [
      'Servicio Madrileño de Salud — Hospital Universitario «12 de Octubre»',
      'Servicio Madrileño de Salud, Hospital Universitario, 12 de Octubre',
    ],
  },
  hospital_cruz_roja: {
    nombre_canonico: 'Servicio Madrileño de Salud, Hospital Central de la Cruz Roja San José y Santa Adela',
    aliases: [
      'Servicio Madrileño de Salud, Hospital Central de la Cruz Roja «San José y Santa Adela»',
    ],
  },
  hospital_puerta_hierro: {
    nombre_canonico: 'Hospital Universitario Puerta de Hierro de Majadahonda',
    aliases: [
      'Hospital Universitario Puerta de Hierro de Majadahonda, Madrid',
    ],
  },
  renfe_viajeros: {
    nombre_canonico: 'Renfe Viajeros',
    aliases: [
      'Renfe viajeros',
      'Renfe Viajeros Sociedad Mercantil Estatal, S.A. — Gerencia de Área de Control de Gestión y Compras',
      'Renfe Viajeros, S.A., Gerencia de Área de Control de Gestión y Compras',
    ],
  },
  renfe_operadora: {
    nombre_canonico: 'Renfe Operadora',
    aliases: [
      'Renfe, Operadora',
      'Renfe Operadora, DG Económico-Financiera, Gerencia de Área de Compras y Patrimonio',
      'Renfe Operadora, Dirección General Económico-Financiera, Gerencia de Área de Compras y Patrimonio',
      'RENFE Operadora, D.G. Económico- Financiera, Gerencia de Área de Compras y Patrimonio',
    ],
  },
  renfe_fabricacion: {
    nombre_canonico: 'Renfe Fabricación y Mantenimiento',
    aliases: [
      'Renfe, Fabricación y Mantenimiento, S.A.',
      'Renfe Fabricación y Mantenimiento, S.A. — G. Área de Control de Gestión y Compras',
    ],
  },
  senado: {
    nombre_canonico: 'Senado de España',
    aliases: [
      'Senado',
    ],
  },
  tesoreria_ss: {
    nombre_canonico: 'Tesorería General de la Seguridad Social',
    aliases: [
      'Tesoreria General de la Seguridad Social',
      'Tesorería General de la Seguridad Social, Gerencia de Informática de la Seguridad Social',
    ],
  },
  ayto_madrid_regimen: {
    nombre_canonico: 'Ayuntamiento de Madrid, Servicio de Régimen Administrativo y Económico de la Gerencia de la Ciudad',
    aliases: [
      'Ayuntamiento de Madrid, Servicio de Regimen Administrativo y Económico de la Gerencia de la Ciudad',
    ],
  },
  ayto_madrid_economia: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda',
    aliases: [
      'Ayuntamiento de Madrid, Área de Gobierno se Economía y Hacienda',
      'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda, Secretaria General Técnica, Servicio de Contratación',
      'Ayuntamiento de Madrid, Área de Gobierno de Economía y Hacienda, Secretaria General Técnica; Servicio de Contratación',
    ],
  },
  ayto_madrid_cultura: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Cultura y Deportes',
    aliases: [
      'Ayuntamiento de Madrid, Área se Gobierno de Cultura y Deportes',
      'Ayuntamiento de Madrid — Área de Gobierno de Cultura y Deportes',
    ],
  },
  ayto_madrid_salud_seguridad: {
    nombre_canonico: 'Ayuntamiento de Madrid, Área de Gobierno de Salud, Seguridad y Emergencias',
    aliases: [
      'Ayuntamiento de Madrid, Área de Gobierno de Salud, Seguridad y Emergencias, Servicio de Contratación',
    ],
  },
  mercamadrid: {
    nombre_canonico: 'Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID)',
    aliases: [
      'Comisión Ejecutiva de Consejeros de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
      'Consejo de Administración de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
      'Dirección General de Mercados Centrales de Abastecimiento de Madrid S.A. (MERCAMADRID S.A.)',
    ],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Informe de cambios y revisión
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Texto de un NIF y su estado para las líneas del informe.
 * @param {{ nif_adjudicatario: string|null, estado_nif: string|null }} fila
 * @returns {string}
 */
function textoNif({ nif_adjudicatario: nif, estado_nif: estado }) {
  return nif ? `NIF=${nif} (${estado})` : 'sin NIF';
}

/**
 * Texto de los candidatos de una fila, o cadena vacía si no hay.
 * @param {string[]} candidatos
 * @returns {string}
 */
function textoCandidatos(candidatos) {
  return candidatos.length > 0 ? ` (candidatos: ${candidatos.join(', ')})` : '';
}

/**
 * Línea del informe de un contrato cuya resolución cambia.
 * @param {object} cambio - Elemento de `cambios` de aplicarResolucion
 * @returns {string}
 */
function lineaCambio(cambio) {
  const nombre = cambio.adjudicatario_antes !== cambio.adjudicatario_despues
    ? ` | «${cambio.adjudicatario_antes}» → «${cambio.adjudicatario_despues}»`
    : '';
  return `• [${cambio.via}] ${cambio.id} ${textoNif(cambio)} «${cambio.nombre_fuente}» `
    + `${cambio.entity_id_antes} → ${cambio.entity_id_despues}${nombre}${textoCandidatos(cambio.candidatos)}`;
}

/**
 * Línea del informe de un contrato anotado para revisión.
 * @param {object} fila - Elemento de `revision` de aplicarResolucion
 * @returns {string}
 */
function lineaRevision(fila) {
  return `• [${fila.motivo}] ${fila.id} ${textoNif(fila)} «${fila.adjudicatario}» `
    + `→ ${fila.entity_id}${textoCandidatos(fila.candidatos)}`;
}

/**
 * Muestra una sección del informe con un máximo de MAX_LINEAS_LISTADO líneas.
 * @param {string} titulo
 * @param {object[]} filas
 * @param {(fila: object) => string} formatear
 */
function imprimirSeccion(titulo, filas, formatear) {
  console.log(`\n${titulo} (${filas.length})`);
  filas.slice(0, MAX_LINEAS_LISTADO).forEach(fila => console.log(`  ${formatear(fila)}`));
  if (filas.length > MAX_LINEAS_LISTADO) {
    console.log(`  … y ${filas.length - MAX_LINEAS_LISTADO} más`);
  }
}

/**
 * Muestra el recuento de contratos de cada valor de una clasificación.
 * @param {string} titulo
 * @param {object[]} filas
 * @param {string} campo - Campo de cada fila por el que se cuenta
 * @param {string[]} valores - Valores que se muestran, aunque no tengan filas
 */
function imprimirRecuento(titulo, filas, campo, valores) {
  console.log(`   ${titulo}:`);
  for (const valor of valores) {
    console.log(`     ${valor}: ${filas.filter(fila => fila[campo] === valor).length}`);
  }
}

/**
 * Comprueba que el listado no se escribe dentro de data/.
 * @param {string} ruta
 * @throws {Error} Si la ruta cae dentro de data/
 */
function validarRutaListado(ruta) {
  const relativa = path.relative(DATA_DIR, path.resolve(ruta));
  if (!relativa.startsWith('..') && !path.isAbsolute(relativa)) {
    throw new Error(`--${OPCION_LISTADO} no puede apuntar dentro de data/: ${ruta}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const rebuild = args.includes(FLAG_REBUILD);
  const dryRun = args.includes(FLAG_DRY_RUN);
  const rutaListado = opcion(args, OPCION_LISTADO);
  if (rutaListado !== null) validarRutaListado(rutaListado);

  console.log('🏷️  ContratosCAM — Resolución de entidades');
  if (dryRun) console.log(`🔍 Simulación (${FLAG_DRY_RUN}): no se escribe nada`);
  console.log('═'.repeat(60));

  // 1. Cargar contratos
  if (!dirVigente()) {
    console.error(`❌ No se encontraron contratos en: ${path.relative(process.cwd(), PUBLICADO_DIR)}/`);
    console.error('   Ejecuta primero: npm run transform');
    process.exit(1);
  }

  const contratos = leerContratos();
  console.log(`📥 ${contratos.length} contratos cargados`);

  // 2. Cargar o construir registro maestro
  const registroPrevio = fs.existsSync(ENTITIES_FILE)
    ? JSON.parse(fs.readFileSync(ENTITIES_FILE, 'utf-8'))
    : null;
  const aliasesAntes = Object.keys(registroPrevio?.aliases_sin_nif || {}).length;
  let registroBase = null;
  if (!rebuild && registroPrevio) {
    registroBase = registroPrevio;
    console.log(`📂 Registro existente: ${Object.keys(registroBase.empresas || {}).length} empresas`);
  } else {
    console.log(rebuild
      ? '🔄 Reconstruyendo registro desde cero (--rebuild)'
      : '📂 Sin registro previo — generando semilla');
  }

  // Asegurar que organismos conocidos están en el registro
  if (!registroBase) registroBase = { empresas: {}, aliases_sin_nif: {}, organismos: {} };
  registroBase.organismos = { ...ORGANISMOS_CONOCIDOS, ...(registroBase.organismos || {}) };

  // 3. Construir/actualizar registro desde los datos
  console.log('\n🔧 Paso 1: Construir registro maestro desde datos...');
  const registro = construirRegistro(contratos, registroBase);

  const numEmpresas = Object.keys(registro.empresas).length;
  const numAliases = Object.keys(registro.aliases_sin_nif).length;
  const numOrganismos = Object.keys(registro.organismos).length;
  console.log(`   ${numEmpresas} empresas en registro`);
  console.log(`   ${numAliases} aliases sin NIF indexados (antes: ${aliasesAntes})`);
  console.log(`   ${numOrganismos} organismos conocidos`);

  // 4. Aplicar resolución
  console.log('\n🏷️  Paso 2: Aplicar resolución de entidades...');
  const resolver = new EntityResolver(registro);
  const { contratos: resueltos, stats, cambios, revision } = aplicarResolucion(contratos, resolver);

  console.log(`   ${stats.resueltos} contratos con entity_id resuelto`);
  console.log(`   ${stats.agrupados} agrupados por nombre pese a tener un NIF no fiable`);
  console.log(`   ${stats.sinResolver} contratos sin match en registro (entity_id provisional)`);
  console.log(`   ${stats.organismosNormalizados} organismos normalizados`);

  const cambiosEntityId = cambios.filter(c => c.entity_id_antes !== c.entity_id_despues);
  console.log(`   ${cambiosEntityId.length} contratos cambian de entity_id`);
  imprimirRecuento('Por vía', cambiosEntityId, 'via', Object.values(VIA_RESOLUCION));
  console.log(`   ${cambios.filter(c => c.adjudicatario_antes !== c.adjudicatario_despues).length} contratos cambian de adjudicatario`);
  console.log(`   ${cambios.filter(c => c.gana_original).length} contratos ganan adjudicatario_original`);
  console.log(`   ${revision.length} contratos para revisión:`);
  imprimirRecuento('Por motivo', revision, 'motivo', Object.values(MOTIVO_REVISION));

  if (rutaListado !== null) {
    fs.writeFileSync(rutaListado, JSON.stringify({ cambios, revision }, null, 2), 'utf-8');
    console.log(`   Listado guardado en ${rutaListado}`);
  }
  if (dryRun) {
    imprimirSeccion('Contratos que cambian', cambios, lineaCambio);
    imprimirSeccion('Contratos para revisión', revision, lineaRevision);
  }

  // 4b. Categorizar organismos
  console.log('\n📂 Paso 2b: Categorizar organismos...');
  const conteoCategorias = {};
  for (const c of resueltos) {
    const { categoria } = categorizarOrganismo(c.organismo);
    c.categoria_organismo = categoria;
    conteoCategorias[categoria] = (conteoCategorias[categoria] || 0) + 1;
  }
  const numCategorias = Object.keys(conteoCategorias).length;
  console.log(`   ${numCategorias} categorías asignadas:`);
  for (const [cat, n] of Object.entries(conteoCategorias).sort((a, b) => b[1] - a[1])) {
    console.log(`     ${cat}: ${n} contratos`);
  }

  // 4c. Detectar UTEs y extraer miembros
  console.log('\n🤝 Paso 2c: Detectar UTEs...');
  let conteoUtes = 0;
  let conteoConMiembros = 0;
  for (const c of resueltos) {
    const { esUte, miembros } = marcarUTE(c);
    if (esUte) conteoUtes++;
    if (miembros.length > 0) conteoConMiembros++;
  }
  console.log(`   ${conteoUtes} contratos de UTEs detectados`);
  console.log(`   ${conteoConMiembros} con miembros extraídos`);

  if (dryRun) {
    console.log('\n✅ Simulación completada: no se ha escrito nada.');
    return;
  }

  // 5. Guardar resultados
  console.log('\n💾 Paso 3: Guardar resultados...');
  guardarContratos(resueltos);
  fs.writeFileSync(ENTITIES_FILE, JSON.stringify(registro, null, 2), 'utf-8');

  const tamContratos = tamanoContratosKb();
  const tamEntities = (fs.statSync(ENTITIES_FILE).size / 1024).toFixed(1);
  console.log(`   ${path.relative(process.cwd(), TRABAJO_DIR)}/ (${tamContratos} KB)`);
  console.log(`   ${path.basename(ENTITIES_FILE)} (${tamEntities} KB)`);

  // Resumen
  console.log('\n' + '═'.repeat(60));
  console.log('📊 RESUMEN');
  console.log('─'.repeat(60));
  console.log(`  Empresas en registro:     ${numEmpresas}`);
  console.log(`  Aliases sin NIF:          ${numAliases}`);
  console.log(`  Contratos resueltos:      ${stats.resueltos} / ${contratos.length}`);
  console.log(`  Organismos normalizados:  ${stats.organismosNormalizados}`);
  console.log('═'.repeat(60));
  console.log('\n✅ Resolución completada.');
  console.log('💡 Siguiente paso: npm run validate && npm run publicar');
}

main().catch(err => {
  console.error('❌ Error fatal:', err.message);
  process.exit(1);
});
