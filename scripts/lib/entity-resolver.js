/**
 * scripts/lib/entity-resolver.js
 *
 * Módulo puro de resolución de identidad de entidades (empresas y organismos).
 *
 * Responsabilidad única: dado un nombre de adjudicatario y opcionalmente un NIF,
 * determinar a qué entidad canónica pertenece y devolver su entity_id + nombre canónico.
 *
 * Estrategias de resolución (en cascada):
 *   1. NIF fiable (formato reconocido y control correcto) → lookup en registro maestro
 *   2. Clave normalizada del nombre → lookup en índice de nombres, solo si
 *      apunta a un único NIF fiable (candidato único)
 *   3. Sin match → devuelve null (candidato para revisión futura)
 *
 * Un NIF no fiable (control erróneo, formato desconocido o de relleno, ver
 * lib/nif.js) no se usa para aprender nombres ni para agrupar contratos. Si el
 * contrato trae uno, se agrupa por nombre solo cuando el nombre apunta a un
 * único NIF fiable; en cualquier otro caso se deja con su NIF y se anota para
 * revisión. Los nombres de NOMBRES_SIN_ASIGNAR nunca se asignan por nombre.
 *
 * Las personas físicas no se identifican por su DNI, que se publica
 * enmascarado, sino por un id correlativo (ver seudonimizarPersonas). Una
 * sociedad (se reconoce por su nombre) publicada con un NIF de persona física
 * nunca recibe ese id.
 *
 * Una empresa publicada con su NIF mal escrito se junta según las reglas de
 * lib/unificacion-nif.js.
 *
 * El nombre que publica la fuente se conserva en `adjudicatario_original`
 * cuando la resolución lo sustituye por el canónico.
 *
 * Este módulo NO tiene efectos secundarios (no lee/escribe archivos).
 * Los datos se pasan como parámetros.
 */

import { nifFiable, estadoNif } from './nif.js';
import { enmascararNif, esNifPersonaFisica, esNifEnmascarado, SEPARADOR_NIF_NOMBRE } from './enmascarar-nif.js';
import { NOMBRES_SIN_ASIGNAR, PATRONES_ADJUDICATARIO_GENERICO } from './empresas-conocidas.js';
import { esSociedadPorNombre, cifrasCoinciden, candidatosDeErrata, equivalenciasNif } from './unificacion-nif.js';
import { REGLAS_ORGANISMO } from './organismos-conocidos.js';
import { memorizar } from './memorizar.js';

/** @import { Contrato } from './esquema-contrato.js' */

/**
 * Lo que identifica al adjudicatario de un contrato o de un lote.
 * @typedef {{ adjudicatario: string, nif_adjudicatario?: string|null }} Adjudicacion
 */

/**
 * Entrada del registro maestro, de una empresa o de un organismo.
 * `fuente` es un valor de FUENTE_EMPRESA o de FUENTE_ORGANISMO.
 * @typedef {{ nombre_canonico: string, aliases?: string[], fuente?: string }} EntradaRegistro
 */

/**
 * Registro maestro de entidades (entities.json).
 * @typedef {object} RegistroEntidades
 * @property {Record<string, EntradaRegistro>} empresas - NIF o id de persona → empresa
 * @property {Record<string, string>} aliases_sin_nif - Clave normalizada → NIF
 * @property {Record<string, EntradaRegistro>} organismos - Clave → organismo
 * @property {Record<string, string>} [nifs_equivalentes] - NIF secundario → NIF principal
 */

/**
 * Contrato cuyo entity_id o adjudicatario cambia al resolverlo.
 * @typedef {object} CambioResolucion
 * @property {string} id
 * @property {string|null} via - Valor de VIA_RESOLUCION
 * @property {string|null} nif_adjudicatario
 * @property {string|null} estado_nif
 * @property {string|null} nombre_fuente
 * @property {string|null} entity_id_antes
 * @property {string|null} entity_id_despues
 * @property {string|null} adjudicatario_antes
 * @property {string|null} adjudicatario_despues
 * @property {boolean} gana_original
 * @property {string[]} candidatos
 */

/**
 * Contrato que requiere revisión manual.
 * @typedef {object} FilaRevision
 * @property {string} id
 * @property {string} adjudicatario
 * @property {string|null} nif_adjudicatario
 * @property {string|null} estado_nif
 * @property {string} entity_id
 * @property {string[]} candidatos
 * @property {string} motivo - Valor de MOTIVO_REVISION
 */

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de normalización
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Siglas societarias que se escriben separadas ("S. L.", "S L U") y que la
 * clave junta. Las más largas van primero para que "s a u" no quede en "sa u".
 */
const SIGLAS_SOCIETARIAS = Object.freeze(['slne', 'sau', 'slu', 'slp', 'sll', 'sal', 'scl', 'aie', 'ute', 'sa', 'sl', 'sc']);

/** Cada sigla escrita letra a letra, como palabra suelta que no abre el nombre */
const PATRONES_SIGLA_SEPARADA = Object.freeze(SIGLAS_SOCIETARIAS.map(sigla => Object.freeze({
  patron: new RegExp(`(?<= )${[...sigla].join(' ')}(?![a-z0-9])`, 'g'),
  sigla,
})));

/** Guiones que no unen dos partes de una palabra: con un espacio o un extremo a algún lado */
const PATRON_GUION_SUELTO = /(?<=^|\s)[-–—]+|[-–—]+(?=\s|$)/g;

/**
 * Genera una clave de comparación normalizada para un nombre de empresa.
 * Elimina puntuación societaria (comas, puntos, punto y coma), los guiones
 * sueltos, tildes y diferencias de mayúsculas, y junta las siglas societarias
 * escritas separadas. Conserva las letras de la forma jurídica
 * (SL, SA, SLU, SAU) para evitar fusionar empresas con distinta personalidad.
 *
 * @example
 *   claveEmpresa("RECIO, S.L.")  → "recio sl"
 *   claveEmpresa("Recio, S.L.")  → "recio sl"
 *   claveEmpresa("RECIO S.L.")   → "recio sl"
 *   claveEmpresa("RECIO SL")     → "recio sl"
 *   claveEmpresa("RECIO, S. L.") → "recio sl"
 *   claveEmpresa("RECIO - S.L.") → "recio sl"
 *   claveEmpresa("RECIO, S.A.")  → "recio sa"  ← distinta
 *
 * @param {string} nombre
 * @returns {string}
 */
function calcularClaveEmpresa(nombre) {
  const limpio = nombre
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;]/g, '')
    .replace(PATRON_GUION_SUELTO, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return PATRONES_SIGLA_SEPARADA.reduce((clave, { patron, sigla }) => clave.replace(patron, sigla), limpio);
}

/** claveEmpresa memorizada: se pide muchas veces para los mismos nombres */
export const claveEmpresa = memorizar(calcularClaveEmpresa);

/**
 * Clave que identifica a la empresa adjudicataria de un contrato o de uno de
 * sus lotes: su NIF o, si no lo tiene, su nombre normalizado.
 * @param {Adjudicacion} adjudicacion
 * @returns {string}
 */
export function claveAdjudicatario(adjudicacion) {
  return adjudicacion.nif_adjudicatario || claveEmpresa(adjudicacion.adjudicatario);
}

/**
 * Indica si el texto publicado como adjudicatario no es una empresa sino un
 * genérico como «Varios adjudicatarios».
 * @param {string|null} nombre
 * @returns {boolean}
 */
export function esAdjudicatarioGenerico(nombre) {
  if (!nombre) return false;
  const clave = claveEmpresa(nombre);
  return PATRONES_ADJUDICATARIO_GENERICO.some(patron => patron.test(clave));
}

/**
 * Genera una clave de comparación normalizada para un nombre de organismo público.
 * Más agresiva que claveEmpresa: elimina toda puntuación (no solo societaria).
 *
 * @param {string} nombre
 * @returns {string}
 */
function calcularClaveOrganismo(nombre) {
  return nombre
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** claveOrganismo memorizada: se pide muchas veces para los mismos nombres */
export const claveOrganismo = memorizar(calcularClaveOrganismo);

/**
 * Reescribe un nombre de organismo con las REGLAS_ORGANISMO, en orden.
 *
 * @example
 *   aplicarReglasOrganismo("Ayuntamiento de Madrid, Distrito de Usera") → "Distrito de Usera"
 *
 * @param {string} nombre
 * @returns {string}
 */
export function aplicarReglasOrganismo(nombre) {
  return REGLAS_ORGANISMO.reduce((n, regla) => n.replace(regla.patron, regla.reemplazo), nombre);
}

/**
 * Clave de comparación de un organismo una vez aplicadas las reglas de
 * reescritura: dos nombres con la misma clave son el mismo organismo.
 *
 * @param {string} nombre
 * @returns {string}
 */
function claveOrganismoReescrito(nombre) {
  return claveOrganismo(aplicarReglasOrganismo(nombre));
}

/**
 * Dado un Map(nombre → frecuencia), devuelve el nombre canónico:
 * el más frecuente; en caso de empate, el más largo (más descriptivo).
 *
 * @param {Map<string, number>} frecuencias
 * @returns {string}
 */
export function nombreCanónico(frecuencias) {
  return [...frecuencias.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
}

/**
 * Calcula el coeficiente de Dice entre dos strings (similitud basada en bigramas).
 * Útil para detectar candidatos de merge en nombres con diferencias semánticas
 * (ej: "OFI PAPEL CENTER" vs "OFIPAPEL CENTER").
 *
 * @param {string} a
 * @param {string} b
 * @returns {number} Valor entre 0 (sin similitud) y 1 (idénticos)
 */
export function diceCoefficient(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Set();
  const bigramsB = new Set();
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.slice(i, i + 2));
  for (let i = 0; i < b.length - 1; i++) bigramsB.add(b.slice(i, i + 2));

  let interseccion = 0;
  for (const bg of bigramsA) if (bigramsB.has(bg)) interseccion++;

  return (2 * interseccion) / (bigramsA.size + bigramsB.size);
}

// ─────────────────────────────────────────────────────────────────────────────
// Registro de organismos
// ─────────────────────────────────────────────────────────────────────────────

/** Origen de una entrada del registro de organismos (campo `fuente`) */
export const FUENTE_ORGANISMO = Object.freeze({
  AUTO: 'auto',       // detectada por construirRegistro a partir de los datos
  MANUAL: 'manual',   // editada a mano en entities.json
});

/** Origen de una entrada del registro de empresas (campo `fuente`) */
export const FUENTE_EMPRESA = Object.freeze({
  AUTO: 'auto',       // detectada por construirRegistro a partir de los datos
  MANUAL: 'manual',   // editada a mano en entities.json
});

/**
 * Mezcla los organismos del código con los guardados en el registro.
 * Prevalece el código: de una entrada guardada con la misma clave se
 * conservan su nombre canónico y sus aliases como aliases de la entrada del
 * código. De las guardadas que no están en el código se descartan las
 * automáticas que contienen algún nombre ya cubierto por una entrada del
 * código; las manuales y las demás se conservan.
 *
 * @param {Record<string, { nombre_canonico: string, aliases: string[] }>} conocidos - Organismos del código
 * @param {Record<string, EntradaRegistro>} [guardados] - Organismos del registro guardado
 * @returns {Record<string, EntradaRegistro>} Nuevo mapa; no modifica los argumentos
 */
export function mezclarOrganismos(conocidos, guardados = {}) {
  // clave del nombre → clave de la entrada del código que lo cubre
  const indiceCodigo = new Map();
  for (const [propClave, org] of Object.entries(conocidos)) {
    for (const nombre of [org.nombre_canonico, ...org.aliases]) {
      indiceCodigo.set(claveOrganismoReescrito(nombre), propClave);
    }
  }

  /** @type {Record<string, EntradaRegistro>} */
  const mezcla = {};
  for (const [propClave, org] of Object.entries(conocidos)) {
    const guardado = guardados[propClave];
    const claveCanonico = claveOrganismoReescrito(org.nombre_canonico);
    const heredados = [guardado?.nombre_canonico, ...(guardado?.aliases || [])]
      .filter(nombre => {
        if (!nombre) return false;
        const clave = claveOrganismoReescrito(nombre);
        return clave !== claveCanonico && indiceCodigo.get(clave) === propClave;
      });
    mezcla[propClave] = { ...org, aliases: [...new Set([...org.aliases, ...heredados])] };
  }

  for (const [propClave, org] of Object.entries(guardados)) {
    if (propClave in conocidos) continue;
    const cubierto = [org.nombre_canonico, ...(org.aliases || [])]
      .some(nombre => indiceCodigo.has(claveOrganismoReescrito(nombre)));
    if (org.fuente === FUENTE_ORGANISMO.AUTO && cubierto) continue;
    mezcla[propClave] = org;
  }
  return mezcla;
}

// ─────────────────────────────────────────────────────────────────────────────
// Índice de nombres, vías de resolución y motivos de revisión
// ─────────────────────────────────────────────────────────────────────────────

/** Vía por la que se ha resuelto la entidad de un contrato */
export const VIA_RESOLUCION = Object.freeze({
  NIF: 'nif',                       // NIF fiable
  NIF_AGRUPADO: 'nif_agrupado',     // NIF no fiable, agrupado por un nombre con candidato único
  NOMBRE: 'nombre',                 // Sin NIF, agrupado por un nombre con candidato único
  NIF_NO_VALIDO: 'nif_no_valido',   // NIF no fiable sin agrupar: id propio de su NIF y nombre
  SIN_MATCH: 'sin_match',           // Sin NIF y sin candidato único: id provisional
  GENERICO: 'generico',             // No es una empresa («Varios adjudicatarios»): sin entidad
});

/** Motivo por el que un contrato queda anotado para revisión manual */
export const MOTIVO_REVISION = Object.freeze({
  NIF_NO_VALIDO_NOMBRE_AMBIGUO: 'nif_no_valido_nombre_ambiguo',
  NIF_NO_VALIDO_SIN_CANDIDATO: 'nif_no_valido_sin_candidato',
  SIN_NIF_NOMBRE_AMBIGUO: 'sin_nif_nombre_ambiguo',
});

/**
 * Condiciones de revisión: la primera regla que aplique al resultado de
 * resolverEmpresa da el motivo de la fila.
 * @type {ReadonlyArray<{ motivo: string, aplica: (resultado: { via: string, candidatos: string[] }) => boolean }>}
 */
const REGLAS_REVISION = Object.freeze([
  {
    motivo: MOTIVO_REVISION.NIF_NO_VALIDO_NOMBRE_AMBIGUO,
    aplica: ({ via, candidatos }) => via === VIA_RESOLUCION.NIF_NO_VALIDO && candidatos.length > 1,
  },
  {
    motivo: MOTIVO_REVISION.NIF_NO_VALIDO_SIN_CANDIDATO,
    aplica: ({ via, candidatos }) => via === VIA_RESOLUCION.NIF_NO_VALIDO && candidatos.length === 0,
  },
  {
    motivo: MOTIVO_REVISION.SIN_NIF_NOMBRE_AMBIGUO,
    aplica: ({ via, candidatos }) => via === VIA_RESOLUCION.SIN_MATCH && candidatos.length > 1,
  },
]);

/**
 * Nombre del adjudicatario tal como lo publicó la fuente: el original si
 * se conservó al resolver y, si no, el que trae el contrato.
 *
 * @param {Contrato} contrato
 * @returns {string|null}
 */
export function nombreDeFuente(contrato) {
  return contrato.adjudicatario_original ?? contrato.adjudicatario;
}

// ─────────────────────────────────────────────────────────────────────────────
// Personas físicas: id que no sale de su NIF
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Id de las personas físicas: un prefijo y un número correlativo. No se
 * deriva del DNI (un hash sin sal se deshace probando todos los DNI), porque
 * el NIF completo no se publica (ver lib/enmascarar-nif.js).
 */
export const PREFIJO_ID_PERSONA = 'pf-';
const CIFRAS_ID_PERSONA = 5;
const PATRON_ID_PERSONA = new RegExp(`^${PREFIJO_ID_PERSONA}(\\d{${CIFRAS_ID_PERSONA},})$`);

/**
 * Indica si un identificador es el id de una persona física.
 * @param {string|null} id
 * @returns {boolean}
 */
export function esIdPersona(id) {
  return typeof id === 'string' && PATRON_ID_PERSONA.test(id);
}

/**
 * Número correlativo de un id de persona física.
 * @param {string} id
 * @returns {number}
 */
function numeroIdPersona(id) {
  return Number(id.match(PATRON_ID_PERSONA)[1]);
}

/**
 * Id de persona física de un número correlativo.
 * @param {number} numero
 * @returns {string}
 */
function idPersona(numero) {
  return `${PREFIJO_ID_PERSONA}${String(numero).padStart(CIFRAS_ID_PERSONA, '0')}`;
}

/**
 * Indica si un identificador agrupa contratos con seguridad: un NIF fiable o
 * el id de una persona física.
 * @param {string|null} id
 * @returns {boolean}
 */
function identificadorFiable(id) {
  return nifFiable(id) || esIdPersona(id);
}

/**
 * Id de un contrato con un NIF no fiable que no se agrupa: su NIF y su nombre.
 * El NIF solo no identifica a nadie (los de relleno o enmascarados los
 * comparten empresas y personas distintas). El de una persona física va
 * enmascarado, así que el id no cambia al publicarlo; con él se reconoce
 * también a las personas ya publicadas.
 * @param {string} nif - Completo o ya enmascarado
 * @param {string} nombre
 * @returns {string}
 */
function idNifNoFiable(nif, nombre) {
  return `${enmascararNif(nif)}${SEPARADOR_NIF_NOMBRE}${claveEmpresa(nombre)}`;
}

/**
 * Sustituye el NIF de las personas físicas por su id de persona, para que la
 * resolución las agrupe por ese id y nunca por el DNI.
 *
 * - Los contratos ya publicados llevan el NIF enmascarado y su id en
 *   entity_id: conservan ese id.
 * - Los que traen un NIF completo y fiable (los que acaban de llegar de las
 *   fuentes) se agrupan por NIF. Cada grupo toma el id de la persona publicada con el
 *   mismo NIF enmascarado y el mismo nombre, si hay una sola. Si no hay
 *   ninguna, o hay varias, recibe un id nuevo: mejor una persona separada en
 *   dos que dos personas fusionadas en una.
 * - Un NIF de persona física no fiable (control erróneo, sin letra) se
 *   sustituye por el enmascarado, que tampoco es fiable: la resolución lo
 *   sigue agrupando por nombre como a cualquier NIF no fiable.
 * - Los ids nuevos siguen al mayor de los contratos y del registro, en el
 *   orden del primer id de contrato de cada grupo (no en el de los DNI).
 *
 * El NIF que queda en el contrato es provisional: hay que devolverle el suyo
 * antes de guardar y enmascararlo (ver lib/enmascarar-nif.js).
 *
 * @param {Contrato[]} contratos
 * @param {Partial<RegistroEntidades>} [registro] - Registro maestro, para no reutilizar sus ids
 * @returns {{ contratos: Contrato[], idPorNif: Map<string, string>, nuevas: number, reutilizadas: number, ambiguas: number }}
 *   `idPorNif` da el id de cada NIF completo y fiable; `ambiguas`, los grupos que
 *   casaban con más de una persona publicada (reciben un id nuevo)
 */
export function seudonimizarPersonas(contratos, registro = { empresas: {} }) {
  let ultimo = Object.keys(registro.empresas || {}).filter(esIdPersona).map(numeroIdPersona)
    .reduce((maximo, numero) => Math.max(maximo, numero), 0);
  const idsPorClave = new Map();
  const nifsPersona = new Map();

  for (const c of contratos) {
    const nombre = nombreDeFuente(c);
    if (esIdPersona(c.entity_id)) ultimo = Math.max(ultimo, numeroIdPersona(c.entity_id));
    if (esSociedadPorNombre(nombre)) continue;
    if (esIdPersona(c.entity_id)) {
      if (nombre && (esNifEnmascarado(c.nif_adjudicatario) || esNifPersonaFisica(c.nif_adjudicatario))) {
        const clave = idNifNoFiable(c.nif_adjudicatario, nombre);
        if (!idsPorClave.has(clave)) idsPorClave.set(clave, new Set());
        idsPorClave.get(clave).add(c.entity_id);
      }
    }
    if (esNifPersonaFisica(c.nif_adjudicatario) && nifFiable(c.nif_adjudicatario)) {
      if (!nifsPersona.has(c.nif_adjudicatario)) nifsPersona.set(c.nif_adjudicatario, []);
      nifsPersona.get(c.nif_adjudicatario).push(c);
    }
  }

  const primerId = grupo => grupo.map(c => c.id).sort()[0];
  const grupos = [...nifsPersona.entries()].sort(([, a], [, b]) => primerId(a).localeCompare(primerId(b)));

  const idPorNif = new Map();
  let nuevas = 0;
  let ambiguas = 0;
  for (const [nif, grupo] of grupos) {
    const candidatos = new Set(grupo
      .filter(c => nombreDeFuente(c))
      .flatMap(c => [...(idsPorClave.get(idNifNoFiable(nif, nombreDeFuente(c))) ?? [])]));
    if (candidatos.size === 1) {
      idPorNif.set(nif, [...candidatos][0]);
      continue;
    }
    if (candidatos.size > 1) ambiguas++;
    ultimo++;
    nuevas++;
    idPorNif.set(nif, idPersona(ultimo));
  }

  const seudonimizados = contratos.map(c => {
    if (esSociedadPorNombre(nombreDeFuente(c))) return { ...c, nif_adjudicatario: enmascararNif(c.nif_adjudicatario) };
    const id = idPorNif.get(c.nif_adjudicatario)
      ?? (esNifEnmascarado(c.nif_adjudicatario) && esIdPersona(c.entity_id) ? c.entity_id : null);
    return { ...c, nif_adjudicatario: id ?? enmascararNif(c.nif_adjudicatario) };
  });

  return { contratos: seudonimizados, idPorNif, nuevas, reutilizadas: idPorNif.size - nuevas, ambiguas };
}

/**
 * Quita del registro las entradas cuya clave es el NIF de una persona física.
 * Su nombre canónico y sus aliases pasan al id de la persona, si se conoce y
 * aún no tiene entrada; el resto se descarta (construirRegistro la vuelve a
 * crear con el id a partir de los contratos). También se quitan las personas
 * cuyos nombres son todos de sociedad. Los aliases_sin_nif se recalculan en
 * construirRegistro.
 *
 * @param {Partial<RegistroEntidades>} registro - Registro maestro (no se modifica)
 * @param {Map<string, string>} idPorNif - De seudonimizarPersonas
 * @returns {Partial<RegistroEntidades>} Nuevo registro
 */
export function quitarNifsPersonaDelRegistro(registro, idPorNif) {
  const empresas = {};
  for (const [clave, empresa] of Object.entries(registro.empresas || {})) {
    if (!esNifPersonaFisica(clave)) {
      const soloSociedades = esIdPersona(clave)
        && [empresa.nombre_canonico, ...(empresa.aliases || [])].every(esSociedadPorNombre);
      if (!soloSociedades) empresas[clave] = empresa;
      continue;
    }
    const id = idPorNif.get(clave);
    if (id && !(id in empresas) && !(id in (registro.empresas || {}))) empresas[id] = empresa;
  }
  return { ...registro, empresas };
}

/**
 * Índice de nombres → NIF fiables que los usan, con el nombre canónico y los
 * alias de cada empresa del registro y con los aliases_sin_nif. Ignora los
 * NIF no fiables y las claves de los nombres excluidos. Es la única fuente
 * de las agrupaciones por nombre (resolución y registro).
 *
 * @param {Partial<RegistroEntidades>} registro - Registro maestro (empresas y aliases_sin_nif)
 * @param {ReadonlyArray<string>} [nombresExcluidos] - Nombres que nunca se asignan por nombre
 * @returns {Map<string, Set<string>>} clave de claveEmpresa → NIF
 */
export function indiceNifsPorNombre(registro, nombresExcluidos = NOMBRES_SIN_ASIGNAR) {
  const clavesExcluidas = new Set(nombresExcluidos.map(claveEmpresa));
  const indice = new Map();

  const anotar = (clave, nif) => {
    if (clavesExcluidas.has(clave)) return;
    if (!indice.has(clave)) indice.set(clave, new Set());
    indice.get(clave).add(registro.nifs_equivalentes?.[nif] ?? nif);
  };

  for (const [nif, empresa] of Object.entries(registro.empresas || {})) {
    if (!identificadorFiable(nif)) continue;
    for (const nombre of [empresa.nombre_canonico, ...(empresa.aliases || [])]) {
      if (esIdPersona(nif) && esSociedadPorNombre(nombre)) continue;
      anotar(claveEmpresa(nombre), nif);
    }
  }
  for (const [clave, nif] of Object.entries(registro.aliases_sin_nif || {})) {
    if (identificadorFiable(nif)) anotar(clave, nif);
  }
  return indice;
}

// ─────────────────────────────────────────────────────────────────────────────
// Clase EntityResolver
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resuelve la identidad de adjudicatarios y organismos usando un registro maestro.
 *
 * Uso:
 *   const resolver = new EntityResolver(registro);
 *   const { entityId, nombreCanónico } = resolver.resolverEmpresa('RECIO, S.L.', null);
 */
export class EntityResolver {
  /**
   * @param {Partial<RegistroEntidades>} [registro] - Registro maestro de entidades (entities.json)
   * @param {object} [opciones]
   * @param {ReadonlyArray<string>} [opciones.nombresExcluidos] - Nombres que nunca se asignan por nombre
   */
  constructor(
    registro = { empresas: {}, aliases_sin_nif: {}, organismos: {} },
    { nombresExcluidos = NOMBRES_SIN_ASIGNAR } = {}
  ) {
    this.registro = registro;

    // Índice: clave normalizada → NIF fiables que usan ese nombre
    this._nifsPorClave = indiceNifsPorNombre(registro, nombresExcluidos);

    // Índice de organismos
    this._indiceOrganismos = new Map();
    for (const [, org] of Object.entries(registro.organismos || {})) {
      const clave = claveOrganismo(org.nombre_canonico);
      this._indiceOrganismos.set(clave, org.nombre_canonico);
      for (const alias of (org.aliases || [])) {
        this._indiceOrganismos.set(claveOrganismo(alias), org.nombre_canonico);
      }
    }
  }

  /**
   * Nombre canónico de la empresa de un NIF, o el nombre dado si no está en el registro.
   *
   * @param {string} nif
   * @param {string} nombre
   * @returns {string}
   */
  _canonicoDe(nif, nombre) {
    return this.registro.empresas[nif]?.nombre_canonico ?? nombre;
  }

  /**
   * Resultado de asignar un adjudicatario a la empresa de un NIF.
   *
   * @param {string} nif
   * @param {string} nombre
   * @param {string} via
   * @param {string[]} candidatos
   * @returns {{ entityId: string, nombreCanónico: string, via: string, candidatos: string[] }}
   */
  _asignar(nif, nombre, via, candidatos) {
    return { entityId: nif, nombreCanónico: this._canonicoDe(nif, nombre), via, candidatos };
  }

  /**
   * Resuelve la identidad de un adjudicatario.
   *
   * 1. NIF fiable: es la entidad (vía NIF), o la de su NIF principal.
   * 2. Si no, se buscan los NIF fiables que usan ese nombre (candidatos). Con
   *    un único candidato se agrupa con él (NIF_AGRUPADO si el contrato traía
   *    un NIF no fiable, NOMBRE si no traía NIF). Se aplica igual a un NIF de
   *    formato desconocido o de relleno, que tampoco identifican a nadie.
   *    Si hay varios y el NIF es una errata revisada, vale el correcto. Una sociedad con el NIF enmascarado
   *    solo se agrupa si además coinciden las cifras visibles; si no, se
   *    identifica por su nombre.
   * 3. NIF no fiable y sin candidato único (NIF_NO_VALIDO): id compuesto por su
   *    NIF y su nombre, y conserva el nombre de la fuente.
   * 4. Sin NIF y sin candidato único: sin entidad (SIN_MATCH).
   *
   * @param {string|null} adjudicatario - Nombre del adjudicatario (el de la fuente)
   * @param {string|null} nif - NIF del adjudicatario (si disponible)
   * @returns {{ entityId: string|null, nombreCanónico: string|null, via: string|null, candidatos: string[] }}
   */
  resolverEmpresa(adjudicatario, nif) {
    if (!adjudicatario) return { entityId: null, nombreCanónico: null, via: null, candidatos: [] };

    if (identificadorFiable(nif)) {
      return this._asignar(this.registro.nifs_equivalentes?.[nif] ?? nif, adjudicatario, VIA_RESOLUCION.NIF, []);
    }

    const candidatos = [...(this._nifsPorClave.get(claveEmpresa(adjudicatario)) ?? [])].sort();
    const via = nif ? VIA_RESOLUCION.NIF_AGRUPADO : VIA_RESOLUCION.NOMBRE;

    if (esNifEnmascarado(nif) && esSociedadPorNombre(adjudicatario)) {
      const coincidentes = candidatos.filter(candidato => cifrasCoinciden(nif, candidato));
      if (coincidentes.length === 1) return this._asignar(coincidentes[0], adjudicatario, via, coincidentes);
      return {
        entityId: claveEmpresa(adjudicatario),
        nombreCanónico: adjudicatario,
        via: VIA_RESOLUCION.NIF_NO_VALIDO,
        candidatos: coincidentes,
      };
    }

    const elegibles = candidatos.length > 1 && nif ? candidatosDeErrata(nif, candidatos) : candidatos;
    if (elegibles.length === 1) return this._asignar(elegibles[0], adjudicatario, via, elegibles);

    if (nif) {
      return {
        entityId: idNifNoFiable(nif, adjudicatario),
        nombreCanónico: adjudicatario,
        via: VIA_RESOLUCION.NIF_NO_VALIDO,
        candidatos,
      };
    }

    return { entityId: null, nombreCanónico: null, via: VIA_RESOLUCION.SIN_MATCH, candidatos };
  }

  /**
   * Resuelve el nombre canónico de un organismo público.
   *
   * @param {string|null} nombre - Nombre del organismo
   * @returns {string|null} Nombre canónico o el original limpio
   */
  resolverOrganismo(nombre) {
    if (!nombre) return null;
    const reescrito = aplicarReglasOrganismo(nombre.replace(/\s+/g, ' ').trim());
    return this._indiceOrganismos.get(claveOrganismo(reescrito)) || reescrito;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Funciones de construcción del registro
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construye un registro maestro de entidades a partir de un array de contratos.
 * Detecta automáticamente empresas con múltiples variantes de nombre por NIF
 * y genera aliases. También agrupa contratos sin NIF por clave suave.
 *
 * Lee el nombre de la fuente (nombreDeFuente), no el canónico ya aplicado, y
 * solo registra identificadores fiables: un NIF no fiable (de relleno,
 * enmascarado, erróneo…) no da nombre ni alias a ninguna empresa, y se quitan
 * las entradas automáticas que ejecuciones anteriores crearon con uno (las
 * manuales se conservan). Los aliases_sin_nif se recalculan desde cero en cada
 * ejecución y solo incluyen nombres que apuntan a un único NIF fiable.
 *
 * @param {Contrato[]} contratos - Array de contratos normalizados
 * @param {Partial<RegistroEntidades>|null} [registroExistente] - Registro previo para preservar datos manuales
 * @param {object} [opciones]
 * @param {ReadonlyArray<string>} [opciones.nombresExcluidos] - Nombres que nunca se asignan por nombre
 * @returns {RegistroEntidades} Registro maestro actualizado
 */
export function construirRegistro(contratos, registroExistente = null, { nombresExcluidos = NOMBRES_SIN_ASIGNAR } = {}) {
  /** @type {RegistroEntidades} */
  const registro = registroExistente
    ? JSON.parse(JSON.stringify(registroExistente))
    : { empresas: {}, aliases_sin_nif: {}, organismos: {} };
  registro.empresas = Object.fromEntries(Object.entries(registro.empresas)
    .filter(([id, { fuente }]) => fuente !== FUENTE_EMPRESA.AUTO || identificadorFiable(id)));

  // ── Paso 1: Agrupar nombres por NIF ────────────────────────────────────────
  const porNIF = new Map(); // nif → Map(nombre → frecuencia)

  for (const c of contratos) {
    const nombreFuente = nombreDeFuente(c);
    if (!identificadorFiable(c.nif_adjudicatario) || !nombreFuente) continue;
    if (!porNIF.has(c.nif_adjudicatario)) porNIF.set(c.nif_adjudicatario, new Map());
    const freq = porNIF.get(c.nif_adjudicatario);
    freq.set(nombreFuente, (freq.get(nombreFuente) || 0) + 1);
  }

  // Crear/actualizar entradas en el registro
  for (const [nif, freq] of porNIF) {
    const nombre = nombreCanónico(freq);
    const aliases = [...freq.keys()].filter(n => n !== nombre);

    if (!registro.empresas[nif]) {
      registro.empresas[nif] = {
        nombre_canonico: nombre,
        aliases,
        fuente: FUENTE_EMPRESA.AUTO,
      };
    } else {
      // Preservar nombre canónico si fue establecido manualmente
      if (registro.empresas[nif].fuente !== FUENTE_EMPRESA.MANUAL) {
        registro.empresas[nif].nombre_canonico = nombre;
      }
      // Añadir aliases nuevos
      const existentes = new Set(registro.empresas[nif].aliases || []);
      for (const alias of aliases) existentes.add(alias);
      registro.empresas[nif].aliases = [...existentes];
    }
  }

  // NIF que solo se diferencian en la letra, se recalculan desde cero
  const clavesExcluidas = new Set(nombresExcluidos.map(claveEmpresa));
  registro.nifs_equivalentes = equivalenciasNif(Object.entries(registro.empresas)
    .map(([nif, { nombre_canonico: canonico, aliases = [] }]) => ({
      nif,
      claves: new Set([canonico, ...aliases].map(claveEmpresa).filter(clave => !clavesExcluidas.has(clave))),
      contratos: [...(porNIF.get(nif)?.values() ?? [])].reduce((total, n) => total + n, 0),
    })));

  // ── Paso 2: Agrupar contratos sin NIF por clave suave ──────────────────────
  // Se recalcula desde cero: una clave solo apunta a un NIF si ese nombre lo
  // usa un único NIF fiable del registro.
  registro.aliases_sin_nif = {};
  const nifsPorClave = indiceNifsPorNombre(registro, nombresExcluidos);

  for (const c of contratos) {
    const nombreFuente = nombreDeFuente(c);
    if (c.nif_adjudicatario || !nombreFuente) continue;
    const clave = claveEmpresa(nombreFuente);
    const nifs = nifsPorClave.get(clave);
    if (nifs?.size === 1) registro.aliases_sin_nif[clave] = [...nifs][0];
  }

  // ── Paso 3: Detectar variantes de organismos automáticamente ────────────────
  const porClaveOrg = new Map(); // claveOrganismo → Map(nombre → frecuencia)

  for (const c of contratos) {
    if (!c.organismo) continue;
    const limpio = aplicarReglasOrganismo(c.organismo.replace(/\s+/g, ' ').trim());
    const clave = claveOrganismo(limpio);
    if (!porClaveOrg.has(clave)) porClaveOrg.set(clave, new Map());
    const freq = porClaveOrg.get(clave);
    freq.set(limpio, (freq.get(limpio) || 0) + 1);
  }

  // Construir índice inverso: clave_normalizada → clave_propiedad del registro
  // Necesario porque ORGANISMOS_CONOCIDOS usa claves semánticas (ej: "tesoreria_ss")
  // pero porClaveOrg usa claves normalizadas (ej: "tesoreria general de la seguridad social")
  const indiceClaveOrg = new Map(); // clave_normalizada → clave_propiedad
  for (const [propClave, org] of Object.entries(registro.organismos)) {
    const claveNorm = claveOrganismo(org.nombre_canonico);
    indiceClaveOrg.set(claveNorm, propClave);
    for (const alias of (org.aliases || [])) {
      indiceClaveOrg.set(claveOrganismo(alias), propClave);
    }
  }

  for (const [clave, freq] of porClaveOrg) {
    // Buscar si ya existe una entrada en el registro (por clave normalizada)
    const propExistente = indiceClaveOrg.get(clave);

    // Solo registrar si hay más de una variante o si no existe ya
    if (freq.size <= 1 && propExistente) continue;

    const nombre = nombreCanónico(freq);
    const aliases = [...freq.keys()].filter(n => n !== nombre);

    if (!propExistente) {
      // No existe: crear nueva entrada solo si hay variantes que unificar
      if (aliases.length > 0) {
        registro.organismos[clave] = {
          nombre_canonico: nombre,
          aliases,
          fuente: FUENTE_ORGANISMO.AUTO,
        };
        indiceClaveOrg.set(clave, clave);
      }
    } else {
      const entradaExistente = registro.organismos[propExistente];
      if (entradaExistente.fuente !== FUENTE_ORGANISMO.MANUAL) {
        // Actualizar aliases (preservar nombre canónico si fue establecido manualmente)
        const existentes = new Set(entradaExistente.aliases || []);
        for (const alias of aliases) existentes.add(alias);
        entradaExistente.aliases = [...existentes];
      }
    }
  }

  return registro;
}

/**
 * Aplica la resolución de entidades a un array de contratos.
 * Asigna entity_id y unifica nombres de adjudicatario y organismo.
 *
 * Resuelve a partir del nombre de la fuente (nombreDeFuente). Si el nombre
 * resultante difiere, guarda el de la fuente en `adjudicatario_original`. El
 * NIF del contrato nunca se modifica. Es idempotente.
 *
 * @param {Contrato[]} contratos - Array de contratos normalizados
 * @param {EntityResolver} resolver - Instancia del resolver
 * @returns {{
 *   contratos: Contrato[],
 *   stats: { resueltos: number, agrupados: number, sinResolver: number, organismosNormalizados: number },
 *   cambios: CambioResolucion[],
 *   revision: FilaRevision[]
 * }} `cambios` lista los contratos cuyo entity_id o adjudicatario cambian, o que
 *   ganan adjudicatario_original; `revision`, los que requieren revisión manual
 */
export function aplicarResolucion(contratos, resolver) {
  let resueltos = 0;
  let agrupados = 0;
  let sinResolver = 0;
  let organismosNormalizados = 0;
  /** @type {CambioResolucion[]} */
  const cambios = [];
  /** @type {FilaRevision[]} */
  const revision = [];

  const resultado = contratos.map(c => {
    const copia = { ...c };

    // Resolver empresa
    if (c.adjudicatario && !esAdjudicatarioGenerico(nombreDeFuente(c))) {
      const nombreFuente = nombreDeFuente(c);
      const r = resolver.resolverEmpresa(nombreFuente, c.nif_adjudicatario);
      const nombreFinal = r.nombreCanónico ?? nombreFuente;

      if (r.entityId) {
        copia.entity_id = r.entityId;
        resueltos++;
        if (r.via === VIA_RESOLUCION.NIF_AGRUPADO) agrupados++;
      } else {
        // Usar clave suave como entity_id provisional para agrupar variantes
        copia.entity_id = claveEmpresa(nombreFuente);
        sinResolver++;
      }
      copia.adjudicatario = nombreFinal;
      if (nombreFinal !== nombreFuente) copia.adjudicatario_original = nombreFuente;

      const estado = c.nif_adjudicatario ? estadoNif(c.nif_adjudicatario) : null;
      const ganaOriginal = copia.adjudicatario_original !== c.adjudicatario_original;
      if (copia.entity_id !== c.entity_id || copia.adjudicatario !== c.adjudicatario || ganaOriginal) {
        cambios.push({
          id: c.id,
          via: r.via,
          nif_adjudicatario: c.nif_adjudicatario ?? null,
          estado_nif: estado,
          nombre_fuente: nombreFuente,
          entity_id_antes: c.entity_id ?? null,
          entity_id_despues: copia.entity_id,
          adjudicatario_antes: c.adjudicatario,
          adjudicatario_despues: copia.adjudicatario,
          gana_original: ganaOriginal,
          candidatos: r.candidatos,
        });
      }
      const regla = REGLAS_REVISION.find(({ aplica }) => aplica(r));
      if (regla) {
        revision.push({
          id: c.id,
          adjudicatario: nombreFuente,
          nif_adjudicatario: c.nif_adjudicatario ?? null,
          estado_nif: estado,
          entity_id: copia.entity_id,
          candidatos: r.candidatos,
          motivo: regla.motivo,
        });
      }
    } else {
      copia.entity_id = null;
      if (c.entity_id) {
        cambios.push({
          id: c.id,
          via: VIA_RESOLUCION.GENERICO,
          nif_adjudicatario: c.nif_adjudicatario ?? null,
          estado_nif: c.nif_adjudicatario ? estadoNif(c.nif_adjudicatario) : null,
          nombre_fuente: nombreDeFuente(c),
          entity_id_antes: c.entity_id,
          entity_id_despues: null,
          adjudicatario_antes: c.adjudicatario,
          adjudicatario_despues: c.adjudicatario,
          gana_original: false,
          candidatos: [],
        });
      }
    }

    // Resolver organismo
    if (c.organismo) {
      const orgResuelto = resolver.resolverOrganismo(c.organismo);
      if (orgResuelto !== c.organismo) {
        copia.organismo = orgResuelto;
        organismosNormalizados++;
      }
    }

    return copia;
  });

  return {
    contratos: resultado,
    stats: { resueltos, agrupados, sinResolver, organismosNormalizados },
    cambios,
    revision,
  };
}

/**
 * Recalcula desde cero las marcas de UTE de un contrato (es_ute y
 * miembros_ute) a partir de su adjudicatario. Quita las marcas que ya no
 * correspondan, como las heredadas de otra versión del contrato.
 *
 * @param {Contrato} contrato - Contrato a marcar (se modifica)
 * @returns {{ esUte: boolean, miembros: string[] }} Resultado de detectarUTE
 */
export function marcarUTE(contrato) {
  const deteccion = detectarUTE(contrato.adjudicatario, contrato.nif_adjudicatario);
  const { esUte, miembros } = deteccion;

  // Se asigna sobre el campo existente para no cambiar el orden de los campos
  if (esUte) contrato.es_ute = true;
  else delete contrato.es_ute;

  if (miembros.length > 0) contrato.miembros_ute = miembros;
  else delete contrato.miembros_ute;

  return deteccion;
}

// ─────────────────────────────────────────────────────────────────────────────
// Categorización de organismos
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Etiquetas de categoría para organismos públicos.
 * Orden de evaluación: las reglas más específicas van primero.
 */
const REGLAS_CATEGORIA = Object.freeze([
  // Universidades (rectorados, gerencias, fundaciones universitarias)
  { regex: /rectorado de la universidad|rector de la universidad|gerencia de la universidad|universidad.*de madrid|universidad.*alcal[aá]|universidad.*carlos iii|universidad.*menéndez pelayo|universidad.*educaci[oó]n a distancia|consorcio madro[ñn]o/i, categoria: 'universidades', label: 'Universidades' },

  // Agencias, entes y empresas de la Comunidad de Madrid. Antes que las reglas
  // del Ayuntamiento de Madrid, que casan con «Organismo Autónomo … de Madrid»
  { regex: /agencia.*vivienda social|agencia.*administraci[oó]n digital|agencia madrile[ñn]a|c[aá]mara de cuentas|asamblea de madrid|mesa de la asamblea|presidencia de la asamblea|consorcio regional de transportes|^canal (?:de isabel ii|extensia|gesti[oó]n)|hidr[aá]ulica santillana|ocio y deporte canal|^metro de madrid|madrid 112|agencia de contrataci[oó]n sanitaria|agencia de ciberseguridad|agencia log[ií]stica de la comunidad|madrid cultura y turismo|radio televisi[oó]n madrid|planifica madrid|instituto regional de seguridad y salud|reeducaci[oó]n y reinserci[oó]n del menor|bolet[ií]n oficial de la comunidad de madrid/i, categoria: 'entes_cam', label: 'Entes y agencias de la CAM' },

  // Distritos de Madrid
  { regex: /distrito de |distrito centro|junta municipal.*distrito/i, categoria: 'distritos_madrid', label: 'Distritos de Madrid' },

  // Ayuntamiento de Madrid (áreas de gobierno, organismos autónomos, empresas municipales de Madrid)
  { regex: /ayuntamiento de madrid|informática del ayuntamiento de madrid|madrid calle 30|madrid destino|empresa municipal de transportes de madrid|empresa municipal de servicios funerarios|empresa municipal de la vivienda y suelo de madrid|organismo aut[oó]nomo.*madrid|coordinaci[oó]n general de la alcald[ií]a|tribunal econ[oó]mico.*madrid|[aá]rea de gobierno de/i, categoria: 'ayto_madrid', label: 'Ayuntamiento de Madrid' },

  // Consejerías de la Comunidad de Madrid
  { regex: /consejer[ií]a de(?!legad| administraci[oó]n)|comunidad de madrid.*consejer[ií]a/i, categoria: 'consejerias', label: 'Consejerías de la CAM' },

  // Servicio Madrileño de Salud y hospitales
  { regex: /servicio madrile[ñn]o de salud|hospital.*universitario|hospital.*general|hospital.*infanta|gerencia asistencial|summa 112|centro de transfusi[oó]n|unidad central de radiodiagn[oó]stico|hospital (?:la fuenfr[ií]a|de guadarrama|virgen de la poveda)/i, categoria: 'salud', label: 'Salud (SERMAS y hospitales)' },

  // Plenos de ayuntamiento
  { regex: /pleno del ayuntamiento/i, categoria: 'aytos_pleno', label: 'Ayuntamientos (Pleno)' },

  // Juntas de gobierno de ayuntamiento
  { regex: /junta de gobierno.*ayuntamiento|junta de gobierno local/i, categoria: 'aytos_junta', label: 'Ayuntamientos (Junta de Gobierno)' },

  // Alcaldías
  { regex: /alcald[ií]a.*ayuntamiento|alcaldia.*ayuntamiento/i, categoria: 'aytos_alcaldia', label: 'Ayuntamientos (Alcaldía)' },

  // Otros ayuntamientos (concejales, asambleas vecinales, etc.)
  { regex: /ayuntamiento de |concejal.*ayuntamiento|asamblea vecinal/i, categoria: 'aytos_otros', label: 'Ayuntamientos (otros)' },

  // Mancomunidades
  { regex: /mancomunidad/i, categoria: 'mancomunidades', label: 'Mancomunidades' },

  // Empresas municipales y consejos de administración
  { regex: /consejo de administraci[oó]n|consejer(?:o|a|[ií]a) delegad[ao]|empresa municipal|gerencia.*municipal|gerencia.*empresa|ente p[uú]blico|patrimonio municipal|instituto municipal|club de campo/i, categoria: 'empresas_municipales', label: 'Empresas y entes municipales' },

  // Infraestructuras ferroviarias
  { regex: /adif|renfe|infraestructuras ferroviarias|seguridad ferroviaria/i, categoria: 'ferroviario', label: 'Sector ferroviario' },

  // Estado central (ministerios, tribunales, Senado, Congreso, etc.)
  { regex: /ministerio|senado|congreso de los diputados|tribunal constitucional|banco de espa[ñn]a|tesorer[ií]a general|fondo de garant[ií]a|oficina espa[ñn]ola|f[aá]brica nacional|instituto social de las fuerzas|consejo superior de deportes|instituto de mayores/i, categoria: 'estado_central', label: 'Administración General del Estado' },

  // Fundaciones e investigación
  { regex: /fundaci[oó]n|imdea|ciemat|investigaci[oó]n|cient[ií]fico|csic|inta|british council|red\.es/i, categoria: 'investigacion', label: 'Investigación y fundaciones' },

  // Asociaciones de desarrollo
  { regex: /asociaci[oó]n.*desarrollo|presidencia del centro iniciativas/i, categoria: 'desarrollo_rural', label: 'Desarrollo rural y local' },
]);

/** Categoría de los organismos que no casan con ninguna regla */
const CATEGORIA_OTROS = Object.freeze({ categoria: 'otros', label: 'Otros' });

/**
 * Determina la categoría de un organismo público a partir de su nombre.
 *
 * @param {string} nombre - Nombre del organismo
 * @returns {{ categoria: string, label: string }} Categoría y etiqueta legible
 */
export function categorizarOrganismo(nombre) {
  if (!nombre) return { ...CATEGORIA_OTROS };
  for (const regla of REGLAS_CATEGORIA) {
    if (regla.regex.test(nombre)) {
      return { categoria: regla.categoria, label: regla.label };
    }
    
  }
  return { ...CATEGORIA_OTROS };
}

/**
 * Devuelve el mapa completo de categorías con sus etiquetas legibles.
 * Útil para el frontend al construir los selectores.
 * @returns {Object<string, string>} Map categoria → label
 */
export function obtenerMapaCategorias() {
  const mapa = {};
  for (const regla of REGLAS_CATEGORIA) {
    mapa[regla.categoria] = regla.label;
  }
  mapa[CATEGORIA_OTROS.categoria] = CATEGORIA_OTROS.label;
  return mapa;
}

// ─────────────────────────────────────────────────────────────────────────────
// Detección y descomposición de UTEs
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Los NIF de las UTE empiezan por "U" seguida de dígito. Se aplica a nif.trim().
 * @type {RegExp}
 */
const PATRON_NIF_UTE = /^U\d/i;

/**
 * Indica si un NIF es el de una UTE (empieza por U seguida de dígito).
 *
 * @param {string|null} nif
 * @returns {boolean}
 */
export function esNifDeUte(nif) {
  return Boolean(nif) && PATRON_NIF_UTE.test(nif.trim());
}

/**
 * Patrones que detectan una UTE por el nombre. Se aplican sobre el nombre
 * en mayúsculas y sin espacios en los extremos; basta con que cumpla uno.
 * @type {ReadonlyArray<RegExp>}
 */
const PATRONES_NOMBRE_UTE = Object.freeze([
  /^UTE /,
  /^U\.T\.E\./,
  /^UTE\./,
  /^UTE:/,
  /\bUTE\b/,
  /\bU\.T\.E\.?\b/,
  /UNI[OÓ]N TEMPORAL DE EMPRESAS/,
]);

/**
 * Guion que sustituye a todas las variantes tipográficas de guion largo
 * (‒ – — ―) para que los separadores solo tengan que reconocer una.
 * @type {string}
 */
const GUION_LARGO = '–';

/**
 * Normalizaciones que se aplican al nombre de la UTE antes de limpiarlo:
 * unifican comillas, guiones y espacios para que limpiezas y separadores
 * no tengan que contemplar cada variante tipográfica.
 * @type {ReadonlyArray<{ descripcion: string, patron: RegExp, reemplazo: string }>}
 */
const NORMALIZACIONES_NOMBRE_UTE = Object.freeze([
  { descripcion: 'comillas', patron: /[“”"«»]/g, reemplazo: '' },
  { descripcion: 'variantes de guion largo', patron: /[‒–—―]/g, reemplazo: GUION_LARGO },
  { descripcion: 'espacios repetidos', patron: /\s+/g, reemplazo: ' ' },
]);

/**
 * Limpiezas que se aplican en orden al nombre ya normalizado antes de buscar
 * separadores: prefijos, alias entre paréntesis, sufijos "abreviadamente",
 * sufijos UTE / UNION TEMPORAL, referencias legales, expedientes, NIF y
 * porcentajes de participación. El orden importa: cada limpieza opera sobre
 * el resultado de la anterior. Sin `reemplazo`, lo encontrado se elimina.
 * @type {ReadonlyArray<{ descripcion: string, patron: RegExp, reemplazo?: string }>}
 */
const LIMPIEZAS_NOMBRE_UTE = Object.freeze([
  { descripcion: 'prefijo UTE, UTES, (UTE), UTE:, UTE_ o U. T. E.', patron: /^\(?U\.? ?T\.? ?E\.?S?\)?(?!\p{L})[\s:._\-–]*/iu },
  { descripcion: 'prefijo UNION TEMPORAL DE EMPRESAS', patron: /^UNI[OÓ]N TEMPORAL DE EMPRESAS\s*/i },
  { descripcion: 'paréntesis que envuelven todo el nombre', patron: /^\((.*)\)$/, reemplazo: '$1' },
  { descripcion: 'coletilla final CONJUNTA Y SOLIDARIAMENTE', patron: /\s+(?:de forma )?conjunta y solidaria(?:mente)?$/i },
  { descripcion: 'alias final entre paréntesis con UTE', patron: /\s*\([^()]*\bU\.?T\.?E\b[^()]*\)\s*$/i },
  { descripcion: 'sufijo "(denominada / en denominación) abreviadamente ..."', patron: /,?\s*\(?\s*(?:en\s+)?(?:denominada|denominaci[oó]n)?\s*abrevia\w*\b.*$/i },
  { descripcion: 'sufijo UNION TEMPORAL DE EMPRESA(S)', patron: /,?\s*UNI[OÓ]N\s+TEMPORAL\s+DE\s+EMPRESAS?.*$/i },
  { descripcion: 'referencia legal "LEY n/n"', patron: /,?\s*LEY\s+\d+\/\d+.*/i },
  { descripcion: 'sufijo de expediente', patron: /,?\s*\b(?:EXPTE?|EXPEDIENTE)\b\.?.*$/i },
  { descripcion: 'NIF de un miembro', patron: /,?\s*NIF\s*[A-Z]?\d{7,8}[A-Z]?/gi },
  { descripcion: 'porcentaje de participación "(70 %)"', patron: /\s*\(\s*\d+(?:[.,]\d+)?\s*%\s*\)/g },
  { descripcion: 'sufijo U.T.E.', patron: /,?\s*U\.?T\.?E\.?\s*$/i },
  { descripcion: 'sufijo UTE', patron: /,?\s*\bUTE\b\s*$/i },
]);

/**
 * Captura el contenido de un paréntesis final precedido de un nombre propio:
 * "NOMBRE PROPIO (MIEMBRO A - MIEMBRO B)". Ese contenido es el segundo
 * candidato del que extraer miembros.
 * @type {RegExp}
 */
const PATRON_PARENTESIS_FINAL = /^[^(]+\((.+)\)$/;

/**
 * Separadores de miembros de una UTE, en orden de preferencia. Se prueba
 * cada uno cuyas condiciones `detecta` se cumplan todas y se acepta el
 * primero que produzca al menos dos miembros válidos (ver
 * VALIDACIONES_MIEMBRO_UTE).
 * Los patrones `detecta` no llevan flag `g` para que `test()` no conserve
 * estado entre llamadas.
 * @type {ReadonlyArray<{ descripcion: string, detecta: ReadonlyArray<RegExp>, divide: RegExp }>}
 */
const SEPARADORES_MIEMBROS_UTE = Object.freeze([
  {
    descripcion: 'guion con espacios " - "',
    detecta: [/ - /],
    divide: /\s+-\s+/,
  },
  {
    descripcion: 'guion largo, con o sin espacios',
    detecta: [new RegExp(GUION_LARGO)],
    divide: new RegExp(`\\s*${GUION_LARGO}\\s*`),
  },
  {
    descripcion: 'guion pegado tras punto o coma (".-"), conservando el punto',
    detecta: [/[.,]\s*-\s*/],
    divide: /(?<=[.,])\s*-\s*/,
  },
  {
    // Solo entre letras: no parte "EXP 028/2023" ni "LEY 18/1982"
    descripcion: 'barra "/" entre letras',
    detecta: [/[^\d\s]\s*\/\s*[^\d\s]/],
    divide: /\s*\/\s*/,
  },
  {
    // Solo si precede forma societaria: evita falsos positivos como "OBRAS Y SERVICIOS"
    descripcion: 'conjuncion " y " / " e " tras ", S.A." / ", S.L."',
    detecta: [/,\s+S\.[AL]\.[UL]?\.?\s+[ye]\s+/i],
    divide: /(?<=,\s+S\.[AL]\.[UL]?\.?)\s+[ye]\s+/i,
  },
  {
    descripcion: '" Y " entre dos formas societarias completas',
    detecta: [/S\.[AL]\.[UL]?\.?\s+Y\s+/i, /S\.[AL]\.[UL]?\.?\s*$/i],
    divide: /(?<=S\.[AL]\.[UL]?\.?)\s+Y\s+/i,
  },
  {
    // Sin flag i: solo conjuncion en minuscula, para no partir "S.A. Y ..." ya cubierto arriba
    descripcion: 'conjuncion minuscula " y " / " e " sin coma tras forma con puntos',
    detecta: [/\bS\.[AL]\.[UL]?\.?\s+[ye]\s+/],
    divide: /(?<=\bS\.[AL]\.[UL]?\.?)\s+[ye]\s+/,
  },
  {
    descripcion: 'guion pegado a una sola de las dos palabras ("A -B", "A- B")',
    detecta: [/ -(?=\p{L})|(?<=\p{L})- /u],
    divide: / -(?=\p{L})|(?<=\p{L})- /u,
  },
]);

/**
 * Restos que se recortan de los extremos de cada miembro: comas, espacios y,
 * al principio, guiones sobrantes ("SERVEO, S.A.U. -- CUERVA ...").
 * @type {RegExp}
 */
const PATRON_RESTOS_MIEMBRO = /^[,\s-]+|[,\s]+$/g;

/** Mínimo de letras para que un fragmento cuente como nombre de miembro. */
const MIN_LETRAS_MIEMBRO = 3;

/**
 * Condiciones que debe cumplir cada miembro para aceptar un reparto. Si un
 * solo miembro falla, el reparto se descarta: es preferible dejar la UTE
 * sin miembros a mostrar miembros erróneos.
 * @type {ReadonlyArray<{ descripcion: string, valida: (miembro: string) => boolean }>}
 */
const VALIDACIONES_MIEMBRO_UTE = Object.freeze([
  {
    descripcion: `al menos ${MIN_LETRAS_MIEMBRO} letras`,
    valida: miembro => (miembro.match(/\p{L}/gu) || []).length >= MIN_LETRAS_MIEMBRO,
  },
  {
    descripcion: 'paréntesis equilibrados',
    valida: miembro => (miembro.match(/\(/g) || []).length === (miembro.match(/\)/g) || []).length,
  },
  {
    descripcion: 'sin la palabra UTE (señal de alias o de nombre sin partir)',
    valida: miembro => !/\bU\.?T\.?E\b/i.test(miembro),
  },
  {
    descripcion: 'sin restos de porcentaje',
    valida: miembro => !miembro.includes('%'),
  },
]);

/**
 * Formas jurídicas con las que termina el nombre de una empresa, abreviadas
 * (con o sin puntos) o escritas. Las usa el reparto de un adjudicatario con
 * varias empresas juntas.
 * @type {ReadonlyArray<{ descripcion: string, patron: string }>}
 */
const FORMAS_JURIDICAS = Object.freeze([
  { descripcion: 'S.A., S.A.U., S.A.L.', patron: 's[.,]? ?a(?:\\.? ?[ul])?' },
  { descripcion: 'S.L., S.L.U., S.L.P., S.L.P.U., S.L.L., S.L.N.E.', patron: 's[.,]? ?l(?:\\.? ?(?:n\\.? ?e|p(?:\\.? ?u)?|u|l))?' },
  { descripcion: 'S.R.L.', patron: 's\\.? ?r\\.? ?l' },
  { descripcion: 'S. Coop.', patron: 's\\.? ?coop(?:\\.? ?(?:mad|and))?' },
  { descripcion: 'sociedad escrita', patron: 'sociedad (?:an[oó]nima|limitada|cooperativa)(?: (?:laboral|profesional|unipersonal))?' },
]);

/** Cualquiera de las FORMAS_JURIDICAS como palabra entera, con su punto final si lo lleva */
const PATRON_FORMA_JURIDICA = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${FORMAS_JURIDICAS.map(({ patron }) => patron).join('|')})(?!\\.?[\\p{L}\\p{N}])\\.?`,
  'giu');

/**
 * Lo que puede seguir a la forma jurídica sin ser todavía otra empresa:
 * aclaraciones entre paréntesis (ya enmascaradas) y coletillas societarias.
 */
const PATRON_COLETILLAS = /^(?:[\s,]*(?:\([^()]*\)|unipersonal(?![\p{L}])|sociedad unipersonal(?![\p{L}])|s\.? ?m\.? ?e\.?(?![\p{L}])|m\.? ?p\.?(?![\p{L}])))*/iu;

/**
 * Lo que separa dos empresas: coma, punto y coma, guion, barra, «+», «_» o las
 * conjunciones «y» / «e». Sin ninguno de ellos no se sabe si son dos.
 */
const PATRON_UNION_EMPRESAS = /^[\s.]*(?:(?:[,;+_/–-]+|(?<![\p{L}])[ye](?![\p{L}]))[\s.]*)+/iu;

/** Lo único que puede quedar tras la forma jurídica de la última empresa */
const PATRON_FIN_DE_LISTA = /^[\s.,;)-]*$/;

/** Aclaración entre paréntesis */
const PATRON_ACLARACION = /\([^()]*\)/g;

/** Contenido de un paréntesis, cuyas formas jurídicas no cuentan */
const PATRON_CONTENIDO_PARENTESIS = /(?<=\()[^()]*(?=\))/g;

/**
 * Aclaraciones que no forman parte del nombre de una empresa: las que llevan
 * cifras (NIF, lote) o la palabra UTE. Las demás (su sigla) se conservan.
 */
const PATRON_ACLARACION_AJENA = /\s*\([^()]*(?:\d|\bU\.?T\.?E\b)[^()]*\)/gi;

/**
 * Condiciones que, además de VALIDACIONES_MIEMBRO_UTE, debe cumplir cada
 * empresa de un reparto por formas jurídicas.
 * @type {ReadonlyArray<{ descripcion: string, valida: (miembro: string) => boolean }>}
 */
const VALIDACIONES_EMPRESA_CONJUNTA = Object.freeze([
  {
    descripcion: `al menos ${MIN_LETRAS_MIEMBRO} letras además de la forma jurídica`,
    valida: miembro => (miembro.replace(PATRON_FORMA_JURIDICA, '').match(/\p{L}/gu) || []).length >= MIN_LETRAS_MIEMBRO,
  },
  {
    descripcion: 'sin un separador suelto dentro (señal de una empresa sin forma jurídica)',
    valida: miembro => !/ [-–/] |;|\.-/.test(miembro),
  },
  {
    descripcion: 'no es el nombre anterior o nuevo de la misma empresa',
    valida: miembro => !/^(?:antes|anteriormente|actualmente|ahora|antigua|sucesora|en su d[ií]a)(?![\p{L}])/iu.test(miembro),
  },
]);

/**
 * @param {string} nombre
 * @returns {boolean} Si el nombre dice que es una UTE (ver PATRONES_NOMBRE_UTE)
 */
export function nombraUte(nombre) {
  const upper = nombre.toUpperCase().trim();
  return PATRONES_NOMBRE_UTE.some(patron => patron.test(upper));
}

/**
 * @param {string} socio - Nombre de una empresa miembro de una UTE
 * @returns {string} Clave para compararlo escrito de distinta manera: sin
 *   aclaraciones entre paréntesis, sin su forma jurídica (ver
 *   FORMAS_JURIDICAS) ni lo que la siga («…, S.A. SOTERRAMIENTO A-5»)
 */
export function claveDeSocio(socio) {
  const sinAclaraciones = socio.replace(PATRON_ACLARACION, ' ');
  const [forma] = sinAclaraciones.matchAll(PATRON_FORMA_JURIDICA);
  // Al principio es parte del nombre («S.A. de Obras y Servicios»)
  return claveOrganismo(forma?.index > 0 ? sinAclaraciones.slice(0, forma.index) : sinAclaraciones);
}

/**
 * Detecta si un adjudicatario es una UTE y extrae sus miembros cuando es
 * posible. También cuenta como UTE (adjudicación conjunta) el que junta dos o
 * más empresas con su forma jurídica sin decir «UTE» (ver repartirPorFormas),
 * si no trae NIF o trae el de una UTE.
 *
 * @param {string|null} nombre - Nombre del adjudicatario
 * @param {string|null} nif - NIF del adjudicatario
 * @returns {{ esUte: boolean, miembros: string[] }}
 */
export function detectarUTE(nombre, nif) {
  if (!nombre) return { esUte: false, miembros: [] };

  const nifEsUte = esNifDeUte(nif);
  const nombreEsUte = nombraUte(nombre);
  // Con el NIF de un solo socio, el ranking (que agrupa por NIF) daría por UTE todo lo suyo
  const conjuntaSinNif = !nif && repartirPorFormas(limpiarNombreUte(nombre)).length > 0;

  const esUte = nifEsUte || nombreEsUte || conjuntaSinNif;
  return { esUte, miembros: esUte ? extraerMiembrosUTE(nombre) : [] };
}

/**
 * @param {string} miembro
 * @returns {boolean} Si cumple todas las VALIDACIONES_MIEMBRO_UTE
 */
function esMiembroValido(miembro) {
  return VALIDACIONES_MIEMBRO_UTE.every(({ valida }) => valida(miembro));
}

/**
 * Reparte un texto formado por dos o más empresas, cada una terminada en su
 * forma jurídica y unidas por PATRON_UNION_EMPRESAS. Cortar por las formas y
 * no por los separadores conserva los guiones e «y» de cada nombre
 * («OHL Servicios-Ingesan, S.A.»).
 *
 * @param {string} texto - Nombre ya normalizado y limpio
 * @returns {string[]} Las empresas, o array vacío si el texto no es entero una
 *   lista de al menos dos empresas distintas
 */
function repartirPorFormas(texto) {
  const enmascarado = texto.replace(PATRON_CONTENIDO_PARENTESIS, contenido => '·'.repeat(contenido.length));
  const miembros = [];
  let inicio = 0;
  let fin = 0;
  for (const forma of enmascarado.matchAll(PATRON_FORMA_JURIDICA)) {
    if (miembros.length > 0) {
      const union = enmascarado.slice(fin).match(PATRON_UNION_EMPRESAS);
      if (!union) return [];
      inicio = fin + union[0].length;
    }
    // Una forma que empieza antes que el nombre es de la empresa anterior
    if (forma.index <= inicio) return [];
    const finForma = forma.index + forma[0].length;
    fin = finForma + enmascarado.slice(finForma).match(PATRON_COLETILLAS)[0].length;
    miembros.push(texto.slice(inicio, fin)
      .replace(PATRON_ACLARACION_AJENA, '')
      .replace(PATRON_RESTOS_MIEMBRO, '').trim());
  }

  const distintas = new Set(miembros.map(claveEmpresa)).size;
  const validas = miembros.every(miembro => esMiembroValido(miembro)
    && VALIDACIONES_EMPRESA_CONJUNTA.every(({ valida }) => valida(miembro)));
  return distintas >= 2 && validas && PATRON_FIN_DE_LISTA.test(enmascarado.slice(fin)) ? miembros : [];
}

/**
 * Reparte un texto en miembros con el primer separador aplicable cuyo
 * resultado tenga al menos dos miembros y todos válidos.
 *
 * @param {string} texto - Nombre de la UTE ya normalizado y limpio
 * @returns {string[]} Miembros, o array vacío si ningún separador sirve
 */
function repartirMiembros(texto) {
  for (const { detecta, divide } of SEPARADORES_MIEMBROS_UTE) {
    if (!detecta.every(patron => patron.test(texto))) continue;

    const miembros = texto
      .split(divide)
      .map(parte => parte.replace(PATRON_RESTOS_MIEMBRO, '').trim())
      .filter(Boolean);

    const repartoValido = miembros.length >= 2 && miembros.every(esMiembroValido);
    if (repartoValido) return miembros;
  }
  return [];
}

/** Formas de repartir un nombre en miembros, en orden de preferencia */
const REPARTOS_MIEMBROS = Object.freeze([repartirPorFormas, repartirMiembros]);

/**
 * @param {string} nombre
 * @returns {string} El nombre tras NORMALIZACIONES_NOMBRE_UTE y LIMPIEZAS_NOMBRE_UTE
 */
function limpiarNombreUte(nombre) {
  const normalizado = NORMALIZACIONES_NOMBRE_UTE
    .reduce((acc, { patron, reemplazo }) => acc.replace(patron, reemplazo), nombre)
    .trim();
  return LIMPIEZAS_NOMBRE_UTE
    .reduce((acc, { patron, reemplazo = '' }) => acc.replace(patron, reemplazo).trim(), normalizado);
}

/**
 * Intenta extraer los nombres de las empresas miembro de una UTE a partir
 * de su nombre: normaliza, limpia y reparte primero el texto completo (por las
 * formas jurídicas de cada empresa o, si no todas la llevan, por los
 * separadores) y, si no sale un reparto válido, el contenido de su paréntesis
 * final.
 * Devuelve array vacío si no se pueden identificar con seguridad.
 *
 * @param {string} nombre - Nombre completo de la UTE
 * @returns {string[]} Array de nombres de empresas miembro (puede estar vacío)
 */
export function extraerMiembrosUTE(nombre) {
  if (!nombre) return [];

  const texto = limpiarNombreUte(nombre);
  if (!texto) return [];

  const parentesisFinal = texto.match(PATRON_PARENTESIS_FINAL);
  const candidatos = parentesisFinal ? [texto, parentesisFinal[1]] : [texto];

  for (const candidato of candidatos) {
    for (const repartir of REPARTOS_MIEMBROS) {
      const miembros = repartir(candidato);
      if (miembros.length > 0) return miembros;
    }
  }
  return [];
}
