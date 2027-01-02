/**
 * scripts/_qa-avisos-validate.js
 *
 * Suite de tests de los avisos de validate.js que no bloquean la publicación:
 * posibles duplicados (lib/clave-contrato.js y lib/duplicados.js) y estados del
 * XML desconocidos (lib/estados.js, ESTADOS_XML_CONOCIDOS). Ejecuta de verdad
 * validate.js sobre una copia de los scripts en una carpeta temporal, sin
 * tocar los datos del proyecto.
 *
 * Uso: node scripts/_qa-avisos-validate.js
 */

import { claveDuplicado } from './lib/clave-contrato.js';
import { CASO_DUPLICADO } from './lib/duplicados.js';
import { ESTADO, CODIGO_ESTADO_XML, ESTADOS_XML, MOTIVO_BAJA } from './lib/estados.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno, publicarEnEntorno } from './lib/entorno-temporal.js';

/** Código de estado que no está en la lista de CODICE */
const CODIGO_DESCONOCIDO = 'XYZ';

/**
 * Contrato almacenado de prueba, válido para validate.js.
 * @param {string} id
 * @param {object} [cambios]
 * @returns {object}
 */
function almacenado(id, cambios = {}) {
  return {
    id,
    expediente: `EXP-${id}`,
    objeto: `Servicio de prueba ${id}`,
    estado: ESTADO.ADJUDICADO,
    estado_xml: ESTADOS_XML[CODIGO_ESTADO_XML.ADJ],
    organismo: 'Ayuntamiento de Prueba',
    url_origen: `https://contrataciondelestado.es/qa/${id}`,
    fuente: FUENTE.PLACSP,
    fuentes: [FUENTE.PLACSP],
    fecha_publicacion: '2026-09-01',
    fecha_actualizacion: '2026-10-05T07:00:00.000Z',
    ...cambios,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: clave de posible duplicado
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: claveDuplicado()');

{
  const base = almacenado('qa-1', { expediente: '300/2018/01370', objeto: 'Limpieza viaria' });
  assert('ignora puntuación, mayúsculas y tildes',
    claveDuplicado(almacenado('qa-2', { expediente: '300/2018/01370.', objeto: 'LIMPIEZA, VIARIA', organismo: 'Ayuntamiento de prueba' })),
    claveDuplicado(base));
  assert('otro expediente da otra clave',
    claveDuplicado(almacenado('qa-3', { expediente: '300/2018/01371', objeto: 'Limpieza viaria' })) === claveDuplicado(base), false);
  assert('otro organismo da otra clave',
    claveDuplicado({ ...base, organismo: 'Ayuntamiento de Otro' }) === claveDuplicado(base), false);
  assert('sin expediente no hay clave', claveDuplicado({ ...base, expediente: null }), null);
  assert('un expediente solo de puntuación tampoco', claveDuplicado({ ...base, expediente: '..' }), null);
  assert('sin organismo no hay clave', claveDuplicado({ ...base, organismo: '' }), null);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: avisos de validate.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: avisos de validate.js');

{
  const RAIZ = crearEntornoTemporal();
  /**
   * Publica unos contratos en la carpeta temporal y ejecuta validate.js.
   * @param {object[]} contratos
   * @returns {Promise<import('child_process').SpawnSyncReturns<string>>}
   */
  const validar = async (contratos) => {
    await publicarEnEntorno(RAIZ, contratos);
    return ejecutarEnEntorno(RAIZ, 'validate.js');
  };

  const limpio = await validar([almacenado('qa-1'), almacenado('qa-2')]);
  assert('sin duplicados ni estados raros termina sin errores', limpio.status, 0);
  assert('…dice que no hay duplicados', limpio.stdout.includes('No se encontraron duplicados'), true);
  assert('…y que los estados del XML son conocidos', limpio.stdout.includes('Todos los estados del XML son conocidos'), true);

  const conAvisos = await validar([
    almacenado('qa-1', { expediente: 'EXP-1', objeto: 'Obra' }),
    almacenado('qa-2', { expediente: 'EXP-1.', objeto: 'obra' }),
    almacenado('qa-3', { estado_xml: CODIGO_DESCONOCIDO }),
    almacenado('qa-4', { expediente: 'EXP-4', objeto: 'Equipos', adjudicatario: 'Alfa', importe: 100 }),
    almacenado('qa-5', { expediente: 'EXP-4', objeto: 'Equipos', adjudicatario: 'Beta', importe: 200 }),
  ]);
  assert('los avisos no bloquean la publicación', conAvisos.status, 0);
  assert('avisa de los grupos de posibles duplicados', conAvisos.stdout.includes('2 grupos de posibles duplicados (4 contratos'), true);
  assert('…cuenta las copias de cada caso', conAvisos.stdout.includes(`${CASO_DUPLICADO.FASE_PREVIA}: 1`), true);
  assert('…y da los ids a revisar', conAvisos.stdout.includes('qa-5 (de qa-4)'), true);
  assert('avisa del estado del XML desconocido, con su valor',
    conAvisos.stdout.includes(`1 contratos con estado XML desconocido "${CODIGO_DESCONOCIDO}"`), true);

  /** Baja en origen anterior a la versión de los contratos de prueba, o posterior */
  const BAJA_ANTERIOR = '2026-10-01T07:00:00.000Z';
  const BAJA_POSTERIOR = '2026-10-06T07:00:00.000Z';
  const conBaja = (id, motivo, fecha) => almacenado(id, { baja_en_origen: { motivo, fecha } });

  const conBajas = await validar([
    conBaja('qa-1', MOTIVO_BAJA.ANULADA, BAJA_ANTERIOR),
    conBaja('qa-2', MOTIVO_BAJA.CERRADA, BAJA_POSTERIOR),
    conBaja('qa-3', MOTIVO_BAJA.CERRADA, BAJA_ANTERIOR),
  ]);
  assert('las bajas coherentes no dan errores', conBajas.stdout.includes('Total errores: 0'), true);
  assert('…y se cuentan por motivo', conBajas.stdout.includes(
    `Bajas en origen: 3 contratos (${MOTIVO_BAJA.CERRADA} 2, ${MOTIVO_BAJA.ANULADA} 1)`), true);

  const malas = await validar([
    conBaja('qa-1', CODIGO_DESCONOCIDO, BAJA_ANTERIOR),
    conBaja('qa-2', MOTIVO_BAJA.ANULADA, BAJA_POSTERIOR),
  ]);
  assert('un motivo de baja inválido es un error',
    malas.stdout.includes(`[#qa-1] baja_en_origen: 'motivo' inválido: "${CODIGO_DESCONOCIDO}"`), true);
  assert('una ANULADA posterior a la versión guardada, sin aplicar, también', malas.stdout.includes(
    `[#qa-2] baja ${MOTIVO_BAJA.ANULADA} del ${BAJA_POSTERIOR} posterior a la versión guardada`), true);
}

terminar();
