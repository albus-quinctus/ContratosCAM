/**
 * scripts/exportar-ocds.js
 *
 * Exporta los contratos publicados a OCDS (ver scripts/lib/ocds.js): un release
 * package por cada fichero de año y un índice con el número de releases de cada
 * uno. Al terminar comprueba que la salida no lleva ningún NIF de persona
 * física sin enmascarar (lib/privacidad.js). Si encuentra alguno, falla.
 *
 * Entrada: data/processed/ (contratos publicados, meta.json) y los nombres de
 *          los procedimientos de src/web/locales/es.json
 * Salida:  data/ocds/ (no se sube a git)
 *
 * Uso: node scripts/exportar-ocds.js [--anio=AAAA] [--salida=carpeta]
 */

import fs from 'fs';
import path from 'path';
import { PUBLICADO_DIR, INDICE_ARCHIVO, leerIndice, leerArchivoContratos } from './lib/almacen-contratos.js';
import { opcion } from './lib/argumentos.js';
import { RAIZ } from './lib/comprobaciones.js';
import { enmascararDatos } from './lib/enmascarar-nif.js';
import { CARPETA_OCDS, paqueteDeArchivo } from './lib/ocds.js';
import { buscarNifsEnCarpeta } from './lib/privacidad.js';

const DATA_DIR = path.join(RAIZ, 'data/processed');
const SALIDA_DIR = path.join(RAIZ, 'data', CARPETA_OCDS);
const ARCHIVO_ETIQUETAS = path.join(RAIZ, 'src/web/locales/es.json');

// Metadatos de la última actualización, dentro de data/processed/
const ARCHIVO_META = 'meta.json';

const BYTES_POR_MB = 1024 * 1024;

// NIF sin enmascarar que se muestran como máximo si la salida lleva alguno
const MAX_NIFS_MOSTRADOS = 10;

const leerJson = ruta => JSON.parse(fs.readFileSync(ruta, 'utf8'));

/**
 * @returns {number} Bytes escritos
 */
function escribirJson(ruta, datos) {
  const texto = JSON.stringify(datos);
  fs.writeFileSync(ruta, texto);
  return Buffer.byteLength(texto);
}

/**
 * @param {string|null} anio - Solo ese año, o todos si es null
 * @returns {Array<{ anio: string|null, archivo: string }>}
 * @throws {Error} Si no hay contratos de ese año
 */
function entradasDe(anio) {
  const { archivos } = leerIndice(PUBLICADO_DIR);
  if (anio === null) return archivos;
  const delAnio = archivos.filter(entrada => entrada.anio === anio);
  if (delAnio.length === 0) throw new Error(`No hay contratos publicados del año ${anio}`);
  return delAnio;
}

/**
 * @throws {Error} Si la salida lleva NIF de persona física sin enmascarar
 */
function comprobarPrivacidad(salida) {
  const { ficheros, hallazgos } = buscarNifsEnCarpeta(salida);
  if (hallazgos.length === 0) return ficheros;
  for (const { fichero, ruta, enmascarado } of hallazgos.slice(0, MAX_NIFS_MOSTRADOS)) {
    console.error(`   ${fichero}${ruta}: ${enmascarado}`);
  }
  throw new Error(`La exportación lleva ${hallazgos.length} NIF de persona física sin enmascarar: ejecuta npm run resolve`);
}

function main() {
  const args = process.argv.slice(2);
  const salida = path.resolve(opcion(args, 'salida') ?? SALIDA_DIR);
  const opciones = {
    publicadoEn: leerJson(path.join(DATA_DIR, ARCHIVO_META)).generado_en,
    etiquetas: leerJson(ARCHIVO_ETIQUETAS).procedimientos,
  };

  fs.mkdirSync(salida, { recursive: true });
  let bytes = 0;
  const archivos = entradasDe(opcion(args, 'anio')).map(entrada => {
    const contratos = enmascararDatos(leerArchivoContratos(PUBLICADO_DIR, entrada.archivo));
    const paquete = paqueteDeArchivo(entrada, contratos, opciones);
    bytes += escribirJson(path.join(salida, entrada.archivo), paquete);
    return { anio: entrada.anio, archivo: entrada.archivo, releases: paquete.releases.length };
  });
  const total = archivos.reduce((suma, { releases }) => suma + releases, 0);
  bytes += escribirJson(path.join(salida, INDICE_ARCHIVO), { total, archivos });
  const numRevisados = comprobarPrivacidad(salida);

  console.log(`✅ OCDS exportado en ${path.relative(RAIZ, salida)}/`);
  for (const { archivo, releases } of archivos) {
    console.log(`   ${archivo}: ${releases} releases`);
  }
  console.log(`   Total: ${total} releases (${(bytes / BYTES_POR_MB).toFixed(1)} MB)`);
  console.log(`   Privacidad: ningún NIF de persona física sin enmascarar en ${numRevisados} ficheros`);
}

main();
