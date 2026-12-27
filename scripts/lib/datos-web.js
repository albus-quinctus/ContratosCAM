/**
 * scripts/lib/datos-web.js
 *
 * Datos que publica la web (build-web.js), derivados de los contratos
 * publicados en data/processed/contratos/ para que el navegador descargue y
 * procese menos en cada visita. Fuente única de su formato: la web no repite
 * campos, tamaños ni rutas, los lee del índice que se genera aquí.
 *
 *   data/web/indice.json                  ← años, ficheros de cada año, los de por defecto y tamaño de trozo
 *   data/web/resumen.json                 ← lo que pinta la portada para los años por defecto, sin filtros
 *   data/web/completitud.json             ← cuántos contratos traen cada dato, en total y por año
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
 *
 * Los contratos con lotes adjudicados a empresas distintas llevan en el
 * listado `reparto_lotes` (ver repartoLotes): la web atribuye a cada empresa
 * solo su parte y no tiene que interpretar los lotes.
 *
 * Las marcas de importe (ver lib/marcas-importe.js) también se calculan aquí:
 * `acuerdo_marco` (su importe es un techo de gasto), `avisos_importe` y
 * `fuera_de_totales`. El importe publicado no cambia nunca.
 *
 * Los contratos publicados más de una vez llegan ya anotados (ver
 * anotarDuplicados en lib/duplicados.js): las copias no suman
 * (`duplicado_de`, `caso_duplicado`) y cada ficha enlaza a las demás
 * publicaciones (`otras_publicaciones`).
 */

import path from 'path';
import { FUENTE } from './fuentes.js';
import { claveAdjudicatario, claveEmpresa, detectarUTE } from './entity-resolver.js';
import { sumarImportes } from './importes.js';
import { anioDe } from './almacen-contratos.js';
import { CAMPOS_COMPLETITUD, calcularCompletitud, calcularAdjudicadosSinNif } from './completitud.js';
import { ORIGEN_FECHA_PUBLICACION } from './origen-campos.js';
import { esAcuerdoMarco, avisosImporte, fueraDeTotales, sumaSuperaImporte } from './marcas-importe.js';

/** Carpeta de los datos de la web dentro del sitio (también la usa src/web/js/datos.js) */
export const RUTA_DATOS_WEB = 'data/web';

/** Subcarpetas de los datos de la web */
export const CARPETA_LISTADO = 'listado';
export const CARPETA_DETALLE = 'detalle';

/**
 * Años que se cargan al abrir la página: los más recientes con año (sin contar
 * los contratos sin fecha). La web los lee de `porDefecto` del índice.
 */
export const ANIOS_POR_DEFECTO = 2;

/** Resumen de la portada y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_RESUMEN = 'resumen.json';
export const VERSION_RESUMEN = 1;

/** Completitud de los datos y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_COMPLETITUD = 'completitud.json';
export const VERSION_COMPLETITUD = 1;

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

/** Campos de cada empresa de `reparto_lotes.otros`, con los nombres que tienen en el contrato */
export const CAMPOS_EMPRESA_LOTE = Object.freeze([
  'adjudicatario', 'nif_adjudicatario', 'importe', 'es_ute', 'miembros_ute',
]);

/**
 * Lotes con adjudicatario, sin las repeticiones exactas (mismo número de
 * lote, misma empresa y mismo importe). Los lotes sin número no se comparan.
 * @param {object[]} lotes
 * @returns {object[]}
 */
function lotesAdjudicados(lotes) {
  const vistos = new Set();
  return lotes.filter(lote => {
    if (!lote.adjudicatario) return false;
    if (lote.lote == null) return true;
    const huella = [lote.lote, claveAdjudicatario(lote), lote.importe].join('|');
    if (vistos.has(huella)) return false;
    vistos.add(huella);
    return true;
  });
}

/**
 * Motivos por los que unos lotes sin número no se reparten: sin número no se
 * sabe si son lotes distintos, y sumarlos contaría dos veces la misma
 * adjudicación.
 */
const MOTIVOS_SIN_REPARTO = Object.freeze([
  {
    motivo: 'repiten_adjudicacion',
    aplica: (contrato, lotes) => sumaSuperaImporte(contrato.importe, lotes),
  },
  {
    motivo: 'socio_de_ute',
    aplica: (contrato, lotes) => {
      const socios = new Set((contrato.miembros_ute || []).map(claveEmpresa));
      return lotes.some(lote => socios.has(claveEmpresa(lote.adjudicatario)));
    },
  },
]);

/**
 * Reparto de un contrato con lotes entre las empresas que se los adjudican.
 * Se empareja cada lote con la empresa del contrato por NIF o por nombre
 * normalizado (el primer lote no siempre es el de la empresa del contrato).
 *
 * @param {object} contrato - Contrato completo
 * @returns {{ importe_propio?: number, otros: object[] }|null} `importe_propio`
 *   es lo que suman los lotes de la empresa del contrato y `otros` las demás
 *   empresas, por orden de primera aparición, con la suma de sus lotes. Los
 *   importes que no constan se omiten. null si el contrato no tiene lotes, si
 *   todos son de la misma empresa, si ninguno es de la empresa del contrato o
 *   si ningún lote tiene número y se da alguno de MOTIVOS_SIN_REPARTO.
 */
export function repartoLotes(contrato) {
  if (!contrato.adjudicatario || !contrato.lotes) return null;

  const lotes = lotesAdjudicados(contrato.lotes);
  if (new Set(lotes.map(claveAdjudicatario)).size < 2) return null;
  if (lotes.every(lote => lote.lote == null)
    && MOTIVOS_SIN_REPARTO.some(({ aplica }) => aplica(contrato, lotes))) return null;

  const esPropio = lote =>
    (Boolean(lote.nif_adjudicatario) && lote.nif_adjudicatario === contrato.nif_adjudicatario)
    || claveEmpresa(lote.adjudicatario) === claveEmpresa(contrato.adjudicatario);
  const propios = lotes.filter(esPropio);
  if (propios.length === 0) return null;

  const lotesPorEmpresa = new Map();
  for (const lote of lotes.filter(l => !esPropio(l))) {
    const clave = claveAdjudicatario(lote);
    lotesPorEmpresa.set(clave, [...(lotesPorEmpresa.get(clave) || []), lote]);
  }

  const otros = [...lotesPorEmpresa.values()].map(deLaEmpresa => {
    const { adjudicatario, nif_adjudicatario } = deLaEmpresa[0];
    const { esUte, miembros } = detectarUTE(adjudicatario, nif_adjudicatario);
    return compactar({
      adjudicatario,
      nif_adjudicatario,
      importe: sumarImportes(deLaEmpresa.map(l => l.importe)),
      es_ute: esUte,
      miembros_ute: miembros,
    }, CAMPOS_EMPRESA_LOTE);
  });

  if (otros.length === 0) return null;

  const importePropio = sumarImportes(propios.map(l => l.importe));
  return importePropio == null ? { otros } : { importe_propio: importePropio, otros };
}

/** Motivos para avisar de que la fecha de publicación no es la de la adjudicación */
export const AVISO_FECHA = Object.freeze({
  FECHA_RESPALDO: 'fecha_respaldo',
  OTRO_ANIO_ADJUDICACION: 'otro_anio_adjudicacion',
});

/** Reglas de los avisos de fecha, en el orden en que se publican */
export const REGLAS_AVISO_FECHA = Object.freeze([
  {
    aviso: AVISO_FECHA.FECHA_RESPALDO,
    aplica: contrato => contrato.origen_fecha_publicacion === ORIGEN_FECHA_PUBLICACION.RESPALDO,
  },
  {
    aviso: AVISO_FECHA.OTRO_ANIO_ADJUDICACION,
    aplica: contrato => Boolean(contrato.fecha_publicacion && contrato.fecha_adjudicacion)
      && anioDe(contrato) !== contrato.fecha_adjudicacion.substring(0, 4),
  },
]);

/**
 * Avisos sobre las fechas de un contrato.
 * @param {object} contrato
 * @returns {string[]} Claves de AVISO_FECHA
 */
export function avisosFecha(contrato) {
  return REGLAS_AVISO_FECHA.filter(({ aplica }) => aplica(contrato)).map(({ aviso }) => aviso);
}

/** Campos que se calculan al generar el listado a partir del contrato completo */
export const DERIVADOS_LISTADO = Object.freeze({
  // Si el contrato aparece en TED (la tabla muestra su insignia)
  ted: contrato => Boolean(contrato.ted_publication_number || contrato.fuente === FUENTE.TED),
  // Nombre que publicó la fuente, solo si difiere del que se muestra (la búsqueda lo incluye)
  adjudicatario_original: contrato => (
    contrato.adjudicatario_original !== contrato.adjudicatario ? contrato.adjudicatario_original : null
  ),
  // Reparto de los lotes entre empresas (solo si hay más de una)
  reparto_lotes: repartoLotes,
  // Su importe es un techo de gasto: la web lo suma aparte
  acuerdo_marco: esAcuerdoMarco,
  // Avisos sobre el importe (claves de AVISO_IMPORTE)
  avisos_importe: avisosImporte,
  // Principal y caso de una copia que no suma (ver lib/duplicados.js)
  duplicado_de: contrato => contrato.duplicado_de,
  caso_duplicado: contrato => contrato.caso_duplicado,
  // El importe se muestra pero no entra en las sumas (error evidente de la
  // fuente, importe que no es gasto o copia de otra publicación)
  fuera_de_totales: contrato => fueraDeTotales(contrato) || Boolean(contrato.duplicado_de),
});

/** Campos de cada contrato que solo se piden al abrir su ficha o al exportar el CSV */
export const CAMPOS_DETALLE = Object.freeze([
  'importe_iva', 'valor_estimado', 'estado_xml', 'fecha_adjudicacion', 'fecha_formalizacion',
  'url_origen', 'fuente', 'num_ofertas', 'ted_publication_number', 'criterios_adjudicacion',
]);

/** Campos del detalle que no son del contrato guardado, sino calculados al generar la web */
export const DERIVADOS_DETALLE = Object.freeze({
  // Las demás veces que se publicó el contrato (ver lib/duplicados.js)
  otras_publicaciones: contrato => contrato.otras_publicaciones,
  // Avisos sobre las fechas (claves de AVISO_FECHA)
  avisos_fecha: avisosFecha,
});

/** Campos con completitud que la web no muestra como dato del contrato */
export const CAMPOS_FUERA_DE_COMPLETITUD = Object.freeze([
  'fuente', 'estado_xml', 'url_origen', 'ted_publication_number', 'criterios_adjudicacion',
]);

/** Filas de la tabla de completitud de sobre.html: los datos que publica la web */
export const CAMPOS_TABLA_COMPLETITUD = Object.freeze(CAMPOS_COMPLETITUD.filter(campo =>
  (CAMPOS_LISTADO.includes(campo) || CAMPOS_DETALLE.includes(campo))
  && !CAMPOS_FUERA_DE_COMPLETITUD.includes(campo)));

/** Campos que se completarán al volver a cargar los datos ya publicados */
export const CAMPOS_PENDIENTES_RECARGA = Object.freeze(['fecha_formalizacion', 'num_ofertas']);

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
      trozo[contrato.id] = compactar(contrato, CAMPOS_DETALLE, DERIVADOS_DETALLE);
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
 * @returns {{ total: number, tamanoTrozo: number, porDefecto: string[], archivos: object[] }}
 *   `porDefecto`: rutas de los listados que se cargan al abrir la página
 */
export function indiceWeb(entradasIndice, tamanoTrozo = TAMANO_TROZO) {
  return {
    total: entradasIndice.reduce((suma, entrada) => suma + entrada.total, 0),
    tamanoTrozo,
    porDefecto: entradasIndice.filter(entrada => entrada.anio)
      .slice(0, ANIOS_POR_DEFECTO)
      .map(entrada => entrada.archivo),
    archivos: entradasIndice,
  };
}

/**
 * Resumen de la portada: lo que pinta la web para los años por defecto sin
 * filtros, calculado con las mismas funciones que usa el navegador.
 * Función pura: no escribe nada.
 * @param {Array<{ archivo: string, contratos: object[] }>} listados - Listados
 *   por defecto, en el orden del índice
 * @param {string|null} generadoEn - meta.generado_en
 * @param {object} calculos - CalculosCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, archivos: string[], cifras: object, periodo: object|null,
 *   concentracion: object, graficas: object, primeraPagina: object[] }}
 */
export function resumenPortada(listados, generadoEn, calculos) {
  const contratos = listados.flatMap(listado => listado.contratos);
  return {
    version: VERSION_RESUMEN,
    archivos: listados.map(listado => listado.archivo),
    cifras: calculos.cifrasPortada(contratos),
    periodo: calculos.periodoReciente(contratos, generadoEn),
    concentracion: calculos.concentracionAdjudicado(contratos),
    graficas: calculos.seriesGraficas(contratos),
    primeraPagina: calculos.primeraPagina(contratos),
  };
}

/**
 * Cuántos contratos traen cada dato y cuántos adjudicados no tienen NIF, en
 * total y por año. Cuenta todos los contratos publicados, copias incluidas,
 * como scripts/completitud.js. Función pura: no escribe nada.
 * @param {Array<{ anio: string|null, contratos: object[] }>} porAnio - En el
 *   orden del índice de contratos
 * @param {string|null} generadoEn - meta.generado_en
 * @returns {{ version: number, generado_en: string|null, tabla: ReadonlyArray<string>,
 *   pendientes: ReadonlyArray<string>, total: object, porAnio: object[] }}
 */
export function completitudWeb(porAnio, generadoEn) {
  const medir = contratos => ({
    contratos: contratos.length,
    campos: calcularCompletitud(contratos),
    nif: calcularAdjudicadosSinNif(contratos),
  });
  return {
    version: VERSION_COMPLETITUD,
    generado_en: generadoEn,
    tabla: CAMPOS_TABLA_COMPLETITUD,
    pendientes: CAMPOS_PENDIENTES_RECARGA,
    total: medir(porAnio.flatMap(({ contratos }) => contratos)),
    porAnio: porAnio.map(({ anio, contratos }) => ({ anio, ...medir(contratos) })),
  };
}
