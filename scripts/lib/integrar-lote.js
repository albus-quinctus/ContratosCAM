/**
 * scripts/lib/integrar-lote.js
 *
 * Integra un lote de contratos (una carga de cualquier fuente: el feed semanal,
 * un mes del histórico, una fuente nueva…) en los contratos ya almacenados.
 *
 * Garantías (comprobadas en scripts/_qa-almacen.js):
 * - Nunca se pierde un contrato: integrar solo añade o fusiona.
 * - Nunca se sustituye un valor por uno vacío (salvo la fecha de comprobación
 *   de un campo verificado, que se vacía para que se vuelva a comprobar; las
 *   fechas imposibles, lib/fechas.js, que no son un dato: se anulan al
 *   integrar, también las ya almacenadas; un código cuando el valor al que
 *   acompaña pasa a venir de una versión que no lo trae; y un campo de un
 *   bloque (BLOQUES: adjudicación y duración) cuando el bloque pasa a venir de
 *   una copia que no lo trae).
 * - Un código (lib/origen-campos.js) sale siempre de la misma versión que el
 *   valor al que acompaña, y el origen de la fecha de publicación, de la misma
 *   que la fecha.
 * - Integrar dos veces el mismo lote no cambia nada (idempotencia).
 * - El resultado no depende del orden de carga. Cada versión de un contrato
 *   tiene un rango: primero la prioridad de su fuente y, a igualdad, su fecha
 *   de modificación en origen (fecha_actualizacion). Cada campo toma el valor
 *   de la versión de mayor rango que lo tenga, salvo los de un bloque
 *   (adjudicación y duración), que van juntos: el bloque sale entero de la
 *   versión de mayor rango que traiga alguno de sus campos; a igualdad de
 *   versión se rellenan los huecos campo a campo. En la duración, a igualdad
 *   de versión gana entera la copia que trae el valor y la unidad, para no
 *   mezclar los meses antiguos con la unidad nueva.
 *   Así, cargar un mes antiguo del histórico después del feed semanal no pisa
 *   datos más nuevos, pero sí rellena lo que a la versión nueva le falte.
 *
 * Cuando un campo viene de una versión distinta de la principal del contrato,
 * su versión queda anotada en `origen_campos`, para poder seguir decidiendo
 * bien en cargas posteriores.
 *
 * Si llegan dos veces la misma versión de origen (misma fuente y misma
 * fecha_actualizacion), se conserva la almacenada, que ya lleva los campos
 * calculados después (entidades, categorías…), y la nueva solo rellena huecos.
 *
 * Los campos que se comprueban fuera de las fuentes (el estado) llevan su
 * propia fecha de comprobación y se fusionan junto a ella (ver
 * CAMPOS_VERIFICADOS).
 *
 * A los contratos que entran por primera vez (un id que no estaba) se les anota
 * su fecha de alta (`fecha_alta`, ver lib/origen-campos.js), que después no
 * cambia: al fusionar se conserva la almacenada, o su ausencia.
 *
 * Los contratos se identifican por su id, que se calcula una sola vez, al
 * entrar, a partir de los datos de origen (ver idDeContrato). Así siguen
 * casando aunque pasos posteriores cambien los campos de su clave.
 *
 * Las bajas de entradas del feed (at:deleted-entry, ver aplicarBajas) casan por
 * `id_entrada`, se aplican después de fusionar el lote y repetirlas no cambia
 * nada. Cada contrato anota la más reciente en `baja_en_origen`. La que cambia
 * el estado (ESTADO_DE_BAJA en lib/estados.js) se fusiona como una versión más,
 * con la fecha de la baja: solo gana si es más reciente, y una entrada
 * posterior gana después. Una baja sin contrato se ignora.
 */

import crypto from 'crypto';
import { claveContrato } from './clave-contrato.js';
import { prioridadDe } from './fuentes.js';
import { FECHA_SOLO_DIA, LONGITUD_DIA, anularFechasImposibles } from './fechas.js';
import { MOTIVOS_BAJA } from './estados.js';
import { CAMPO_BAJA_EN_ORIGEN, CAMPO_FECHA_ALTA, CAMPO_ORIGEN, CAMPO_DE_CODIGO, ORIGEN_FECHA_PUBLICACION } from './origen-campos.js';

/** @import { Contrato, BajaEnOrigen } from './esquema-contrato.js' */

/**
 * Versión de origen de un contrato o de un campo.
 * @typedef {{ fuente: string, fecha_actualizacion: string }} VersionOrigen
 */

/**
 * Baja en origen normalizada por transform.js; sin `version` solo se anota.
 * @typedef {{ id_entrada: string, baja_en_origen: BajaEnOrigen, version?: Contrato|null }} BajaNormalizada
 */

/**
 * Resumen de lo que cambia en el almacén al integrar un lote.
 * @typedef {{ recibidos: number, anadidos: number, modificados: number, sin_cambios: number }} ResumenIntegracion
 */

/**
 * Recuento de las bajas de un lote.
 * @typedef {{ recibidas: number, sin_contrato: number, por_motivo: Record<string, number> }} RecuentoBajas
 */

/**
 * Lo que devuelve integrarLote.
 * @typedef {{ contratos: Contrato[], resumen: ResumenIntegracion, bajas: RecuentoBajas }} ResultadoIntegracion
 */

export { CAMPO_FECHA_ALTA, CAMPO_ORIGEN };

/**
 * Campos que no vienen de las fuentes sino de pasos posteriores del pipeline
 * (resolve-entities). No tienen versión de origen: se toma el
 * de la versión principal y, si está vacío, el de la otra.
 */
export const CAMPOS_DERIVADOS = new Set([
  'entity_id',
  'categoria_organismo',
  'es_ute',
  'miembros_ute',
]);

/**
 * Campos de la adjudicación, que se fusionan en bloque para no mezclar
 * adjudicaciones de versiones distintas. Todos salen de cac:TenderResult.
 * No entran importe ni importe_iva (el importe mezcla adjudicación y
 * presupuesto), estado (tiene su propia comprobación, CAMPOS_VERIFICADOS) ni
 * es_ute, miembros_ute y entity_id (los recalcula resolve-entities).
 */
export const CAMPOS_ADJUDICACION = Object.freeze([
  'lotes',
  'adjudicatario',
  'adjudicatario_original',
  'nif_adjudicatario',
  'fecha_adjudicacion',
  'fecha_formalizacion',
  'num_ofertas',
  'adjudicatario_pyme',
  'oferta_minima',
  'oferta_maxima',
  'resultado',
]);

/** Duración del contrato tal como la publica la fuente */
const CAMPOS_DURACION_PUBLICADA = Object.freeze(['duracion_valor', 'duracion_unidad']);

/**
 * Campos de la duración, que se fusionan en bloque para que los meses
 * (calculados) correspondan al valor y la unidad publicados.
 */
export const CAMPOS_DURACION = Object.freeze([...CAMPOS_DURACION_PUBLICADA, 'duracion_meses']);

/**
 * Bloques de campos que se fusionan juntos. `camposDeLaFuente` son los campos
 * que, a igualdad de versión, hacen que una copia gane el bloque entero cuando
 * solo una de las dos los trae todos; sin ellos, se decide campo a campo.
 */
export const BLOQUES = Object.freeze([
  Object.freeze({ campos: CAMPOS_ADJUDICACION, camposDeLaFuente: Object.freeze([]) }),
  Object.freeze({ campos: CAMPOS_DURACION, camposDeLaFuente: CAMPOS_DURACION_PUBLICADA }),
]);

/**
 * Campos que se comprueban fuera de las fuentes, con el campo donde se anota
 * la fecha de la comprobación. Entre el valor comprobado y el de las fuentes
 * gana el más reciente; a igualdad de día, el comprobado. Si gana el de las
 * fuentes, la fecha de comprobación se vacía para que se vuelva a comprobar.
 */
const CAMPOS_VERIFICADOS = Object.freeze({
  estado: 'estado_verificado_en',
});

/**
 * Campos con la fecha de comprobación de un campo de CAMPOS_VERIFICADOS
 * @type {Set<string>}
 */
const FECHAS_VERIFICACION = new Set(Object.values(CAMPOS_VERIFICADOS));

/**
 * Orígenes de la fecha de publicación, del preferido al que menos: decide
 * entre dos versiones con la misma fecha.
 */
const PREFERENCIA_ORIGEN_FECHA = Object.freeze([ORIGEN_FECHA_PUBLICACION.ANUNCIO, ORIGEN_FECHA_PUBLICACION.RESPALDO]);

/**
 * La más reciente de dos bajas en origen; a igual fecha, decide el motivo, para
 * que el orden no importe.
 * @param {BajaEnOrigen|null|undefined} a
 * @param {BajaEnOrigen|null|undefined} b
 * @returns {BajaEnOrigen|null} null si no hay ninguna
 */
export function bajaMasReciente(a, b) {
  if (!a || !b) return a || b || null;
  const diferencia = compararFechas(a.fecha, b.fecha) || compararTexto(a.motivo, b.motivo);
  return diferencia >= 0 ? a : b;
}

/**
 * Campos con regla de fusión propia. Cada regla recibe
 * (principal, secundaria, existente) y devuelve el valor final.
 */
const REGLAS_CAMPO = Object.freeze({
  // El id se asigna al entrar el contrato y no cambia nunca
  id: (principal, secundaria, existente) => existente.id,
  // Todas las fuentes que han aportado el contrato
  fuentes: (principal, secundaria) => [...new Set([...fuentesDe(principal), ...fuentesDe(secundaria)])].sort(),
  // Fuente y fecha de la versión principal: definen qué versión es
  fuente: principal => principal.fuente,
  fecha_actualizacion: principal => principal.fecha_actualizacion,
  // La del primer anuncio no cambia entre versiones: se queda la más antigua.
  // Así se corrigen al recargar las que se guardaron con la de la última
  // modificación, que nunca es anterior. Ya no ve fechas imposibles: se
  // anulan antes de fusionar (ver integrarLote y prepararNuevo).
  fecha_publicacion: (principal, secundaria) => versionDeFechaPublicacion(principal, secundaria).fecha_publicacion ?? null,
  origen_fecha_publicacion: (principal, secundaria) =>
    versionDeFechaPublicacion(principal, secundaria).origen_fecha_publicacion ?? null,
  [CAMPO_BAJA_EN_ORIGEN]: (principal, secundaria) =>
    bajaMasReciente(principal[CAMPO_BAJA_EN_ORIGEN], secundaria[CAMPO_BAJA_EN_ORIGEN]),
});

/**
 * ID estable de un contrato, derivado de su clave de identidad.
 * @param {Contrato} contrato
 * @returns {string}
 */
export function idDeContrato(contrato) {
  return crypto.createHash('sha1').update(claveContrato(contrato)).digest('hex').substring(0, 12);
}

/**
 * Fuentes que han aportado un contrato.
 * @param {Contrato} contrato
 * @returns {string[]}
 */
export function fuentesDe(contrato) {
  return contrato.fuentes || [contrato.fuente];
}

/**
 * Indica si un valor cuenta como vacío (no aporta información).
 * @param {*} valor
 * @returns {boolean}
 */
export function esVacio(valor) {
  return valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && valor.length === 0);
}

/**
 * Normaliza una fecha de modificación en origen para poder compararla con
 * otras: las fechas con hora pasan a UTC (sin depender de la zona horaria ni
 * del cambio de hora) y las que solo tienen día se dejan tal cual.
 * @param {string|null} valor - Fecha ISO 8601, con o sin hora y zona
 * @returns {string|null} null si no es una fecha válida
 */
export function normalizarFechaVersion(valor) {
  if (!valor) return null;
  if (FECHA_SOLO_DIA.test(valor)) return valor;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
}

/**
 * Compara dos fechas normalizadas con la precisión que tengan en común: si
 * alguna solo tiene día, se comparan solo los días. Así una versión guardada
 * con día no se toma por más antigua que la misma versión con hora.
 * @param {string} a
 * @param {string} b
 * @returns {number} Negativo si `a` es anterior, positivo si es posterior, 0 si coinciden
 */
export function compararFechas(a, b) {
  const soloDia = FECHA_SOLO_DIA.test(a) || FECHA_SOLO_DIA.test(b);
  return soloDia
    ? compararTexto(a.substring(0, LONGITUD_DIA), b.substring(0, LONGITUD_DIA))
    : compararTexto(a, b);
}

/**
 * Posición del origen de la fecha de un contrato en PREFERENCIA_ORIGEN_FECHA;
 * sin origen, detrás de todos.
 * @param {Contrato} contrato
 * @returns {number}
 */
function preferenciaOrigenFecha(contrato) {
  const posicion = PREFERENCIA_ORIGEN_FECHA.indexOf(contrato.origen_fecha_publicacion);
  return posicion === -1 ? PREFERENCIA_ORIGEN_FECHA.length : posicion;
}

/**
 * Versión de la que salen la fecha de publicación y su origen: la de fecha más
 * antigua y, a igual día, la de origen preferido. Si ninguna tiene fecha, la
 * principal.
 * @param {Contrato} principal
 * @param {Contrato} secundaria
 * @returns {Contrato}
 */
function versionDeFechaPublicacion(principal, secundaria) {
  const conFecha = [principal, secundaria].filter(c => !esVacio(c.fecha_publicacion));
  if (conFecha.length === 0) return principal;
  return conFecha.reduce((mejor, c) => {
    const diferencia = compararFechas(c.fecha_publicacion, mejor.fecha_publicacion)
      || preferenciaOrigenFecha(c) - preferenciaOrigenFecha(mejor);
    return diferencia < 0 ? c : mejor;
  });
}

/**
 * Compara textos por sus códigos (igual en cualquier idioma del sistema).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compararTexto(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Versión de origen de un contrato.
 * @param {Contrato} contrato
 * @returns {VersionOrigen}
 */
function versionDe(contrato) {
  return { fuente: contrato.fuente, fecha_actualizacion: contrato.fecha_actualizacion };
}

/**
 * Versión de origen del valor de un campo: la anotada en origen_campos o,
 * si no hay, la del propio contrato.
 * @param {Contrato} contrato
 * @param {string} campo
 * @returns {VersionOrigen}
 */
function versionDelCampo(contrato, campo) {
  return (contrato[CAMPO_ORIGEN] && contrato[CAMPO_ORIGEN][campo]) || versionDe(contrato);
}

/**
 * Compara dos versiones de origen: negativo si `a` tiene más rango,
 * positivo si lo tiene `b` y 0 si son la misma versión.
 * @param {VersionOrigen} a
 * @param {VersionOrigen} b
 * @returns {number}
 */
function compararVersiones(a, b) {
  const porFuente = prioridadDe(b.fuente) - prioridadDe(a.fuente);
  if (porFuente !== 0) return porFuente;
  return compararFechas(b.fecha_actualizacion || '', a.fecha_actualizacion || '');
}

/**
 * La versión de la que se toma un campo: la de mayor rango que lo tenga (a
 * igualdad, la almacenada).
 * @param {Contrato} existente
 * @param {Contrato} nuevo
 * @param {string} campo
 * @returns {Contrato|null} null si ninguna lo tiene
 */
function elegirVersion(existente, nuevo, campo) {
  const candidatas = [existente, nuevo].filter(c => !esVacio(c[campo]));
  if (candidatas.length === 0) return null;
  return candidatas.reduce((mejor, c) =>
    compararVersiones(versionDelCampo(mejor, campo), versionDelCampo(c, campo)) <= 0 ? mejor : c);
}

/**
 * Versión de un bloque en un contrato: la de mayor rango entre las de sus
 * campos con valor.
 * @param {Contrato} contrato
 * @param {readonly string[]} campos - Campos del bloque
 * @returns {VersionOrigen|null} null si no tiene ninguno
 */
function versionDelBloque(contrato, campos) {
  return campos
    .filter(campo => !esVacio(contrato[campo]))
    .map(campo => versionDelCampo(contrato, campo))
    .reduce((mejor, version) => (mejor && compararVersiones(mejor, version) <= 0 ? mejor : version), null);
}

/**
 * El contrato del que se toma entero un bloque: el único que lo tiene o el de
 * bloque de mayor rango y, a igualdad de versión, el único que trae todos los
 * campos de la fuente.
 * @param {Contrato} existente
 * @param {Contrato} nuevo
 * @param {{ campos: readonly string[], camposDeLaFuente: readonly string[] }} bloque
 * @returns {Contrato|null} null si se decide campo a campo
 */
function elegirBloque(existente, nuevo, { campos, camposDeLaFuente }) {
  const conBloque = [existente, nuevo]
    .map(contrato => ({ contrato, version: versionDelBloque(contrato, campos) }))
    .filter(({ version }) => version);
  const deMayorRango = conBloque
    .filter(({ version }) => conBloque.every(otro => compararVersiones(version, otro.version) <= 0))
    .map(({ contrato }) => contrato);
  if (deMayorRango.length === 1) return deMayorRango[0];
  const completos = deMayorRango.filter(contrato => camposDeLaFuente.every(campo => !esVacio(contrato[campo])));
  return completos.length === 1 ? completos[0] : null;
}

/**
 * Fusiona dos versiones del mismo contrato.
 * @param {Contrato} existente - Versión almacenada
 * @param {Contrato} nuevo - Versión que llega en el lote
 * @returns {Contrato}
 */
export function fusionarContrato(existente, nuevo) {
  // A igualdad de versión se queda la almacenada
  const [principal, secundaria] = compararVersiones(versionDe(existente), versionDe(nuevo)) <= 0
    ? [existente, nuevo]
    : [nuevo, existente];

  // Mismo orden de campos que la versión almacenada, para no generar cambios falsos
  const campos = [...new Set([...Object.keys(existente), ...Object.keys(nuevo)])];
  const fusionado = Object.fromEntries(campos.map(campo => [campo, null]));

  /** @type {Record<string, VersionOrigen>} */
  const origen = {};
  // Toma el campo de la versión elegida y, si tiene valor, anota su origen
  // cuando no es la principal
  const tomarDe = (elegida, campo) => {
    if (!elegida) {
      fusionado[campo] = principal[campo] ?? null;
      return;
    }
    fusionado[campo] = elegida[campo] ?? null;
    const version = versionDelCampo(elegida, campo);
    if (!esVacio(fusionado[campo]) && compararVersiones(version, versionDe(principal)) !== 0) origen[campo] = version;
  };

  // Contrato del que se toma cada campo que va en bloque
  const elegidoPorBloque = new Map(BLOQUES.flatMap(bloque => {
    const elegido = elegirBloque(existente, nuevo, bloque);
    return bloque.campos.map(campo => [campo, elegido]);
  }));
  const elegidas = {};
  for (const campo of campos) {
    const regla = REGLAS_CAMPO[campo];
    if (campo === CAMPO_ORIGEN || campo === CAMPO_FECHA_ALTA || FECHAS_VERIFICACION.has(campo) || Object.hasOwn(CAMPO_DE_CODIGO, campo)) {
      continue; // Se calculan aparte
    } else if (regla) {
      fusionado[campo] = regla(principal, secundaria, existente);
    } else if (CAMPOS_DERIVADOS.has(campo)) {
      fusionado[campo] = esVacio(principal[campo]) && !esVacio(secundaria[campo]) ? secundaria[campo] : principal[campo] ?? null;
    } else {
      elegidas[campo] = elegidoPorBloque.get(campo) || elegirVersion(existente, nuevo, campo);
      tomarDe(elegidas[campo], campo);
    }
  }

  // Cada código sale de la versión de su valor; si ninguna tiene valor, como
  // cualquier otro campo
  for (const [campoCodigo, campo] of Object.entries(CAMPO_DE_CODIGO)) {
    if (!campos.includes(campoCodigo)) continue;
    const elegida = elegidas[campo];
    if (!elegida) {
      tomarDe(elegirVersion(existente, nuevo, campoCodigo), campoCodigo);
      continue;
    }
    fusionado[campoCodigo] = elegida[campoCodigo] ?? null;
    if (origen[campo]) origen[campoCodigo] = origen[campo];
  }

  for (const [campo, campoFecha] of Object.entries(CAMPOS_VERIFICADOS)) {
    aplicarVerificacion(fusionado, origen, campo, campoFecha, [existente, nuevo]);
  }

  // La fecha de alta es la de la versión almacenada, tenga o no
  if (Object.hasOwn(existente, CAMPO_FECHA_ALTA)) fusionado[CAMPO_FECHA_ALTA] = existente[CAMPO_FECHA_ALTA];
  else delete fusionado[CAMPO_FECHA_ALTA];

  const camposConOrigen = Object.keys(origen).sort();
  if (camposConOrigen.length > 0) {
    fusionado[CAMPO_ORIGEN] = Object.fromEntries(camposConOrigen.map(c => [c, origen[c]]));
  } else {
    delete fusionado[CAMPO_ORIGEN];
  }
  return fusionado;
}

/**
 * Decide entre el valor comprobado de un campo (con su fecha de comprobación)
 * y el que resulta de las fuentes, que ya está en `fusionado`.
 * @param {Contrato} fusionado - Contrato fusionado (se modifica)
 * @param {Record<string, VersionOrigen>} origen - Versiones de origen anotadas (se modifica)
 * @param {string} campo - Campo comprobado
 * @param {string} campoFecha - Campo con la fecha de la comprobación
 * @param {Contrato[]} versiones - Versiones del contrato (almacenada primero)
 */
function aplicarVerificacion(fusionado, origen, campo, campoFecha, versiones) {
  if (!(campo in fusionado)) return;

  // La comprobación más reciente (a igualdad, la almacenada)
  const comprobada = versiones
    .filter(c => !esVacio(c[campoFecha]) && !esVacio(c[campo]))
    .reduce((mejor, c) => (mejor && compararFechas(mejor[campoFecha], c[campoFecha]) >= 0 ? mejor : c), null);
  if (!comprobada) {
    if (campoFecha in fusionado) fusionado[campoFecha] = null;
    return;
  }

  // Fecha de la versión de las fuentes de la que sale el valor fusionado
  const fechaFuentes = (origen[campo] || versionDe(fusionado)).fecha_actualizacion || '';
  if (compararFechas(comprobada[campoFecha], fechaFuentes) >= 0) {
    fusionado[campo] = comprobada[campo];
    fusionado[campoFecha] = comprobada[campoFecha];
    delete origen[campo];
  } else {
    fusionado[campoFecha] = null;
  }
}

/**
 * Prepara un contrato del lote: id estable, lista de fuentes y campos sin
 * valor como null (JSON no guarda undefined: el campo desaparecería al guardar
 * y volvería en la siguiente carga como un cambio falso).
 * @param {Contrato} contrato
 * @returns {Contrato}
 */
function prepararNuevo(contrato) {
  const conNulos = Object.fromEntries(Object.entries(contrato).map(([campo, valor]) => [campo, valor ?? null]));
  return anularFechasImposibles({ ...conNulos, id: contrato.id || idDeContrato(contrato), fuentes: fuentesDe(contrato) });
}

/**
 * Aplica una baja en origen a un contrato.
 * @param {Contrato} contrato
 * @param {BajaNormalizada} baja - `version` es null si solo se anota
 * @returns {Contrato}
 */
function aplicarBaja(contrato, baja) {
  const anotado = {
    ...contrato,
    [CAMPO_BAJA_EN_ORIGEN]: bajaMasReciente(contrato[CAMPO_BAJA_EN_ORIGEN], baja[CAMPO_BAJA_EN_ORIGEN]),
  };
  return baja.version
    ? fusionarContrato(anotado, { id: contrato.id, id_entrada: contrato.id_entrada, ...baja.version })
    : anotado;
}

/**
 * Aplica las bajas a los contratos de su entrada.
 * @param {Map<string, Contrato>} mapa - Contratos por id (se modifica)
 * @param {BajaNormalizada[]} bajas
 * @returns {RecuentoBajas}
 */
function aplicarBajas(mapa, bajas) {
  const idsPorEntrada = new Map();
  for (const [id, { id_entrada: entrada }] of mapa) {
    if (esVacio(entrada)) continue;
    if (!idsPorEntrada.has(entrada)) idsPorEntrada.set(entrada, []);
    idsPorEntrada.get(entrada).push(id);
  }

  const recuento = {
    recibidas: bajas.length,
    sin_contrato: 0,
    por_motivo: Object.fromEntries(MOTIVOS_BAJA.map(motivo => [motivo, 0])),
  };
  for (const baja of bajas) {
    const ids = idsPorEntrada.get(baja.id_entrada);
    if (!ids) {
      recuento.sin_contrato++;
      continue;
    }
    recuento.por_motivo[baja[CAMPO_BAJA_EN_ORIGEN].motivo]++;
    for (const id of ids) mapa.set(id, aplicarBaja(mapa.get(id), baja));
  }
  return recuento;
}

/**
 * Integra un lote en los contratos almacenados.
 *
 * @param {Contrato[]} existentes - Contratos almacenados (todos con id)
 * @param {Contrato[]} lote - Contratos que llegan en esta carga
 * @param {string} [fechaAlta] - Fecha y hora ISO de la integración, que se anota
 *   en los contratos nuevos; sin ella no se anota
 * @param {BajaNormalizada[]} [bajas] - Bajas en origen normalizadas por transform.js
 * @returns {ResultadoIntegracion}
 */
export function integrarLote(existentes, lote, fechaAlta, bajas = []) {
  // Indexar lo almacenado por id (fusionando si ya hubiera duplicados)
  /** @type {Map<string, Contrato>} */
  const mapa = new Map();
  for (const contrato of existentes) {
    mapa.set(contrato.id, mapa.has(contrato.id) ? fusionarContrato(mapa.get(contrato.id), contrato) : contrato);
  }
  const antes = new Map([...mapa].map(([id, c]) => [id, JSON.stringify(c)]));
  for (const [id, contrato] of mapa) mapa.set(id, anularFechasImposibles(contrato));

  for (const contrato of lote) {
    const nuevo = prepararNuevo(contrato);
    mapa.set(nuevo.id, mapa.has(nuevo.id) ? fusionarContrato(mapa.get(nuevo.id), nuevo) : nuevo);
  }

  // Después del lote: una baja puede ser de una entrada que llega en él
  const recuentoBajas = aplicarBajas(mapa, bajas);

  if (fechaAlta) {
    for (const [id, contrato] of mapa) {
      if (!antes.has(id)) mapa.set(id, { ...contrato, [CAMPO_FECHA_ALTA]: fechaAlta });
    }
  }

  const resumen = { recibidos: lote.length, anadidos: 0, modificados: 0, sin_cambios: 0 };
  for (const [id, contrato] of mapa) {
    if (!antes.has(id)) resumen.anadidos++;
    else if (antes.get(id) !== JSON.stringify(contrato)) resumen.modificados++;
    else resumen.sin_cambios++;
  }

  return { contratos: [...mapa.values()], resumen, bajas: recuentoBajas };
}

/**
 * Ordena contratos de forma determinista: más recientes primero y, a igualdad
 * de fecha, por id. Así los ficheros no cambian por el orden de carga.
 * @param {Contrato[]} contratos
 * @returns {Contrato[]} El mismo array, ordenado
 */
export function ordenarContratos(contratos) {
  return contratos.sort((a, b) =>
    compararTexto(b.fecha_publicacion || '', a.fecha_publicacion || '') || compararTexto(a.id, b.id));
}
