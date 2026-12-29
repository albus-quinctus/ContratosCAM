/**
 * scripts/_qa-feeds-web.js
 *
 * Suite de tests de los feeds Atom (scripts/lib/feeds-web.js): XML bien
 * formado, qué entra en cada feed y en qué orden, que las personas físicas no
 * tienen feed y que dos generaciones con los mismos datos son idénticas.
 *
 * Uso: node scripts/_qa-feeds-web.js
 */

import { XMLParser, XMLValidator } from 'fast-xml-parser';
import {
  ARCHIVO_FEED_GLOBAL, DIR_FEEDS_EMPRESAS, DIR_FEEDS_ORGANISMOS, MAX_ENTRADAS_FEED, MIN_CONTRATOS_FEED_EMPRESA,
  feedsWeb, DIR_FEEDS_AYUNTAMIENTOS,
} from './lib/feeds-web.js';
import { CAMPOS_LISTADO, DERIVADOS_LISTADO, archivosOrganismos, archivosPorNombre, compactar } from './lib/datos-web.js';
import { PREFIJO_ID_PERSONA } from './lib/entity-resolver.js';
import { enmascararNif } from './lib/enmascarar-nif.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const CONTEXTO = Object.freeze({ urlSitio: 'https://ejemplo.org/sitio/', generadoEn: '2026-12-21T16:00:00.000Z' });
const ALTA_ANTIGUA = '2026-12-14T08:00:00.000Z';
const ALTA_RECIENTE = '2026-12-21T08:00:00.000Z';
const ORGANISMO = 'Organismo A';
const EMPRESA = 'ent-grande';
const PERSONA = `${PREFIJO_ID_PERSONA}00001`;
const PERSONA_POR_NIF = enmascararNif('00000000T');
const OBJETO_RARO = 'Obra <1> & "2" \'3\' \u0001';
const OBJETO_LEIDO = 'Obra <1> & "2" \'3\'';

/** Contrato de prueba, tal como va en el listado. */
function contrato(n, cambios = {}) {
  return compactar({
    id: `id-${String(n).padStart(4, '0')}`,
    organismo: ORGANISMO,
    objeto: `Objeto ${n}`,
    procedimiento: 'abierto',
    importe: 1500,
    adjudicatario: 'Grande SL',
    entity_id: EMPRESA,
    fecha_publicacion: '2026-03-01',
    ...cambios,
  }, CAMPOS_LISTADO, DERIVADOS_LISTADO);
}

const lista = (desde, cuantos, cambios) => Array.from({ length: cuantos }, (_, i) => contrato(desde + i, cambios));

const filas = [
  ...lista(1, MAX_ENTRADAS_FEED),
  contrato(500, { objeto: OBJETO_RARO }),
  contrato(501, { duplicado_de: 'id-0001' }),
  contrato(502, { objeto: 'Sin alta' }),
  ...lista(600, MIN_CONTRATOS_FEED_EMPRESA, { entity_id: PERSONA, adjudicatario: 'Ana Pérez', organismo: 'Organismo B' }),
  ...lista(700, MIN_CONTRATOS_FEED_EMPRESA, { entity_id: PERSONA_POR_NIF, adjudicatario: 'Luis Gil', organismo: 'Organismo B' }),
  ...lista(800, MIN_CONTRATOS_FEED_EMPRESA - 1, { entity_id: 'ent-pequena', organismo: 'Organismo sin altas' }),
];
const fechasAlta = new Map(filas.map(c => {
  if (c.objeto === 'Sin alta' || c.organismo === 'Organismo sin altas') return [c.id, undefined];
  return [c.id, c.id === 'id-0500' ? ALTA_RECIENTE : ALTA_ANTIGUA];
}));

const { ficheros, indice } = feedsWeb(filas, fechasAlta, CONTEXTO);
const parser = new XMLParser({ ignoreAttributes: false, isArray: nombre => nombre === 'entry', parseTagValue: false });
const porRuta = new Map(ficheros.map(f => [f.ruta, f.contenido]));
const leer = ruta => parser.parse(porRuta.get(ruta)).feed;
const rutaOrganismo = nombre => DIR_FEEDS_ORGANISMOS + archivosOrganismos([nombre]).get(nombre).replace('.json', '.xml');

console.log('\n📋 Tests: feeds Atom');

assertDeep('todos son XML bien formado',
  ficheros.filter(f => XMLValidator.validate(f.contenido) !== true).map(f => f.ruta), []);

const global = leer(ARCHIVO_FEED_GLOBAL);
const ids = global.entry.map(e => e.id);
assert('como mucho MAX_ENTRADAS_FEED entradas', global.entry.length, MAX_ENTRADAS_FEED);
assert('ids únicos', new Set(ids).size, ids.length);
assert('la del alta más reciente va primero', ids[0].endsWith('contrato/id-0500'), true);
assertDeep('a igualdad de alta, por id', ids.slice(1, 3).map(id => id.slice(-7)), ['id-0001', 'id-0002']);
assert('sin copias ni contratos sin fecha de alta', ids.some(id => /id-050[12]$/.test(id)), false);
assert('el updated del feed es la mayor fecha de alta', global.updated, ALTA_RECIENTE);
assert('el subtítulo avisa de la frecuencia', global.subtitle.includes('cada semana'), true);
assert('el texto se lee como estaba, sin los caracteres que XML no admite', global.entry[0].title, OBJETO_LEIDO);
assert('la entrada enlaza a la ficha con su año',
  global.entry[0].link['@_href'], `${CONTEXTO.urlSitio}index.html?contrato=id-0500&anio=2026`);
assert('el resumen lleva organismo, importe, adjudicatario y procedimiento', global.entry[0].summary.replace(/\s/g, ' '),
  `Organismo: ${ORGANISMO}. Importe (sin IVA): 1.500 €. Adjudicatario: Grande SL. Procedimiento: Abierto`);

assertDeep('solo tienen feed las empresas con contratos suficientes, nunca las personas físicas',
  Object.keys(indice.empresas), [EMPRESA]);
assertDeep('…y sus ficheros son los del índice',
  ficheros.map(f => f.ruta).filter(r => r.startsWith(DIR_FEEDS_EMPRESAS)), [DIR_FEEDS_EMPRESAS + indice.empresas[EMPRESA]]);

const vacio = leer(rutaOrganismo('Organismo sin altas'));
assert('un organismo sin altas tiene un feed vacío', vacio.entry, undefined);
assert('…con la fecha de los datos', vacio.updated, CONTEXTO.generadoEn);
assert('cada organismo tiene el fichero de su ficha', porRuta.has(rutaOrganismo(ORGANISMO)), true);

const DE_GETAFE = ['Junta de Gobierno del Ayuntamiento de Getafe', 'Alcaldía del Ayuntamiento de Getafe'];
const municipales = feedsWeb([...DE_GETAFE, 'Consejería Delegada de Getafe Iniciativas, S.A.']
  .map((organismo, i) => ({ ...filas[0], id: `muni-${i}`, organismo })),
new Map([0, 1, 2].map(i => [`muni-${i}`, ALTA_ANTIGUA])), CONTEXTO).ficheros
  .filter(f => f.ruta.startsWith(DIR_FEEDS_AYUNTAMIENTOS));
const rutaGetafe = DIR_FEEDS_AYUNTAMIENTOS
  + archivosPorNombre(['Getafe'], 'ayuntamientos').get('Getafe').replace('.json', '.xml');
assertDeep('un feed por ayuntamiento, con el fichero de su ficha', municipales.map(f => f.ruta), [rutaGetafe]);
const deGetafe = parser.parse(municipales[0].contenido).feed;
assert('…titulado con su nombre', deGetafe.title, 'ContratosCAM — Ayuntamiento de Getafe');
assertDeep('…con los contratos de sus órganos y no los de sus entes',
  deGetafe.entry.map(e => e.id.slice(-6)), ['muni-0', 'muni-1']);

assertDeep('dos generaciones con los mismos datos son idénticas',
  feedsWeb([...filas], new Map(fechasAlta), CONTEXTO), { ficheros, indice });

terminar();
