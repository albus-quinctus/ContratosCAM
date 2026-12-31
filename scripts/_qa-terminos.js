/**
 * scripts/_qa-terminos.js
 *
 * Suite de tests de los términos explicados (src/web/js/terminos.js): cada uno
 * tiene definición en los dos idiomas y entrada en el glosario de datos.html, y
 * los que escriben las páginas existen.
 *
 * Uso: node scripts/_qa-terminos.js
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { RAIZ } from './lib/comprobaciones.js';
import { ESTADOS_VALIDOS } from './lib/estados.js';
import { PROCEDIMIENTO, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { TIPOS_VALIDOS } from './lib/tipos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const WEB_DIR = path.join(RAIZ, 'src/web');
const leerWeb = (...partes) => fs.readFileSync(path.join(WEB_DIR, ...partes), 'utf-8');

/** @returns {object} window.Terminos, cargado como en el navegador */
function cargarTerminos() {
  const sinEfecto = () => {};
  const window = { I18n: { t: sinEfecto }, addEventListener: sinEfecto };
  vm.runInNewContext(leerWeb('js', 'terminos.js'), { window, document: { addEventListener: sinEfecto } });
  return window.Terminos;
}

const { TERMINOS, GRUPOS_TERMINOS } = cargarTerminos();
const glosario = leerWeb('datos.html');
const idsGlosario = new Set([...glosario.matchAll(/ id="(glosario[^"]*)"/g)].map(m => m[1]));

console.log('\n📋 Tests: términos explicados (src/web/js/terminos.js)');

const VALORES_GRUPO = Object.freeze({
  estado: ESTADOS_VALIDOS,
  tipo: TIPOS_VALIDOS,
  procedimiento: PROCEDIMIENTOS_VALIDOS.filter(p => p !== PROCEDIMIENTO.OTROS),
});
for (const [grupo, valores] of Object.entries(VALORES_GRUPO)) {
  assertDeep(`Cada ${grupo} del ETL tiene su término`, [...GRUPOS_TERMINOS[grupo]].sort(), [...valores].sort());
}

for (const idioma of ['es', 'en']) {
  const locale = JSON.parse(leerWeb('locales', `${idioma}.json`));
  const texto = clave => clave.split('.').reduce((nodo, parte) => nodo?.[parte], locale);
  assertDeep(`locales/${idioma}.json: cada término tiene definición`, Object.values(TERMINOS)
    .map(({ definicion }) => definicion)
    .filter(definicion => typeof texto(definicion) !== 'string'), []);
}

assertDeep('Cada término lleva a una entrada del glosario de datos.html',
  Object.values(TERMINOS).map(({ ancla }) => ancla).filter(ancla => !idsGlosario.has(ancla)), []);

const escritos = ['index.html', 'ranking.html', 'organismo.html']
  .flatMap(pagina => [...leerWeb(pagina).matchAll(/data-termino="([^"]+)"/g)].map(m => m[1]));
assert('Las páginas escriben términos', escritos.length > 0, true);
assertDeep('…y todos existen', escritos.filter(clave => !Object.hasOwn(TERMINOS, clave)), []);

terminar();
