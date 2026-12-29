/**
 * scripts/_qa-municipios.js
 *
 * Suite de tests de qué organismos son de cada ayuntamiento (lib/municipios.js),
 * con nombres tal como se publican, y de sus fichas (resumenAyuntamientosWeb).
 *
 * Uso: node scripts/_qa-municipios.js
 */

import { MUNICIPIOS, VINCULO, vinculoMunicipal, ayuntamientoDeOrgano } from './lib/municipios.js';
import {
  CAMPOS_LISTADO, DERIVADOS_LISTADO, DIR_AYUNTAMIENTOS, VERSION_AYUNTAMIENTOS, VERSION_ORGANISMOS,
  compactar, resumenAyuntamientosWeb, resumenOrganismosWeb, archivosPorNombre,
} from './lib/datos-web.js';
import { CalculosCAM, RankingCAM, Comun } from './lib/calculos-web.js';
import { indicadoresPorGrupo, calcularIndicadores } from './lib/indicadores.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Los casos de un vínculo: [nombre del organismo, municipio] */
const comprobar = (vinculo, casos) => {
  for (const [nombre, municipio] of casos) {
    assertDeep(`«${nombre}» → ${vinculo} de ${municipio}`, vinculoMunicipal(nombre), { municipio, vinculo });
  }
};

console.log('\n📋 Tests: órganos de un ayuntamiento');

assert('Están los 179 municipios, sin repetir', new Set(MUNICIPIOS).size, 179);
comprobar(VINCULO.ORGANO, [
  ['Junta de Gobierno del Ayuntamiento de Getafe', 'Getafe'],
  ['Junta de Gobierno Local del Ayuntamiento de Tres Cantos', 'Tres Cantos'],
  ['Junta de Gobierno del Ayuntamiento Las Rozas', 'Las Rozas de Madrid'],
  ['Alcaldia Ayuntamiento de Tielmes', 'Tielmes'],
  ['Alcaldía del Ayuntamiento de la Leal Villa de El Escorial', 'El Escorial'],
  ['Alcaldía del Ayuntamiento de San Lorenzo de El Escorial', 'San Lorenzo de El Escorial'],
  ['Alcaldía del Ayuntamiento de Gargantilla del Lozoyo y Pinilla de Buitrago', 'Gargantilla del Lozoya y Pinilla de Buitrago'],
  ['Pleno del Ayuntamiento Pelayos de la Presa', 'Pelayos de la Presa'],
  ['Pleno del Ayuntamiento de Piñuécar Gandullas', 'Piñuécar-Gandullas'],
  ['Concejal de Contratación del Ayuntamiento de Pinto', 'Pinto'],
  ['Concejalías Delegadas del Ayuntamiento de Alcobendas', 'Alcobendas'],
  ['Concejalía Delegada de Hacienda, Régimen Interior del Ayuntamiento de Arganda del Rey', 'Arganda del Rey'],
  ['Coordinador General de Cultura del Ayuntamiento de Getafe', 'Getafe'],
  ['Asamblea Vecinal del Ayuntamiento de Madarcos', 'Madarcos'],
  ['Ayuntamiento de Humanes de Madrid', 'Humanes de Madrid'],
  ['Ayuntamiento de Madrid, Área de Gobierno de Cultura y Deportes', 'Madrid'],
  ['Área de Gobierno de Obras y Equipamientos', 'Madrid'],
  ['Área Gobierno de Portavoz, Coordinación de la Junta de Gobierno y Relaciones con el Pleno', 'Madrid'],
  ['Distrito Centro', 'Madrid'],
  ['Distrito de Villa de Vallecas', 'Madrid'],
  ['Presidencia del Pleno', 'Madrid'],
  ['Alcaldía del Ayuntamiento de San Sebastián de los Reyes', 'San Sebastián de los Reyes'],
]);

console.log('\n📋 Tests: entes vinculados');

comprobar(VINCULO.ENTE, [
  ['Consejería Delegada de Getafe Iniciativas, S.A.', 'Getafe'],
  ['Gerencia Municipal de Urbanismos del Ayuntamiento de Móstoles', 'Móstoles'],
  ['Presidencia del Organismo Autónomo Agencia Local de Empleo y Formación del Ayuntamiento de Getafe', 'Getafe'],
  ['Vicepresidenta Primera de la Fundación Municipal de Cultura de las Rozas de Madrid', 'Las Rozas de Madrid'],
  ['Empresa Municipal de Transportes de Madrid, S.A.', 'Madrid'],
  ['Madrid Destino Cultura Turismo y Negocio, S.A.', 'Madrid'],
  ['Informática del Ayuntamiento de Madrid', 'Madrid'],
  ['Consejo de Administración de la Empresa de Servicios Municipales de Alcorcón, S.A.U.', 'Alcorcón'],
]);

console.log('\n📋 Tests: sin vínculo con ningún ayuntamiento');

for (const nombre of [
  'Hospital Universitario de Getafe',
  'Fundación de Investigación Biomédica del Hospital Universitario de Getafe',
  'Gerencia de la Universidad de Alcalá',
  'Canal de Isabel II',
  'Consejería de Sanidad',
  'Organismo Autónomo Mercantil Boletín Oficial de la Comunidad de Madrid',
  'Consorcio Urbanístico Leganés Norte',
  'Presidencia de la Mancomunidad de Servicios El Molar, San Agustín y Guadalix de la Sierra',
  'Gerencia de la Empresa Municipal de Innovación y Desarrollo Tecnológico, S.A.',
  'Junta de Gobierno del Ayuntamiento de Villa Inventada',
  'Distrito Inventado',
]) {
  assert(`«${nombre}»`, vinculoMunicipal(nombre), null);
}
assert('Un ente no es un órgano', ayuntamientoDeOrgano('Informática del Ayuntamiento de Madrid'), null);

console.log('\n📋 Tests: fichas de ayuntamiento');

const WEB = { CalculosCAM, RankingCAM, Comun };
const GENERADO_EN = '2026-12-28T16:00:00.000Z';
const JUNTA = 'Junta de Gobierno del Ayuntamiento de Getafe';
const CONCEJALIA = 'Concejalía Delegada de Hacienda y Seguridad Ciudadana del Ayuntamiento de Getafe';
const EMPRESA_MUNICIPAL = 'Consejería Delegada de Getafe Iniciativas, S.A.';

const contrato = (n, organismo, cambios = {}) => compactar({
  id: `id-${n}`, organismo, objeto: `Objeto ${n}`, procedimiento: 'abierto', importe: 100,
  adjudicatario: 'Alfa', entity_id: 'alfa', fecha_publicacion: '2025-03-01', ...cambios,
}, CAMPOS_LISTADO, DERIVADOS_LISTADO);

const lote = [
  contrato(1, CONCEJALIA, { importe: 50 }),
  contrato(2, JUNTA, { importe: 300 }),
  contrato(3, JUNTA, { importe: 300, duplicado_de: 'id-2' }),
  contrato(4, EMPRESA_MUNICIPAL, { importe: 7000 }),
  contrato(5, 'Hospital Universitario de Getafe', { importe: 9000 }),
  // Solo un ente: sin órganos no hay ficha
  contrato(6, 'Gerencia Municipal de Urbanismo de Pozuelo de Alarcón'),
  contrato(7, null),
];
const resumen = resumenAyuntamientosWeb(lote, GENERADO_EN, WEB,
  municipioDe => indicadoresPorGrupo(lote, municipioDe, CalculosCAM));
const [{ ruta, contenido }] = resumen.fichas;

assertDeep('Solo tienen ficha los municipios con algún órgano',
  resumen.indice.ayuntamientos, [{ nombre: 'Getafe', archivo: archivosPorNombre(['Getafe'], 'ayuntamientos').get('Getafe') }]);
assert('La ficha está donde dice el índice', ruta, DIR_AYUNTAMIENTOS + resumen.indice.ayuntamientos[0].archivo);
assertDeep('Índice y ficha llevan su versión',
  [resumen.indice.version, contenido.version], [VERSION_AYUNTAMIENTOS, VERSION_AYUNTAMIENTOS]);
assertDeep('Suma sus órganos, sin el ente ni el hospital; la copia cuenta pero no suma',
  [contenido.contratos, contenido.importes.adjudicado], [3, 350]);
assertDeep('Lista sus órganos de más a menos importe', contenido.organos, [
  { nombre: JUNTA, contratos: 2, adjudicado: 300 },
  { nombre: CONCEJALIA, contratos: 1, adjudicado: 50 },
]);
assertDeep('…y aparte sus entes', contenido.entes, [{ nombre: EMPRESA_MUNICIPAL, contratos: 1, adjudicado: 7000 }]);
assert('Los adjudicatarios suman todos los órganos', contenido.primeros[0].importe, 350);
assert('Los indicadores son los de sus órganos juntos, sin copias',
  contenido.indicadores.concentracion.denominador, 350);

const organismos = resumenOrganismosWeb(lote, GENERADO_EN, WEB,
  calcularIndicadores(lote, GENERADO_EN, CalculosCAM).porOrganismo).fichas.map(f => f.contenido);
const deNombre = nombre => organismos.find(o => o.nombre === nombre);
assert('La ficha de un órgano dice su ayuntamiento', deNombre(JUNTA).ayuntamiento, 'Getafe');
assert('La de un ente, no', deNombre(EMPRESA_MUNICIPAL).ayuntamiento, undefined);
assert('…y es del formato actual', deNombre(JUNTA).version, VERSION_ORGANISMOS);

terminar();
