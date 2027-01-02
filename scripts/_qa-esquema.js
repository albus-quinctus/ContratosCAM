/**
 * scripts/_qa-esquema.js
 *
 * Suite de tests del esquema del contrato (lib/esquema-contrato.js): que cubre
 * los campos que escriben transform.js, la integración y resolve-entities.js,
 * sus reglas y los avisos de códigos fuera de tabla. transform.js y
 * validate.js se ejecutan de verdad sobre copias de los scripts en carpetas
 * temporales, sin tocar los datos del proyecto.
 *
 * Uso: node scripts/_qa-esquema.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  TIPO_CAMPO, PASO, ESQUEMA_CONTRATO, ESQUEMA_LOTE, ESQUEMA_BAJA_EN_ORIGEN, CAMPOS_ESQUEMA, erroresDelEsquema, codigosFueraDeTabla,
} from './lib/esquema-contrato.js';
import { CAMPOS_DERIVADOS } from './lib/integrar-lote.js';
import { CAMPOS_LISTADO, CAMPOS_DETALLE, CAMPOS_EMPRESA_LOTE } from './lib/datos-web.js';
import { CAMPOS_COMPLETITUD } from './lib/completitud.js';
import { CAMPOS_FECHA } from './lib/fechas.js';
import { CAMPOS_CLAVE_DUPLICADO } from './lib/clave-contrato.js';
import { CAMPO_BAJA_EN_ORIGEN, CAMPO_CODIGO, CAMPO_FECHA_ALTA, CAMPO_ORIGEN } from './lib/origen-campos.js';
import { FUENTE, FUENTES_VALIDAS } from './lib/fuentes.js';
import { TIPO, TIPOS_VALIDOS } from './lib/tipos.js';
import { TIPO_OTROS_ANTIGUO } from './correcciones/004-tipos-contrato.js';
import { PROCEDIMIENTO, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { TRAMITACION } from './lib/tramitacion.js';
import { ESTADO, ESTADOS_VALIDOS, CODIGO_ESTADO_XML, ESTADOS_XML, MOTIVO_BAJA } from './lib/estados.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno, publicarEnEntorno } from './lib/entorno-temporal.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ESPERADO_FILE = path.join(__dirname, '../tests/fixtures/placsp/esperado.json');

/** Códigos que no están en ninguna tabla */
const CODIGO_DESCONOCIDO = '555';
/** Código de la lista de TED que se traduce a null: está en su tabla */
const CODIGO_TED_SIN_VALOR = '9';
/** Código de tipo de PLACSP que no está en la tabla de TED */
const CODIGO_SOLO_PLACSP = '50';

/** Aviso de TED tal como lo deja parse-ted.js */
const CRUDO_TED = Object.freeze({
  expediente: '239313-2016',
  objeto: 'Suministro de prueba',
  tipo_code: '2',
  procedimiento_code: '1',
  organismo: 'Ayuntamiento de Prueba',
  importe_sin_iva: 1000,
  importe_total: null,
  adjudicatario: 'Empresa de Prueba SL',
  fecha_publicacion: '2016-07-12',
  fecha_adjudicacion: '2016-07-08',
  nuts_code: 'ES300',
  url_origen: 'https://ted.europa.eu/es/notice/239313-2016/html',
  fuente: FUENTE.TED,
  ted_publication_number: '239313-2016',
  num_ofertas: 3,
  criterios_adjudicacion: 'Precio (100%)',
  tipo_documento_ted: '7',
  ted_referencia_anuncio_anterior: '2016/S 094-169487',
});

/**
 * Contrato almacenado de prueba, válido según el esquema.
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(cambios = {}) {
  return {
    id: 'qa-1',
    expediente: 'EXP-1',
    objeto: 'Servicio de prueba',
    tipo: TIPO.SERVICIOS,
    tipo_codigo: '2',
    procedimiento: PROCEDIMIENTO.ABIERTO,
    procedimiento_codigo: '1',
    estado: ESTADO.ADJUDICADO,
    estado_xml: ESTADOS_XML[CODIGO_ESTADO_XML.ADJ],
    estado_codigo: CODIGO_ESTADO_XML.ADJ,
    organismo: 'Ayuntamiento de Prueba',
    importe: 0,
    num_ofertas: 0,
    nif_adjudicatario: 'A08112716',
    fecha_publicacion: '2026-09-01',
    url_origen: 'https://contrataciondelestado.es/qa/1',
    fuente: FUENTE.PLACSP,
    fuentes: [FUENTE.PLACSP],
    fecha_actualizacion: '2026-10-05T07:00:00.000Z',
    ...cambios,
  };
}

const deTed = (cambios = {}) => almacenado({
  tipo_codigo: '4',
  estado_codigo: '7',
  fuente: FUENTE.TED,
  fuentes: [FUENTE.TED],
  ted_publication_number: '239313-2016',
  ...cambios,
});

const FECHA_ALTA = '2026-12-21T16:00:00.000Z';
const ordenados = nombres => [...new Set(nombres)].sort();
const camposDelPaso = paso => ordenados(CAMPOS_ESQUEMA.filter(n => ESQUEMA_CONTRATO[n].paso === paso));
const enElEsquema = nombres => nombres.filter(n => !CAMPOS_ESQUEMA.includes(n));

// ─────────────────────────────────────────────────────────────────────────────
// Tests: cobertura
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: campos que escribe el pipeline');

{
  const dorados = Object.values(JSON.parse(fs.readFileSync(ESPERADO_FILE, 'utf-8')).transform);

  const raiz = crearEntornoTemporal();
  const crudos = path.join(raiz, 'data/raw');
  fs.mkdirSync(crudos, { recursive: true });
  fs.writeFileSync(path.join(crudos, 'parsed-licitaciones.json'), '[]', 'utf-8');
  fs.writeFileSync(path.join(crudos, 'parsed-ted.json'), JSON.stringify([CRUDO_TED]), 'utf-8');
  assert('transform.js transforma un aviso de TED', ejecutarEnEntorno(raiz, 'transform.js').status, 0);
  const trabajo = path.join(raiz, 'data/trabajo/contratos');
  const ted = JSON.parse(fs.readFileSync(path.join(trabajo, 'indice.json'), 'utf-8')).archivos
    .flatMap(({ archivo }) => JSON.parse(fs.readFileSync(path.join(trabajo, archivo), 'utf-8')));

  const transformados = [...dorados, ...ted];
  assertDeep('los campos de transform.js son los del esquema',
    ordenados(transformados.flatMap(Object.keys).filter(n => n !== CAMPO_FECHA_ALTA)), camposDelPaso(PASO.TRANSFORM));
  assertDeep('la integración añade el origen de los campos, la fecha de alta y la baja en origen',
    camposDelPaso(PASO.INTEGRACION), ordenados([CAMPO_ORIGEN, CAMPO_FECHA_ALTA, CAMPO_BAJA_EN_ORIGEN]));
  assertDeep('los de entidades son los derivados de la integración', camposDelPaso(PASO.ENTIDADES), ordenados(CAMPOS_DERIVADOS));
  assertDeep('los campos de cada lote son los de ESQUEMA_LOTE',
    ordenados(transformados.flatMap(c => c.lotes || []).flatMap(Object.keys)), ordenados(Object.keys(ESQUEMA_LOTE)));
  // esperado.json guarda con una marca los estados y la fecha de alta, que dependen del día de ejecución
  const conEstado = [
    ...dorados.map(c => ({ ...c, estado: ESTADO.EN_LICITACION, [CAMPO_FECHA_ALTA]: FECHA_ALTA })),
    ...ted,
  ];
  assertDeep('lo que escribe transform.js cumple el esquema', conEstado.flatMap(c => erroresDelEsquema(c)), []);
  assertDeep('…y sus códigos están en las tablas', transformados.flatMap(codigosFueraDeTabla), []);
}

console.log('\n📋 Tests: coherencia con las demás listas de campos');

{
  const listas = {
    CAMPOS_LISTADO, CAMPOS_DETALLE, CAMPOS_EMPRESA_LOTE, CAMPOS_COMPLETITUD, CAMPOS_FECHA, CAMPOS_CLAVE_DUPLICADO,
    'CAMPO_CODIGO (claves)': Object.keys(CAMPO_CODIGO),
    'CAMPO_CODIGO (valores)': Object.values(CAMPO_CODIGO),
  };
  for (const [nombre, campos] of Object.entries(listas)) {
    assertDeep(`${nombre} está en el esquema`, enElEsquema([...campos]), []);
  }
  assertDeep('cada código acompaña a su campo',
    CAMPOS_ESQUEMA.filter(n => ESQUEMA_CONTRATO[n].acompanaA).map(n => [ESQUEMA_CONTRATO[n].acompanaA, n]),
    Object.entries(CAMPO_CODIGO));
  assert('valores de tipo', ESQUEMA_CONTRATO.tipo.valores, TIPOS_VALIDOS);
  assert('valores de procedimiento', ESQUEMA_CONTRATO.procedimiento.valores, PROCEDIMIENTOS_VALIDOS);
  assert('valores de estado', ESQUEMA_CONTRATO.estado.valores, ESTADOS_VALIDOS);
  assert('valores de fuente', ESQUEMA_CONTRATO.fuente.valores, FUENTES_VALIDAS);
  assert('el tipo antiguo «otros» ya no es válido', erroresDelEsquema(almacenado({ tipo: TIPO_OTROS_ANTIGUO })).length, 1);
  assert('todos los tipos de dato son de TIPO_CAMPO',
    CAMPOS_ESQUEMA.every(n => Object.values(TIPO_CAMPO).includes(ESQUEMA_CONTRATO[n].tipo)), true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: reglas
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: erroresDelEsquema()');

{
  assertDeep('un contrato válido no tiene errores', erroresDelEsquema(almacenado()), []);
  assertDeep('uno de TED válido tampoco', erroresDelEsquema(deTed()), []);
  assertDeep('los campos nuevos de PLACSP informados son válidos', erroresDelEsquema(almacenado({
    tramitacion: TRAMITACION.URGENTE, tramitacion_codigo: '2', fecha_fin_plazo: '2026-09-01', dir3_organismo: 'LA0000001',
    adjudicatario_pyme: false, oferta_minima: 1, oferta_maxima: 2,
  })), []);
  assertDeep('una duración con decimales y una unidad que no se conoce son válidas',
    erroresDelEsquema(almacenado({ duracion_valor: 1.5, duracion_unidad: 'WEE', duracion_meses: null })), []);
  assertDeep('un NIF enmascarado es válido', erroresDelEsquema(almacenado({ nif_adjudicatario: '***4567**' })), []);
  assertDeep('en TED el organismo no es obligatorio', erroresDelEsquema(deTed({ organismo: null })), []);

  const bajaValida = { motivo: MOTIVO_BAJA.ANULADA, fecha: '2026-10-06T08:00:00.000Z' };
  assertDeep('una baja en origen válida no tiene errores', erroresDelEsquema(bajaValida, ESQUEMA_BAJA_EN_ORIGEN), []);
  assertDeep('una baja con motivo desconocido y fecha sin hora tiene dos',
    erroresDelEsquema({ motivo: 'x', fecha: '2026-10-06' }, ESQUEMA_BAJA_EN_ORIGEN).map(e => e.mensaje),
    ["'motivo' inválido: \"x\"", "'fecha' formato inválido: \"2026-10-06\" (esperado: YYYY-MM-DDTHH:MM:SS.sssZ)"]);

  /** Contrato que incumple una regla, mensaje esperado y si es de integridad */
  const casos = [
    ['id vacío', almacenado({ id: '' }), "'id' debe ser un texto no vacío, es \"\"", true],
    ['id numérico', almacenado({ id: 7 }), "'id' debe ser un texto no vacío, es 7", true],
    ['sin fuentes', almacenado({ fuentes: [] }), "'fuentes' debe ser una lista de fuentes válidas: []", true],
    ['fuente desconocida en la lista', almacenado({ fuentes: ['otra'] }), "'fuentes' debe ser una lista de fuentes válidas: [\"otra\"]", true],
    ['sin fecha de versión', almacenado({ fecha_actualizacion: null }),
      "Campo 'fecha_actualizacion' es requerido (decide qué versión gana al integrar)", true],
    ['sin objeto', almacenado({ objeto: '' }), "Campo 'objeto' es requerido", false],
    ['sin organismo fuera de TED', almacenado({ organismo: null }), "Campo 'organismo' es requerido", false],
    ['TED sin número de publicación', deTed({ ted_publication_number: null }),
      "Fuente 'ted_ue' pero falta 'ted_publication_number'", false],
    ['estado null', almacenado({ estado: null }), "'estado' no admite null", false],
    ['importe vacío: un texto no es un número', almacenado({ importe: '' }), "'importe' debe ser number, es string", false],
    ['lotes vacío: un texto no es una lista', almacenado({ lotes: '' }), "'lotes' debe ser una lista de al menos 2 adjudicaciones", false],
    ['fuente null', almacenado({ fuente: null }), "'fuente' no admite null", false],
    ['texto que no lo es', almacenado({ criterios_adjudicacion: 3 }), "'criterios_adjudicacion' debe ser string, es number", false],
    ['importe de texto', almacenado({ importe: '5' }), "'importe' debe ser number, es string", false],
    ['entero con decimales', almacenado({ num_lotes: 1.5 }), "'num_lotes' debe ser entero, es number: 1.5", false],
    ['booleano de texto', almacenado({ es_ute: 'si' }), "'es_ute' debe ser boolean, es string", false],
    ['lotes que no son una lista', almacenado({ lotes: 'dos' }), "'lotes' debe ser una lista de al menos 2 adjudicaciones", false],
    ['miembros que no son textos', almacenado({ miembros_ute: ['A', 2] }), "'miembros_ute' tiene valores inválidos: [2]", false],
    ['tipo inválido', almacenado({ tipo: 'x' }), "'tipo' inválido: \"x\"", false],
    ['procedimiento inválido', almacenado({ procedimiento: 'x' }), "'procedimiento' inválido: \"x\"", false],
    ['estado inválido', almacenado({ estado: 'x' }), "'estado' inválido: \"x\"", false],
    ['fuente inválida', almacenado({ fuente: 'x' }), "'fuente' inválida: \"x\"", false],
    ['origen de fecha inválido', almacenado({ origen_fecha_publicacion: 'x' }), "'origen_fecha_publicacion' inválido: \"x\"", false],
    ['fecha con hora', almacenado({ fecha_adjudicacion: '2026-09-01T10:00' }),
      "'fecha_adjudicacion' formato inválido: \"2026-09-01T10:00\" (esperado: YYYY-MM-DD)", false],
    ['URL sin protocolo', almacenado({ url_origen: 'www.x.es' }), "'url_origen' no es una URL válida: \"www.x.es\"", false],
    ['id de entrada que no es una URL', almacenado({ id_entrada: '123' }), "'id_entrada' no es una URL válida: \"123\"", false],
    ['NIF corto', almacenado({ nif_adjudicatario: 'A1' }), "'nif_adjudicatario' formato inválido: \"A1\"", false],
    ['número de publicación mal formado', deTed({ ted_publication_number: '1/2016' }),
      "'ted_publication_number' formato inválido: \"1/2016\" (esperado: NNNNNN-YYYY)", false],
    ['importe negativo', almacenado({ valor_estimado: -1 }), "'valor_estimado' es negativo: -1", false],
    ['duración negativa', almacenado({ duracion_meses: -2 }), "'duracion_meses' debe ser >= 0, es -2", false],
    ['valor de duración negativo', almacenado({ duracion_valor: -2 }), "'duracion_valor' debe ser >= 0, es -2", false],
    ['valor de duración de texto', almacenado({ duracion_valor: '2' }), "'duracion_valor' debe ser number, es string", false],
    ['unidad de duración que no es un texto', almacenado({ duracion_unidad: 3 }), "'duracion_unidad' debe ser string, es number", false],
    ['PYME de texto', almacenado({ adjudicatario_pyme: 'si' }), "'adjudicatario_pyme' debe ser boolean, es string", false],
    ['oferta mínima negativa', almacenado({ oferta_minima: -1 }), "'oferta_minima' es negativo: -1", false],
    ['oferta máxima de texto', almacenado({ oferta_maxima: '5' }), "'oferta_maxima' debe ser number, es string", false],
    ['tramitación inválida', almacenado({ tramitacion: 'x' }), "'tramitacion' inválido: \"x\"", false],
    ['fin de plazo mal formado', almacenado({ fecha_fin_plazo: '01/09/2026' }),
      "'fecha_fin_plazo' formato inválido: \"01/09/2026\" (esperado: YYYY-MM-DD)", false],
  ];
  for (const [caso, contrato, mensaje, integridad] of casos) {
    assertDeep(caso, erroresDelEsquema(contrato), [{ mensaje, integridad }]);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: códigos fuera de tabla
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: codigosFueraDeTabla()');

{
  assertDeep('avisa de un código que la tabla de PLACSP no tiene',
    codigosFueraDeTabla(almacenado({ fuente: FUENTE.PLACSP_AGREGADAS, tipo_codigo: CODIGO_DESCONOCIDO })),
    [{
      campoCodigo: CAMPO_CODIGO.tipo, codigo: CODIGO_DESCONOCIDO, fuente: FUENTE.PLACSP_AGREGADAS,
      nombreTabla: 'TIPOS_PLACSP', modulo: 'lib/tipos.js',
    }]);
  assertDeep('un código de TED sin valor está en su tabla',
    codigosFueraDeTabla(deTed({ procedimiento_codigo: CODIGO_TED_SIN_VALOR })), []);
  assertDeep('usa la tabla de la fuente de la que viene el campo', codigosFueraDeTabla(deTed({
    tipo_codigo: CODIGO_SOLO_PLACSP,
    [CAMPO_ORIGEN]: { tipo: { fuente: FUENTE.PLACSP, fecha_actualizacion: '2026-10-05' } },
  })), []);
  assert('…y sin origen, la del contrato', codigosFueraDeTabla(deTed({ tipo_codigo: CODIGO_SOLO_PLACSP })).length, 1);
  assertDeep('el código de estado de TED se comprueba contra sus tipos de documento',
    codigosFueraDeTabla(deTed({ estado_codigo: CODIGO_DESCONOCIDO })),
    [{
      campoCodigo: CAMPO_CODIGO.estado_xml, codigo: CODIGO_DESCONOCIDO, fuente: FUENTE.TED,
      nombreTabla: 'ESTADOS_TED', modulo: 'lib/estados.js',
    }]);
  assert('el de PLACSP también', codigosFueraDeTabla(almacenado({ estado_codigo: CODIGO_DESCONOCIDO })).length, 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: validate.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: validate.js con el esquema');

{
  const raiz = crearEntornoTemporal();
  /**
   * Publica unos contratos en la carpeta temporal y ejecuta validate.js.
   * @param {object[]} contratos
   */
  const validar = async (contratos) => {
    await publicarEnEntorno(raiz, contratos);
    return ejecutarEnEntorno(raiz, 'validate.js');
  };

  const limpio = await validar([almacenado()]);
  assert('sin códigos raros termina sin errores', limpio.status, 0);
  assert('…y lo dice', limpio.stdout.includes('Todos los códigos de origen están en la tabla de su fuente'), true);

  const raros = await validar([
    almacenado({ tipo_codigo: CODIGO_DESCONOCIDO }),
    almacenado({ id: 'qa-2', expediente: 'EXP-2', tipo_codigo: CODIGO_DESCONOCIDO }),
  ]);
  assert('un código desconocido no bloquea la publicación', raros.status, 0);
  assert('…y se avisa con su recuento', raros.stdout.includes(
    `2 contratos con tipo_codigo "${CODIGO_DESCONOCIDO}" de ${FUENTE.PLACSP} que no está en TIPOS_PLACSP (lib/tipos.js)`), true);

  const sinId = await validar([almacenado({ id: '' })]);
  assert('un id vacío impide publicar', sinId.status, 1);
  assert('…como error de integridad', sinId.stdout.includes('1 errores de integridad'), true);
}

terminar();
