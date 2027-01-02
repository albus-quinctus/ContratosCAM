/**
 * scripts/_qa-parse.js
 *
 * Suite de tests del parseo de los feeds de PLACSP (scripts/parse.js) y de la
 * descarga del histórico (scripts/lib/feeds-placsp.js). Ejecuta de verdad
 * parse, transform y validate sobre una copia de los scripts en una carpeta
 * temporal, con feeds Atom de prueba, sin tocar los datos del proyecto.
 *
 * Comprueba que se conservan solo los contratos de la Comunidad de Madrid,
 * que se guardan todos los lotes adjudicados, con su número de ofertas y su
 * fecha de formalización (agregados por contrato: el máximo de ofertas y la
 * fecha más antigua; 0 ofertas es un contrato desierto), que el histórico solo se lee
 * con --historico, de dentro de sus ZIP, y que cada feed, semanal o
 * histórico, anota su fuente. También parsea anuncios de TED (parse-ted.js)
 * para comprobar que el 0 de ofertas de TED llega intacto hasta transform, que
 * lee los formatos R2.0.9 (F03 y F06) y R2.0.8, y que solo los avisos de
 * adjudicación llevan datos de adjudicación. El importe es el total del anuncio
 * o la suma de sus lotes, y si lleva IVA no pasa al importe sin IVA.
 * Comprueba también que las fechas imposibles (0003-03-30, 2023-02-30…) no
 * llegan a los contratos ni cuentan como la fecha de publicación más antigua.
 * Comprueba que el adjudicatario sale del primer lote con empresa aunque antes
 * haya lotes desiertos, y el código de resultado de cada lote y del contrato.
 * Y que transform traduce los códigos de procedimiento y de tipo con las
 * listas vigentes, guarda los códigos, anota de dónde sale la fecha de
 * publicación y avisa de los códigos que no conoce.
 *
 * Uso: node scripts/_qa-parse.js
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { FEEDS_HISTORICO, feedDeFicheroSemanal, feedPorClave, periodosHistorico, urlAtomSemanal, urlZip } from './lib/feeds-placsp.js';
import { FUENTE } from './lib/fuentes.js';
import { compradorDelEstado } from './lib/filtro-cam.js';
import { PROCEDIMIENTO } from './lib/procedimientos.js';
import { TIPO } from './lib/tipos.js';
import { TRAMITACION } from './lib/tramitacion.js';
import { RESULTADO, esSinAdjudicacion } from './lib/resultados.js';
import { CAMPO_BAJA_EN_ORIGEN, ORIGEN_FECHA_PUBLICACION } from './lib/origen-campos.js';
import { ANIO_MINIMO_FECHA, ANIO_MAXIMO_FECHA } from './lib/fechas.js';
import { UNIDAD_DURACION } from './lib/duracion.js';
import { CODIGO_ESTADO_XML, ESTADO, ESTADOS_XML, MOTIVO_BAJA } from './lib/estados.js';
import { erroresDelEsquema } from './lib/esquema-contrato.js';
import { MAX_ERRORES_MOSTRADOS } from './lib/xml.js';
import { CORRECCIONES } from './correcciones/index.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarConSalida } from './lib/entorno-temporal.js';

// ─────────────────────────────────────────────────────────────────────────────
// Entorno de prueba
// ─────────────────────────────────────────────────────────────────────────────

const RAIZ = crearEntornoTemporal();
fs.mkdirSync(path.join(RAIZ, 'data/raw'), { recursive: true });

const FEED_PERFILES = feedPorClave('perfiles');
const FEED_AGREGADAS = feedPorClave('agregadas');
const DIR_HISTORICO = path.join(RAIZ, 'data/raw/historico', FEED_AGREGADAS.clave);
const ZIP_HISTORICO = path.join(DIR_HISTORICO, '2019.zip');
const DIR_TRABAJO = path.join(RAIZ, 'data/trabajo/contratos');
const SALIDA_PARSE = path.join(RAIZ, 'data/raw/parsed-licitaciones.json');
const SALIDA_BAJAS = path.join(RAIZ, 'data/raw/parsed-bajas.json');
const DIR_TED = path.join(RAIZ, 'data/raw/ted');
const SALIDA_PARSE_TED = path.join(RAIZ, 'data/raw/parsed-ted.json');

const ejecutar = (script, args) => ejecutarConSalida(RAIZ, script, args);

/** Contratos que ha dejado parse.js, por expediente */
function parseados() {
  const contratos = JSON.parse(fs.readFileSync(SALIDA_PARSE, 'utf-8'));
  return Object.fromEntries(contratos.map(c => [c.expediente, c]));
}

/** Contratos que ha dejado parse-ted.js, por expediente */
function parseadosTED() {
  const contratos = JSON.parse(fs.readFileSync(SALIDA_PARSE_TED, 'utf-8'));
  return Object.fromEntries(contratos.map(c => [c.expediente, c]));
}

/** Bajas que ha dejado parse.js */
function parseadasBajas() {
  return JSON.parse(fs.readFileSync(SALIDA_BAJAS, 'utf-8'));
}

/** Índice de la copia de trabajo de transform.js */
function indiceTrabajo() {
  return JSON.parse(fs.readFileSync(path.join(DIR_TRABAJO, 'indice.json'), 'utf-8'));
}

/** Contratos de la copia de trabajo de transform.js, por expediente */
function transformados() {
  const dir = DIR_TRABAJO;
  const { archivos } = indiceTrabajo();
  const contratos = archivos.flatMap(({ archivo }) => JSON.parse(fs.readFileSync(path.join(dir, archivo), 'utf-8')));
  return Object.fromEntries(contratos.map(c => [c.expediente, c]));
}

// ─────────────────────────────────────────────────────────────────────────────
// Feeds Atom de prueba (estructura CODICE de PLACSP)
// ─────────────────────────────────────────────────────────────────────────────

/** Fecha de adjudicación de los resultados de prueba que no indican otra */
const ADJUDICACION_POR_DEFECTO = '2026-09-01';

/** Día de la última modificación (<updated>) de las entradas y del feed de prueba */
const DIA_ACTUALIZACION = '2026-10-05';

// Códigos de resultado de los lotes de prueba (TenderResultCode)
const RESULTADO_DESIERTO = '3';
const RESULTADO_DESISTIMIENTO = '4';
const RESULTADO_ADJUDICADO = '8';
const RESULTADO_FORMALIZADO = '9';

/** Elemento XML con un valor, o nada si no se indica */
const etiqueta = (nombre, valor) => (valor === undefined ? '' : `
        <${nombre}>${valor}</${nombre}>`);

/**
 * Resultado de adjudicación de un lote.
 * Las ofertas y la formalización son opcionales: si no se indican, no se emiten
 * sus etiquetas (el resultado queda sin esos datos). Sin empresa, tampoco se
 * emiten el adjudicatario ni el importe, como en un lote desierto.
 * @param {{lote?: string, codigo?: string, empresa?: string, nif?: string, importe?: number, ofertas?: number, formalizacion?: string, adjudicacion?: string,
 *   pyme?: boolean, ofertaMinima?: number, ofertaMaxima?: number}} datos
 * @returns {string}
 */
function resultado({ lote, codigo = RESULTADO_ADJUDICADO, empresa, nif, importe, ofertas, formalizacion, adjudicacion = ADJUDICACION_POR_DEFECTO, pyme, ofertaMinima, ofertaMaxima }) {
  return `
      <cac:TenderResult>
        <cbc:ResultCode>${codigo}</cbc:ResultCode>
        <cbc:AwardDate>${adjudicacion}</cbc:AwardDate>${ofertas === undefined ? '' : `
        <cbc:ReceivedTenderQuantity>${ofertas}</cbc:ReceivedTenderQuantity>`}${etiqueta('cbc:SMEAwardedIndicator', pyme)}${etiqueta('cbc:LowerTenderAmount', ofertaMinima)}${etiqueta('cbc:HigherTenderAmount', ofertaMaxima)}${empresa === undefined ? '' : `
        <cac:WinningParty>
          <cac:PartyIdentification><cbc:ID schemeName="NIF">${nif}</cbc:ID></cac:PartyIdentification>
          <cac:PartyName><cbc:Name>${empresa}</cbc:Name></cac:PartyName>
        </cac:WinningParty>`}
        <cac:AwardedTenderedProject>
${etiqueta('cbc:ProcurementProjectLotID', lote)}${importe === undefined ? '' : `
          <cac:LegalMonetaryTotal>
            <cbc:TaxExclusiveAmount currencyID="EUR">${importe}</cbc:TaxExclusiveAmount>
            <cbc:PayableAmount currencyID="EUR">${importe * 1.21}</cbc:PayableAmount>
          </cac:LegalMonetaryTotal>`}
        </cac:AwardedTenderedProject>${formalizacion === undefined ? '' : `
        <cac:Contract>
          <cbc:ID>CONTRATO-${lote}</cbc:ID>
          <cbc:IssueDate>${formalizacion}</cbc:IssueDate>
        </cac:Contract>`}
      </cac:TenderResult>`;
}

/**
 * Anuncio publicado de un contrato, con la fecha de cada medio en que salió.
 * @param {{tipo: string, fechas: string[]}} datos
 * @returns {string}
 */
function anuncio({ tipo, fechas }) {
  return `
      <cac-place-ext:ValidNoticeInfo>
        <cbc-place-ext:NoticeTypeCode>${tipo}</cbc-place-ext:NoticeTypeCode>
        <cac-place-ext:AdditionalPublicationStatus>
          <cbc-place-ext:PublicationMediaName>Perfil del contratante</cbc-place-ext:PublicationMediaName>${fechas.map(fecha => `
          <cac-place-ext:AdditionalPublicationDocumentReference>
            <cbc:IssueDate>${fecha}</cbc:IssueDate>
          </cac-place-ext:AdditionalPublicationDocumentReference>`).join('')}
        </cac-place-ext:AdditionalPublicationStatus>
      </cac-place-ext:ValidNoticeInfo>`;
}

/** Código de tipo de las entradas de prueba que no indican otro (servicios) */
const TIPO_POR_DEFECTO = '2';

/** id de la entrada de un expediente */
const idEntradaDe = expediente => `https://contrataciondelestado.es/sindicacion/licitacion/${expediente}`;

/**
 * Baja de la entrada de un expediente.
 * @param {{expediente: string, motivo: string, when: string}} datos
 * @returns {string}
 */
function baja({ expediente, motivo, when }) {
  return `
  <at:deleted-entry ref="${idEntradaDe(expediente)}" when="${when}">
    <at:comment type="${motivo}"/>
  </at:deleted-entry>`;
}

/**
 * Entrada de un feed Atom de PLACSP.
 * El código de procedimiento es opcional: si no se indica, no se emite.
 * La duración también es opcional, y su unidad puede faltar; también el CPV.
 * @param {{expediente: string, jerarquia: string[], identificadores?: {esquema: string, id: string}[], resultados?: object[], anuncios?: object[], procedimiento?: string, tipo?: string, duracion?: {valor: number|string, unidad?: string}, tramitacion?: string, finPlazo?: string, cpv?: string, valorEstimado?: number}} datos
 * @returns {string}
 */
function entrada({ expediente, jerarquia, identificadores = [], resultados = [], anuncios = [], procedimiento, tipo = TIPO_POR_DEFECTO, duracion, tramitacion, finPlazo, cpv, valorEstimado }) {
  // La jerarquía se anida de abajo arriba: el primer padre es el más cercano
  const padres = [...jerarquia].reverse().reduce((interior, nombre) => `
        <cac-place-ext:ParentLocatedParty>
          <cac:PartyName><cbc:Name>${nombre}</cbc:Name></cac:PartyName>${interior}
        </cac-place-ext:ParentLocatedParty>`, '');

  return `
  <entry>
    <id>${idEntradaDe(expediente)}</id>
    <link href="https://contrataciondelestado.es/qa/${expediente}"/>
    <title>Contrato ${expediente}</title>
    <updated>${DIA_ACTUALIZACION}T09:00:00.000+02:00</updated>
    <cac-place-ext:ContractFolderStatus>
      <cbc:ContractFolderID>${expediente}</cbc:ContractFolderID>
      <cbc-place-ext:ContractFolderStatusCode>ADJ</cbc-place-ext:ContractFolderStatusCode>
      <cac-place-ext:LocatedContractingParty>
        <cac:Party>
${identificadores.map(({ esquema, id }) => `
          <cac:PartyIdentification><cbc:ID schemeName="${esquema}">${id}</cbc:ID></cac:PartyIdentification>`).join('')}
          <cac:PartyName><cbc:Name>Organismo de ${expediente}</cbc:Name></cac:PartyName>
        </cac:Party>${padres}
      </cac-place-ext:LocatedContractingParty>
      <cac:ProcurementProject>
        <cbc:Name>Objeto de ${expediente}</cbc:Name>
        <cbc:TypeCode>${tipo}</cbc:TypeCode>${cpv === undefined ? '' : `
        <cac:RequiredCommodityClassification>
          <cbc:ItemClassificationCode>${cpv}</cbc:ItemClassificationCode>
        </cac:RequiredCommodityClassification>`}
        <cac:BudgetAmount>
          <cbc:TaxExclusiveAmount currencyID="EUR">5000</cbc:TaxExclusiveAmount>${etiqueta('cbc:EstimatedOverallContractAmount', valorEstimado)}
        </cac:BudgetAmount>${duracion === undefined ? '' : `
        <cac:PlannedPeriod>
          <cbc:DurationMeasure${duracion.unidad === undefined ? '' : ` unitCode="${duracion.unidad}"`}>${duracion.valor}</cbc:DurationMeasure>
        </cac:PlannedPeriod>`}
      </cac:ProcurementProject>${[procedimiento, tramitacion, finPlazo].every(v => v === undefined) ? '' : `
      <cac:TenderingProcess>${etiqueta('cbc:ProcedureCode', procedimiento)}${etiqueta('cbc:UrgencyCode', tramitacion)}${finPlazo === undefined ? '' : `
        <cac:TenderSubmissionDeadlinePeriod>${etiqueta('cbc:EndDate', finPlazo)}
        </cac:TenderSubmissionDeadlinePeriod>`}
      </cac:TenderingProcess>`}${resultados.map(resultado).join('')}${anuncios.map(anuncio).join('')}
    </cac-place-ext:ContractFolderStatus>
  </entry>`;
}

/**
 * Feed Atom completo con sus espacios de nombres.
 * @param {string[]} entradas
 * @param {string[]} [bajas] - Van antes de las entradas, como en PLACSP
 * @returns {string}
 */
function feed(entradas, bajas = []) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"
      xmlns:cac="urn:dgpe:names:draft:codice:schema:xsd:CommonAggregateComponents-2"
      xmlns:cbc="urn:dgpe:names:draft:codice:schema:xsd:CommonBasicComponents-2"
      xmlns:cac-place-ext="urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonAggregateComponents-2"
      xmlns:cbc-place-ext="urn:dgpe:names:draft:codice-place-ext:schema:xsd:CommonBasicComponents-2"
      xmlns:at="http://purl.org/atompub/tombstones/1.0">
  <title>Feed de prueba</title>
  <updated>${DIA_ACTUALIZACION}T09:00:00.000+02:00</updated>${bajas.join('')}${entradas.join('')}
</feed>`;
}

// Número de ofertas y fecha de formalización de los resultados de prueba
const OFERTAS_LOTE_1 = 3;
const OFERTAS_LOTE_2 = 5;
const OFERTAS_HISTORICO = 4;
const OFERTAS_DESIERTO = 0;
const FORMALIZACION_LOTE_1 = '2026-09-20';
const FORMALIZACION_LOTE_2 = '2026-09-15';
const FORMALIZACION_HISTORICO = '2026-09-25';

// Fechas imposibles de prueba: año fuera de rango y día que no existe
const FECHA_IMPOSIBLE_ANIO = '0003-03-30';
const FECHA_IMPOSIBLE_ADJUDICACION = '0001-01-03';
const FECHA_IMPOSIBLE_CALENDARIO = '2023-02-30';
const PUBLICACION_VALIDA = '2026-08-06';
const EXPEDIENTE_FECHA_IMPOSIBLE = 'CAM-FECHA-IMPOSIBLE';
const EXPEDIENTE_SOLO_FECHA_IMPOSIBLE = 'CAM-SOLO-FECHA-IMPOSIBLE';

// Códigos de procedimiento de prueba: dos que la tabla antigua traducía mal y
// uno que no está en la lista oficial
const PROCEDIMIENTO_ABIERTO_SIMPLIFICADO = '9';
const PROCEDIMIENTO_SIMPLIFICADO_ABREVIADO = '14';
const PROCEDIMIENTO_DESCONOCIDO = '15';
const EXPEDIENTE_ABIERTO_SIMPLIFICADO = 'CAM-ABIERTO-SIMPLIFICADO';
const EXPEDIENTE_SIMPLIFICADO_ABREVIADO = 'CAM-SIMPLIFICADO-ABREVIADO';
const EXPEDIENTE_PROCEDIMIENTO_DESCONOCIDO = 'CAM-PROCEDIMIENTO-DESCONOCIDO';

// Códigos de tipo de prueba: uno que la tabla antigua traducía mal y uno que
// no está en la lista oficial
const TIPO_PATRIMONIAL = '50';
const TIPO_DESCONOCIDO = '99';
const EXPEDIENTE_PATRIMONIAL = 'CAM-PATRIMONIAL';
const EXPEDIENTE_TIPO_DESCONOCIDO = 'CAM-TIPO-DESCONOCIDO';

// Duraciones de prueba: lo que publica la fuente y [valor, unidad, meses] guardados
const UNIDAD_DESCONOCIDA = 'WEE';
const SIN_DURACION = Object.freeze([null, null, null]);
const DURACIONES = Object.freeze([
  { expediente: 'CAM-DURACION-DIAS', caso: '45 días son 2 meses', duracion: { valor: 45, unidad: UNIDAD_DURACION.DIA }, esperada: [45, UNIDAD_DURACION.DIA, 2] },
  { expediente: 'CAM-DURACION-MESES', caso: '18 meses', duracion: { valor: 18, unidad: UNIDAD_DURACION.MES }, esperada: [18, UNIDAD_DURACION.MES, 18] },
  { expediente: 'CAM-DURACION-ANIOS', caso: '2 años son 24 meses', duracion: { valor: 2, unidad: UNIDAD_DURACION.ANIO }, esperada: [2, UNIDAD_DURACION.ANIO, 24] },
  { expediente: 'CAM-DURACION-SIN-UNIDAD', caso: 'sin unidad son meses', duracion: { valor: 6 }, esperada: [6, UNIDAD_DURACION.MES, 6] },
  { expediente: 'CAM-DURACION-DESCONOCIDA', caso: 'una unidad desconocida se conserva sin meses', duracion: { valor: 3, unidad: UNIDAD_DESCONOCIDA }, esperada: [3, UNIDAD_DESCONOCIDA, null] },
  { expediente: 'CAM-DURACION-DIEZ-DIAS', caso: '10 días no llegan a un mes', duracion: { valor: 10, unidad: UNIDAD_DURACION.DIA }, esperada: [10, UNIDAD_DURACION.DIA, null] },
  { expediente: 'CAM-DURACION-QUINCE-DIAS', caso: '15 días son 1 mes', duracion: { valor: 15, unidad: UNIDAD_DURACION.DIA }, esperada: [15, UNIDAD_DURACION.DIA, 1] },
  { expediente: 'CAM-DURACION-NO-NUMERICA', caso: 'un valor que no es un número no cuenta', duracion: { valor: '12abc', unidad: UNIDAD_DURACION.MES }, esperada: SIN_DURACION },
  { expediente: 'CAM-DURACION-NEGATIVA', caso: 'un valor negativo no cuenta', duracion: { valor: -2, unidad: UNIDAD_DURACION.MES }, esperada: SIN_DURACION },
]);
const AVISO_UNIDAD_DESCONOCIDA = `Código de unidad de duración desconocido "${UNIDAD_DESCONOCIDA}" en 1 contratos`;

/** [valor, unidad, meses] de la duración de un contrato */
const duracionGuardada = c => [c.duracion_valor, c.duracion_unidad, c.duracion_meses];

// Tramitación, fin de plazo, PYME y ofertas extremas de prueba
const TRAMITACION_URGENTE = '2';
const TRAMITACION_DESCONOCIDA = '7';
const EXPEDIENTE_URGENTE = 'CAM-URGENTE';
const EXPEDIENTE_TRAMITACION_DESCONOCIDA = 'CAM-TRAMITACION-DESCONOCIDA';
const FIN_PLAZO = '2026-08-20';
const DIR3 = 'LA0000001';
const OFERTAS_EXTREMAS_LOTE_1 = Object.freeze({ pyme: true, ofertaMinima: 800, ofertaMaxima: 1200 });
const OFERTAS_EXTREMAS_LOTE_2 = Object.freeze({ pyme: false, ofertaMinima: 2000, ofertaMaxima: 2600.25 });

/** Campos nuevos de PLACSP que guarda un contrato */
const camposPlacsp = c => [c.fecha_fin_plazo, c.tramitacion, c.tramitacion_codigo, c.dir3_organismo,
  c.adjudicatario_pyme, c.oferta_minima, c.oferta_maxima];

// Códigos con ceros a la izquierda: un expediente numérico y los CPV de las
// divisiones 03 y 09
const EXPEDIENTE_CON_CEROS = '000123';
const CPV_CON_CERO = Object.freeze([
  { expediente: EXPEDIENTE_CON_CEROS, cpv: '03000000' },
  { expediente: 'CAM-CPV-09', cpv: '09134200' },
]);

// Lotes sin empresa: uno desierto delante del adjudicado, y contratos en los
// que ninguno se adjudica
const EXPEDIENTE_PRIMERO_DESIERTO = 'CAM-PRIMER-LOTE-DESIERTO';
const ADJUDICACION_TRAS_DESIERTO = '2026-09-10';
const LOTES_PRIMERO_DESIERTO = Object.freeze([
  { lote: '1', codigo: RESULTADO_DESIERTO },
  {
    lote: '2', codigo: RESULTADO_FORMALIZADO, empresa: 'Empresa Siete SL', nif: 'B99999999', importe: 900,
    adjudicacion: ADJUDICACION_TRAS_DESIERTO, pyme: true,
  },
]);
const SIN_ADJUDICAR = Object.freeze([
  {
    expediente: 'CAM-LOTES-DESIERTOS', caso: 'todos los lotes desiertos', codigo: RESULTADO_DESIERTO,
    resultado: RESULTADO.DESIERTO, lotes: ['1', '2'],
  },
  {
    expediente: 'CAM-DESISTIDO', caso: 'un desistimiento', codigo: RESULTADO_DESISTIMIENTO,
    resultado: RESULTADO.DESISTIMIENTO, lotes: ['1'],
  },
]);

const JERARQUIA_CAM = ['Sector Público', 'Comunidad de Madrid', 'Consejería de Prueba'];
const JERARQUIA_OTRA = ['Sector Público', 'Comunidad Autónoma de Prueba'];

// En las plataformas agregadas la jerarquía no nombra a la Comunidad: la CAM
// se reconoce por el código de órgano
const JERARQUIA_AGREGADA = ['Consejería de Sanidad', 'Servicio Madrileño de Salud'];

/**
 * Nombre de una página del feed semanal, como los que guarda download.js.
 * @param {object} feedPlacsp - Elemento de FEEDS_HISTORICO
 * @returns {string}
 */
function ficheroSemanal(feedPlacsp) {
  return `${feedPlacsp.prefijoSemanal}-2026-10-05-p01.atom`;
}

const EXPEDIENTE_LOTES_REPETIDOS = 'CAM-LOTES-REPETIDOS';
const ADJUDICACION_LOTE_A = Object.freeze({ lote: '3', empresa: 'Empresa Repetida SL', nif: 'B66666666', importe: 500 });
const RESULTADOS_REPETIDOS = Object.freeze([
  ADJUDICACION_LOTE_A,
  ADJUDICACION_LOTE_A,
  // La misma adjudicación con otro NIF
  { ...ADJUDICACION_LOTE_A, nif: 'B77777777' },
  // Otro lote, o el mismo lote con otro importe u otra empresa: son distintas
  { ...ADJUDICACION_LOTE_A, lote: '4' },
  { ...ADJUDICACION_LOTE_A, importe: 200 },
  { ...ADJUDICACION_LOTE_A, empresa: 'Empresa Otra SL' },
]);

/** La misma adjudicación sin número de lote, con un valor estimado en el que caben o no las dos */
const ADJUDICACION_SIN_LOTE = Object.freeze({ empresa: 'Empresa Repetida SL', nif: 'B66666666', importe: 500 });
const SIN_NUMERO = Object.freeze([
  { expediente: 'CAM-SIN-LOTE-NO-CABEN', caso: 'una sola si las dos no caben en el valor estimado', valorEstimado: 700, esperada: [1, 500] },
  { expediente: 'CAM-SIN-LOTE-CABEN', caso: 'las dos si caben en el valor estimado', valorEstimado: 1000, esperada: [2, 1000] },
]);

// Bajas de prueba: las de la entrada de un contrato llevan su fecha en la hora
// de Madrid, posterior o anterior a la de su última modificación
const EXPEDIENTE_ANULADO = 'CAM-ANULADA';
const EXPEDIENTE_ANULADO_ANTIGUO = 'CAM-ANULADA-ANTIGUA';
const EXPEDIENTE_CERRADO = 'CAM-CERRADA';
const EXPEDIENTE_BAJA_SIN_CONTRATO = 'SIN-ENTRADA';
const EXPEDIENTE_BAJA_MOTIVO = 'CAM-LOTES';
const MOTIVO_DESCONOCIDO = 'OTRO-MOTIVO';
const BAJA_POSTERIOR = '2026-10-06T10:00:00.000+02:00';
const BAJA_POSTERIOR_UTC = '2026-10-06T08:00:00.000Z';
const BAJA_ANTERIOR = '2026-10-04T10:00:00.000+02:00';
const BAJA_ANTERIOR_UTC = '2026-10-04T08:00:00.000Z';
const ACTUALIZACION_UTC = `${DIA_ACTUALIZACION}T07:00:00.000Z`;
const RESULTADO_CON_BAJA = Object.freeze({ lote: '1', empresa: 'Empresa Seis SL', nif: 'B88888888', importe: 600 });
const BAJAS_SEMANALES = Object.freeze([
  { expediente: EXPEDIENTE_ANULADO, motivo: MOTIVO_BAJA.ANULADA, when: BAJA_POSTERIOR },
  { expediente: EXPEDIENTE_ANULADO_ANTIGUO, motivo: MOTIVO_BAJA.ANULADA, when: BAJA_ANTERIOR },
  { expediente: EXPEDIENTE_CERRADO, motivo: MOTIVO_BAJA.CERRADA, when: BAJA_POSTERIOR },
  { expediente: 'OTRA-CCAA', motivo: MOTIVO_BAJA.ANULADA, when: BAJA_POSTERIOR },
  { expediente: EXPEDIENTE_BAJA_SIN_CONTRATO, motivo: MOTIVO_BAJA.CERRADA, when: BAJA_POSTERIOR },
  { expediente: EXPEDIENTE_BAJA_MOTIVO, motivo: MOTIVO_DESCONOCIDO, when: BAJA_POSTERIOR },
]);
const BAJA_HISTORICO = Object.freeze({ expediente: 'CAM-HISTORICO', motivo: MOTIVO_BAJA.CERRADA, when: BAJA_POSTERIOR });

/** La baja tal como la deja parse.js */
const bajaParseada = ({ expediente, motivo, when }, fuente) => ({ ref: idEntradaDe(expediente), when, motivo, fuente });

// Feed semanal de perfiles: un contrato de la CAM con dos lotes y otro de fuera de la CAM
fs.writeFileSync(path.join(RAIZ, 'data/raw', ficheroSemanal(FEED_PERFILES)), feed([
  entrada({
    expediente: 'CAM-LOTES',
    jerarquia: JERARQUIA_CAM,
    identificadores: [{ esquema: 'DIR3', id: DIR3 }],
    finPlazo: FIN_PLAZO,
    resultados: [
      { lote: '1', empresa: 'Empresa Uno SL', nif: 'B11111111', importe: 1000, ofertas: OFERTAS_LOTE_1, formalizacion: FORMALIZACION_LOTE_1, ...OFERTAS_EXTREMAS_LOTE_1 },
      { lote: '2', empresa: 'Empresa Dos SA', nif: 'A22222222', importe: 2500.5, ofertas: OFERTAS_LOTE_2, formalizacion: FORMALIZACION_LOTE_2, ...OFERTAS_EXTREMAS_LOTE_2 },
    ],
    // Publicado en 2025 aunque la entrada se modificó en 2026
    anuncios: [
      { tipo: 'DOC_CAN_ADJ', fechas: ['2026-09-02'] },
      { tipo: 'DOC_CN', fechas: ['2025-12-12', '2025-12-10'] },
    ],
  }),
  // PLACSP repite resultados de un lote: solo cuentan una vez
  entrada({
    expediente: EXPEDIENTE_LOTES_REPETIDOS,
    jerarquia: JERARQUIA_CAM,
    resultados: RESULTADOS_REPETIDOS,
  }),
  ...SIN_NUMERO.map(({ expediente, valorEstimado }) => entrada({
    expediente,
    jerarquia: JERARQUIA_CAM,
    valorEstimado,
    resultados: [ADJUDICACION_SIN_LOTE, ADJUDICACION_SIN_LOTE],
  })),
  // Desierto: 0 ofertas y sin formalizar
  entrada({
    expediente: 'CAM-DESIERTO',
    jerarquia: JERARQUIA_CAM,
    resultados: [{ lote: '1', empresa: 'Empresa Cuatro SL', nif: 'B44444444', importe: 300, ofertas: OFERTAS_DESIERTO }],
  }),
  entrada({ expediente: EXPEDIENTE_PRIMERO_DESIERTO, jerarquia: JERARQUIA_CAM, resultados: LOTES_PRIMERO_DESIERTO }),
  ...SIN_ADJUDICAR.map(({ expediente, codigo, lotes }) => entrada({
    expediente,
    jerarquia: JERARQUIA_CAM,
    resultados: lotes.map(lote => ({ lote, codigo })),
  })),
  // Fechas imposibles: la errata del primer anuncio no es la fecha de publicación
  entrada({
    expediente: EXPEDIENTE_FECHA_IMPOSIBLE,
    jerarquia: JERARQUIA_CAM,
    resultados: [{
      lote: '1', empresa: 'Empresa Cinco SL', nif: 'B55555555', importe: 400,
      adjudicacion: FECHA_IMPOSIBLE_ADJUDICACION, formalizacion: FECHA_IMPOSIBLE_CALENDARIO,
    }],
    anuncios: [
      { tipo: 'DOC_CN', fechas: [FECHA_IMPOSIBLE_ANIO] },
      { tipo: 'DOC_CAN_ADJ', fechas: [PUBLICACION_VALIDA] },
    ],
  }),
  // Su único anuncio es una errata: sin fecha de publicación
  entrada({
    expediente: EXPEDIENTE_SOLO_FECHA_IMPOSIBLE,
    jerarquia: JERARQUIA_CAM,
    anuncios: [{ tipo: 'DOC_CN', fechas: [FECHA_IMPOSIBLE_ANIO] }],
  }),
  entrada({ expediente: EXPEDIENTE_ABIERTO_SIMPLIFICADO, jerarquia: JERARQUIA_CAM, procedimiento: PROCEDIMIENTO_ABIERTO_SIMPLIFICADO }),
  entrada({ expediente: EXPEDIENTE_SIMPLIFICADO_ABREVIADO, jerarquia: JERARQUIA_CAM, procedimiento: PROCEDIMIENTO_SIMPLIFICADO_ABREVIADO }),
  entrada({ expediente: EXPEDIENTE_PROCEDIMIENTO_DESCONOCIDO, jerarquia: JERARQUIA_CAM, procedimiento: PROCEDIMIENTO_DESCONOCIDO }),
  entrada({ expediente: EXPEDIENTE_PATRIMONIAL, jerarquia: JERARQUIA_CAM, tipo: TIPO_PATRIMONIAL }),
  entrada({ expediente: EXPEDIENTE_TIPO_DESCONOCIDO, jerarquia: JERARQUIA_CAM, tipo: TIPO_DESCONOCIDO }),
  entrada({ expediente: EXPEDIENTE_URGENTE, jerarquia: JERARQUIA_CAM, tramitacion: TRAMITACION_URGENTE }),
  entrada({ expediente: EXPEDIENTE_TRAMITACION_DESCONOCIDA, jerarquia: JERARQUIA_CAM, tramitacion: TRAMITACION_DESCONOCIDA }),
  ...DURACIONES.map(({ expediente, duracion }) => entrada({ expediente, jerarquia: JERARQUIA_CAM, duracion })),
  entrada({ expediente: 'OTRA-CCAA', jerarquia: JERARQUIA_OTRA }),
  ...CPV_CON_CERO.map(({ expediente, cpv }) => entrada({ expediente, jerarquia: JERARQUIA_CAM, cpv })),
  ...[EXPEDIENTE_ANULADO, EXPEDIENTE_ANULADO_ANTIGUO, EXPEDIENTE_CERRADO].map(expediente =>
    entrada({ expediente, jerarquia: JERARQUIA_CAM, resultados: [RESULTADO_CON_BAJA] })),
  // Entrada vacía: sin datos de contrato, se descarta y se cuenta
  '<entry/>',
], BAJAS_SEMANALES.map(baja)), 'utf-8');

// Feed semanal de plataformas agregadas: un contrato de la CAM reconocido por
// el código de órgano
fs.writeFileSync(path.join(RAIZ, 'data/raw', ficheroSemanal(FEED_AGREGADAS)), feed([
  entrada({
    expediente: 'CAM-SEMANAL-AGREGADAS',
    jerarquia: JERARQUIA_AGREGADA,
    identificadores: [{ esquema: 'ID_OC_PLAT', id: 'A13013764' }],
    anuncios: [{ tipo: 'DOC_CN', fechas: ['2026-09-20'] }],
  }),
]), 'utf-8');

// Un fichero de data/raw/ que no es de ningún feed semanal no se parsea
fs.writeFileSync(path.join(RAIZ, 'data/raw/otro-feed-2026-10-05-p01.atom'), feed([
  entrada({ expediente: 'CAM-SIN-FEED', jerarquia: JERARQUIA_CAM }),
]), 'utf-8');

// Histórico de plataformas agregadas, en un ZIP como los de PLACSP: un
// contrato de la CAM con un único resultado y dos reconocidos por el código
// de órgano. El ZIP lleva también un fichero que no es Atom, que se ignora.
const DIR_CONTENIDO_ZIP = path.join(RAIZ, 'contenido-zip');
fs.mkdirSync(DIR_CONTENIDO_ZIP, { recursive: true });
fs.mkdirSync(DIR_HISTORICO, { recursive: true });
fs.writeFileSync(path.join(DIR_CONTENIDO_ZIP, 'leeme.txt'), 'no es un feed', 'utf-8');
fs.writeFileSync(path.join(DIR_CONTENIDO_ZIP, 'historico.atom'), feed([
  entrada({
    expediente: 'CAM-HISTORICO',
    jerarquia: JERARQUIA_CAM,
    resultados: [{
      lote: '1', empresa: 'Empresa Tres SL', nif: 'B33333333', importe: 700,
      ofertas: OFERTAS_HISTORICO, formalizacion: FORMALIZACION_HISTORICO,
    }],
  }),
  entrada({
    expediente: 'CAM-CODIGO-ORGANO',
    jerarquia: JERARQUIA_AGREGADA,
    identificadores: [{ esquema: 'ID_OC_PLAT', id: 'A13048312' }],
  }),
  entrada({
    expediente: 'OTRA-CCAA-CODIGO-ORGANO',
    jerarquia: JERARQUIA_AGREGADA,
    identificadores: [{ esquema: 'ID_OC_PLAT', id: 'A07012345' }, { esquema: 'NIF', id: 'A13000000' }],
  }),
], [baja(BAJA_HISTORICO)]), 'utf-8');
execFileSync('zip', ['-q', '-j', ZIP_HISTORICO, ...fs.readdirSync(DIR_CONTENIDO_ZIP).map(f => path.join(DIR_CONTENIDO_ZIP, f))]);

// ─────────────────────────────────────────────────────────────────────────────
// Anuncios de TED de prueba (formularios F03 y F06 de 2014 y formato R2.0.8)
// ─────────────────────────────────────────────────────────────────────────────

const OFERTAS_TED = 6;
const OFERTAS_TED_DESIERTO = 0;
const TED_CON_OFERTAS = 'TED-OFERTAS';
const TED_DESIERTO = 'TED-DESIERTO';
const TED_SIN_OFERTAS = 'TED-SIN-OFERTAS';
const IMPORTE_TED = 125000;
const TED_TIPO_NO_PROCEDE = 'TED-NO-PROCEDE';
/** Naturaleza de los anuncios que no indican otra (servicios) y «No procede» */
const NATURALEZA_POR_DEFECTO = '4';
const NATURALEZA_NO_PROCEDE = '9';
const TED_PROCEDIMIENTO = '1';
const TED_TIPO_DOCUMENTO = '7';
const TED_TIPO_DOCUMENTO_LICITACION = '3';
const TED_TIPO_DOCUMENTO_DESCONOCIDO = 'X';
const TED_LICITACION = 'TED-LICITACION';
const TED_DOCUMENTO_DESCONOCIDO = 'TED-DOCUMENTO-DESCONOCIDO';
const IMPORTE_R208 = 307979.5;
const TED_CON_IVA = '100003-2016';

const FECHA_ENVIO_TED = '20260828';
const FECHA_ADJUDICACION_TED = '2026-08-03';
const [ANIO_TED, MES_TED, DIA_TED] = FECHA_ADJUDICACION_TED.split('-');
const ADJUDICATARIO_TED = 'Empresa TED SL';
const OBJETO_TED = 'Servicio de prueba de TED';

/**
 * Anuncio de TED de un contrato de Madrid, con el formulario indicado.
 * @param {string} formulario - Contenido de FORM_SECTION
 * @param {{naturaleza?: string, tipoDocumento?: string}} [datos]
 * @returns {string}
 */
function sobreTED(formulario, { naturaleza = NATURALEZA_POR_DEFECTO, tipoDocumento = TED_TIPO_DOCUMENTO } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<TED_EXPORT>
  <CODED_DATA_SECTION>
    <REF_OJS><DATE_PUB>20260901</DATE_PUB></REF_OJS>
    <NOTICE_DATA>
      <ISO_COUNTRY VALUE="ES"/>
      <ORIGINAL_NUTS CODE="ES300"/>
    </NOTICE_DATA>
    <CODIF_DATA>
      <DS_DATE_DISPATCH>${FECHA_ENVIO_TED}</DS_DATE_DISPATCH>
      <TD_DOCUMENT_TYPE CODE="${tipoDocumento}"/>
      <NC_CONTRACT_NATURE CODE="${naturaleza}"/>
      <PR_PROC CODE="${TED_PROCEDIMIENTO}"/>
    </CODIF_DATA>
  </CODED_DATA_SECTION>
  <FORM_SECTION>${formulario}
  </FORM_SECTION>
</TED_EXPORT>`;
}

/**
 * Contrato adjudicado de un formulario F03. El número de ofertas y el importe
 * son opcionales: si no se indican, no se emiten sus etiquetas.
 * @param {{ofertas?: number, importe?: number}} datos
 * @returns {string}
 */
function adjudicadoF03({ ofertas, importe }) {
  return `
      <AWARD_CONTRACT>
        <AWARDED_CONTRACT>
          <DATE_CONCLUSION_CONTRACT>${FECHA_ADJUDICACION_TED}</DATE_CONCLUSION_CONTRACT>${ofertas === undefined ? '' : `
          <NB_TENDERS_RECEIVED>${ofertas}</NB_TENDERS_RECEIVED>`}
          <CONTRACTOR>
            <ADDRESS_CONTRACTOR><OFFICIALNAME>${ADJUDICATARIO_TED}</OFFICIALNAME></ADDRESS_CONTRACTOR>
          </CONTRACTOR>${importe === undefined ? '' : `
          <VAL_TOTAL CURRENCY="EUR">${importe}</VAL_TOTAL>`}
        </AWARDED_CONTRACT>
      </AWARD_CONTRACT>`;
}

/**
 * Anuncio con el formulario F03. Sin indicar los contratos adjudicados lleva
 * uno solo; sin indicar el total, el anuncio no lo da.
 * @param {{ofertas?: number, total?: number, contratos?: object[], naturaleza?: string, tipoDocumento?: string}} datos
 * @returns {string}
 */
function anuncioTED({ ofertas, total, contratos = [{ ofertas, importe: IMPORTE_TED }], ...datos }) {
  return sobreTED(`
    <F03_2014>
      <CONTRACTING_BODY>
        <ADDRESS_CONTRACTING_BODY><OFFICIALNAME>Consejería de Prueba</OFFICIALNAME></ADDRESS_CONTRACTING_BODY>
      </CONTRACTING_BODY>
      <OBJECT_CONTRACT>
        <TITLE><P>${OBJETO_TED}</P></TITLE>${total === undefined ? '' : `
        <VAL_TOTAL CURRENCY="EUR">${total}</VAL_TOTAL>`}
      </OBJECT_CONTRACT>${contratos.map(adjudicadoF03).join('')}
    </F03_2014>`, datos);
}

/** Anuncio F06 cuyo primer lote quedó sin adjudicar */
const ANUNCIO_F06 = sobreTED(`
    <F06_2014>
      <OBJECT_CONTRACT><TITLE><P>${OBJETO_TED}</P></TITLE></OBJECT_CONTRACT>
      <AWARD_CONTRACT><NO_AWARDED_CONTRACT/></AWARD_CONTRACT>
      <AWARD_CONTRACT>
        <AWARDED_CONTRACT>
          <DATE_CONCLUSION_CONTRACT>${FECHA_ADJUDICACION_TED}</DATE_CONCLUSION_CONTRACT>
          <TENDERS><NB_TENDERS_RECEIVED>${OFERTAS_TED}</NB_TENDERS_RECEIVED></TENDERS>
          <CONTRACTORS>
            <CONTRACTOR>
              <ADDRESS_CONTRACTOR><OFFICIALNAME>${ADJUDICATARIO_TED}</OFFICIALNAME></ADDRESS_CONTRACTOR>
            </CONTRACTOR>
          </CONTRACTORS>
          <VALUE><VAL_TOTAL CURRENCY="EUR">${IMPORTE_TED}</VAL_TOTAL></VALUE>
        </AWARDED_CONTRACT>
      </AWARD_CONTRACT>
    </F06_2014>`);

/** Marcas de IVA de un coste de R2.0.8 */
const SIN_IVA = '<EXCLUDING_VAT/>';
const CON_IVA = '<INCLUDING_VAT><VAT_PRCT FMTVAL="21">21</VAT_PRCT></INCLUDING_VAT>';

// Anuncios con varios lotes: el total del anuncio no coincide con la suma, para
// distinguir de dónde sale el importe
const IMPORTES_LOTES = Object.freeze([1000, 2500.5]);
const SUMA_LOTES = 3500.5;
const TOTAL_ANUNCIO = 4000;
const LOTES_F03 = Object.freeze(IMPORTES_LOTES.map(importe => ({ ofertas: OFERTAS_TED, importe })));

/** Lotes de R2.0.8, cada uno con la marca de IVA indicada */
function lotesR208(...marcas) {
  return marcas.map((marca, i) => ({ marca, importe: IMPORTES_LOTES[i] }));
}

/**
 * Coste de R2.0.8, con el texto como lo escribe TED y la marca de IVA indicada.
 * @param {string} marca - Elemento que acompaña al importe, o vacío
 * @param {number} [importe]
 * @returns {string}
 */
function costeR208(marca, importe = IMPORTE_R208) {
  return `<COSTS_RANGE_AND_CURRENCY_WITH_VAT_RATE CURRENCY="EUR">
              <VALUE_COST FMTVAL="${importe}">${importe.toLocaleString('es-ES')}</VALUE_COST>${marca}
            </COSTS_RANGE_AND_CURRENCY_WITH_VAT_RATE>`;
}

/**
 * Contrato adjudicado de R2.0.8.
 * @param {{marca: string, importe?: number}} datos
 * @returns {string}
 */
function adjudicadoR208({ marca, importe }) {
  return `
        <AWARD_OF_CONTRACT>
          <CONTRACT_AWARD_DATE><DAY>${DIA_TED}</DAY><MONTH>${MES_TED}</MONTH><YEAR>${ANIO_TED}</YEAR></CONTRACT_AWARD_DATE>
          <OFFERS_RECEIVED_NUMBER>${OFERTAS_TED}</OFFERS_RECEIVED_NUMBER>
          <ECONOMIC_OPERATOR_NAME_ADDRESS>
            <CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME>
              <ORGANISATION><OFFICIALNAME>${ADJUDICATARIO_TED}</OFFICIALNAME></ORGANISATION>
            </CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME>
          </ECONOMIC_OPERATOR_NAME_ADDRESS>
          <CONTRACT_VALUE_INFORMATION>
            ${costeR208(marca, importe)}
          </CONTRACT_VALUE_INFORMATION>
        </AWARD_OF_CONTRACT>`;
}

/**
 * Anuncio de adjudicación R2.0.8 (FD_CONTRACT_AWARD).
 * @param {{contratos: object[], total?: {marca: string, importe: number}}} datos
 * @returns {string}
 */
function anuncioR208({ contratos, total }) {
  return sobreTED(`
    <CONTRACT_AWARD>
      <FD_CONTRACT_AWARD>
        <OBJECT_CONTRACT_INFORMATION_CONTRACT_AWARD_NOTICE>
          <DESCRIPTION_AWARD_NOTICE_INFORMATION><TITLE_CONTRACT><P>${OBJETO_TED}</P></TITLE_CONTRACT></DESCRIPTION_AWARD_NOTICE_INFORMATION>${total === undefined ? '' : `
          <TOTAL_FINAL_VALUE>
            ${costeR208(total.marca, total.importe)}
          </TOTAL_FINAL_VALUE>`}
        </OBJECT_CONTRACT_INFORMATION_CONTRACT_AWARD_NOTICE>${contratos.map(adjudicadoR208).join('')}
      </FD_CONTRACT_AWARD>
    </CONTRACT_AWARD>`);
}

/** Anuncio de adjudicación R2.0.8 de sectores especiales */
const ANUNCIO_R208_SECTORES = sobreTED(`
    <CONTRACT_AWARD_UTILITIES>
      <FD_CONTRACT_AWARD_UTILITIES>
        <AWARD_CONTRACT_CONTRACT_AWARD_UTILITIES>
          <AWARD_AND_CONTRACT_VALUE>
            <TITLE_CONTRACT><P>${OBJETO_TED}</P></TITLE_CONTRACT>
            <DATE_OF_CONTRACT_AWARD><DAY>${DIA_TED}</DAY><MONTH>${MES_TED}</MONTH><YEAR>${ANIO_TED}</YEAR></DATE_OF_CONTRACT_AWARD>
            <OFFERS_RECEIVED_NUMBER>${OFERTAS_TED}</OFFERS_RECEIVED_NUMBER>
            <CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME_CHP>
              <ORGANISATION><OFFICIALNAME>${ADJUDICATARIO_TED}</OFFICIALNAME></ORGANISATION>
            </CONTACT_DATA_WITHOUT_RESPONSIBLE_NAME_CHP>
            <INFORMATION_VALUE_CONTRACT>
              ${costeR208(SIN_IVA)}
            </INFORMATION_VALUE_CONTRACT>
          </AWARD_AND_CONTRACT_VALUE>
        </AWARD_CONTRACT_CONTRACT_AWARD_UTILITIES>
      </FD_CONTRACT_AWARD_UTILITIES>
    </CONTRACT_AWARD_UTILITIES>`);

/** Anuncio de sectores especiales con el total, sin detallar ningún contrato */
const ANUNCIO_R208_SOLO_TOTAL = sobreTED(`
    <CONTRACT_AWARD_UTILITIES>
      <FD_CONTRACT_AWARD_UTILITIES>
        <OBJECT_CONTRACT_AWARD_UTILITIES>
          ${costeR208(SIN_IVA)}
        </OBJECT_CONTRACT_AWARD_UTILITIES>
        <AWARD_CONTRACT_CONTRACT_AWARD_UTILITIES/>
      </FD_CONTRACT_AWARD_UTILITIES>
    </CONTRACT_AWARD_UTILITIES>`);
const TED_SOLO_TOTAL = 'TED-SOLO-TOTAL';

/**
 * Anuncios de adjudicación de cada formato y [importe sin IVA, importe con IVA]
 * esperados. El expediente es el número de publicación, con el formato de TED.
 */
const ADJUDICACIONES_TED = Object.freeze([
  { expediente: '100001-2016', caso: 'F06 con un primer lote sin adjudicar', xml: ANUNCIO_F06, importes: [IMPORTE_TED, null] },
  { expediente: '100002-2016', caso: 'R2.0.8 con importe sin IVA', xml: anuncioR208({ contratos: [{ marca: SIN_IVA }] }), importes: [IMPORTE_R208, null] },
  { expediente: TED_CON_IVA, caso: 'R2.0.8 con importe con IVA', xml: anuncioR208({ contratos: [{ marca: CON_IVA }] }), importes: [null, IMPORTE_R208] },
  { expediente: '100004-2016', caso: 'R2.0.8 sin marca de IVA', xml: anuncioR208({ contratos: [{ marca: '' }] }), importes: [null, null] },
  { expediente: '100005-2016', caso: 'R2.0.8 de sectores especiales', xml: ANUNCIO_R208_SECTORES, importes: [IMPORTE_R208, null] },
  {
    expediente: '100006-2016',
    caso: 'F03 con varios lotes y total del anuncio',
    xml: anuncioTED({ total: TOTAL_ANUNCIO, contratos: LOTES_F03 }),
    importes: [TOTAL_ANUNCIO, null],
  },
  {
    expediente: '100007-2016',
    caso: 'F03 con varios lotes sin total: la suma',
    xml: anuncioTED({ contratos: LOTES_F03 }),
    importes: [SUMA_LOTES, null],
  },
  {
    expediente: '100008-2016',
    caso: 'F03 sin total y con un lote sin importe',
    xml: anuncioTED({ contratos: [LOTES_F03[0], { ofertas: OFERTAS_TED }] }),
    importes: [null, null],
  },
  {
    expediente: '100009-2016',
    caso: 'R2.0.8 con varios lotes y total con IVA',
    xml: anuncioR208({ total: { marca: CON_IVA, importe: TOTAL_ANUNCIO }, contratos: lotesR208(CON_IVA, CON_IVA) }),
    importes: [null, TOTAL_ANUNCIO],
  },
  {
    expediente: '100010-2016',
    caso: 'R2.0.8 con varios lotes con IVA sin total: la suma',
    xml: anuncioR208({ contratos: lotesR208(CON_IVA, CON_IVA) }),
    importes: [null, SUMA_LOTES],
  },
  {
    expediente: '100011-2016',
    caso: 'R2.0.8 sin total y con lotes con distinta marca de IVA',
    xml: anuncioR208({ contratos: lotesR208(SIN_IVA, CON_IVA) }),
    importes: [null, null],
  },
]);

// Sin expediente en el formulario, parse-ted.js usa el número de publicación
// (el nombre del fichero)
fs.mkdirSync(DIR_TED, { recursive: true });
const TED_CON_REFERENCIA = 'TED-CON-REFERENCIA';
const EXPEDIENTE_TED = '000456';
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_CON_REFERENCIA}.xml`), anuncioTED({})
  .replace('<NOTICE_DATA>', '<NOTICE_DATA><REF_NOTICE><NO_DOC_OJS>2016/S 094-169487</NO_DOC_OJS></REF_NOTICE>'), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, 'ted-TED-CON-EXPEDIENTE.xml'), anuncioTED({})
  .replace('<OBJECT_CONTRACT>', `<OBJECT_CONTRACT><REFERENCE_NUMBER>${EXPEDIENTE_TED}</REFERENCE_NUMBER>`), 'utf-8');
const TED_CON_CRITERIOS = 'TED-CON-CRITERIOS';
const CRITERIOS_TED = `<OBJECT_DESCR>
  <AC_QUALITY><AC_CRITERION>Calidad</AC_CRITERION><AC_WEIGHTING>40.00</AC_WEIGHTING></AC_QUALITY>
  <AC_COST><AC_CRITERION>Precio</AC_CRITERION><AC_WEIGHTING>59.50</AC_WEIGHTING></AC_COST>
</OBJECT_DESCR>`;
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_CON_CRITERIOS}.xml`), anuncioTED({})
  .replace('<OBJECT_CONTRACT>', `<OBJECT_CONTRACT>${CRITERIOS_TED}`), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_CON_OFERTAS}.xml`), anuncioTED({ ofertas: OFERTAS_TED }), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_DESIERTO}.xml`), anuncioTED({ ofertas: OFERTAS_TED_DESIERTO }), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_SIN_OFERTAS}.xml`), anuncioTED({}), 'utf-8');
const TED_DEL_ESTADO = 'TED-DEL-ESTADO';
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_DEL_ESTADO}.xml`), anuncioTED({})
  .replace('Consejería de Prueba', 'Adif, Alta Velocidad'), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_TIPO_NO_PROCEDE}.xml`), anuncioTED({ naturaleza: NATURALEZA_NO_PROCEDE }), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_LICITACION}.xml`), anuncioTED({ tipoDocumento: TED_TIPO_DOCUMENTO_LICITACION }), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_DOCUMENTO_DESCONOCIDO}.xml`), anuncioTED({ tipoDocumento: TED_TIPO_DOCUMENTO_DESCONOCIDO }), 'utf-8');
fs.writeFileSync(path.join(DIR_TED, `ted-${TED_SOLO_TOTAL}.xml`), ANUNCIO_R208_SOLO_TOTAL, 'utf-8');
for (const { expediente, xml } of ADJUDICACIONES_TED) {
  fs.writeFileSync(path.join(DIR_TED, `ted-${expediente}.xml`), xml, 'utf-8');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: periodos y URL del histórico
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: periodos del histórico');

{
  const hoy = new Date('2026-03-15T12:00:00Z');
  assertDeep('años cerrados enteros y meses del año en curso',
    periodosHistorico(2024, 2026, hoy), ['2024', '2025', '202601', '202602', '202603']);
  assertDeep('un rango de años cerrados solo tiene años', periodosHistorico(2017, 2018, hoy), ['2017', '2018']);
  assertDeep('no pide periodos posteriores al año en curso', periodosHistorico(2026, 2027, hoy), ['202601', '202602', '202603']);
  assert('la URL del ZIP lleva el periodo', urlZip(FEED_AGREGADAS, '2019'), `${FEED_AGREGADAS.urlBase}_2019.zip`);
  assert('cada feed tiene su propia fuente', new Set(FEEDS_HISTORICO.map(f => f.fuente)).size, FEEDS_HISTORICO.length);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: feeds semanales
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: feeds semanales');

{
  assert('la URL del feed semanal es la del Atom del feed', urlAtomSemanal(FEED_AGREGADAS), `${FEED_AGREGADAS.urlBase}.atom`);
  assert('cada feed tiene su propio prefijo semanal', new Set(FEEDS_HISTORICO.map(f => f.prefijoSemanal)).size, FEEDS_HISTORICO.length);
  for (const feedPlacsp of FEEDS_HISTORICO) {
    assert(`reconoce los ficheros semanales del feed ${feedPlacsp.clave}`, feedDeFicheroSemanal(ficheroSemanal(feedPlacsp)), feedPlacsp);
  }
  assert('un fichero de otro feed no es de ninguno', feedDeFicheroSemanal('otro-feed-2026-10-05-p01.atom'), undefined);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: parseo del feed semanal
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: parseo del feed semanal');

{
  const parseo = ejecutar('parse.js');
  assert('parse termina sin errores', parseo.codigo, 0);
  const contratos = parseados();

  for (const { expediente, caso, esperada } of DURACIONES) {
    assertDeep(`duración: ${caso}`, duracionGuardada(contratos[expediente]), esperada);
  }
  assertDeep('sin duración no hay ni valor ni unidad ni meses', duracionGuardada(contratos['CAM-LOTES']), SIN_DURACION);
  assert('parse avisa de la unidad de duración desconocida', parseo.salida.includes(AVISO_UNIDAD_DESCONOCIDA), true);

  assertDeep('los códigos conservan los ceros a la izquierda',
    CPV_CON_CERO.map(({ expediente }) => contratos[expediente]?.cpv), CPV_CON_CERO.map(({ cpv }) => cpv));
  assert('cuenta las entradas descartadas sin objeto', parseo.salida.includes('Descartadas (sin objeto): 1'), true);
  assert('conserva el contrato de la CAM', 'CAM-LOTES' in contratos, true);
  assert('descarta el de otra administración', 'OTRA-CCAA' in contratos, false);
  assert('sin --historico no lee el histórico', 'CAM-HISTORICO' in contratos, false);
  assert('no lee ficheros que no son de un feed semanal', 'CAM-SIN-FEED' in contratos, false);
  assert('lee el feed semanal de plataformas agregadas', 'CAM-SEMANAL-AGREGADAS' in contratos, true);
  assert('…con la fuente de su feed', contratos['CAM-SEMANAL-AGREGADAS'].fuente, FUENTE.PLACSP_AGREGADAS);

  const conLotes = contratos['CAM-LOTES'];
  assert('anota la fuente del feed', conLotes.fuente, FUENTE.PLACSP);
  assert('guarda todas las adjudicaciones', conLotes.adjudicaciones.length, 2);
  assertDeep('…con el lote y el adjudicatario de cada una',
    conLotes.adjudicaciones.map(a => [a.lote, a.adjudicatario, a.nif_adjudicatario]),
    [['1', 'Empresa Uno SL', 'B11111111'], ['2', 'Empresa Dos SA', 'A22222222']]);
  assert('el importe adjudicado es la suma de los lotes', conLotes.importe_adjudicacion, 3500.5);
  assert('el adjudicatario general es el del primer resultado', conLotes.adjudicatario, 'Empresa Uno SL');
  assert('la fecha de publicación es la del primer anuncio, de cualquier tipo y medio', conLotes.fecha_publicacion, '2025-12-10');
  assert('…también con un solo anuncio', contratos['CAM-SEMANAL-AGREGADAS'].fecha_publicacion, '2026-09-20');
  assertDeep('guarda las ofertas y la formalización de cada lote',
    conLotes.adjudicaciones.map(a => [a.num_ofertas, a.fecha_formalizacion]),
    [[OFERTAS_LOTE_1, FORMALIZACION_LOTE_1], [OFERTAS_LOTE_2, FORMALIZACION_LOTE_2]]);
  assert('las ofertas del contrato son el máximo de los lotes', conLotes.num_ofertas, OFERTAS_LOTE_2);
  assert('la formalización del contrato es la fecha más antigua de los lotes', conLotes.fecha_formalizacion, FORMALIZACION_LOTE_2);
  const repetidos = contratos[EXPEDIENTE_LOTES_REPETIDOS];
  assertDeep('no repite la adjudicación publicada varias veces',
    repetidos.adjudicaciones.map(a => [a.lote, a.adjudicatario, a.importe_adjudicacion]),
    [['3', 'Empresa Repetida SL', 500], ['4', 'Empresa Repetida SL', 500], ['3', 'Empresa Repetida SL', 200], ['3', 'Empresa Otra SL', 500]]);
  assert('…ni la suma en el importe', repetidos.importe_adjudicacion, 1700);
  for (const { expediente, caso, esperada } of SIN_NUMERO) {
    assertDeep(`sin número de lote, ${caso}`,
      [contratos[expediente].adjudicaciones.length, contratos[expediente].importe_adjudicacion], esperada);
  }
  assert('un contrato desierto tiene 0 ofertas', contratos['CAM-DESIERTO'].num_ofertas, OFERTAS_DESIERTO);
  const trasDesierto = contratos[EXPEDIENTE_PRIMERO_DESIERTO];
  assertDeep('con el primer lote desierto, adjudicatario, NIF, fecha, PYME y resultado son los del segundo',
    [trasDesierto.adjudicatario, trasDesierto.nif_adjudicatario, trasDesierto.fecha_adjudicacion,
      trasDesierto.adjudicatario_pyme, trasDesierto.resultado_code],
    ['Empresa Siete SL', 'B99999999', ADJUDICACION_TRAS_DESIERTO, true, RESULTADO_FORMALIZADO]);
  assertDeep('…y el lote desierto se conserva, con su código',
    trasDesierto.adjudicaciones.map(a => [a.lote, a.adjudicatario, a.resultado_code]),
    [['1', null, RESULTADO_DESIERTO], ['2', 'Empresa Siete SL', RESULTADO_FORMALIZADO]]);
  for (const { expediente, caso, codigo, lotes } of SIN_ADJUDICAR) {
    const { adjudicatario, resultado_code: codigoContrato, adjudicaciones } = contratos[expediente];
    assertDeep(`${caso}: sin adjudicatario, con el código y todos los lotes`,
      [adjudicatario, codigoContrato, adjudicaciones.length], [null, codigo, lotes.length]);
  }
  assert('…y ninguna formalización', contratos['CAM-DESIERTO'].fecha_formalizacion, null);
  assert('sin resultados no hay ofertas', contratos['CAM-SEMANAL-AGREGADAS'].num_ofertas, null);
  assert('…ni formalización', contratos['CAM-SEMANAL-AGREGADAS'].fecha_formalizacion, null);

  assert('una fecha de anuncio imposible no es la más temprana',
    contratos[EXPEDIENTE_FECHA_IMPOSIBLE].fecha_publicacion, PUBLICACION_VALIDA);
  assert('…y si es la única, no hay fecha de publicación',
    contratos[EXPEDIENTE_SOLO_FECHA_IMPOSIBLE].fecha_publicacion, null);
  assert('una formalización imposible no cuenta como la más temprana',
    contratos[EXPEDIENTE_FECHA_IMPOSIBLE].fecha_formalizacion, null);

  assert('guarda el id de la entrada', conLotes.id_entrada, idEntradaDe('CAM-LOTES'));
  assertDeep('guarda todas las bajas, también las de otras administraciones, con su fuente',
    parseadasBajas(), BAJAS_SEMANALES.map(b => bajaParseada(b, FEED_PERFILES.fuente)));
  assert('…y las cuenta', parseo.salida.includes(`Bajas del feed (todas las administraciones): ${BAJAS_SEMANALES.length}`), true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: parseo de TED
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: parseo de TED');

{
  const parseo = ejecutar('parse-ted.js');
  assert('parse-ted termina sin errores', parseo.codigo, 0);
  const contratos = parseadosTED();
  assert('descarta el anuncio de un comprador del Estado', TED_DEL_ESTADO in contratos, false);
  assert('…y lo cuenta', parseo.salida.includes('Filtrados (comprador del Estado): 1'), true);
  assertDeep('reconoce al comprador sin distinguir tildes, mayúsculas ni puntuación',
    ['RENFE-Operadora', 'Banco de Espana', 'Ministerio de Justicia — Secretaría General',
      'Administrador de Infraestructuras Ferroviarias', 'Senado'].map(compradorDelEstado),
    ['Renfe', 'Banco de España', 'Ministerios', 'Adif', 'Senado']);
  assertDeep('no descarta organismos de Madrid, dudosos ni anuncios sin organismo',
    ['Consejería de Sanidad', 'Junta Central de Compras', 'Universidad Autónoma de Madrid',
      'Agencia X (antes Ministerio de Fomento)', null].map(compradorDelEstado),
    [null, null, null, null, null]);
  assertDeep('reconoce al resto de compradores del Estado que quedaban en los datos',
    ['Universidad Internacional Menéndez Pelayo', 'Rectorado de la Universidad Nacional de Educación a Distancia',
      'Secretaría General de la Agencia Estatal Consejo Superior de Investigaciones Científicas (CSIC)',
      'Tesorería General de la Seguridad Social', 'Adif, Alta Velocidad', 'Congreso de los Diputados'].map(compradorDelEstado),
    ['UIMP', 'UNED', 'CSIC', 'Tesorería General de la Seguridad Social', 'Adif', 'Congreso de los Diputados']);
  assert('no descarta el consorcio de universidades de Madrid que nombra a la UNED', compradorDelEstado(
    'Consorcio Madroño, Consorcio de Universidades de la Comunidad de Madrid y de la UNED para la Cooperación Bibliotecaria'), null);
  assert('sin expediente en el formulario usa el número de publicación, no la referencia del DOUE',
    contratos[TED_CON_REFERENCIA].expediente, TED_CON_REFERENCIA);
  assert('guarda la referencia del anuncio anterior en su campo',
    contratos[TED_CON_REFERENCIA].ted_referencia_anuncio_anterior, '2016/S 094-169487');
  assert('sin REF_NOTICE no hay referencia', contratos[TED_CON_CRITERIOS].ted_referencia_anuncio_anterior, null);
  assert('toma el expediente del formulario, con sus ceros', contratos[EXPEDIENTE_TED].expediente, EXPEDIENTE_TED);
  assert('las ponderaciones no llevan los ceros decimales del anuncio',
    contratos[TED_CON_CRITERIOS].criterios_adjudicacion, 'Calidad (40%); Precio (59.5%)');
  assert('guarda el número de ofertas de TED', contratos[TED_CON_OFERTAS].num_ofertas, OFERTAS_TED);
  assert('conserva el 0 de ofertas de TED (desierto)', contratos[TED_DESIERTO].num_ofertas, OFERTAS_TED_DESIERTO);
  assert('sin el dato no hay ofertas', contratos[TED_SIN_OFERTAS].num_ofertas, null);
  assert('guarda el importe de adjudicación de TED', contratos[TED_CON_OFERTAS].importe_sin_iva, IMPORTE_TED);
  assert('…y no lo repite como importe con IVA', contratos[TED_CON_OFERTAS].importe_total, null);
  assertDeep('deja el tipo de documento en crudo, sin traducirlo a estado',
    [contratos[TED_LICITACION].tipo_documento_ted, 'estado' in contratos[TED_LICITACION]],
    [TED_TIPO_DOCUMENTO_LICITACION, false]);

  const datosAdjudicacion = c => [c.adjudicatario, c.num_ofertas, c.fecha_adjudicacion];
  assertDeep('la fecha de adjudicación es la del contrato, no la de envío del anuncio',
    datosAdjudicacion(contratos[TED_CON_OFERTAS]), [ADJUDICATARIO_TED, OFERTAS_TED, FECHA_ADJUDICACION_TED]);
  assertDeep('una licitación no lleva datos de adjudicación',
    [...datosAdjudicacion(contratos[TED_LICITACION]), contratos[TED_LICITACION].importe_sin_iva],
    [null, null, null, null]);
  assert('toma el total aunque no se detalle ningún contrato', contratos[TED_SOLO_TOTAL].importe_sin_iva, IMPORTE_R208);
  for (const { expediente, caso, importes } of ADJUDICACIONES_TED) {
    const c = contratos[expediente];
    assertDeep(`${caso}: objeto, adjudicatario, ofertas y fecha`,
      [c.objeto, ...datosAdjudicacion(c)], [OBJETO_TED, ADJUDICATARIO_TED, OFERTAS_TED, FECHA_ADJUDICACION_TED]);
    assertDeep(`${caso}: importes`, [c.importe_sin_iva, c.importe_total], importes);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: parseo del histórico y transformación
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: histórico y transformación');

{
  assert('parse --historico termina sin errores', ejecutar('parse.js', ['--historico']).codigo, 0);
  const contratos = parseados();
  assert('lee también el histórico, de dentro del ZIP', 'CAM-HISTORICO' in contratos, true);
  assert('…con la fuente de su feed', contratos['CAM-HISTORICO'].fuente, FEED_AGREGADAS.fuente);
  assert('reconoce la CAM por el código de órgano', 'CAM-CODIGO-ORGANO' in contratos, true);
  assertDeep('no descomprime el ZIP a disco', fs.readdirSync(DIR_HISTORICO), [path.basename(ZIP_HISTORICO)]);
  assert('…pero no por un NIF con el mismo prefijo', 'OTRA-CCAA-CODIGO-ORGANO' in contratos, false);
  assert('un contrato sin anuncios no tiene fecha de publicación', contratos['CAM-HISTORICO'].fecha_publicacion, null);
  assertDeep('lee también las bajas del ZIP',
    parseadasBajas().find(b => b.ref === idEntradaDe(BAJA_HISTORICO.expediente)),
    bajaParseada(BAJA_HISTORICO, FEED_AGREGADAS.fuente));

  const transformacion = ejecutar('transform.js');
  assert('transform termina sin errores', transformacion.codigo, 0);
  const normalizados = transformados();

  assertDeep('transform conserva la duración de cada contrato',
    DURACIONES.map(({ expediente }) => duracionGuardada(normalizados[expediente])),
    DURACIONES.map(({ esperada }) => esperada));
  assertDeep('…y el esquema la acepta',
    DURACIONES.flatMap(({ expediente }) => erroresDelEsquema(normalizados[expediente])), []);
  assertDeep('TED no trae duración', duracionGuardada(normalizados[TED_CON_OFERTAS]), SIN_DURACION);

  assertDeep('el código 9 es abierto simplificado, y se guarda el código',
    [normalizados[EXPEDIENTE_ABIERTO_SIMPLIFICADO].procedimiento, normalizados[EXPEDIENTE_ABIERTO_SIMPLIFICADO].procedimiento_codigo],
    [PROCEDIMIENTO.ABIERTO_SIMPLIFICADO, PROCEDIMIENTO_ABIERTO_SIMPLIFICADO]);
  assert('el código 14 es abierto simplificado abreviado',
    normalizados[EXPEDIENTE_SIMPLIFICADO_ABREVIADO].procedimiento, PROCEDIMIENTO.ABIERTO_SIMPLIFICADO_ABREVIADO);
  assertDeep('un código desconocido queda sin procedimiento, pero se guarda el código',
    [normalizados[EXPEDIENTE_PROCEDIMIENTO_DESCONOCIDO].procedimiento, normalizados[EXPEDIENTE_PROCEDIMIENTO_DESCONOCIDO].procedimiento_codigo],
    [null, PROCEDIMIENTO_DESCONOCIDO]);
  assert('…y transform avisa de él', transformacion.salida.includes(`desconocido "${PROCEDIMIENTO_DESCONOCIDO}" en 1 contratos`), true);
  assert('sin código no hay procedimiento ni código', normalizados['CAM-LOTES'].procedimiento_codigo, null);

  const tramitacionYCodigo = expediente => [normalizados[expediente].tramitacion, normalizados[expediente].tramitacion_codigo];
  assertDeep('el código de tramitación 2 es urgente, y se guarda el código',
    tramitacionYCodigo(EXPEDIENTE_URGENTE), [TRAMITACION.URGENTE, TRAMITACION_URGENTE]);
  assertDeep('un código de tramitación desconocido queda sin tramitación, pero se guarda el código',
    tramitacionYCodigo(EXPEDIENTE_TRAMITACION_DESCONOCIDA), [null, TRAMITACION_DESCONOCIDA]);
  assert('…y transform avisa de él',
    transformacion.salida.includes(`Código de tramitacion desconocido "${TRAMITACION_DESCONOCIDA}" en 1 contratos`), true);

  assertDeep('fin de plazo, DIR3, PYME del primer lote y ofertas extremas de todos',
    camposPlacsp(normalizados['CAM-LOTES']), [FIN_PLAZO, null, null, DIR3, true, 800, 2600.25]);
  assertDeep('…y el detalle de cada lote',
    normalizados['CAM-LOTES'].lotes.map(l => [l.pyme, l.oferta_minima, l.oferta_maxima]),
    [OFERTAS_EXTREMAS_LOTE_1, OFERTAS_EXTREMAS_LOTE_2].map(o => [o.pyme, o.ofertaMinima, o.ofertaMaxima]));
  assertDeep('sin plazo, PYME ni ofertas quedan vacíos, y un ID_OC_PLAT no es un DIR3',
    camposPlacsp(normalizados['CAM-CODIGO-ORGANO']), [null, null, null, null, null, null, null]);
  assertDeep('TED no trae ninguno de estos campos', camposPlacsp(normalizados[TED_CON_OFERTAS]),
    [null, null, null, null, null, null, null]);

  const resultadoYCodigo = c => [c.resultado, c.resultado_codigo];
  const trasDesierto = normalizados[EXPEDIENTE_PRIMERO_DESIERTO];
  assertDeep('transform traduce el resultado y guarda su código',
    resultadoYCodigo(trasDesierto), [RESULTADO.FORMALIZADO, RESULTADO_FORMALIZADO]);
  assertDeep('…y el código de cada lote',
    trasDesierto.lotes.map(l => l.resultado_codigo), [RESULTADO_DESIERTO, RESULTADO_FORMALIZADO]);
  assert('con un lote adjudicado no es sin adjudicación', esSinAdjudicacion(trasDesierto), false);
  for (const { expediente, caso, codigo, resultado: esperado } of SIN_ADJUDICAR) {
    const contrato = normalizados[expediente];
    assertDeep(`${caso}: queda como ${esperado}`, resultadoYCodigo(contrato), [esperado, codigo]);
    assert(`…y es sin adjudicación`, esSinAdjudicacion(contrato), true);
  }
  assertDeep('TED no trae el resultado', resultadoYCodigo(normalizados[TED_CON_OFERTAS]), [null, null]);

  const tipoYCodigo = expediente => [normalizados[expediente].tipo, normalizados[expediente].tipo_codigo];
  assertDeep('el código de tipo 50 es patrimonial, y se guarda el código',
    tipoYCodigo(EXPEDIENTE_PATRIMONIAL), [TIPO.PATRIMONIAL, TIPO_PATRIMONIAL]);
  assertDeep('un código de tipo desconocido queda sin tipo, pero se guarda el código',
    tipoYCodigo(EXPEDIENTE_TIPO_DESCONOCIDO), [null, TIPO_DESCONOCIDO]);
  assert('…y transform avisa de él',
    transformacion.salida.includes(`Código de tipo desconocido "${TIPO_DESCONOCIDO}" en 1 contratos`), true);
  assert('transform guarda el código de estado', normalizados['CAM-LOTES'].estado_codigo, 'ADJ');
  assertDeep('con anuncios, la fecha de publicación es de anuncio; sin ellos, de respaldo',
    ['CAM-LOTES', EXPEDIENTE_FECHA_IMPOSIBLE, 'CAM-HISTORICO', EXPEDIENTE_SOLO_FECHA_IMPOSIBLE]
      .map(expediente => normalizados[expediente].origen_fecha_publicacion),
    [ORIGEN_FECHA_PUBLICACION.ANUNCIO, ORIGEN_FECHA_PUBLICACION.ANUNCIO,
      ORIGEN_FECHA_PUBLICACION.RESPALDO, ORIGEN_FECHA_PUBLICACION.RESPALDO]);

  const ted = normalizados[TED_CON_OFERTAS];
  assertDeep('TED: traduce el tipo y guarda los códigos de tipo, procedimiento y estado',
    [ted.tipo, ted.tipo_codigo, ted.procedimiento_codigo, ted.estado_codigo, ted.origen_fecha_publicacion],
    [TIPO.SERVICIOS, NATURALEZA_POR_DEFECTO, TED_PROCEDIMIENTO, TED_TIPO_DOCUMENTO, ORIGEN_FECHA_PUBLICACION.ANUNCIO]);
  assertDeep('TED: «No procede» queda sin tipo, con su código', tipoYCodigo(TED_TIPO_NO_PROCEDE), [null, NATURALEZA_NO_PROCEDE]);
  assert('…sin avisar de él',
    transformacion.salida.includes(`Código de tipo desconocido "${NATURALEZA_NO_PROCEDE}"`), false);

  const conLotes = normalizados['CAM-LOTES'];
  assert('el contrato con lotes guarda su detalle', conLotes.lotes.length, 2);
  assertDeep('…con el importe de cada lote', conLotes.lotes.map(l => l.importe), [1000, 2500.5]);
  assert('…y como importe la suma', conLotes.importe, 3500.5);
  assert('transform guarda la fecha del primer anuncio', conLotes.fecha_publicacion, '2025-12-10');
  assertDeep('…y las ofertas y la formalización de cada lote',
    conLotes.lotes.map(l => [l.num_ofertas, l.fecha_formalizacion]),
    [[OFERTAS_LOTE_1, FORMALIZACION_LOTE_1], [OFERTAS_LOTE_2, FORMALIZACION_LOTE_2]]);
  assertDeep('…y como contrato el máximo de ofertas y la formalización más antigua',
    [conLotes.num_ofertas, conLotes.fecha_formalizacion], [OFERTAS_LOTE_2, FORMALIZACION_LOTE_2]);
  assert('con formalización el contrato está formalizado', conLotes.estado, 'formalizado');
  assert('transform guarda el nombre de la fuente como adjudicatario_original', conLotes.adjudicatario_original, conLotes.adjudicatario);

  const desierto = normalizados['CAM-DESIERTO'];
  assert('transform conserva el 0 de un contrato desierto', desierto.num_ofertas, OFERTAS_DESIERTO);
  assert('sin formalización, el adjudicado sigue adjudicado', desierto.estado, 'adjudicado');
  assertDeep('sin resultados no hay ofertas ni formalización',
    [normalizados['CAM-CODIGO-ORGANO'].num_ofertas, normalizados['CAM-CODIGO-ORGANO'].fecha_formalizacion], [null, null]);

  const historico = normalizados['CAM-HISTORICO'];
  assert('un contrato con un único resultado no lleva detalle de lotes', historico.lotes, null);
  assertDeep('…y recoge sus ofertas y su formalización',
    [historico.num_ofertas, historico.fecha_formalizacion], [OFERTAS_HISTORICO, FORMALIZACION_HISTORICO]);
  assert('…y queda formalizado', historico.estado, 'formalizado');
  assert('sin anuncios, la fecha de publicación es la de la última modificación', historico.fecha_publicacion, DIA_ACTUALIZACION);
  assertDeep('el contrato del histórico conserva su fuente', [historico.fuente, historico.fuentes], [FEED_AGREGADAS.fuente, [FEED_AGREGADAS.fuente]]);

  assertDeep('transform conserva las ofertas de TED, también el 0',
    [TED_CON_OFERTAS, TED_DESIERTO, TED_SIN_OFERTAS].map(expediente => normalizados[expediente].num_ofertas),
    [OFERTAS_TED, OFERTAS_TED_DESIERTO, null]);
  assertDeep('transform guarda el importe de TED sin inventar el importe con IVA',
    [normalizados[TED_CON_OFERTAS].importe, normalizados[TED_CON_OFERTAS].importe_iva], [IMPORTE_TED, null]);
  assertDeep('…y un importe de TED con IVA no pasa al importe sin IVA',
    [normalizados[TED_CON_IVA].importe, normalizados[TED_CON_IVA].importe_iva], [null, IMPORTE_R208]);

  const estadoTED = expediente => [normalizados[expediente].estado_xml, normalizados[expediente].estado_codigo];
  assertDeep('TED: un anuncio de adjudicación queda adjudicado',
    estadoTED(TED_CON_OFERTAS), [ESTADOS_XML[CODIGO_ESTADO_XML.ADJ], TED_TIPO_DOCUMENTO]);
  assertDeep('TED: un anuncio de licitación queda publicado',
    estadoTED(TED_LICITACION), [ESTADOS_XML[CODIGO_ESTADO_XML.PUB], TED_TIPO_DOCUMENTO_LICITACION]);
  assertDeep('TED: un tipo de documento desconocido queda sin estado XML, pero se guarda el código',
    estadoTED(TED_DOCUMENTO_DESCONOCIDO), [null, TED_TIPO_DOCUMENTO_DESCONOCIDO]);
  assert('…y transform avisa de él',
    transformacion.salida.includes(`Código de estado_xml desconocido "${TED_TIPO_DOCUMENTO_DESCONOCIDO}" en 1 contratos`), true);

  const conFechaImposible = normalizados[EXPEDIENTE_FECHA_IMPOSIBLE];
  assertDeep('transform descarta las fechas imposibles y conserva la publicación válida',
    [conFechaImposible.fecha_publicacion, conFechaImposible.fecha_adjudicacion, conFechaImposible.fecha_formalizacion],
    [PUBLICACION_VALIDA, null, null]);
  assert('sin ninguna fecha de publicación válida, es la de la última modificación',
    normalizados[EXPEDIENTE_SOLO_FECHA_IMPOSIBLE].fecha_publicacion, DIA_ACTUALIZACION);
  assert('ningún año del índice de trabajo queda fuera de rango',
    indiceTrabajo().archivos.every(({ anio }) => anio === null || (Number(anio) >= ANIO_MINIMO_FECHA && Number(anio) <= ANIO_MAXIMO_FECHA)), true);

  const conBaja = expediente => {
    const c = normalizados[expediente];
    return [c.estado, c.estado_codigo, c.fecha_actualizacion, c[CAMPO_BAJA_EN_ORIGEN]];
  };
  const anotada = (motivo, fecha) => ({ motivo, fecha });
  assertDeep('una ANULADA posterior anula el contrato, con la fecha de la baja',
    conBaja(EXPEDIENTE_ANULADO),
    [ESTADO.ANULADO, CODIGO_ESTADO_XML.ANUL, BAJA_POSTERIOR_UTC, anotada(MOTIVO_BAJA.ANULADA, BAJA_POSTERIOR_UTC)]);
  assert('…también en estado_xml', normalizados[EXPEDIENTE_ANULADO].estado_xml, ESTADOS_XML[CODIGO_ESTADO_XML.ANUL]);
  assertDeep('una ANULADA anterior solo se anota', conBaja(EXPEDIENTE_ANULADO_ANTIGUO),
    [ESTADO.ADJUDICADO, CODIGO_ESTADO_XML.ADJ, ACTUALIZACION_UTC, anotada(MOTIVO_BAJA.ANULADA, BAJA_ANTERIOR_UTC)]);
  assertDeep('una CERRADA no cambia el estado ni la fecha', conBaja(EXPEDIENTE_CERRADO),
    [ESTADO.ADJUDICADO, CODIGO_ESTADO_XML.ADJ, ACTUALIZACION_UTC, anotada(MOTIVO_BAJA.CERRADA, BAJA_POSTERIOR_UTC)]);
  assertDeep('la baja del ZIP se aplica al contrato del histórico',
    [historico.estado, historico[CAMPO_BAJA_EN_ORIGEN]],
    [ESTADO.FORMALIZADO, anotada(MOTIVO_BAJA.CERRADA, BAJA_POSTERIOR_UTC)]);
  assert('transform cuenta las bajas sin contrato y las aplicadas', transformacion.salida.includes(
    'Bajas del feed: 6 (2 anuladas aplicadas, 2 cerradas anotadas; 2 sin contrato'), true);
  assert('…avisa del motivo desconocido',
    transformacion.salida.includes(`Motivo de baja desconocido "${MOTIVO_DESCONOCIDO}" en 1 bajas`), true);
  assertDeep('…y los contratos con baja cumplen el esquema',
    [EXPEDIENTE_ANULADO, EXPEDIENTE_ANULADO_ANTIGUO, EXPEDIENTE_CERRADO]
      .flatMap(expediente => erroresDelEsquema(normalizados[expediente])), []);

  assert('validate aprueba la copia de trabajo', ejecutar('validate.js').codigo, 0);

  fs.rmSync(SALIDA_BAJAS);
  const sinBajas = ejecutar('transform.js');
  assert('sin parsed-bajas.json, transform termina sin errores', sinBajas.codigo, 0);
  assert('…y lo dice', sinBajas.salida.includes('no se encontró parsed-bajas.json'), true);

  const correccionCpv = CORRECCIONES.find(c => c.id === '011-cpv-cero-inicial');
  const cpvYDescripcion = c => [c.cpv, c.cpv_descripcion];
  assertDeep('la corrección de los CPV deja la misma descripción que transform',
    CPV_CON_CERO.map(({ expediente }) => cpvYDescripcion(
      correccionCpv.corregir({ ...normalizados[expediente], cpv: normalizados[expediente].cpv.substring(1) }))),
    CPV_CON_CERO.map(({ expediente }) => cpvYDescripcion(normalizados[expediente])));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: errores de lectura
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: errores de lectura');

{
  /** XML que el parser no puede leer: un comentario sin cerrar */
  const XML_ILEGIBLE = '<feed><!-- sin cerrar';
  const ficheroIlegible = `${FEED_PERFILES.prefijoSemanal}-2026-10-05-p02.atom`;
  const anuncioIlegible = '999999-2016';
  fs.writeFileSync(path.join(RAIZ, 'data/raw', ficheroIlegible), XML_ILEGIBLE, 'utf-8');
  fs.writeFileSync(path.join(DIR_TED, `ted-${anuncioIlegible}.xml`), XML_ILEGIBLE, 'utf-8');

  const placsp = ejecutar('parse.js');
  assert('con un fichero ilegible, parse termina con error', placsp.codigo, 1);
  assert('…lo nombra', placsp.salida.includes(ficheroIlegible), true);
  assert('…y guarda lo que sí ha leído', 'CAM-LOTES' in parseados(), true);

  const ted = ejecutar('parse-ted.js');
  assert('con un anuncio ilegible, parse-ted termina con error', ted.codigo, 1);
  assert('…lo nombra con su número de publicación', ted.salida.includes(`ted-${anuncioIlegible}.xml [${anuncioIlegible}]`), true);
  assert('…y guarda lo que sí ha leído', TED_CON_OFERTAS in parseadosTED(), true);

  // Con el anterior, uno más de los que se muestran
  for (let i = 0; i < MAX_ERRORES_MOSTRADOS; i++) {
    fs.writeFileSync(path.join(DIR_TED, `ted-${i}-2016.xml`), XML_ILEGIBLE, 'utf-8');
  }
  const muchos = ejecutar('parse-ted.js');
  assert('muestra los errores solo hasta el máximo',
    muchos.salida.split('.xml [').length - 1, MAX_ERRORES_MOSTRADOS);
  assert('…y cuenta el resto', muchos.salida.includes('y 1 errores más sin mostrar'), true);
}

terminar();
