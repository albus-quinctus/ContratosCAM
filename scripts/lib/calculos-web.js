/**
 * scripts/lib/calculos-web.js
 *
 * Los cálculos de la web (src/web/js/calculos.js, ranking-calculos.js y
 * administraciones-calculos.js) para Node. Así el build y el navegador comparten una sola fuente: lo que se
 * precalcula en los resúmenes de la portada y del ranking (y en las fichas de
 * los organismos) es lo mismo que la página calcularía con los listados. Los
 * enlaces a las fichas (estado-url.js) se escriben igual que en la web.
 *
 * Son scripts clásicos (los carga un <script>), no módulos, así que no se
 * pueden importar: se ejecutan con node:vm en un contexto aparte, donde dejan
 * sus API en `window`.
 */

import fs from 'fs';
import vm from 'vm';
import { fileURLToPath } from 'url';

// En el orden en que los carga ranking.html. comun.js aporta la normalización
// de textos y cómo se reconoce a una persona física; al cargarse lee el locale de window.I18n.
// estado-url.js aporta las páginas y los parámetros de los enlaces
const SCRIPTS = ['calculos.js', 'comun.js', 'ranking-calculos.js', 'administraciones-calculos.js', 'estado-url.js'];
const LOCALE = 'es-ES';

/*
 * Las API de la web, con lo que se usa de ellas desde Node. TypeScript no las
 * puede deducir de scripts clásicos ejecutados con node:vm, así que se declaran
 * aquí y hay que mantenerlas al día con src/web/js.
 */

/**
 * @typedef {{ valor?: string, admite: (c: object) => boolean }} VistaImporte
 * Ver CalculosCAM.VISTAS_IMPORTE
 */

/**
 * @typedef {{ adjudicado: number, enLicitacion: number, cerradosSinAdjudicatario: number, techo: number,
 *   acuerdosMarco: number, anulados: number, sinAdjudicacion: number, sinImporte: number,
 *   fueraDeTotales: number, duplicados: number }} ResumenImportes
 */

/** @typedef {{ anio: number, corte: string, actual: number }} PeriodoReciente */

/**
 * @typedef {object} ApiCalculosCAM
 * @property {ReadonlyArray<VistaImporte & { valor: string }>} VISTAS_IMPORTE
 * @property {Readonly<{ NO_COMPETITIVOS: string, OFERTA_UNICA: string, CONCENTRACION: string }>} INDICADOR
 * @property {number} COBERTURA_MINIMA_PCT
 * @property {number} MINIMO_CONTRATOS_EVALUABLES
 * @property {Readonly<Record<string, Readonly<{
 *   enUniverso: (c: object) => boolean,
 *   tieneDato: (c: object) => boolean,
 *   cumple: (c: object) => boolean,
 * }>>>} CRITERIOS_CONTRATO
 * @property {(clave: string, c: object) => boolean} cumpleCriterio
 * @property {<T extends object>(filas: T[], datos: { columnas: Record<string, unknown[]>,
 *   diccionarios?: Record<string, unknown[]> }) => T[]} completarFilas
 * @property {(datos: { total: number, columnas: Record<string, unknown[]>,
 *   diccionarios?: Record<string, unknown[]> }) => Array<Record<string, any>>} filasDeColumnas
 *   Los valores de cada fila quedan sin tipar (any), como los de Contrato
 * @property {(contratos: object[]) => ResumenImportes} resumenImportes
 * @property {(empresa: { entity_id?: string, nif_adjudicatario?: string, adjudicatario?: string },
 *   normalizarNombre?: (nombre: string) => string) => string} claveEntidad
 * @property {(c: object) => Array<{ empresa: Record<string, any>, importe: number }>} participaciones
 * @property {number} TOP_CONCENTRACION
 * @property {(contratos: object[], normalizarNombre?: (nombre: string) => string) =>
 *   { numero: number, suma: number, adjudicado: number }} mayoresAdjudicatarios
 * @property {(contratos: object[]) => { numero: number, cuota: number }} concentracionAdjudicado
 * @property {(contratos: object[], generadoEn?: string|null) => PeriodoReciente|null} periodoReciente
 * @property {string} DIRECCION_ASCENDENTE
 * @property {string} DIRECCION_DESCENDENTE
 * @property {Readonly<{ col: string, dir: string }>} ORDEN_POR_DEFECTO
 * @property {Readonly<Record<string, string>>} ARIA_SORT
 * @property {(a: string, b: string) => number} compararTextos
 * @property {<T extends object>(contratos: T[], col: string, dir: string) => T[]} ordenarContratos
 * @property {string} COLUMNA_PLAZO
 * @property {(fecha: Date) => string} diaLocal
 * @property {(c: { fin_plazo?: string }, hoy: string) => boolean} plazoAbierto
 * @property {number} TAMANO_PAGINA
 * @property {<T extends object>(contratos: T[]) => T[]} primeraPagina
 * @property {(contratos: object[]) => { total: number, importes: ResumenImportes, organismos: number,
 *   adjudicatarios: number }} cifrasPortada
 * @property {(contratos: object[]) => {
 *   tipos: Array<[string|null, number]>,
 *   organismos: Array<[string, number]>,
 *   meses: Array<[string, number]>,
 *   procedimientos: Array<[string|null, number]>,
 * }} seriesGraficas
 */

/**
 * @template {object} [T=object]
 * @typedef {object} EntradaRanking Empresa del ranking
 * @property {string} clave
 * @property {string} nombre
 * @property {string|null} nif
 * @property {number} numContratos
 * @property {number} importeTotal
 * @property {number} importeMedio
 * @property {T[]} contratos
 * @property {boolean} esUte
 * @property {string[]} miembrosUte
 * @property {Array<{ nombreUte: string, numContratos: number, importeTotal: number, importeEstimado: number,
 *   numMiembros: number, miembros: string[] }>} participacionesUte
 */

/**
 * @typedef {{ duplicados: number, genericos: number, acuerdosMarcoAparte: number }} NotaVista
 */

/**
 * @typedef {NotaVista & { anulados: number, fueraDeTotales: number, sinImporte: number,
 *   sinRepartir: number, importeSinRepartir: number }} NotaRanking Lo que no está sumado
 */

/**
 * @typedef {{ nombre: string, nif: string|null, esUte: boolean, numUtes: number, numContratos: number,
 *   importeTotal: number, importeMedio: number, tipos: string[] }} FilaRanking Fila de la tabla
 */

/**
 * @typedef {object} ApiRankingCAM
 * @property {number} MAX_SOCIOS_UTE
 * @property {(entrada: EntradaRanking) => Array<{ nombre: string, numUtes: number, importeEstimado: number }>} sociosUte
 * @property {number} TAMANO_PAGINA
 * @property {<T extends object>(contratos: T[], vista: VistaImporte) => {
 *   ranking: Array<EntradaRanking<T>>,
 *   contratosRanking: T[],
 *   cifras: object,
 *   notaVista: NotaVista,
 * }} rankingDeVista
 * @property {(contratos: object[], generadoEn?: string|null) => {
 *   periodo: PeriodoReciente|null,
 *   concentracion: { numero: number, cuota: number },
 *   totales: { adjudicatarios: number, contratos: number, importe: number, primero: string|null },
 *   nota: NotaRanking,
 *   filas: FilaRanking[],
 * }} resumenRanking
 */

/** @typedef {{ nombre: string, contratos: number, importe: number }} FilaOrganismo */

/**
 * @typedef {object} ApiAdministracionesCAM
 * @property {ReadonlyArray<Readonly<{ id: string, categorias: ReadonlyArray<string>, recibeSinCategoria?: boolean }>>}
 *   ADMINISTRACIONES
 * @property {ReadonlyArray<Readonly<{ id: string, campo: string }>>} CRITERIOS
 * @property {(categoria: string|undefined) => string} administracionDe
 * @property {(organismos: FilaOrganismo[], municipioDe: Record<string, string>) => FilaOrganismo[]} porMunicipio
 * @property {<T extends { contratos: number, importe: number, nombre?: string, id?: string }>(filas: T[],
 *   idCriterio: string) => T[]} ordenar
 * @property {(contratos: object[]) => {
 *   contratos: number,
 *   importe: number,
 *   organismos: number,
 *   bloques: Array<{ id: string, contratos: number, importe: number,
 *     organismos: FilaOrganismo[] }>,
 * }} resumenAdministraciones
 */

/**
 * @typedef {object} ApiComun
 * @property {ReadonlyArray<Readonly<{ id: string, divisiones: ReadonlyArray<string> }>>} TEMAS
 * @property {(division: string|undefined) => string|null} temaDeDivision
 * @property {(texto: string) => string} normalizarTexto
 * @property {(busqueda: string) => string[]} terminosDe
 * @property {(texto: string, terminos: string[]) => boolean} contieneTerminos
 * @property {(termino: string) => string[]} variantesTermino
 * @property {(nombre: string) => string} claveNombre
 * @property {string} PREFIJO_ID_PERSONA
 * @property {string} CARACTER_OCULTO
 * @property {(clave: string) => boolean} esPersonaFisica
 * @property {string} SIN_DATO
 * @property {(str: unknown) => string} esc
 * @property {ReadonlyArray<string>} CAMPOS_CSV
 * @property {(cabecera: ReadonlyArray<string>, filas: unknown[][]) => string} textoCsv
 * @property {(contratos: object[]) => unknown[][]} filasContratosCsv
 */

/**
 * @typedef {object} ApiEstadoUrl
 * @property {Readonly<{ CONTRATOS: string, RANKING: string, ORGANISMO: string }>} PAGINA
 * @property {Readonly<{ ANIOS: string, COLUMNA: string, DIRECCION: string, CONTRATO: string,
 *   ANIO_CONTRATO: string, EMPRESA: string, ORGANISMO: string, AYUNTAMIENTO: string }>} PARAMETRO
 * @property {(entrada: { anio: string|null }) => string} anioDeEntrada
 */

const contexto = { I18n: { locale: LOCALE } };
contexto.window = contexto;
vm.createContext(contexto);
for (const script of SCRIPTS) {
  const ruta = fileURLToPath(new URL(`../../src/web/js/${script}`, import.meta.url));
  vm.runInContext(fs.readFileSync(ruta, 'utf8'), contexto, { filename: ruta });
}

export const { CalculosCAM, RankingCAM, AdministracionesCAM, Comun, EstadoUrl } =
  /** @type {{ CalculosCAM: ApiCalculosCAM, RankingCAM: ApiRankingCAM,
   *   AdministracionesCAM: ApiAdministracionesCAM, Comun: ApiComun, EstadoUrl: ApiEstadoUrl }} */
  (/** @type {unknown} */ (contexto));
