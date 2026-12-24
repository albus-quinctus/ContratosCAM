/**
 * scripts/build-web.js
 *
 * Genera el sitio estático que se publica en GitHub Pages.
 *
 * - Copia el frontend (src/web/) y los JSON procesados (data/processed/,
 *   incluidos los contratos por año de data/processed/contratos/), salvo los
 *   de FICHEROS_NO_PUBLICADOS.
 * - Genera los datos que lee la web (_site/data/web/): el listado de cada año
 *   y su detalle en trozos (ver scripts/lib/datos-web.js). Solo escribe en
 *   _site/; los datos de data/ no se modifican.
 * - Genera las páginas de cada idioma traducido (p. ej. _site/en/) a partir
 *   de las páginas en español: mismo HTML con su `lang` y las rutas a los
 *   recursos compartidos subidas un nivel. Los textos se traducen en el
 *   navegador (src/web/js/i18n.js + src/web/locales/).
 * - Comprueba que el sitio no lleva ningún NIF de persona física sin
 *   enmascarar (lib/privacidad.js). Si encuentra alguno, falla.
 *
 * Entrada: src/web/, data/processed/ (JSON, también en subcarpetas)
 * Salida:  _site/ (se borra y se regenera entera)
 *
 * Uso: node scripts/build-web.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PUBLICADO_DIR, INDICE_ARCHIVO, leerIndice, leerArchivoContratos } from './lib/almacen-contratos.js';
import { RUTA_DATOS_WEB, datosWebDeArchivo, indiceWeb } from './lib/datos-web.js';
import { buscarNifsEnCarpeta } from './lib/privacidad.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(__dirname, '..');
const WEB_DIR = path.join(RAIZ, 'src/web');
const DATA_DIR = path.join(RAIZ, 'data/processed');
const SALIDA_DIR = path.join(RAIZ, '_site');
const SALIDA_DATA_DIR = path.join(SALIDA_DIR, 'data/processed');
const SALIDA_DATOS_WEB_DIR = path.join(SALIDA_DIR, RUTA_DATOS_WEB);

const BYTES_POR_MB = 1024 * 1024;

// Ficheros de data/processed/ que no lee la web y no se publican en el sitio
const FICHEROS_NO_PUBLICADOS = ['nif-cache.json'];

// NIF sin enmascarar que se muestran como máximo si el sitio lleva alguno
const MAX_NIFS_MOSTRADOS = 10;

// Idioma de las páginas de src/web/ y de los idiomas con subdirectorio propio
const IDIOMA_ORIGEN = 'es';
const IDIOMAS_TRADUCIDOS = ['en'];

/**
 * Cambios que convierten una página de la raíz en su versión de /<idioma>/.
 * Todos los patrones deben aparecer en cada página: si falta alguno el build
 * falla, para no publicar una página con rutas rotas.
 */
function transformaciones(idioma) {
  return [
    { buscar: `<html lang="${IDIOMA_ORIGEN}">`, reemplazar: `<html lang="${idioma}">` },
    { buscar: 'href="css/', reemplazar: 'href="../css/' },
    { buscar: 'src="js/',   reemplazar: 'src="../js/' },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Build
// ─────────────────────────────────────────────────────────────────────────────

function copiarWebYDatos() {
  fs.rmSync(SALIDA_DIR, { recursive: true, force: true });
  fs.cpSync(WEB_DIR, SALIDA_DIR, { recursive: true });

  let numJsons = 0;
  fs.cpSync(DATA_DIR, SALIDA_DATA_DIR, {
    recursive: true,
    filter: origen => {
      if (fs.statSync(origen).isDirectory()) return true;
      if (!origen.endsWith('.json') || FICHEROS_NO_PUBLICADOS.includes(path.basename(origen))) return false;
      numJsons++;
      return true;
    },
  });
  return numJsons;
}

/**
 * Escribe un JSON minificado, creando las carpetas que falten.
 * @param {string} ruta
 * @param {*} datos
 * @returns {number} Bytes escritos
 */
function escribirJson(ruta, datos) {
  const texto = JSON.stringify(datos);
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, texto);
  return Buffer.byteLength(texto);
}

/**
 * Genera en _site/ los datos de la web (listados y trozos de detalle de cada
 * año, más su índice) a partir de los contratos publicados.
 * @returns {{ numListados: number, numTrozos: number, bytes: number }}
 */
function generarDatosWeb() {
  let bytes = 0;
  let numTrozos = 0;
  const entradasIndice = [];

  for (const entrada of leerIndice(PUBLICADO_DIR).archivos) {
    const { entradaIndice, ficheros } = datosWebDeArchivo(entrada, leerArchivoContratos(PUBLICADO_DIR, entrada.archivo));
    for (const { ruta, contenido } of ficheros) {
      bytes += escribirJson(path.join(SALIDA_DATOS_WEB_DIR, ruta), contenido);
    }
    numTrozos += entradaIndice.detalle.length;
    entradasIndice.push(entradaIndice);
  }

  bytes += escribirJson(path.join(SALIDA_DATOS_WEB_DIR, INDICE_ARCHIVO), indiceWeb(entradasIndice));
  return { numListados: entradasIndice.length, numTrozos, bytes };
}

function generarPaginaTraducida(html, idioma, nombrePagina) {
  let resultado = html;
  for (const { buscar, reemplazar } of transformaciones(idioma)) {
    if (!resultado.includes(buscar)) {
      throw new Error(`${nombrePagina}: no se encontró "${buscar}" al generar /${idioma}/`);
    }
    resultado = resultado.replaceAll(buscar, reemplazar);
  }
  return resultado;
}

function generarIdiomas() {
  const paginas = fs.readdirSync(WEB_DIR).filter(f => f.endsWith('.html'));
  for (const idioma of IDIOMAS_TRADUCIDOS) {
    const dirIdioma = path.join(SALIDA_DIR, idioma);
    fs.mkdirSync(dirIdioma, { recursive: true });
    for (const pagina of paginas) {
      const html = fs.readFileSync(path.join(WEB_DIR, pagina), 'utf8');
      fs.writeFileSync(path.join(dirIdioma, pagina), generarPaginaTraducida(html, idioma, pagina));
    }
  }
  return paginas;
}

/**
 * Comprueba que el sitio generado no lleva NIF de persona física sin
 * enmascarar. Muestra los primeros, ya enmascarados.
 * @returns {number} Ficheros revisados
 * @throws {Error} Si encuentra alguno
 */
function comprobarPrivacidad() {
  const { ficheros, hallazgos } = buscarNifsEnCarpeta(SALIDA_DIR);
  if (hallazgos.length === 0) return ficheros;
  for (const { fichero, ruta, enmascarado } of hallazgos.slice(0, MAX_NIFS_MOSTRADOS)) {
    console.error(`   ${fichero}${ruta}: ${enmascarado}`);
  }
  throw new Error(`${path.relative(RAIZ, SALIDA_DIR)}/ lleva ${hallazgos.length} NIF de persona física sin enmascarar: ejecuta npm run resolve`);
}

function main() {
  const numJsons = copiarWebYDatos();
  const datosWeb = generarDatosWeb();
  const paginas = generarIdiomas();
  const numRevisados = comprobarPrivacidad();

  console.log(`✅ Sitio generado en ${path.relative(RAIZ, SALIDA_DIR)}/`);
  console.log(`   Datos: ${numJsons} JSON copiados`);
  console.log(`   Datos web: ${datosWeb.numListados} listados, ${datosWeb.numTrozos} trozos de detalle (${(datosWeb.bytes / BYTES_POR_MB).toFixed(1)} MB)`);
  for (const idioma of IDIOMAS_TRADUCIDOS) {
    console.log(`   /${idioma}/: ${paginas.join(', ')}`);
  }
  console.log(`   Privacidad: ningún NIF de persona física sin enmascarar en ${numRevisados} ficheros`);
}

main();
