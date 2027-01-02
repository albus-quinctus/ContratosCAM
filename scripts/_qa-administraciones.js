/**
 * scripts/_qa-administraciones.js
 *
 * Suite de tests del ranking de administraciones: en qué bloque cae cada
 * categoría, las cifras de bloques, organismos y ayuntamientos
 * (src/web/js/administraciones-calculos.js) y lo que genera el build para ello.
 *
 * Uso: node scripts/_qa-administraciones.js
 */

import fs from 'fs';
import path from 'path';
import {
  CAMPOS_LISTADO, DERIVADOS_LISTADO, ARCHIVO_RESUMEN_ADMINISTRACIONES, VERSION_RESUMEN_ADMINISTRACIONES,
  ARCHIVO_MUNICIPIOS_ORGANOS, VERSION_MUNICIPIOS_ORGANOS,
  compactar, resumenAdministracionesWeb, municipiosDeOrganosWeb, resumenOrganismosWeb,
} from './lib/datos-web.js';
import { CalculosCAM, RankingCAM, AdministracionesCAM, Comun } from './lib/calculos-web.js';
import { RAIZ } from './lib/comprobaciones.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const {
  ADMINISTRACIONES, CRITERIOS, administracionDe, resumenAdministraciones, porMunicipio, ordenar,
} = AdministracionesCAM;
const [CRITERIO_CONTRATOS, CRITERIO_IMPORTE] = CRITERIOS.map(c => c.id);
const IDIOMAS = ['es', 'en'];
const GENERADO_EN = '2026-03-01T00:00:00.000Z';

const leer = ruta => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');
const locales = Object.fromEntries(IDIOMAS.map(idioma => [idioma, JSON.parse(leer(`src/web/locales/${idioma}.json`))]));

console.log('\n📋 Tests: grandes administraciones');

const repartidas = ADMINISTRACIONES.flatMap(a => a.categorias);
assert('Ninguna categoría está en dos bloques', new Set(repartidas).size, repartidas.length);
assertDeep('Están en un bloque todas las categorías de los textos, y ninguna otra',
  [...repartidas].sort(), Object.keys(locales.es.categorias).sort());
for (const idioma of IDIOMAS) {
  assertDeep(`Cada bloque tiene nombre y descripción en ${idioma}`,
    ADMINISTRACIONES.filter(({ id }) => {
      const textos = locales[idioma].administraciones.bloques[id];
      return !textos?.nombre || !textos?.descripcion;
    }), []);
}
assert('Sin categoría, en «otros»', administracionDe(undefined), 'otros');
assert('Con una categoría desconocida, en «otros»', administracionDe('nueva'), 'otros');

console.log('\n📋 Tests: cifras');

let numero = 0;
const contrato = (organismo, categoria, campos = {}) => compactar({
  id: `c${++numero}`, organismo, categoria_organismo: categoria, adjudicatario: 'Alfa, S.L.', importe: 100, ...campos,
}, CAMPOS_LISTADO, DERIVADOS_LISTADO);

const GETAFE = 'Junta de Gobierno del Ayuntamiento de Getafe';
const GETAFE_ALCALDIA = 'Alcaldía del Ayuntamiento de Getafe';
const ENTE_GETAFE = 'Consejería Delegada de Getafe Iniciativas, S.A.';
const PINTO = 'Alcaldía del Ayuntamiento de Pinto';
const CONSEJERIA = 'Consejería de Sanidad';
const contratos = [
  contrato(GETAFE, 'aytos_junta'),
  contrato(GETAFE, 'aytos_junta', { estado: 'anulado' }),
  contrato(GETAFE, 'aytos_junta', { duplicado_de: 'c1' }),
  contrato(GETAFE_ALCALDIA, 'aytos_alcaldia', { importe: 50 }),
  contrato(ENTE_GETAFE, 'empresas_municipales'),
  contrato(PINTO, 'aytos_alcaldia', { importe: 1000 }),
  contrato(CONSEJERIA, 'consejerias', { importe: 5000 }),
  contrato(CONSEJERIA, 'consejerias', { adjudicatario: null }),
  contrato(undefined, undefined, { importe: 7 }),
];
const resumen = resumenAdministraciones(contratos);
const bloque = id => resumen.bloques.find(b => b.id === id);

assertDeep('Solo salen los bloques con contratos, en el orden de la configuración',
  resumen.bloques.map(b => b.id), ['comunidad', 'restoAyuntamientos', 'otros']);
assertDeep('Totales: todas las publicaciones cuentan; anulados, copias y sin adjudicar no suman',
  [resumen.contratos, resumen.importe, resumen.organismos], [9, 6257, 5]);
assertDeep('Cifras de un bloque',
  [bloque('restoAyuntamientos').contratos, bloque('restoAyuntamientos').importe], [6, 1250]);
assertDeep('Un contrato sin organismo cuenta en su bloque, sin fila',
  [bloque('otros').contratos, bloque('otros').importe, bloque('otros').organismos], [1, 7, []]);

const fichas = resumenOrganismosWeb(contratos, GENERADO_EN, { CalculosCAM, RankingCAM, Comun }, {}).fichas
  .map(f => f.contenido);
assertDeep('Cada organismo lleva las mismas cifras que su ficha',
  resumen.bloques.flatMap(b => b.organismos).map(o => [o.nombre, o.contratos, o.importe]).sort(),
  fichas.map(f => [f.nombre, f.contratos, f.importes.adjudicado]).sort());

const { organos } = municipiosDeOrganosWeb(contratos);
assertDeep('El mapa lleva solo los órganos, sin entes ni organismos de la Comunidad',
  organos, { [GETAFE]: 'Getafe', [GETAFE_ALCALDIA]: 'Getafe', [PINTO]: 'Pinto' });
assertDeep('Por municipio se suman sus órganos, sin sus entes',
  ordenar(porMunicipio(bloque('restoAyuntamientos').organismos, organos), CRITERIO_CONTRATOS),
  [{ nombre: 'Getafe', contratos: 4, importe: 150 }, { nombre: 'Pinto', contratos: 1, importe: 1000 }]);
assertDeep('Por importe cambia el orden',
  ordenar(porMunicipio(bloque('restoAyuntamientos').organismos, organos), CRITERIO_IMPORTE).map(f => f.nombre),
  ['Pinto', 'Getafe']);
assertDeep('A igualdad, por el otro criterio y por nombre', ordenar([
  { nombre: 'B', contratos: 1, importe: 1 }, { nombre: 'C', contratos: 1, importe: 2 },
  { nombre: 'A', contratos: 1, importe: 1 },
], CRITERIO_CONTRATOS).map(f => f.nombre), ['C', 'A', 'B']);

console.log('\n📋 Tests: lo que genera el build');

const listados = [{ archivo: 'listado/2026.json', marca: 'm', contratos }];
const publicado = resumenAdministracionesWeb(listados, GENERADO_EN, AdministracionesCAM);
assertDeep('El resumen lleva versión, listados, marcas y fecha',
  [publicado.version, publicado.archivos, publicado.marcas, publicado.generadoEn],
  [VERSION_RESUMEN_ADMINISTRACIONES, ['listado/2026.json'], ['m'], GENERADO_EN]);
assertDeep('Y las mismas cifras que calcula el navegador', publicado.bloques, resumen.bloques);

const datosJs = leer('src/web/js/datos.js');
for (const [constante, valor] of Object.entries({
  ARCHIVO_RESUMEN_ADMINISTRACIONES, VERSION_RESUMEN_ADMINISTRACIONES,
  ARCHIVO_MUNICIPIOS_ORGANOS, VERSION_MUNICIPIOS_ORGANOS,
})) {
  const escrito = typeof valor === 'string' ? `'${valor}'` : String(valor);
  assert(`datos.js y datos-web.js coinciden en ${constante}`,
    datosJs.includes(`const ${constante} = ${escrito};`), true);
}

terminar();
