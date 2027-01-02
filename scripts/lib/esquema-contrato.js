/**
 * scripts/lib/esquema-contrato.js
 *
 * Esquema único del contrato almacenado: qué campos tiene, qué paso del
 * pipeline los escribe y qué reglas cumple cada uno. Fuente única de estas
 * reglas para validate.js; scripts/_qa-esquema.js comprueba que coincide con
 * los campos que escriben transform.js, lib/integrar-lote.js y
 * resolve-entities.js. Sus dos funciones son puras.
 */

import { FUENTE, FUENTES_VALIDAS } from './fuentes.js';
import { TIPOS_VALIDOS, TIPOS_PLACSP, TIPOS_TED } from './tipos.js';
import { PROCEDIMIENTOS_VALIDOS, PROCEDIMIENTOS_PLACSP, PROCEDIMIENTOS_TED } from './procedimientos.js';
import { TRAMITACIONES_VALIDAS, TRAMITACIONES_PLACSP } from './tramitacion.js';
import { RESULTADOS_VALIDOS, RESULTADOS_PLACSP } from './resultados.js';
import { ESTADOS_VALIDOS, ESTADOS_XML, ESTADOS_XML_CONOCIDOS, ESTADOS_TED, MOTIVOS_BAJA } from './estados.js';
import { CAMPO_BAJA_EN_ORIGEN, CAMPO_CODIGO, CAMPO_DE_CODIGO, CAMPO_FECHA_ALTA, CAMPO_ORIGEN, ORIGEN_FECHA_PUBLICACION, fuenteDelCampo } from './origen-campos.js';
import { FECHA_SOLO_DIA } from './fechas.js';
import { esNifEnmascarado } from './enmascarar-nif.js';

/** Tipos de dato de un campo */
export const TIPO_CAMPO = Object.freeze({
  TEXTO: 'texto',
  NUMERO: 'numero',
  ENTERO: 'entero',
  BOOLEANO: 'booleano',
  LISTA: 'lista',
  OBJETO: 'objeto',
});

/** Paso del pipeline que escribe un campo */
export const PASO = Object.freeze({
  TRANSFORM: 'transform',     // transform.js (el id lo asigna la integración)
  INTEGRACION: 'integracion', // lib/integrar-lote.js
  ENTIDADES: 'entidades',     // resolve-entities.js
});

/** Reglas de un campo, en el orden en que se comprueban */
const REGLA = Object.freeze({
  REQUERIDO: 'requerido',
  NULO: 'nulo',
  TIPO: 'tipo',
  VALORES: 'valores',
  FORMATO: 'formato',
  MINIMO: 'minimo',
});

/** @typedef {(typeof TIPO_CAMPO)[keyof typeof TIPO_CAMPO]} TipoCampo */

/**
 * Lo que se pide de cada elemento de una lista.
 * @typedef {{ tipo: TipoCampo, valores?: ReadonlyArray<string> }} Elementos
 */

/**
 * Tabla de códigos de una fuente.
 * @typedef {{ tabla: Readonly<Record<string, unknown>>, nombre: string, modulo: string }} TablaCodigos
 */

/**
 * Reglas de un campo.
 * @typedef {object} ReglasCampo
 * @property {(typeof PASO)[keyof typeof PASO]} [paso]
 * @property {boolean} [nulo]
 * @property {(contrato: Readonly<Record<string, unknown>>) => boolean} [obligatorio] Sin tipar
 *   como Contrato, cuyas claves salen de estas definiciones (sería circular)
 * @property {string} [motivo]
 * @property {boolean} [integridad]
 * @property {ReadonlyArray<string>} [valores]
 * @property {ReadonlyArray<string>} [conocidos]
 * @property {Readonly<{ valido: (valor: string) => boolean, esperado: string }>} [formato]
 * @property {number} [minimo]
 * @property {Readonly<Elementos>} [elementos]
 * @property {string} [acompanaA]
 * @property {Readonly<Record<string, TablaCodigos | null>>} [tablas]
 * @property {Readonly<Record<string, (valor: unknown) => string>>} [mensajes]
 */

/** @typedef {Readonly<ReglasCampo & { tipo: TipoCampo }>} DefinicionCampo */

const FECHA_HORA_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/; // toISOString
const URL_REGEX = /^https?:\/\/.+/;
const NIF_REGEX = /^[A-Z0-9]{8,10}$/;
const TED_PUB_REGEX = /^\d+-\d{4}$/; // Formato: 239313-2016

/** Formatos de los campos de texto */
const FORMATO = Object.freeze({
  DIA: Object.freeze({ valido: valor => FECHA_SOLO_DIA.test(valor), esperado: 'YYYY-MM-DD' }),
  FECHA_HORA: Object.freeze({
    valido: valor => FECHA_HORA_REGEX.test(valor), esperado: 'YYYY-MM-DDTHH:MM:SS.sssZ',
  }),
  URL: Object.freeze({ valido: valor => URL_REGEX.test(valor), esperado: 'http(s)://…' }),
  NIF: Object.freeze({
    valido: valor => NIF_REGEX.test(valor) || esNifEnmascarado(valor),
    esperado: '8 a 10 letras o cifras, o enmascarado',
  }),
  TED_PUB: Object.freeze({ valido: valor => TED_PUB_REGEX.test(valor), esperado: 'NNNNNN-YYYY' }),
});

/**
 * Cómo se reconoce y se nombra cada tipo de dato
 * @type {Readonly<Record<TipoCampo, Readonly<{ es: (valor: unknown) => boolean, nombre: string, conValor?: boolean }>>>}
 */
const COMPROBACION_TIPO = Object.freeze({
  [TIPO_CAMPO.TEXTO]: Object.freeze({ es: valor => typeof valor === 'string', nombre: 'string' }),
  [TIPO_CAMPO.NUMERO]: Object.freeze({ es: valor => typeof valor === 'number', nombre: 'number' }),
  [TIPO_CAMPO.ENTERO]: Object.freeze({ es: valor => Number.isInteger(valor), nombre: 'entero', conValor: true }),
  [TIPO_CAMPO.BOOLEANO]: Object.freeze({ es: valor => typeof valor === 'boolean', nombre: 'boolean' }),
  [TIPO_CAMPO.LISTA]: Object.freeze({ es: valor => Array.isArray(valor), nombre: 'lista' }),
  [TIPO_CAMPO.OBJETO]: Object.freeze({
    es: valor => typeof valor === 'object' && valor !== null && !Array.isArray(valor),
    nombre: 'object',
  }),
});

/** Condiciones de obligatoriedad, sobre el contrato */
const SIEMPRE = () => true;
const SALVO_TED = contrato => contrato.fuente !== FUENTE.TED;
const SOLO_TED = contrato => contrato.fuente === FUENTE.TED;

/**
 * Definición congelada de un campo. Admite null salvo que se diga lo contrario.
 * @param {TipoCampo} tipo - Uno de TIPO_CAMPO
 * @param {ReglasCampo} [reglas] - obligatorio, motivo, integridad, valores,
 *   conocidos, formato, minimo, elementos, acompanaA, tablas y mensajes (texto
 *   propio de una regla, en lugar del general)
 * @returns {DefinicionCampo}
 */
function campo(tipo, reglas = {}) {
  return Object.freeze({ tipo, paso: PASO.TRANSFORM, nulo: true, ...reglas });
}

/** @param {ReglasCampo} [reglas] */
const texto = reglas => campo(TIPO_CAMPO.TEXTO, reglas);
/** @param {ReglasCampo} [reglas] */
const dia = reglas => texto({ formato: FORMATO.DIA, ...reglas });
const importe = (/** @type {string} */ nombre) => campo(TIPO_CAMPO.NUMERO, {
  minimo: 0,
  mensajes: { [REGLA.MINIMO]: valor => `'${nombre}' es negativo: ${valor}` },
});
/** @param {ReglasCampo} [reglas] */
const entero = reglas => campo(TIPO_CAMPO.ENTERO, { minimo: 0, ...reglas });
const booleano = () => campo(TIPO_CAMPO.BOOLEANO);

/**
 * Tabla de códigos de una fuente.
 * @param {TablaCodigos['tabla']} tabla
 * @param {string} nombre
 * @param {string} modulo
 */
const tablaCodigos = (tabla, nombre, modulo) => Object.freeze({ tabla, nombre, modulo });

/**
 * Tablas de un código por fuente; las agregadas usan las de PLACSP.
 * @param {TablaCodigos | null} placsp
 * @param {TablaCodigos | null} ted
 */
const porFuente = (placsp, ted) => Object.freeze({
  [FUENTE.PLACSP]: placsp,
  [FUENTE.PLACSP_AGREGADAS]: placsp,
  [FUENTE.PLACSP_MENORES]: placsp,
  [FUENTE.TED]: ted,
});

/**
 * Código de la fuente que acompaña a un valor traducido.
 * @param {string} campoCodigo - Un valor de CAMPO_CODIGO
 * @param {ReturnType<typeof porFuente>} tablas - Resultado de porFuente
 */
const codigo = (campoCodigo, tablas) => texto({ acompanaA: CAMPO_DE_CODIGO[campoCodigo], tablas });

/** Mensaje único de las reglas del id */
const idInvalido = valor => `'id' debe ser un texto no vacío, es ${JSON.stringify(valor)}`;
/** Mensaje único de las reglas de fuentes */
const fuentesInvalidas = valor => `'fuentes' debe ser una lista de fuentes válidas: ${JSON.stringify(valor)}`;

/** Campos de un contrato almacenado, en el orden de transform.js */
export const ESQUEMA_CONTRATO = Object.freeze({
  id: texto({
    nulo: false, obligatorio: SIEMPRE, integridad: true,
    mensajes: { [REGLA.REQUERIDO]: idInvalido, [REGLA.TIPO]: idInvalido },
  }),
  expediente: texto(),
  objeto: texto({ nulo: false, obligatorio: SIEMPRE }),
  tipo: texto({ valores: TIPOS_VALIDOS }),
  [CAMPO_CODIGO.tipo]: codigo(CAMPO_CODIGO.tipo, porFuente(
    tablaCodigos(TIPOS_PLACSP, 'TIPOS_PLACSP', 'lib/tipos.js'),
    tablaCodigos(TIPOS_TED, 'TIPOS_TED', 'lib/tipos.js'),
  )),
  subtipo: texto(),
  procedimiento: texto({ valores: PROCEDIMIENTOS_VALIDOS }),
  [CAMPO_CODIGO.procedimiento]: codigo(CAMPO_CODIGO.procedimiento, porFuente(
    tablaCodigos(PROCEDIMIENTOS_PLACSP, 'PROCEDIMIENTOS_PLACSP', 'lib/procedimientos.js'),
    tablaCodigos(PROCEDIMIENTOS_TED, 'PROCEDIMIENTOS_TED', 'lib/procedimientos.js'),
  )),
  tramitacion: texto({ valores: TRAMITACIONES_VALIDAS }),
  // TED no publica la tramitación
  [CAMPO_CODIGO.tramitacion]: codigo(CAMPO_CODIGO.tramitacion, porFuente(
    tablaCodigos(TRAMITACIONES_PLACSP, 'TRAMITACIONES_PLACSP', 'lib/tramitacion.js'),
    null,
  )),
  resultado: texto({ valores: RESULTADOS_VALIDOS }),
  // TED no publica el código de resultado
  [CAMPO_CODIGO.resultado]: codigo(CAMPO_CODIGO.resultado, porFuente(
    tablaCodigos(RESULTADOS_PLACSP, 'RESULTADOS_PLACSP', 'lib/resultados.js'),
    null,
  )),
  estado: texto({ nulo: false, valores: ESTADOS_VALIDOS }),
  estado_xml: texto({ conocidos: ESTADOS_XML_CONOCIDOS }),
  // En TED, el código es el tipo de documento (TD_DOCUMENT_TYPE)
  [CAMPO_CODIGO.estado_xml]: codigo(CAMPO_CODIGO.estado_xml, porFuente(
    tablaCodigos(ESTADOS_XML, 'ESTADOS_XML', 'lib/estados.js'),
    tablaCodigos(ESTADOS_TED, 'ESTADOS_TED', 'lib/estados.js'),
  )),
  estado_verificado_en: texto(),
  organismo: texto({ obligatorio: SALVO_TED }),
  dir3_organismo: texto(),
  importe: importe('importe'),
  importe_iva: importe('importe_iva'),
  valor_estimado: importe('valor_estimado'),
  cpv: texto(),
  cpv_descripcion: texto(),
  // Tal como la publica la fuente (lib/duracion.js): una unidad que no se conoce se conserva
  duracion_valor: campo(TIPO_CAMPO.NUMERO, { minimo: 0 }),
  duracion_unidad: texto(),
  duracion_meses: entero(),
  num_lotes: entero(),
  // Las reglas propias de los lotes están en validate.js
  lotes: campo(TIPO_CAMPO.LISTA, {
    elementos: Object.freeze({ tipo: TIPO_CAMPO.OBJETO }),
    mensajes: { [REGLA.TIPO]: () => "'lotes' debe ser una lista de al menos 2 adjudicaciones" },
  }),
  adjudicatario: texto(),
  adjudicatario_original: texto(),
  nif_adjudicatario: texto({
    formato: FORMATO.NIF,
    mensajes: { [REGLA.FORMATO]: valor => `'nif_adjudicatario' formato inválido: "${valor}"` },
  }),
  adjudicatario_pyme: booleano(),
  fecha_publicacion: dia(),
  origen_fecha_publicacion: texto({ valores: Object.freeze(Object.values(ORIGEN_FECHA_PUBLICACION)) }),
  fecha_fin_plazo: dia(),
  fecha_adjudicacion: dia(),
  fecha_formalizacion: dia(),
  url_origen: texto({
    formato: FORMATO.URL,
    mensajes: { [REGLA.FORMATO]: valor => `'url_origen' no es una URL válida: "${valor}"` },
  }),
  // <id> de la entrada en el feed: con él casan sus bajas
  id_entrada: texto({
    formato: FORMATO.URL,
    mensajes: { [REGLA.FORMATO]: valor => `'id_entrada' no es una URL válida: "${valor}"` },
  }),
  fuente: texto({
    nulo: false, valores: FUENTES_VALIDAS,
    mensajes: { [REGLA.VALORES]: valor => `'fuente' inválida: "${valor}"` },
  }),
  fuentes: campo(TIPO_CAMPO.LISTA, {
    nulo: false, obligatorio: SIEMPRE, integridad: true,
    elementos: Object.freeze({ tipo: TIPO_CAMPO.TEXTO, valores: FUENTES_VALIDAS }),
    mensajes: {
      [REGLA.REQUERIDO]: fuentesInvalidas, [REGLA.TIPO]: fuentesInvalidas, [REGLA.VALORES]: fuentesInvalidas,
    },
  }),
  fecha_actualizacion: texto({
    nulo: false, obligatorio: SIEMPRE, integridad: true, motivo: 'decide qué versión gana al integrar',
  }),
  num_ofertas: entero(),
  oferta_minima: importe('oferta_minima'),
  oferta_maxima: importe('oferta_maxima'),
  ted_publication_number: texto({
    obligatorio: SOLO_TED, formato: FORMATO.TED_PUB,
    mensajes: { [REGLA.REQUERIDO]: () => `Fuente '${FUENTE.TED}' pero falta 'ted_publication_number'` },
  }),
  // Referencia en el DOUE del anuncio anterior al que remite el aviso de TED
  ted_referencia_anuncio_anterior: texto(),
  criterios_adjudicacion: texto(),
  [CAMPO_ORIGEN]: campo(TIPO_CAMPO.OBJETO, { paso: PASO.INTEGRACION }),
  [CAMPO_FECHA_ALTA]: texto({ paso: PASO.INTEGRACION, formato: FORMATO.FECHA_HORA }),
  [CAMPO_BAJA_EN_ORIGEN]: campo(TIPO_CAMPO.OBJETO, { paso: PASO.INTEGRACION }),
  entity_id: texto({ paso: PASO.ENTIDADES }),
  categoria_organismo: texto({ paso: PASO.ENTIDADES }),
  es_ute: campo(TIPO_CAMPO.BOOLEANO, { paso: PASO.ENTIDADES }),
  miembros_ute: campo(TIPO_CAMPO.LISTA, {
    paso: PASO.ENTIDADES, elementos: Object.freeze({ tipo: TIPO_CAMPO.TEXTO }),
  }),
});

/** Campos de cada elemento de `lotes` (ver transformarLotes en transform.js) */
export const ESQUEMA_LOTE = Object.freeze({
  lote: texto(),
  adjudicatario: texto(),
  nif_adjudicatario: texto(),
  importe: campo(TIPO_CAMPO.NUMERO),
  importe_iva: campo(TIPO_CAMPO.NUMERO),
  fecha_adjudicacion: dia(),
  num_ofertas: campo(TIPO_CAMPO.ENTERO),
  fecha_formalizacion: dia(),
  pyme: booleano(),
  oferta_minima: campo(TIPO_CAMPO.NUMERO),
  oferta_maxima: campo(TIPO_CAMPO.NUMERO),
  resultado_codigo: texto(),
});

/** Campos de `baja_en_origen` (ver transformarBaja en transform.js) */
export const ESQUEMA_BAJA_EN_ORIGEN = Object.freeze({
  motivo: texto({ nulo: false, obligatorio: SIEMPRE, valores: MOTIVOS_BAJA }),
  fecha: texto({ nulo: false, obligatorio: SIEMPRE, formato: FORMATO.FECHA_HORA }),
});

/*
 * Registros que describen los esquemas: un campo mal escrito es un error de
 * tipos. Sus valores quedan sin tipar (any) hasta que cada campo declare el suyo.
 */

/** @typedef {Partial<Record<keyof typeof ESQUEMA_CONTRATO, any>>} Contrato */
/** @typedef {Partial<Record<keyof typeof ESQUEMA_LOTE, any>>} Lote */
/** @typedef {Partial<Record<keyof typeof ESQUEMA_BAJA_EN_ORIGEN, any>>} BajaEnOrigen */

/** Nombres de los campos del contrato, en orden */
export const CAMPOS_ESQUEMA = Object.freeze(Object.keys(ESQUEMA_CONTRATO));

/**
 * Indica si un valor no aporta dato.
 * @param {*} valor
 * @returns {boolean}
 */
function esAusente(valor) {
  return valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && valor.length === 0);
}

/**
 * Indica si un campo no trae dato que comprobar. Un texto vacío o una lista
 * vacía solo cuentan como falta de dato en un campo de ese tipo: en un número
 * o en una lista, un '' es un dato de tipo incorrecto.
 * @param {*} valor
 * @param {TipoCampo} tipo Uno de TIPO_CAMPO
 * @returns {boolean}
 */
function sinDato(valor, tipo) {
  return valor === null || valor === undefined || (esAusente(valor) && COMPROBACION_TIPO[tipo].es(valor));
}

/**
 * Indica si un elemento de una lista no cumple lo que se pide de ellos.
 * @param {Elementos} elementos
 * @param {*} elemento
 * @returns {boolean}
 */
function elementoInvalido({ tipo, valores }, elemento) {
  return !COMPROBACION_TIPO[tipo].es(elemento) || Boolean(valores && !valores.includes(elemento));
}

/**
 * Comprobaciones de un campo, en orden. `falla` recibe (definición, valor,
 * contrato) y `mensaje`, (nombre, valor, definición). Las que van detrás de
 * NULO solo se hacen si el campo tiene dato.
 *
 * @type {ReadonlyArray<{
 *   regla: string,
 *   conDato?: boolean,
 *   falla: (definicion: DefinicionCampo, valor: unknown, contrato: Contrato | Lote | BajaEnOrigen) => boolean,
 *   mensaje: (nombre: string, valor: unknown, definicion: DefinicionCampo) => string,
 * }>}
 */
const COMPROBACIONES = Object.freeze([
  {
    regla: REGLA.REQUERIDO,
    falla: ({ obligatorio }, valor, contrato) => esAusente(valor) && Boolean(obligatorio?.(contrato)),
    mensaje: (nombre, valor, { motivo }) => `Campo '${nombre}' es requerido${motivo ? ` (${motivo})` : ''}`,
  },
  {
    regla: REGLA.NULO,
    falla: ({ nulo }, valor) => valor === null && !nulo,
    mensaje: nombre => `'${nombre}' no admite null`,
  },
  {
    regla: REGLA.TIPO,
    conDato: true,
    falla: ({ tipo }, valor) => !COMPROBACION_TIPO[tipo].es(valor),
    mensaje: (nombre, valor, { tipo }) => {
      const { nombre: esperado, conValor } = COMPROBACION_TIPO[tipo];
      return `'${nombre}' debe ser ${esperado}, es ${typeof valor}${conValor ? `: ${valor}` : ''}`;
    },
  },
  {
    regla: REGLA.VALORES,
    conDato: true,
    falla: ({ valores, elementos }, valor) => (elementos
      ? /** @type {unknown[]} */ (valor).some(elemento => elementoInvalido(elementos, elemento))
      : Boolean(valores && !valores.includes(/** @type {string} */ (valor)))),
    mensaje: (nombre, valor, { elementos }) => (elementos
      ? `'${nombre}' tiene valores inválidos: ${JSON.stringify(/** @type {unknown[]} */ (valor).filter(e => elementoInvalido(elementos, e)))}`
      : `'${nombre}' inválido: "${valor}"`),
  },
  {
    regla: REGLA.FORMATO,
    conDato: true,
    falla: ({ formato }, valor) => Boolean(formato && !formato.valido(/** @type {string} */ (valor))),
    mensaje: (nombre, valor, { formato }) => `'${nombre}' formato inválido: "${valor}" (esperado: ${formato.esperado})`,
  },
  {
    regla: REGLA.MINIMO,
    conDato: true,
    falla: ({ minimo }, valor) => minimo !== undefined && /** @type {number} */ (valor) < minimo,
    mensaje: (nombre, valor, { minimo }) => `'${nombre}' debe ser >= ${minimo}, es ${valor}`,
  },
]);

/**
 * Errores de un contrato respecto al esquema: como mucho uno por campo, el de
 * la primera regla que no cumple.
 * @param {Contrato | Lote | BajaEnOrigen} contrato
 * @param {Readonly<Record<string, DefinicionCampo>>} [esquema] - Definición de sus campos; la del contrato si no se indica
 * @returns {Array<{ mensaje: string, integridad: boolean }>} `integridad`: el
 *   error impide siempre publicar
 */
export function erroresDelEsquema(contrato, esquema = ESQUEMA_CONTRATO) {
  return Object.entries(esquema).flatMap(([nombre, definicion]) => {
    const valor = contrato[nombre];
    const fallida = COMPROBACIONES.find(({ conDato, falla }) =>
      !(conDato && sinDato(valor, definicion.tipo)) && falla(definicion, valor, contrato));
    if (!fallida) return [];
    const propio = definicion.mensajes?.[fallida.regla];
    return [{
      mensaje: propio ? propio(valor) : fallida.mensaje(nombre, valor, definicion),
      integridad: Boolean(definicion.integridad),
    }];
  });
}

/**
 * Códigos de un contrato que no están en la tabla de la fuente de la que vienen.
 * @param {Contrato} contrato
 * @returns {Array<{ campoCodigo: string, codigo: string, fuente: string, nombreTabla: string, modulo: string }>}
 */
export function codigosFueraDeTabla(contrato) {
  return Object.entries(ESQUEMA_CONTRATO).flatMap(([campoCodigo, { acompanaA, tablas }]) => {
    const valor = contrato[campoCodigo];
    if (!tablas || esAusente(valor)) return [];
    const fuente = fuenteDelCampo(contrato, acompanaA);
    const deLaFuente = tablas[fuente];
    if (!deLaFuente || Object.hasOwn(deLaFuente.tabla, valor)) return [];
    const { nombre: nombreTabla, modulo } = deLaFuente;
    return [{ campoCodigo, codigo: valor, fuente, nombreTabla, modulo }];
  });
}
