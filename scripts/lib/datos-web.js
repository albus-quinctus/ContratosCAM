/**
 * scripts/lib/datos-web.js
 *
 * Datos que publica la web (build-web.js), derivados de los contratos
 * publicados en data/processed/contratos/ para que el navegador descargue y
 * procese menos en cada visita. Fuente única de su formato: la web no repite
 * campos, tamaños ni rutas, los lee del índice que se genera aquí.
 *
 *   data/web/indice.json                  ← años, ficheros de cada año y tamaño de trozo
 *   data/web/listado/<año>.json           ← lo que necesitan la tabla, los filtros y el ranking
 *   data/web/detalle/<año>-<kkk>.json     ← el resto de campos, en trozos de TAMANO_TROZO contratos
 *
 * El listado de un año tiene los contratos en el mismo orden que su fichero
 * completo. El trozo k del detalle tiene los de las posiciones
 * [k·TAMANO_TROZO, (k+1)·TAMANO_TROZO), indexados por id. Para ver un contrato
 * completo la web fusiona `{ ...listado, ...detalle }`.
 *
 * Los campos sin valor (null, undefined, false o lista vacía) no se publican;
 * la web ya los trata como ausentes.
 */

import path from 'path';
import { FUENTE } from './fuentes.js';

/** Carpeta de los datos de la web dentro del sitio (también la usa src/web/js/datos.js) */
export const RUTA_DATOS_WEB = 'data/web';

/** Subcarpetas de los datos de la web */
export const CARPETA_LISTADO = 'listado';
export const CARPETA_DETALLE = 'detalle';

/** Contratos que agrupa cada trozo del detalle */
export const TAMANO_TROZO = 500;

/** Dígitos del número de trozo en el nombre del fichero */
const ANCHO_NUMERO_TROZO = 3;

/** Extensión de los ficheros de datos */
const EXTENSION = '.json';

/** Campos de cada contrato que van en el listado, en este orden */
export const CAMPOS_LISTADO = Object.freeze([
  'id', 'expediente', 'objeto', 'tipo', 'procedimiento', 'estado',
  'organismo', 'categoria_organismo', 'importe',
  'adjudicatario', 'nif_adjudicatario', 'fecha_publicacion',
  'es_ute', 'miembros_ute', 'entity_id',
]);

/** Campos que se calculan al generar el listado a partir del contrato completo */
export const DERIVADOS_LISTADO = Object.freeze({
  // Si el contrato aparece en TED (la tabla muestra su insignia)
  ted: contrato => Boolean(contrato.ted_publication_number || contrato.fuente === FUENTE.TED),
  // Nombre que publicó la fuente, solo si difiere del que se muestra (la búsqueda lo incluye)
  adjudicatario_original: contrato => (
    contrato.adjudicatario_original !== contrato.adjudicatario ? contrato.adjudicatario_original : null
  ),
});

/** Campos de cada contrato que solo se piden al abrir su ficha o al exportar el CSV */
export const CAMPOS_DETALLE = Object.freeze([
  'importe_iva', 'estado_xml', 'fecha_adjudicacion', 'fecha_formalizacion',
  'url_origen', 'fuente', 'num_ofertas', 'ted_publication_number', 'criterios_adjudicacion',
]);

/**
 * Indica si un valor no hace falta publicarlo: la web trata igual su ausencia.
 * Distinta de esVacio de integrar-lote.js (allí '' cuenta como vacío y false
 * no); aquí '' y 0 se conservan porque son valores, y false se quita porque
 * la web ya lo interpreta como ausente.
 * @param {*} valor
 * @returns {boolean}
 */
function sobraEnWeb(valor) {
  return valor === null || valor === undefined || valor === false
    || (Array.isArray(valor) && valor.length === 0);
}

/**
 * Se queda con los campos indicados de un contrato (más los derivados),
 * sin los que no hacen falta publicar.
 * @param {object} contrato
 * @param {ReadonlyArray<string>} campos - Campos que se copian, en orden
 * @param {Readonly<Record<string, (contrato: object) => *>>} [derivados] - Campos calculados a partir del contrato
 * @returns {object}
 */
export function compactar(contrato, campos, derivados = {}) {
  const resultado = {};
  const valores = [
    ...campos.map(campo => [campo, contrato[campo]]),
    ...Object.entries(derivados).map(([campo, calcular]) => [campo, calcular(contrato)]),
  ];
  for (const [campo, valor] of valores) {
    if (!sobraEnWeb(valor)) resultado[campo] = valor;
  }
  return resultado;
}

/**
 * Nombre de un fichero de datos sin extensión ni carpeta.
 * @param {string} archivo - Fichero del año (p. ej. "2026.json")
 * @returns {string}
 */
function baseDe(archivo) {
  return path.posix.basename(archivo, EXTENSION);
}

/**
 * Ruta (relativa a RUTA_DATOS_WEB) del listado de un fichero de contratos.
 * @param {string} archivo - Fichero del año (p. ej. "2026.json")
 * @returns {string}
 */
export function rutaListado(archivo) {
  return `${CARPETA_LISTADO}/${archivo}`;
}

/**
 * Ruta (relativa a RUTA_DATOS_WEB) de un trozo del detalle.
 * @param {string} archivo - Fichero del año (p. ej. "2026.json")
 * @param {number} k - Número de trozo, desde 0
 * @returns {string}
 */
export function nombreTrozo(archivo, k) {
  return `${CARPETA_DETALLE}/${baseDe(archivo)}-${String(k).padStart(ANCHO_NUMERO_TROZO, '0')}${EXTENSION}`;
}

/**
 * Genera los datos de la web de un fichero del índice de contratos.
 * Función pura: no escribe nada, devuelve qué escribir.
 * @param {{ anio: string|null, archivo: string }} entrada - Entrada del índice de contratos
 * @param {object[]} contratos - Contratos del fichero, en su orden
 * @param {number} [tamanoTrozo]
 * @returns {{ entradaIndice: { anio: string|null, archivo: string, total: number, detalle: string[] }, ficheros: Array<{ ruta: string, contenido: * }> }}
 * @throws {Error} Si algún contrato no tiene id o hay ids repetidos
 */
export function datosWebDeArchivo(entrada, contratos, tamanoTrozo = TAMANO_TROZO) {
  const ids = new Set();
  for (const contrato of contratos) {
    if (!contrato.id) throw new Error(`${entrada.archivo}: hay un contrato sin id (expediente ${contrato.expediente})`);
    if (ids.has(contrato.id)) throw new Error(`${entrada.archivo}: id repetido ${contrato.id}`);
    ids.add(contrato.id);
  }

  const archivoListado = rutaListado(entrada.archivo);
  const ficheros = [{
    ruta: archivoListado,
    contenido: contratos.map(c => compactar(c, CAMPOS_LISTADO, DERIVADOS_LISTADO)),
  }];

  const detalle = [];
  for (let inicio = 0; inicio < contratos.length; inicio += tamanoTrozo) {
    const ruta = nombreTrozo(entrada.archivo, inicio / tamanoTrozo);
    const trozo = {};
    for (const contrato of contratos.slice(inicio, inicio + tamanoTrozo)) {
      trozo[contrato.id] = compactar(contrato, CAMPOS_DETALLE);
    }
    ficheros.push({ ruta, contenido: trozo });
    detalle.push(ruta);
  }

  return {
    entradaIndice: { anio: entrada.anio, archivo: archivoListado, total: contratos.length, detalle },
    ficheros,
  };
}

/**
 * Índice de los datos de la web, que la web lee para saber qué pedir.
 * @param {Array<{ anio: string|null, archivo: string, total: number, detalle: string[] }>} entradasIndice - Entradas de datosWebDeArchivo, en el orden del índice de contratos
 * @param {number} [tamanoTrozo]
 * @returns {{ total: number, tamanoTrozo: number, archivos: object[] }}
 */
export function indiceWeb(entradasIndice, tamanoTrozo = TAMANO_TROZO) {
  return {
    total: entradasIndice.reduce((suma, entrada) => suma + entrada.total, 0),
    tamanoTrozo,
    archivos: entradasIndice,
  };
}
