/**
 * scripts/lib/filtro-cam.js
 *
 * Filtro de los contratos de la Comunidad de Madrid, compartido por el
 * parseo (parse.js, que descarta pronto el resto de España para no acumular
 * el volumen nacional del histórico) y la transformación (transform.js).
 * También el de los compradores del Estado que descarta parse-ted.js.
 */

import { claveOrganismo } from './entity-resolver.js';
import { ORGANISMOS_CONOCIDOS } from './organismos-conocidos.js';

/**
 * Datos del contrato tal como sale del parseo (parse.js) que mira el filtro.
 * `jerarquia` y `codigos_organo` no pasan al contrato normalizado (no están en
 * el esquema).
 * @typedef {{ jerarquia?: string[], organismo?: string|null, codigos_organo?: string[] }} DatosDeFiltro
 */

/**
 * Palabras clave que identifican organismos de la Comunidad de Madrid
 * en la jerarquía de PLACSP.
 */
const FILTROS_CAM = [
  'Comunidad de Madrid',
  'COMUNIDAD DE MADRID',
  'Comunidad Autónoma de Madrid',
];

/**
 * Prefijo de los códigos de órgano (DIR3) de la administración de la
 * Comunidad de Madrid. Hace falta para las plataformas agregadas (feed 1044),
 * cuya jerarquía no nombra a la Comunidad: solo trae la consejería o el
 * organismo (p. ej. "Consejería de Sanidad > Servicio Madrileño de Salud").
 */
const PREFIJO_CODIGO_ORGANO_CAM = 'A13';

/**
 * Determina si un contrato pertenece a la Comunidad de Madrid
 * basándose en su jerarquía de organismos y en sus códigos de órgano.
 * @param {DatosDeFiltro} contrato - Contrato parseado
 * @returns {boolean}
 */
export function esDeCAM(contrato) {
  // Verificar en la jerarquía
  if (contrato.jerarquia && Array.isArray(contrato.jerarquia)) {
    for (const nivel of contrato.jerarquia) {
      for (const filtro of FILTROS_CAM) {
        if (nivel.includes(filtro)) return true;
      }
    }
  }

  // Verificar en el nombre del organismo directamente
  if (contrato.organismo) {
    for (const filtro of FILTROS_CAM) {
      if (contrato.organismo.includes(filtro)) return true;
    }
  }

  // Verificar en los códigos de órgano
  if (Array.isArray(contrato.codigos_organo)) {
    return contrato.codigos_organo.some(codigo => codigo.startsWith(PREFIJO_CODIGO_ORGANO_CAM));
  }

  return false;
}

/**
 * Compradores de la Administración General del Estado y de sus entidades que
 * aparecen en TED con lugar de ejecución en Madrid: no son contratos de la
 * Comunidad de Madrid. El nombre del organismo tiene que llevar, como palabras
 * seguidas, alguno de los `patrones`, sin distinguir tildes, mayúsculas ni
 * puntuación; con `inicios` en vez de `patrones`, el nombre tiene que empezar
 * por alguno. Se compara con el nombre que publica la fuente, así que donde
 * difiere del canónico se usan también sus alias de organismos-conocidos.js.
 * Los que no están claros (Junta Central de Compras, que también tiene la
 * Comunidad de Madrid) no se incluyen.
 */
const COMPRADORES_DEL_ESTADO = Object.freeze([
  // Cortes Generales y órganos constitucionales
  { nombre: 'Congreso de los Diputados', patrones: ['Congreso de los Diputados'] },
  { nombre: 'Senado', patrones: ORGANISMOS_CONOCIDOS.senado.aliases },
  { nombre: 'Tribunal Constitucional', patrones: ['Tribunal Constitucional'] },
  { nombre: 'Tribunal de Cuentas', patrones: ['Tribunal de Cuentas'] },
  // Ministerios y sus juntas de contratación. Solo al principio del nombre: otro
  // organismo puede citar un ministerio (p. ej. «antes Ministerio de…»)
  { nombre: 'Ministerios', inicios: ['Ministerio de', 'Junta de Contratación del Ministerio de'] },
  // Armamento y material del Ministerio de Defensa
  { nombre: 'Subdirección General de Adquisiciones DGAM', patrones: ['Subdirección General de Adquisiciones DGAM'] },
  // Instituto Nacional de Técnica Aeroespacial (Defensa)
  { nombre: 'INTA', patrones: ['del INTA'] },
  // Mutualidad de las Fuerzas Armadas
  { nombre: 'ISFAS', patrones: ['Instituto Social de las Fuerzas Armadas'] },
  // Seguridad Social y empleo
  { nombre: 'Tesorería General de la Seguridad Social', patrones: ['Tesorería General de la Seguridad Social'] },
  { nombre: 'IMSERSO', patrones: ['Instituto de Mayores y Servicios Sociales'] },
  { nombre: 'FOGASA', patrones: ['Fondo de Garantía Salarial'] },
  // Ferrocarril estatal: infraestructuras, operadora y sus filiales, y seguridad
  { nombre: 'Adif', patrones: ['Adif', ...ORGANISMOS_CONOCIDOS.adif_alta_velocidad.aliases] },
  { nombre: 'Renfe', patrones: ['Renfe'] },
  { nombre: 'Agencia Estatal de Seguridad Ferroviaria', patrones: ['Agencia Estatal de Seguridad Ferroviaria'] },
  // Banco central
  { nombre: 'Banco de España', patrones: ['Banco de España'] },
  // Investigación, universidades y cultura estatales
  { nombre: 'CSIC', patrones: ['Consejo Superior de Investigaciones Científicas'] },
  { nombre: 'Ciemat', patrones: ['Investigaciones Energéticas Medioambientales y Tecnológicas'] },
  { nombre: 'UNED', patrones: ['Universidad Nacional de Educación a Distancia'] },
  { nombre: 'UIMP', patrones: ['Universidad Internacional Menéndez Pelayo'] },
  { nombre: 'Museo del Prado', patrones: ['Museo Nacional del Prado'] },
  { nombre: 'Consejo Superior de Deportes', patrones: ['Consejo Superior de Deportes'] },
  // Organismos y empresas estatales
  { nombre: 'Oficina Española de Patentes y Marcas', patrones: ['Oficina Española de Patentes y Marcas'] },
  { nombre: 'Fábrica Nacional de Moneda y Timbre', patrones: ['Fábrica Nacional de Moneda y Timbre'] },
  { nombre: 'Red.es', patrones: ['Entidad Pública Empresarial Red.es'] },
  // Residuos radiactivos
  { nombre: 'ENRESA', patrones: ['Empresa Nacional de Residuos Radiactivos'] },
  // Medio propio de la Administración del Estado
  { nombre: 'TRAGSA', patrones: ['Empresa de Transformación Agraria'] },
].map(({ nombre, patrones = [], inicios = [] }) => Object.freeze({
  nombre,
  claves: Object.freeze(patrones.map(patron => ` ${claveOrganismo(patron)} `)),
  clavesInicio: Object.freeze(inicios.map(inicio => ` ${claveOrganismo(inicio)} `)),
})));

/**
 * Comprador del Estado al que corresponde un organismo.
 * @param {string|null} organismo - Nombre publicado por la fuente
 * @returns {string|null} Su nombre, o null si no es ninguno o no consta
 */
export function compradorDelEstado(organismo) {
  if (!organismo) return null;
  const clave = ` ${claveOrganismo(organismo)} `;
  return COMPRADORES_DEL_ESTADO
    .find(({ claves, clavesInicio }) => claves.some(patron => clave.includes(patron))
      || clavesInicio.some(inicio => clave.startsWith(inicio)))?.nombre ?? null;
}
