/**
 * scripts/correcciones/009-relectura-ted.js
 *
 * Contratos de TED guardados con una lectura incompleta de los anuncios: sin
 * título ni adjudicatario en el formato R2.0.8, con la fecha de envío del
 * anuncio como fecha de adjudicación y con importes con IVA como importe sin
 * IVA. Volver a integrarlos no los corrige: a igualdad de versión gana lo
 * almacenado (ver lib/integrar-lote.js).
 *
 * Los valores releídos están en 009-relectura-ted.json, por número de
 * publicación, porque los anuncios (data/raw/) no se versionan. Los de
 * CAMPOS_SUSTITUIDOS reemplazan a los guardados, también con null; los de
 * CAMPOS_RELLENADOS solo ocupan un hueco, para no pisar los nombres que ya
 * normalizó resolve-entities. Por lo mismo, los de CAMPOS_DEPENDIENTES solo se
 * sustituyen si cambia el campo del que proceden. Como cambian adjudicatarios, después hay que
 * ejecutar npm run resolve (recalcula entity_id, es_ute y miembros_ute).
 *
 * El fichero de datos se genera pasando data/raw/parsed-ted.json (npm run
 * parse:ted) por transform.js sobre un almacén vacío, en una carpeta temporal.
 *
 * Uso:
 *   node scripts/correcciones/009-relectura-ted.js --generar [--confirmar=N]
 *
 * Sin --confirmar (o con --dry-run) no escribe nada: muestra cuántos anuncios
 * tendría el fichero. N debe coincidir con ese número.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { leerContratosDe, TRABAJO_DIR } from '../lib/almacen-contratos.js';
import { leerConfirmacion, CONFIRMACION } from '../lib/argumentos.js';
import { RAIZ } from '../lib/comprobaciones.js';
import { nifsSinEnmascarar } from '../lib/enmascarar-nif.js';
import { crearEntornoTemporal, ejecutarEnEntorno, rutaEnEntorno } from '../lib/entorno-temporal.js';
import { FUENTE } from '../lib/fuentes.js';
import { esVacio } from '../lib/integrar-lote.js';

/** Valores releídos: número de publicación → campos */
export const FICHERO_DATOS = fileURLToPath(new URL('./009-relectura-ted.json', import.meta.url));

/** Campos que se sustituyen por el valor releído, aunque sea null */
export const CAMPOS_SUSTITUIDOS = Object.freeze([
  'objeto',
  'adjudicatario',
  'adjudicatario_original',
  'num_ofertas',
  'importe',
  'importe_iva',
  'fecha_adjudicacion',
  'estado',
]);

/** Campos que solo se rellenan si el guardado está vacío */
export const CAMPOS_RELLENADOS = Object.freeze(['organismo', 'criterios_adjudicacion']);

/**
 * Campos derivados de otro (campo → su origen): se sustituyen solo si cambia su
 * origen. El adjudicatario guardado puede ser el nombre ya normalizado del
 * mismo original.
 */
export const CAMPOS_DEPENDIENTES = Object.freeze({ adjudicatario: 'adjudicatario_original' });

/** Cómo se corrige cada grupo de campos: cuándo se toma el valor releído */
const REGLAS = Object.freeze([
  { campos: CAMPOS_SUSTITUIDOS, admite: () => true },
  { campos: CAMPOS_RELLENADOS, admite: esVacio },
]);

/** Qué le pasa a un valor, para el recuento */
const EFECTO = Object.freeze({ GANA: 'gana', CAMBIA: 'cambia', PIERDE: 'pierde' });

/** Efectos en el orden en que se describen */
const TEXTO_EFECTO = Object.freeze({
  [EFECTO.GANA]: 'se rellena',
  [EFECTO.CAMBIA]: 'cambia',
  [EFECTO.PIERDE]: 'se vacía',
});

let datos = null;

/**
 * Valores releídos. Se leen al usarlos: el fichero no existe hasta generarlo.
 * @returns {Record<string, object>}
 */
function datosReleidos() {
  datos ??= JSON.parse(fs.readFileSync(FICHERO_DATOS, 'utf-8'));
  return datos;
}

/**
 * Campos de un contrato de TED que difieren de lo releído, con su valor nuevo.
 * @param {object} contrato
 * @returns {Array<[string, *]>}
 */
function diferencias(contrato) {
  const numero = contrato.ted_publication_number;
  if (contrato.fuente !== FUENTE.TED || !Object.hasOwn(datosReleidos(), numero)) return [];
  const releido = datosReleidos()[numero];
  const difiere = campo => (contrato[campo] ?? null) !== releido[campo];
  const cambiaSuOrigen = campo => !Object.hasOwn(CAMPOS_DEPENDIENTES, campo) || difiere(CAMPOS_DEPENDIENTES[campo]);
  return REGLAS.flatMap(({ campos, admite }) => campos
    .filter(campo => difiere(campo) && cambiaSuOrigen(campo) && admite(contrato[campo]))
    .map(campo => [campo, releido[campo]]));
}

/**
 * @param {object} contrato
 * @returns {object|null} El contrato con los valores releídos, o null si no hay nada que corregir
 */
function corregir(contrato) {
  const nuevos = diferencias(contrato);
  return nuevos.length > 0 ? { ...contrato, ...Object.fromEntries(nuevos) } : null;
}

/**
 * Efecto de la corrección en el adjudicatario, el dato principal del resumen:
 * agrupar por todos los campos daría una fila por cada combinación.
 * @param {object} original
 * @returns {{ adjudicatario: string|null }}
 */
function cambio(original) {
  const nuevos = Object.fromEntries(diferencias(original));
  if (!Object.hasOwn(nuevos, 'adjudicatario')) return { adjudicatario: null };
  if (esVacio(original.adjudicatario)) return { adjudicatario: EFECTO.GANA };
  return { adjudicatario: esVacio(nuevos.adjudicatario) ? EFECTO.PIERDE : EFECTO.CAMBIA };
}

function describir({ adjudicatario }) {
  const efecto = adjudicatario === null ? 'no cambia' : TEXTO_EFECTO[adjudicatario];
  return `valores releídos del anuncio; el adjudicatario ${efecto}`;
}

export default Object.freeze({
  motivo: 'Anuncios de TED releídos: título, adjudicatario, ofertas, importes, fecha de adjudicación y estado que se leyeron mal o no se leyeron',
  corregir,
  cambio,
  describir,
});

// ─────────────────────────────────────────────────────────────────────────────
// Generación del fichero de datos
// ─────────────────────────────────────────────────────────────────────────────

const PARSEADO_TED = path.join(RAIZ, 'data/raw/parsed-ted.json');
const PARSEADO_PLACSP = path.join(RAIZ, 'data/raw/parsed-licitaciones.json');
const OPCION_GENERAR = '--generar';

/**
 * Contratos que salen de transform.js con solo los anuncios de TED.
 * @returns {object[]}
 */
function transformarTed() {
  const raiz = crearEntornoTemporal({ prefijo: 'contratoscam-relectura-' });
  fs.mkdirSync(path.dirname(rutaEnEntorno(raiz, PARSEADO_TED)), { recursive: true });
  fs.copyFileSync(PARSEADO_TED, rutaEnEntorno(raiz, PARSEADO_TED));
  fs.writeFileSync(rutaEnEntorno(raiz, PARSEADO_PLACSP), '[]', 'utf-8');
  const { status, stderr } = ejecutarEnEntorno(raiz, 'transform.js');
  if (status !== 0) throw new Error(`transform.js ha fallado: ${stderr}`);
  return leerContratosDe(rutaEnEntorno(raiz, TRABAJO_DIR));
}

/**
 * Texto del fichero de datos: un anuncio por línea, ordenados por número.
 * @param {object[]} contratos
 * @returns {string}
 */
function textoDatos(contratos) {
  const campos = [...CAMPOS_SUSTITUIDOS, ...CAMPOS_RELLENADOS];
  const lineas = [...contratos]
    .sort((a, b) => a.ted_publication_number.localeCompare(b.ted_publication_number))
    .map(c => `${JSON.stringify(c.ted_publication_number)}: ${JSON.stringify(Object.fromEntries(campos.map(campo => [campo, c[campo] ?? null])))}`);
  return `{\n${lineas.join(',\n')}\n}\n`;
}

/**
 * @param {string[]} args
 */
function generar(args) {
  const contratos = transformarTed();
  const texto = textoDatos(contratos);
  const total = Object.keys(JSON.parse(texto)).length;
  if (total !== contratos.length) throw new Error('Hay números de publicación repetidos');
  // El fichero se sube a git: no puede llevar NIF de personas físicas
  const nifs = nifsSinEnmascarar(JSON.parse(texto));
  if (nifs.length > 0) throw new Error(`NIF sin enmascarar en: ${nifs.map(n => n.ruta).join(', ')}`);

  console.log(`📋 Anuncios releídos: ${total} (${Math.round(Buffer.byteLength(texto) / 1024)} KB)`);
  const confirmacion = leerConfirmacion(args, total);
  if (confirmacion === CONFIRMACION.SIMULAR) {
    console.log(`🔍 Sin cambios (simulación). Para escribir ${path.basename(FICHERO_DATOS)}, repite con --confirmar=${total}`);
    return;
  }
  if (confirmacion === CONFIRMACION.NO_COINCIDE) {
    throw new Error(`--confirmar no coincide con los ${total} anuncios. No se ha escrito nada.`);
  }
  fs.writeFileSync(FICHERO_DATOS, texto, 'utf-8');
  console.log(`✅ Escrito ${path.relative(RAIZ, FICHERO_DATOS)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    if (!args.includes(OPCION_GENERAR)) throw new Error(`Uso: node ${path.relative(RAIZ, process.argv[1])} ${OPCION_GENERAR} [--confirmar=N]`);
    generar(args);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exitCode = 1;
  }
}
