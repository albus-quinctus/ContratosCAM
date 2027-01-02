/**
 * scripts/lib/datos-web.js
 *
 * Datos que publica la web (build-web.js), derivados de los contratos
 * publicados en data/processed/contratos/ para que el navegador descargue y
 * procese menos en cada visita. Fuente única de su formato: la web no repite
 * campos, tamaños ni rutas, los lee del índice que se genera aquí.
 *
 *   data/web/indice.json                  ← años, ficheros de cada año, los de por defecto, tamaño de trozo y
 *                                           desde cuándo hay contratos menores
 *   data/web/resumen.json                 ← lo que pinta la portada para los años por defecto, sin filtros
 *   data/web/resumen-ranking.json         ← lo mismo para la página del ranking
 *   data/web/resumen-administraciones.json ← lo mismo para su pestaña de administraciones
 *   data/web/municipios-organos.json      ← de qué municipio es cada órgano municipal (ver lib/municipios.js)
 *   data/web/completitud.json             ← cuántos contratos traen cada dato, en total y por año
 *   data/web/organismos/indice.json       ← nombre de cada organismo y de su fichero
 *   data/web/organismos/<id>.json         ← cifras de un organismo (su ficha, organismo.html)
 *   data/web/ayuntamientos/indice.json    ← nombre de cada municipio y de su fichero
 *   data/web/ayuntamientos/<id>.json      ← cifras de un ayuntamiento: la suma de sus órganos (ver lib/municipios.js)
 *   data/web/listado/<año>.json           ← lo que necesitan la tabla, los filtros y el ranking
 *   data/web/objeto/<año>.json            ← los campos de CAMPOS_APARTE de esos mismos contratos
 *   data/web/detalle/<año>-<kkk>.json     ← el resto de campos, en trozos de TAMANO_TROZO contratos
 *
 * Además, las descargas de la página de datos (datos.html), fuera de data/web:
 *
 *   data/descargas/indice.json            ← filas y tamaño de las descargas de cada año y fecha de los datos
 *   data/descargas/contratos-<año>.csv    ← los contratos de un año, con las columnas del CSV de la web
 *   data/descargas/organismos/<id>.csv    ← los de un organismo (se enlaza desde su ficha)
 *   data/descargas/ayuntamientos/<id>.csv ← los de los órganos de un ayuntamiento
 *
 * El listado y los objetos de un año van por columnas y tienen los contratos en
 * el mismo orden que su fichero completo:
 *
 *   { version, marca, total, columnas: { campo: [...] }, diccionarios: { campo: [...] } }
 *
 * Una columna de COLUMNAS_CON_DICCIONARIO lleva la posición de cada valor en su
 * diccionario; null es que el contrato no lo tiene. `marca` identifica la
 * publicación: la web solo junta ficheros y resúmenes con la misma. La web los
 * lee con CalculosCAM.filasDeColumnas y completarFilas (src/web/js/calculos.js).
 *
 * El objeto va aparte porque es la parte que más pesa y no hace falta para las
 * cifras, los filtros ni el ranking: la web lo pide después.
 *
 * El trozo k del detalle tiene los de las posiciones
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
 * `fuera_de_totales`. El importe publicado no cambia nunca. `sin_adjudicacion`
 * marca los que acabaron sin adjudicarse (ver lib/resultados.js).
 *
 * Los contratos publicados más de una vez llegan ya anotados (ver
 * anotarDuplicados en lib/duplicados.js): las copias no suman
 * (`duplicado_de`, `caso_duplicado`) y cada ficha enlaza a las demás
 * publicaciones (`otras_publicaciones`).
 */

import crypto from 'crypto';
import path from 'path';
import { FUENTE } from './fuentes.js';
import { ESTADO } from './estados.js';
import { PROCEDIMIENTO } from './procedimientos.js';
import { esSinAdjudicacion } from './resultados.js';
import {
  claveAdjudicatario, claveEmpresa, detectarUTE, esAdjudicatarioGenerico, nombreDeFuente,
} from './entity-resolver.js';
import { sumarImportes } from './importes.js';
import { anioDe } from './almacen-contratos.js';
import { CAMPOS_COMPLETITUD, calcularCompletitud, calcularAdjudicadosSinNif } from './completitud.js';
import { ORIGEN_FECHA_PUBLICACION } from './origen-campos.js';
import { VINCULO, ayuntamientoDeOrgano, vinculoMunicipal } from './municipios.js';
import { esAcuerdoMarco, avisosImporte, fueraDeTotales, sumaSuperaImporte } from './marcas-importe.js';

/** @import { Contrato, Lote } from './esquema-contrato.js' */
/** @import { Adjudicacion } from './entity-resolver.js' */
/** @import { AnotacionDuplicado } from './duplicados.js' */
/** @import { ApiCalculosCAM, ApiRankingCAM, ApiAdministracionesCAM, ApiComun, ResumenImportes, PeriodoReciente } from './calculos-web.js' */

/** @typedef {Lote & { entity_id?: string }} LoteAnotado Lote con la identidad de su empresa (ver anotarEmpresasDeLotes) */

/**
 * Empresa de `reparto_lotes.otros` (ver CAMPOS_EMPRESA_LOTE).
 * @typedef {Pick<Contrato, 'adjudicatario'|'nif_adjudicatario'|'entity_id'|'importe'|'es_ute'|'miembros_ute'>} EmpresaLote
 */

/** @typedef {{ importe_propio?: number, otros: EmpresaLote[] }} RepartoLotes Ver repartoLotes */

/**
 * Contrato del listado o del detalle de la web: los campos publicados del
 * contrato y los calculados al generarla (ver DERIVADOS_LISTADO y DERIVADOS_DETALLE).
 * @typedef {Contrato & AnotacionDuplicado & {
 *   ted?: boolean,
 *   reparto_lotes?: RepartoLotes|null,
 *   adjudicatario_generico?: boolean,
 *   fin_plazo?: string|null,
 *   cpv_division?: string|null,
 *   acuerdo_marco?: boolean,
 *   sin_adjudicacion?: boolean,
 *   avisos_importe?: string[],
 *   fuera_de_totales?: boolean,
 *   avisos_fecha?: string[],
 * }} ContratoWeb
 */

/** Carpeta de los datos de la web dentro del sitio (también la usa src/web/js/datos.js) */
export const RUTA_DATOS_WEB = 'data/web';

/** Subcarpetas de los datos de la web */
export const CARPETA_LISTADO = 'listado';
export const CARPETA_DETALLE = 'detalle';
export const CARPETA_OBJETO = 'objeto';

/** Versión del formato de los listados y los objetos (también la usa src/web/js/datos.js) */
export const VERSION_LISTADO = 3;

// Cifras de un código CPV (los guardados sin su cero inicial tienen una menos,
// ver correcciones/011-cpv-cero-inicial.js) y de ellas las que dicen su división
const CIFRAS_CPV = 8;
const CIFRAS_DIVISION_CPV = 2;

/** Caracteres de la marca de una publicación */
const LARGO_MARCA = 12;

/**
 * Años que se cargan al abrir la página: los más recientes con año (sin contar
 * los contratos sin fecha). La web los lee de `porDefecto` del índice.
 */
export const ANIOS_POR_DEFECTO = 2;

/** Resumen de la portada y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_RESUMEN = 'resumen.json';
export const VERSION_RESUMEN = 4;

/** Resumen del ranking y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_RESUMEN_RANKING = 'resumen-ranking.json';
export const VERSION_RESUMEN_RANKING = 2;

/** Resumen de las administraciones y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_RESUMEN_ADMINISTRACIONES = 'resumen-administraciones.json';
export const VERSION_RESUMEN_ADMINISTRACIONES = 1;

/** Municipio de cada órgano municipal y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_MUNICIPIOS_ORGANOS = 'municipios-organos.json';
export const VERSION_MUNICIPIOS_ORGANOS = 1;

/** Completitud de los datos y versión de su formato (también los usa src/web/js/datos.js) */
export const ARCHIVO_COMPLETITUD = 'completitud.json';
export const VERSION_COMPLETITUD = 1;

/**
 * Carpeta de las fichas de los organismos (un fichero por organismo más su
 * índice) y versión de su formato (también los usa src/web/js/datos.js)
 */
export const DIR_ORGANISMOS = 'organismos/';
export const ARCHIVO_INDICE_ORGANISMOS = 'indice.json';
export const VERSION_ORGANISMOS = 7;

/**
 * Carpeta de las fichas de los ayuntamientos (un fichero por municipio más su
 * índice) y versión de su formato (también los usa src/web/js/datos.js)
 */
export const DIR_AYUNTAMIENTOS = 'ayuntamientos/';
export const ARCHIVO_INDICE_AYUNTAMIENTOS = 'indice.json';
export const VERSION_AYUNTAMIENTOS = 3;

/**
 * Carpeta de las descargas dentro del sitio, su índice y versión de su formato
 * (también los usa src/web/js/datos.js)
 */
export const RUTA_DESCARGAS = 'data/descargas';
export const ARCHIVO_INDICE_DESCARGAS = 'indice.json';
export const VERSION_DESCARGAS = 1;

/** Contratos recientes que trae la ficha de un organismo o de un ayuntamiento */
export const MAX_RECIENTES = 20;

/** Lo que pinta la ficha de cada contrato reciente, además de su año */
export const CAMPOS_RECIENTE = Object.freeze([
  'id', 'objeto', 'importe', 'fecha_publicacion', 'adjudicatario', 'acuerdo_marco', 'avisos_importe', 'duplicado_de',
]);

/** Carpetas, dentro de la de descargas, de los CSV de cada ficha */
export const DIR_CSV_ORGANISMOS = 'organismos/';
export const DIR_CSV_AYUNTAMIENTOS = 'ayuntamientos/';

// Comienzo y extensión del nombre del CSV de cada año
const PREFIJO_DESCARGA = 'contratos-';
const EXTENSION_CSV = '.csv';

// Caracteres del sha256 del nombre que identifican el fichero de un organismo
const LARGO_ID_ORGANISMO = 12;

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

/** Campos del listado que van en un fichero aparte */
export const CAMPOS_APARTE = Object.freeze(['objeto']);

/** Campos con pocos valores distintos, que van con diccionario */
export const COLUMNAS_CON_DICCIONARIO = Object.freeze([
  'tipo', 'procedimiento', 'estado', 'organismo', 'categoria_organismo',
  'adjudicatario', 'nif_adjudicatario', 'entity_id', 'cpv_division',
]);

/** Campos de cada empresa de `reparto_lotes.otros`, con los nombres que tienen en el contrato */
export const CAMPOS_EMPRESA_LOTE = Object.freeze([
  'adjudicatario', 'nif_adjudicatario', 'entity_id', 'importe', 'es_ute', 'miembros_ute',
]);

/**
 * Entrada de un año en el índice de los datos de la web.
 * @typedef {{ anio: string|null, archivo: string, objeto: string, total: number, marca: string,
 *   detalle: string[] }} EntradaIndiceWeb
 */

/** @typedef {{ archivo: string, marca: string, contratos: ContratoWeb[] }} ListadoResumido */

/**
 * Las API de la web que usan las fichas (ver lib/calculos-web.js).
 * @typedef {{ CalculosCAM: ApiCalculosCAM, RankingCAM: ApiRankingCAM, Comun: ApiComun }} ApisWeb
 */

/** @typedef {ContratoWeb & { anio?: string|null }} ContratoReciente */

/** @typedef {{ nombre: string, clave: string, importe: number, esPersonaFisica: boolean, anio: string|null }} AdjudicatarioPrincipal */

/** @typedef {{ procedimiento: string|null, contratos: number, adjudicado: number }} RepartoProcedimiento */

/** @typedef {{ tema: string|null, contratos: number, adjudicado: number }} RepartoTema */

/**
 * Lo que muestra una ficha de sus contratos (ver cifrasDeContratos).
 * @typedef {{ contratos: number, importes: ResumenImportes, primeros: AdjudicatarioPrincipal[],
 *   aniosConContratos: Array<string|null>, procedimientos: RepartoProcedimiento[], temas: RepartoTema[],
 *   recientes: ContratoReciente[] }} CifrasContratos
 */

/** @typedef {{ contratos: number, campos: ReturnType<typeof calcularCompletitud>,
 *   nif: ReturnType<typeof calcularAdjudicadosSinNif> }} MedidaCompletitud */

/** @typedef {{ ruta: string, bytes: number }} FicheroDescarga */

/** @typedef {{ anio: string|null, filas: number, csv: FicheroDescarga, json: FicheroDescarga }} ArchivoDescarga */

/**
 * Pone a cada lote con adjudicatario la identidad de su empresa (`entity_id`),
 * resuelta como la de los contratos (NIF equivalentes, sociedades con el NIF
 * mal escrito o enmascarado…), para que una empresa no salga partida por sus
 * lotes. Los adjudicatarios genéricos no son una empresa y quedan sin ella.
 * @template {Contrato} C
 * @param {C} contrato
 * @param {import('./entity-resolver.js').EntityResolver} resolver
 * @returns {C} El contrato, o una copia con sus lotes anotados
 */
export function anotarEmpresasDeLotes(contrato, resolver) {
  if (!contrato.lotes) return contrato;
  const lotes = contrato.lotes.map(lote => {
    if (!lote.adjudicatario || esAdjudicatarioGenerico(lote.adjudicatario)) return lote;
    const { entityId } = resolver.resolverEmpresa(lote.adjudicatario, lote.nif_adjudicatario);
    return { ...lote, entity_id: entityId ?? claveEmpresa(lote.adjudicatario) };
  });
  return { ...contrato, lotes };
}

/**
 * @param {LoteAnotado} lote
 * @returns {string} Clave de la empresa de un lote: la resuelta o, sin anotar, su NIF o su nombre
 */
function claveDeLote(lote) {
  return lote.entity_id ?? claveAdjudicatario(/** @type {Adjudicacion} */ (lote));
}

/**
 * @param {LoteAnotado} lote
 * @returns {string|undefined} Su identidad resuelta, si la web no la deduce ya
 *   del NIF o del nombre (ver claveEntidad en src/web/js/calculos.js)
 */
function identidadAPublicar({ entity_id: id, nif_adjudicatario: nif, adjudicatario }) {
  return id === (nif || claveEmpresa(adjudicatario)) ? undefined : id;
}

/**
 * @param {Contrato} contrato
 * @returns {boolean} Si el contrato publica como adjudicatario un genérico («Varios adjudicatarios»)
 */
function adjudicatarioGenerico(contrato) {
  return esAdjudicatarioGenerico(nombreDeFuente(contrato));
}

/**
 * Lotes con adjudicatario, sin las repeticiones exactas (mismo número de
 * lote, misma empresa y mismo importe). Los lotes sin número no se comparan.
 * @param {LoteAnotado[]} lotes
 * @returns {LoteAnotado[]}
 */
function lotesAdjudicados(lotes) {
  const vistos = new Set();
  return lotes.filter(lote => {
    if (!lote.adjudicatario || esAdjudicatarioGenerico(lote.adjudicatario)) return false;
    if (lote.lote == null) return true;
    const huella = [lote.lote, claveDeLote(lote), lote.importe].join('|');
    if (vistos.has(huella)) return false;
    vistos.add(huella);
    return true;
  });
}

/**
 * Motivos por los que unos lotes sin número no se reparten: sin número no se
 * sabe si son lotes distintos, y sumarlos contaría dos veces la misma
 * adjudicación.
 * @type {ReadonlyArray<{ motivo: string,
 *   aplica: (contrato: Contrato, lotes: LoteAnotado[]) => boolean }>}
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
 * Se empareja cada lote con la empresa del contrato por identidad resuelta
 * (ver anotarEmpresasDeLotes), NIF o nombre normalizado (el primer lote no
 * siempre es el de la empresa del contrato). Si el contrato publica un genérico
 * («Varios adjudicatarios»), todas las empresas de sus lotes van en `otros`.
 *
 * @param {Contrato} contrato - Contrato completo
 * @returns {RepartoLotes|null} `importe_propio`
 *   es lo que suman los lotes de la empresa del contrato y `otros` las demás
 *   empresas, por orden de primera aparición, con la suma de sus lotes. Los
 *   importes que no constan se omiten. null si el contrato no tiene lotes, si
 *   todos son de la misma empresa, si ninguno es de la empresa del contrato (sin
 *   genérico) o si ningún lote tiene número y se da alguno de MOTIVOS_SIN_REPARTO.
 */
export function repartoLotes(contrato) {
  if (!contrato.adjudicatario || !contrato.lotes) return null;

  const generico = adjudicatarioGenerico(contrato);
  const lotes = lotesAdjudicados(contrato.lotes);
  if (new Set(lotes.map(claveDeLote)).size < (generico ? 1 : 2)) return null;
  if (lotes.every(lote => lote.lote == null)
    && MOTIVOS_SIN_REPARTO.some(({ aplica }) => aplica(contrato, lotes))) return null;

  const esPropio = lote => !generico
    && ((Boolean(lote.entity_id) && lote.entity_id === contrato.entity_id)
      || (Boolean(lote.nif_adjudicatario) && lote.nif_adjudicatario === contrato.nif_adjudicatario)
      || claveEmpresa(lote.adjudicatario) === claveEmpresa(contrato.adjudicatario));
  const propios = lotes.filter(esPropio);
  if (!generico && propios.length === 0) return null;

  const lotesPorEmpresa = new Map();
  for (const lote of lotes.filter(l => !esPropio(l))) {
    const clave = claveDeLote(lote);
    lotesPorEmpresa.set(clave, [...(lotesPorEmpresa.get(clave) || []), lote]);
  }

  const otros = [...lotesPorEmpresa.values()].map(deLaEmpresa => {
    const { adjudicatario, nif_adjudicatario } = deLaEmpresa[0];
    const { esUte, miembros } = detectarUTE(adjudicatario, nif_adjudicatario);
    return compactar({
      adjudicatario,
      nif_adjudicatario,
      entity_id: identidadAPublicar(deLaEmpresa[0]),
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

/**
 * Reglas de los avisos de fecha, en el orden en que se publican
 * @type {ReadonlyArray<{ aviso: string, aplica: (contrato: Contrato) => boolean }>}
 */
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
 * @param {Contrato} contrato
 * @returns {string[]} Claves de AVISO_FECHA
 */
export function avisosFecha(contrato) {
  return REGLAS_AVISO_FECHA.filter(({ aplica }) => aplica(contrato)).map(({ aviso }) => aviso);
}

/**
 * Campos que se calculan al generar el listado a partir del contrato completo
 * @type {Readonly<Record<string, (contrato: Contrato & AnotacionDuplicado) => unknown>>}
 */
export const DERIVADOS_LISTADO = Object.freeze({
  // Si el contrato aparece en TED (la tabla muestra su insignia)
  ted: contrato => Boolean(contrato.ted_publication_number || contrato.fuente === FUENTE.TED),
  // Nombre que publicó la fuente, solo si difiere del que se muestra (la búsqueda lo incluye)
  adjudicatario_original: contrato => (
    contrato.adjudicatario_original !== contrato.adjudicatario ? contrato.adjudicatario_original : null
  ),
  // Reparto de los lotes entre empresas (solo si hay más de una, o si el
  // contrato publica un genérico)
  reparto_lotes: repartoLotes,
  // Su adjudicatario no es una empresa («Varios adjudicatarios»): no cuenta
  // como tal en el ranking ni en las cifras de adjudicatarios
  adjudicatario_generico: adjudicatarioGenerico,
  // Fin del plazo de presentación de ofertas de lo que sigue en licitación
  fin_plazo: contrato => (contrato.estado === ESTADO.EN_LICITACION ? contrato.fecha_fin_plazo : null),
  // División del CPV, de la que sale el tema por el que filtra la portada
  cpv_division: contrato => (contrato.cpv
    ? contrato.cpv.padStart(CIFRAS_CPV, '0').slice(0, CIFRAS_DIVISION_CPV)
    : null),
  // Su importe es un techo de gasto: la web lo suma aparte
  acuerdo_marco: esAcuerdoMarco,
  // Desierto, desistido o renunciado sin adjudicatario: no entra en las sumas
  sin_adjudicacion: esSinAdjudicacion,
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
  'cpv', 'importe_iva', 'valor_estimado', 'estado_xml', 'fecha_adjudicacion', 'fecha_formalizacion',
  'url_origen', 'fuente', 'num_ofertas', 'ted_publication_number', 'criterios_adjudicacion',
  'duracion_valor', 'duracion_unidad', 'duracion_meses',
]);

/**
 * Campos del detalle que no son del contrato guardado, sino calculados al generar la web
 * @type {Readonly<Record<string, (contrato: Contrato & AnotacionDuplicado) => unknown>>}
 */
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

/** Filas de la tabla de completitud de datos.html: los datos que publica la web */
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
 * @template {object} C
 * @param {C} contrato
 * @param {ReadonlyArray<string>} campos - Campos que se copian, en orden
 * @param {Readonly<Record<string, (contrato: C) => unknown>>} [derivados] - Campos calculados a partir del contrato
 * @returns {ContratoWeb}
 */
export function compactar(contrato, campos, derivados = {}) {
  /** @type {ContratoWeb} */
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
 * Ruta (relativa a RUTA_DATOS_WEB) de los objetos de un fichero de contratos.
 * @param {string} archivo - Fichero del año (p. ej. "2026.json")
 * @returns {string}
 */
export function rutaObjeto(archivo) {
  return `${CARPETA_OBJETO}/${archivo}`;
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
 * Pasa unas filas a columnas (ver la cabecera del archivo).
 * @param {ContratoWeb[]} filas - Ya compactadas
 * @param {ReadonlyArray<string>} campos
 * @returns {{ columnas: Object<string, Array>, diccionarios: Object<string, Array> }}
 */
export function columnar(filas, campos) {
  const columnas = {};
  const diccionarios = {};
  for (const campo of campos) {
    const valores = filas.map(fila => fila[campo] ?? null);
    if (!COLUMNAS_CON_DICCIONARIO.includes(campo)) {
      columnas[campo] = valores;
      continue;
    }
    const posiciones = new Map();
    columnas[campo] = valores.map(valor => {
      if (valor === null) return null;
      if (!posiciones.has(valor)) posiciones.set(valor, posiciones.size);
      return posiciones.get(valor);
    });
    diccionarios[campo] = [...posiciones.keys()];
  }
  return { columnas, diccionarios };
}

/**
 * Genera los datos de la web de un fichero del índice de contratos.
 * Función pura: no escribe nada, devuelve qué escribir.
 * @param {{ anio: string|null, archivo: string }} entrada - Entrada del índice de contratos
 * @param {Array<Contrato & AnotacionDuplicado>} contratos - Contratos del fichero, en su orden
 * @param {number} [tamanoTrozo]
 * @returns {{ entradaIndice: EntradaIndiceWeb, ficheros: Array<{ ruta: string, contenido: object }>, filas: ContratoWeb[] }}
 *   `filas`: los contratos del listado, con su objeto
 * @throws {Error} Si algún contrato no tiene id o hay ids repetidos
 */
export function datosWebDeArchivo(entrada, contratos, tamanoTrozo = TAMANO_TROZO) {
  const ids = new Set();
  for (const contrato of contratos) {
    if (!contrato.id) throw new Error(`${entrada.archivo}: hay un contrato sin id (expediente ${contrato.expediente})`);
    if (ids.has(contrato.id)) throw new Error(`${entrada.archivo}: id repetido ${contrato.id}`);
    ids.add(contrato.id);
  }

  const filas = contratos.map(c => compactar(c, CAMPOS_LISTADO, DERIVADOS_LISTADO));
  const listado = columnar(filas, [...CAMPOS_LISTADO, ...Object.keys(DERIVADOS_LISTADO)]
    .filter(campo => !CAMPOS_APARTE.includes(campo)));
  const aparte = columnar(filas, CAMPOS_APARTE);
  const marca = crypto.createHash('sha256').update(JSON.stringify([listado, aparte]))
    .digest('hex').slice(0, LARGO_MARCA);
  const cabecera = { version: VERSION_LISTADO, marca, total: filas.length };

  const archivoListado = rutaListado(entrada.archivo);
  const archivoObjeto = rutaObjeto(entrada.archivo);
  /** @type {Array<{ ruta: string, contenido: object }>} */
  const ficheros = [
    { ruta: archivoListado, contenido: { ...cabecera, ...listado } },
    { ruta: archivoObjeto, contenido: { ...cabecera, ...aparte } },
  ];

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
    entradaIndice: {
      anio: entrada.anio, archivo: archivoListado, objeto: archivoObjeto, total: contratos.length, marca, detalle,
    },
    ficheros,
    filas,
  };
}

/**
 * Índice de los datos de la web, que la web lee para saber qué pedir.
 * @param {EntradaIndiceWeb[]} entradasIndice - Entradas de datosWebDeArchivo, en el orden del índice de contratos
 * @param {number} [tamanoTrozo]
 * @returns {{ total: number, tamanoTrozo: number, porDefecto: string[], archivos: EntradaIndiceWeb[] }}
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
 * Desde cuándo hay contratos menores, para el aviso de cobertura de la web.
 * @param {ContratoWeb[]} contratos
 * @returns {string|null} La primera fecha de publicación de un menor; null si no hay
 */
export function primeraFechaMenor(contratos) {
  return contratos.filter(c => c.procedimiento === PROCEDIMIENTO.MENOR && c.fecha_publicacion)
    .map(c => c.fecha_publicacion)
    .sort()[0] ?? null;
}

/**
 * @param {ListadoResumido[]} listados
 * @param {string|null} generadoEn
 * @returns {{ generadoEn: string|null, archivos: string[], marcas: string[] }}
 *   Qué listados resume un resumen y de qué fecha son los datos (su periodo
 *   depende de ella, aunque los listados no cambien)
 */
function listadosResumidos(listados, generadoEn) {
  return {
    generadoEn,
    archivos: listados.map(listado => listado.archivo),
    marcas: listados.map(listado => listado.marca),
  };
}

/**
 * Resumen de la portada: lo que pinta la web para los años por defecto sin
 * filtros, calculado con las mismas funciones que usa el navegador.
 * Función pura: no escribe nada.
 * @param {ListadoResumido[]} listados - Listados
 *   por defecto, en el orden del índice
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApiCalculosCAM} calculos - CalculosCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, generadoEn: string|null, archivos: string[], marcas: string[],
 *   cifras: ReturnType<ApiCalculosCAM['cifrasPortada']>, periodo: PeriodoReciente|null,
 *   concentracion: ReturnType<ApiCalculosCAM['concentracionAdjudicado']>,
 *   graficas: ReturnType<ApiCalculosCAM['seriesGraficas']>, primeraPagina: ContratoWeb[] }}
 */
export function resumenPortada(listados, generadoEn, calculos) {
  const contratos = listados.flatMap(listado => listado.contratos);
  return {
    version: VERSION_RESUMEN,
    ...listadosResumidos(listados, generadoEn),
    cifras: calculos.cifrasPortada(contratos),
    periodo: calculos.periodoReciente(contratos, generadoEn),
    concentracion: calculos.concentracionAdjudicado(contratos),
    graficas: calculos.seriesGraficas(contratos),
    primeraPagina: calculos.primeraPagina(contratos),
  };
}

/**
 * Resumen de la página del ranking para los años por defecto, sin filtros.
 * Función pura: no escribe nada.
 * @param {ListadoResumido[]} listados - Listados
 *   por defecto, en el orden del índice
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApiRankingCAM} ranking - RankingCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, generadoEn: string|null, archivos: string[], marcas: string[] }
 *   & ReturnType<ApiRankingCAM['resumenRanking']>}
 */
export function resumenRankingWeb(listados, generadoEn, ranking) {
  return {
    version: VERSION_RESUMEN_RANKING,
    ...listadosResumidos(listados, generadoEn),
    ...ranking.resumenRanking(listados.flatMap(listado => listado.contratos), generadoEn),
  };
}

/**
 * Resumen de la pestaña de administraciones para los años por defecto.
 * Función pura: no escribe nada.
 * @param {ListadoResumido[]} listados - Listados
 *   por defecto, en el orden del índice
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApiAdministracionesCAM} administraciones - AdministracionesCAM (ver lib/calculos-web.js)
 * @returns {{ version: number, generadoEn: string|null, archivos: string[], marcas: string[] }
 *   & ReturnType<ApiAdministracionesCAM['resumenAdministraciones']>}
 */
export function resumenAdministracionesWeb(listados, generadoEn, administraciones) {
  return {
    version: VERSION_RESUMEN_ADMINISTRACIONES,
    ...listadosResumidos(listados, generadoEn),
    ...administraciones.resumenAdministraciones(listados.flatMap(listado => listado.contratos)),
  };
}

/**
 * De qué municipio es cada organismo que es órgano de un ayuntamiento, para que
 * el navegador pueda agruparlos sin las reglas de lib/municipios.js.
 * Función pura: no escribe nada.
 * @param {ContratoWeb[]} contratos - Contratos del listado de todos los años
 * @returns {{ version: number, organos: Object<string, string> }}
 */
export function municipiosDeOrganosWeb(contratos) {
  const nombres = new Set(contratos.map(c => c.organismo).filter(Boolean));
  return {
    version: VERSION_MUNICIPIOS_ORGANOS,
    organos: Object.fromEntries([...nombres]
      .map(nombre => [nombre, ayuntamientoDeOrgano(nombre)])
      .filter(([, municipio]) => municipio)),
  };
}

/**
 * Cuántos contratos traen cada dato y cuántos adjudicados no tienen NIF, en
 * total y por año. Cuenta todos los contratos publicados, copias incluidas,
 * como scripts/completitud.js. Función pura: no escribe nada.
 * @param {Array<{ anio: string|null, contratos: Contrato[] }>} porAnio - En el
 *   orden del índice de contratos
 * @param {string|null} generadoEn - meta.generado_en
 * @returns {{ version: number, generado_en: string|null, tabla: ReadonlyArray<string>,
 *   pendientes: ReadonlyArray<string>, total: MedidaCompletitud,
 *   porAnio: Array<{ anio: string|null } & MedidaCompletitud> }}
 */
export function completitudWeb(porAnio, generadoEn) {
  const medir = (/** @type {Contrato[]} */ contratos) => ({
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

/**
 * @template T, K
 * @param {T[]} elementos
 * @param {(elemento: T) => K} clave
 * @returns {Map<K, T[]>} Los elementos de cada clave, en orden de primera aparición
 */
function agrupar(elementos, clave) {
  const grupos = new Map();
  for (const elemento of elementos) {
    const valor = clave(elemento);
    if (!grupos.has(valor)) grupos.set(valor, []);
    grupos.get(valor).push(elemento);
  }
  return grupos;
}

/**
 * @param {ContratoWeb[]} contratos - Contratos del listado
 * @returns {string|null} La categoría de organismo que más se repite
 */
function categoriaMayoritaria(contratos) {
  const [mayor] = [...agrupar(contratos.filter(c => c.categoria_organismo), c => c.categoria_organismo)]
    .sort((a, b) => b[1].length - a[1].length);
  return mayor ? mayor[0] : null;
}

/**
 * Año más reciente en el que una empresa tiene contratos, para enlazar al
 * ranking con un año en el que aparece.
 * @param {ContratoWeb[]} contratos
 * @returns {string|null} null si ninguno tiene fecha
 */
function anioMasReciente(contratos) {
  return contratos.map(anioDe).filter(Boolean).sort().at(-1) ?? null;
}

/**
 * Los que más suman de un organismo (tantos como cuenta el indicador de
 * concentración), agrupados, con nombre e importe como en la vista por defecto
 * del ranking (sin acuerdos marco ni copias).
 * @param {ContratoWeb[]} contratos - Contratos del organismo
 * @param {ApisWeb} web - Ver lib/calculos-web.js
 * @returns {AdjudicatarioPrincipal[]}
 */
function primerosAdjudicatarios(contratos, { CalculosCAM, RankingCAM, Comun }) {
  const [vistaAdjudicado] = CalculosCAM.VISTAS_IMPORTE;
  return RankingCAM.rankingDeVista(contratos, vistaAdjudicado).ranking
    .filter(entrada => entrada.importeTotal > 0)
    .slice(0, CalculosCAM.TOP_CONCENTRACION)
    .map(entrada => ({
      nombre: entrada.nombre,
      clave: entrada.clave,
      importe: entrada.importeTotal,
      esPersonaFisica: Comun.esPersonaFisica(entrada.clave),
      anio: anioMasReciente(entrada.contratos),
    }));
}

/**
 * @param {ContratoWeb[]} contratos
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {RepartoProcedimiento[]}
 *   De más a menos contratos
 */
function repartoProcedimientos(contratos, calculos) {
  return [...agrupar(contratos, c => c.procedimiento ?? null)]
    .map(([procedimiento, suyos]) => ({
      procedimiento,
      contratos: suyos.length,
      adjudicado: calculos.resumenImportes(suyos).adjudicado,
    }))
    .sort((a, b) => b.contratos - a.contratos);
}

/**
 * @param {ContratoWeb[]} contratos - Contratos del listado
 * @param {Pick<ApisWeb, 'CalculosCAM'|'Comun'>} web - Ver lib/calculos-web.js
 * @returns {RepartoTema[]} En qué gasta:
 *   de más a menos importe adjudicado, con los contratos sin tema (null) al final
 */
function repartoTemas(contratos, { CalculosCAM, Comun }) {
  return [...agrupar(contratos, c => Comun.temaDeDivision(c.cpv_division))]
    .map(([tema, suyos]) => ({
      tema,
      contratos: suyos.length,
      adjudicado: CalculosCAM.resumenImportes(suyos).adjudicado,
    }))
    .sort((a, b) => Number(a.tema === null) - Number(b.tema === null)
      || b.adjudicado - a.adjudicado || b.contratos - a.contratos);
}

/**
 * @param {ContratoWeb[]} contratos - Contratos del listado
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {ContratoReciente[]} Los publicados más recientemente, con lo que pinta la ficha
 *   y su año, para enlazar a cada uno
 */
function contratosRecientes(contratos, calculos) {
  const { col, dir } = calculos.ORDEN_POR_DEFECTO;
  return calculos.ordenarContratos(contratos, col, dir)
    .slice(0, MAX_RECIENTES)
    .map(c => compactar(c, CAMPOS_RECIENTE, { anio: anioDe }));
}

/**
 * Fichero de cada organismo (ver archivosPorNombre).
 * @param {string[]} nombres - Sin repetidos
 * @param {number} [largo] - Caracteres del hash
 * @returns {Map<string, string>}
 */
export function archivosOrganismos(nombres, largo) {
  return archivosPorNombre(nombres, 'organismos', largo);
}

/**
 * Fichero de cada nombre: sale solo de él, así que no cambia de un build a otro
 * aunque cambie el orden.
 * @param {string[]} nombres - Sin repetidos
 * @param {string} colectivo - De quiénes son, para el mensaje de error
 * @param {number} [largo] - Caracteres del hash
 * @returns {Map<string, string>} El fichero de cada nombre
 * @throws {Error} Si dos nombres dan el mismo
 */
export function archivosPorNombre(nombres, colectivo, largo = LARGO_ID_ORGANISMO) {
  const archivos = new Map();
  const usados = new Map();
  for (const nombre of nombres) {
    const id = crypto.createHash('sha256').update(nombre).digest('hex').slice(0, largo);
    if (usados.has(id)) {
      throw new Error(`Los ${colectivo} «${usados.get(id)}» y «${nombre}» comparten fichero (${id})`);
    }
    usados.set(id, nombre);
    archivos.set(nombre, `${id}.json`);
  }
  return archivos;
}

/**
 * Lo que muestra una ficha (la de un organismo o la de un ayuntamiento) de sus
 * contratos.
 * @param {ContratoWeb[]} contratos - Contratos del listado
 * @param {ApisWeb} web - Ver lib/calculos-web.js
 * @returns {CifrasContratos}
 */
function cifrasDeContratos(contratos, web) {
  const { CalculosCAM } = web;
  return {
    contratos: contratos.length,
    importes: CalculosCAM.resumenImportes(contratos),
    primeros: primerosAdjudicatarios(contratos, web),
    aniosConContratos: [...new Set(contratos.map(anioDe))],
    procedimientos: repartoProcedimientos(contratos, CalculosCAM),
    temas: repartoTemas(contratos, web),
    recientes: contratosRecientes(contratos, CalculosCAM),
  };
}

/**
 * Cifras de cada organismo para su ficha (organismo.html), con los mismos
 * cálculos que la portada y el ranking. Como en la portada, el número de
 * contratos cuenta todas las publicaciones y los importes no suman las copias.
 * Función pura: no escribe nada.
 * @param {ContratoWeb[]} contratos - Contratos del listado de todos los años
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApisWeb} web - Ver lib/calculos-web.js
 * @param {Object<string, object>} indicadoresPorOrganismo - `porOrganismo` de
 *   calcularIndicadores (ver lib/indicadores.js)
 * @returns {{ indice: object, fichas: Array<{ ruta: string, contenido: object }> }}
 *   `indice.organismos` y `fichas` van de más a menos importe adjudicado.
 *   `aniosConContratos` (null, sin fecha) sirve para enlazar a todos sus
 *   contratos; `ayuntamiento`, solo en los órganos municipales, a la ficha del
 *   ayuntamiento
 */
export function resumenOrganismosWeb(contratos, generadoEn, web, indicadoresPorOrganismo) {
  const organismos = [...agrupar(contratos.filter(c => c.organismo), c => c.organismo)]
    .map(([nombre, suyos]) => ({
      nombre,
      categoria: categoriaMayoritaria(suyos),
      ayuntamiento: ayuntamientoDeOrgano(nombre) ?? undefined,
      ...cifrasDeContratos(suyos, web),
      indicadores: indicadoresPorOrganismo[nombre],
    }))
    .sort((a, b) => b.importes.adjudicado - a.importes.adjudicado);
  const archivos = archivosOrganismos(organismos.map(o => o.nombre));
  return {
    indice: {
      version: VERSION_ORGANISMOS,
      generadoEn,
      organismos: organismos.map(({ nombre }) => ({ nombre, archivo: archivos.get(nombre) })),
    },
    fichas: organismos.map(organismo => ({
      ruta: DIR_ORGANISMOS + archivos.get(organismo.nombre),
      contenido: { version: VERSION_ORGANISMOS, ...organismo },
    })),
  };
}

/**
 * @param {Array<[string, ContratoWeb[]]>} organismos - Nombre y contratos de cada uno
 * @param {ApiCalculosCAM} calculos - CalculosCAM
 * @returns {Array<{ nombre: string, contratos: number, adjudicado: number }>}
 *   De más a menos importe adjudicado y, a igualdad, contratos y nombre
 */
function listaOrganismos(organismos, calculos) {
  return organismos
    .map(([nombre, suyos]) => ({
      nombre, contratos: suyos.length, adjudicado: calculos.resumenImportes(suyos).adjudicado,
    }))
    .sort((a, b) => b.adjudicado - a.adjudicado || b.contratos - a.contratos
      || calculos.compararTextos(a.nombre, b.nombre));
}

/**
 * Cifras de cada ayuntamiento para su ficha: la suma de los contratos de sus
 * órganos (ver lib/municipios.js). Sus entes vinculados solo se listan, sin
 * sumarse. Solo tienen ficha los municipios con algún órgano. Función pura: no
 * escribe nada.
 * @param {ContratoWeb[]} contratos - Contratos del listado de todos los años
 * @param {string|null} generadoEn - meta.generado_en
 * @param {ApisWeb} web - Ver lib/calculos-web.js
 * @param {(municipioDe: (contrato: ContratoWeb) => string|null) => Object<string, object>} indicadoresPor -
 *   Indicadores de los contratos agrupados por lo que devuelva `municipioDe`
 *   (ver indicadoresPorGrupo en lib/indicadores.js)
 * @returns {{ indice: object, fichas: Array<{ ruta: string, contenido: object }> }}
 *   `indice.ayuntamientos` y `fichas` van por nombre de municipio
 */
export function resumenAyuntamientosWeb(contratos, generadoEn, web, indicadoresPor) {
  const { CalculosCAM } = web;
  const porOrganismo = agrupar(contratos.filter(c => c.organismo), c => c.organismo);
  const vinculos = new Map([...porOrganismo.keys()].map(nombre => [nombre, vinculoMunicipal(nombre)]));
  const porMunicipio = agrupar(
    [...porOrganismo].filter(([nombre]) => vinculos.get(nombre)),
    ([nombre]) => vinculos.get(nombre).municipio);
  const indicadores = indicadoresPor(c => ayuntamientoDeOrgano(c.organismo ?? ''));

  const ayuntamientos = [...porMunicipio.keys()].sort(CalculosCAM.compararTextos).flatMap(municipio => {
    const deClase = clase => porMunicipio.get(municipio)
      .filter(([nombre]) => vinculos.get(nombre).vinculo === clase);
    const organos = deClase(VINCULO.ORGANO);
    if (organos.length === 0) return [];
    return [{
      nombre: municipio,
      ...cifrasDeContratos(organos.flatMap(([, suyos]) => suyos), web),
      indicadores: indicadores[municipio],
      organos: listaOrganismos(organos, CalculosCAM),
      entes: listaOrganismos(deClase(VINCULO.ENTE), CalculosCAM),
    }];
  });

  const archivos = archivosPorNombre(ayuntamientos.map(a => a.nombre), 'ayuntamientos');
  return {
    indice: {
      version: VERSION_AYUNTAMIENTOS,
      generadoEn,
      ayuntamientos: ayuntamientos.map(({ nombre }) => ({ nombre, archivo: archivos.get(nombre) })),
    },
    fichas: ayuntamientos.map(ayuntamiento => ({
      ruta: DIR_AYUNTAMIENTOS + archivos.get(ayuntamiento.nombre),
      contenido: { version: VERSION_AYUNTAMIENTOS, ...ayuntamiento },
    })),
  };
}

/**
 * CSV descargable de un fichero de contratos: las mismas columnas, valores y
 * formato que el que se exporta desde la portada.
 * Función pura: no escribe nada.
 * @param {string} archivo - Fichero del año (p. ej. "2026.json")
 * @param {Array<Contrato & AnotacionDuplicado>} contratos - Contratos del fichero, en su orden
 * @param {ApiComun} comun - Comun (ver lib/calculos-web.js)
 * @returns {{ nombre: string, contenido: string }}
 */
export function csvDeArchivo(archivo, contratos, comun) {
  return {
    nombre: PREFIJO_DESCARGA + baseDe(archivo) + EXTENSION_CSV,
    contenido: csvDeContratos(contratos, comun),
  };
}

/**
 * @param {string} archivo - Fichero de una ficha (p. ej. "a1b2.json")
 * @returns {string} Nombre de su CSV
 */
export function nombreCsvFicha(archivo) {
  return baseDe(archivo) + EXTENSION_CSV;
}

/**
 * @param {Array<Contrato & AnotacionDuplicado>} contratos - Contratos completos
 * @param {ApiComun} comun - Comun (ver lib/calculos-web.js)
 * @returns {string} Su CSV, como el que se exporta desde la portada
 */
export function csvDeContratos(contratos, comun) {
  const completos = contratos.map(c => ({
    ...compactar(c, CAMPOS_LISTADO, DERIVADOS_LISTADO),
    ...compactar(c, CAMPOS_DETALLE, DERIVADOS_DETALLE),
  }));
  return comun.textoCsv(comun.CAMPOS_CSV, comun.filasContratosCsv(completos));
}

/**
 * Índice de las descargas, que lee la página de datos.
 * @param {ArchivoDescarga[]} archivos -
 *   En el orden del índice de contratos, con las rutas relativas a la raíz del sitio
 * @param {string|null} generadoEn - meta.generado_en
 * @returns {{ version: number, generado_en: string|null, archivos: ArchivoDescarga[] }}
 */
export function indiceDescargas(archivos, generadoEn) {
  return { version: VERSION_DESCARGAS, generado_en: generadoEn, archivos };
}
