/**
 * scripts/_qa-organismos.js
 *
 * Suite de tests unitarios de la unificación de organismos: reglas de
 * reescritura, mezcla del registro guardado con los organismos del código y
 * categoría de los nombres canónicos.
 *
 * Uso: node scripts/_qa-organismos.js
 */

import {
  EntityResolver,
  FUENTE_ORGANISMO,
  aplicarReglasOrganismo,
  categorizarOrganismo,
  mezclarOrganismos,
} from './lib/entity-resolver.js';
import { ORGANISMOS_CONOCIDOS } from './lib/organismos-conocidos.js';
import { assert, terminar } from './lib/qa.js';

const CATEGORIA = Object.freeze({
  DISTRITOS: 'distritos_madrid',
  SALUD: 'salud',
  ENTES_CAM: 'entes_cam',
  EMPRESAS_MUNICIPALES: 'empresas_municipales',
});

const ORGANISMO_12_OCTUBRE = 'hospital_12_octubre';
const CANONICO_12_OCTUBRE = 'Hospital Universitario 12 de Octubre';
const CANONICO_12_OCTUBRE_ANTIGUO = 'Servicio Madrileño de Salud, Hospital Universitario 12 de Octubre';
const CANONICO_DISTRITO_CENTRO = 'Distrito Centro';

function resolverCon(guardados) {
  return new EntityResolver({
    empresas: {},
    aliases_sin_nif: {},
    organismos: mezclarOrganismos(ORGANISMOS_CONOCIDOS, guardados),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: aplicarReglasOrganismo() — distritos de Madrid');

const FORMAS_PREFIJO_DISTRITO = [
  'Ayuntamiento de Madrid, Distrito de Usera',
  'Ayuntamiento de Madrid — Distrito de Usera',
  'Ayuntamiento de Madrid, Junta Municipal del Distrito de Usera',
  'Ayuntamiento de Madrid - Junta Municipal Distrito de Usera',
];
for (const forma of FORMAS_PREFIJO_DISTRITO) {
  assert(`«${forma}» → «Distrito de Usera»`, aplicarReglasOrganismo(forma), 'Distrito de Usera');
}
assert('Un distrito sin prefijo no cambia',
  aplicarReglasOrganismo('Distrito de Usera'), 'Distrito de Usera');
assert('Un área de gobierno no cambia',
  aplicarReglasOrganismo('Ayuntamiento de Madrid, Área de Gobierno de Cultura y Deportes'),
  'Ayuntamiento de Madrid, Área de Gobierno de Cultura y Deportes');

const resolverBase = resolverCon({});
for (const forma of FORMAS_PREFIJO_DISTRITO) {
  assert(`El resolver unifica «${forma}»`, resolverBase.resolverOrganismo(forma), 'Distrito de Usera');
}
assert('Distrito de Centro, con y sin prefijo, converge',
  new Set([
    'Distrito de Centro',
    'Ayuntamiento de Madrid — Distrito de Centro',
    'Ayuntamiento de Madrid, Distrito de Centro',
  ].map(n => resolverBase.resolverOrganismo(n))).size, 1);
assert('Distrito de Centro → nombre canónico',
  resolverBase.resolverOrganismo('Ayuntamiento de Madrid — Distrito de Centro'), CANONICO_DISTRITO_CENTRO);

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: mezclarOrganismos()');

const guardados = {
  [ORGANISMO_12_OCTUBRE]: {
    nombre_canonico: CANONICO_12_OCTUBRE_ANTIGUO,
    aliases: ['Servicio Madrileño de Salud, Hospital Universitario, 12 de Octubre'],
  },
  'ayuntamiento de madrid distrito de centro': {
    nombre_canonico: 'Ayuntamiento de Madrid — Distrito de Centro',
    aliases: ['Ayuntamiento de Madrid, Distrito de Centro'],
    fuente: FUENTE_ORGANISMO.AUTO,
  },
  fundacion_ajena: {
    nombre_canonico: 'Fundación Ajena',
    aliases: ['FUNDACION AJENA'],
    fuente: FUENTE_ORGANISMO.MANUAL,
  },
  otra_auto: {
    nombre_canonico: 'Otro Organismo',
    aliases: ['OTRO ORGANISMO'],
    fuente: FUENTE_ORGANISMO.AUTO,
  },
};
const mezcla = mezclarOrganismos(ORGANISMOS_CONOCIDOS, guardados);

assert('Gana el nombre canónico del código sobre el guardado',
  mezcla[ORGANISMO_12_OCTUBRE].nombre_canonico, CANONICO_12_OCTUBRE);
assert('El canónico guardado pasa a alias',
  mezcla[ORGANISMO_12_OCTUBRE].aliases.includes(CANONICO_12_OCTUBRE_ANTIGUO), true);
assert('Los aliases guardados se conservan',
  mezcla[ORGANISMO_12_OCTUBRE].aliases.includes('Servicio Madrileño de Salud, Hospital Universitario, 12 de Octubre'), true);
assert('El canónico no figura entre sus alias',
  mezcla[ORGANISMO_12_OCTUBRE].aliases.includes(CANONICO_12_OCTUBRE), false);
assert('Se descarta la entrada automática cubierta por el código',
  'ayuntamiento de madrid distrito de centro' in mezcla, false);
assert('Se conserva la entrada manual ajena al código',
  mezcla.fundacion_ajena, guardados.fundacion_ajena);
assert('Se conserva la entrada automática no cubierta por el código',
  mezcla.otra_auto, guardados.otra_auto);
assert('Sin guardados, devuelve las entradas del código',
  Object.keys(mezclarOrganismos(ORGANISMOS_CONOCIDOS)).length, Object.keys(ORGANISMOS_CONOCIDOS).length);
assert('No modifica las entradas del código',
  ORGANISMOS_CONOCIDOS[ORGANISMO_12_OCTUBRE].aliases.includes(CANONICO_12_OCTUBRE_ANTIGUO), true);

const resolverMezcla = resolverCon(guardados);
assert('El nombre antiguo se resuelve al canónico del código',
  resolverMezcla.resolverOrganismo(CANONICO_12_OCTUBRE_ANTIGUO), CANONICO_12_OCTUBRE);
assert('Distrito de Centro lo resuelve la entrada del código',
  resolverMezcla.resolverOrganismo('Ayuntamiento de Madrid, Distrito de Centro'), CANONICO_DISTRITO_CENTRO);

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: organismos que no deben fundirse');

assert('La Fundación 12 de Octubre no se funde con el hospital',
  resolverBase.resolverOrganismo('Fundación para la Investigación Biomédica del Hospital Universitario 12 de Octubre'),
  'Fundación para la Investigación Biomédica del Hospital Universitario 12 de Octubre');
const ORGANOS_BOADILLA = [
  'Pleno del Ayuntamiento de Boadilla del Monte',
  'Junta de Gobierno Local del Ayuntamiento de Boadilla del Monte',
  'Alcaldía del Ayuntamiento de Boadilla del Monte',
];
for (const organo of ORGANOS_BOADILLA) {
  assert(`«${organo}» no cambia`, resolverBase.resolverOrganismo(organo), organo);
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n📋 Tests: unificaciones nuevas y categoría del canónico');

const UNIFICACIONES = [
  { desde: 'Servicio Madrileño de Salud, Hospital Universitario 12 de Octubre', canonico: CANONICO_12_OCTUBRE, categoria: CATEGORIA.SALUD },
  { desde: 'Hospital Universitario Puerta de Hierro de Majadahonda', canonico: 'Hospital Universitario Puerta de Hierro Majadahonda', categoria: CATEGORIA.SALUD },
  { desde: 'Hospital Central de la Cruz Roja San José y Santa Adela', canonico: 'Servicio Madrileño de Salud, Hospital Central de la Cruz Roja San José y Santa Adela', categoria: CATEGORIA.SALUD },
  { desde: 'Servicio Madrileño de Salud, Hospital Universitario Príncipe de Asturias', canonico: 'Hospital Universitario Príncipe de Asturias', categoria: CATEGORIA.SALUD },
  { desde: 'Hospital Infanta Leonor', canonico: 'Hospital Universitario Infanta Leonor', categoria: CATEGORIA.SALUD },
  { desde: 'Hospital Dr. Rodríguez Lafora', canonico: 'Hospital Universitario Dr. Rodríguez Lafora', categoria: CATEGORIA.SALUD },
  { desde: 'Hospital Universitario Dr. Rodriguez Lafora', canonico: 'Hospital Universitario Dr. Rodríguez Lafora', categoria: CATEGORIA.SALUD },
  { desde: 'Ente Público Hospital Universitario de Fuenlabrada', canonico: 'Hospital Universitario de Fuenlabrada', categoria: CATEGORIA.SALUD },
  { desde: 'Organismo Autónomo Consorcio Regional de Transportes Regulares de Madrid.', canonico: 'Consorcio Regional de Transportes de Madrid', categoria: CATEGORIA.ENTES_CAM },
  { desde: 'Consejería Delegada del Consejo de Administración de Limpieza y Medio Ambiente de Getafe, Sociedad Anónima Municipal', canonico: 'Consejero Delegado del Consejo de Administración de Limpieza y Medio Ambiente de Getafe, Sociedad Anónima Municipal', categoria: CATEGORIA.EMPRESAS_MUNICIPALES },
  { desde: 'Ayuntamiento de Madrid, Distrito de Usera', canonico: 'Distrito de Usera', categoria: CATEGORIA.DISTRITOS },
  { desde: 'Ayuntamiento de Madrid — Distrito de Centro', canonico: CANONICO_DISTRITO_CENTRO, categoria: CATEGORIA.DISTRITOS },
];
for (const { desde, canonico, categoria } of UNIFICACIONES) {
  const resuelto = resolverBase.resolverOrganismo(desde);
  assert(`«${desde}» → canónico`, resuelto, canonico);
  assert(`«${resuelto}» → categoría ${categoria}`, categorizarOrganismo(resuelto).categoria, categoria);
}

terminar();
