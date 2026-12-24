/**
 * scripts/_qa-paquetes-ted.js
 *
 * Suite de tests de scripts/descargar-paquetes-ted.js, sin red: las funciones
 * de selección y, ejecutado de verdad sobre una copia de los scripts en una
 * carpeta temporal, la extracción de paquetes creados aquí (--paquetes).
 *
 * Uso: node scripts/_qa-paquetes-ted.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { seleccionarContratos, agruparPorMes, nombreEnPaquete, nombreXml } from './descargar-paquetes-ted.js';
import { FUENTE } from './lib/fuentes.js';
import { PROCEDIMIENTO } from './lib/procedimientos.js';
import { CAMPO_CODIGO } from './lib/origen-campos.js';
import { TIPO } from './lib/tipos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Contrato de TED de prueba, al que le falta el procedimiento.
 * @param {string} numero
 * @param {object} [cambios]
 * @returns {object}
 */
function deTed(numero, cambios = {}) {
  return {
    id: numero,
    procedimiento: null,
    tipo: TIPO.SERVICIOS,
    fuente: FUENTE.TED,
    fecha_publicacion: '2016-07-13',
    ted_publication_number: numero,
    ...cambios,
  };
}

const COMPLETO = Object.freeze({ procedimiento: PROCEDIMIENTO.ABIERTO });

/** Código 9 de PR_PROC («no procede»): el anuncio se leyó y no da procedimiento */
const CODIGO_NO_PROCEDE = '9';

console.log('\n📋 Tests: selección y agrupación');

{
  const contratos = [
    deTed('1-2016'),
    deTed('2-2016', { ...COMPLETO, tipo: null }),
    deTed('3-2016', COMPLETO),
    deTed('4-2016', { fuente: FUENTE.PLACSP }),
    deTed('5-2016', { ted_publication_number: null }),
    deTed('6-2016', { procedimiento: null, [CAMPO_CODIGO.procedimiento]: CODIGO_NO_PROCEDE }),
  ];
  const numeros = lista => lista.map(c => c.ted_publication_number);
  assertDeep('solo los de TED con número y algún campo por completar (sin su código)',
    numeros(seleccionarContratos(contratos)), ['1-2016', '2-2016']);
  assertDeep('con todos, también los completos',
    numeros(seleccionarContratos(contratos, true)), ['1-2016', '2-2016', '3-2016', '6-2016']);

  const { paquetes, sinFecha } = agruparPorMes([
    deTed('1-2016', { fecha_publicacion: '2016-10-01' }),
    deTed('2-2016'),
    deTed('3-2016', { fecha_publicacion: '2016-07-30' }),
    deTed('3-2016'),
    deTed('4-2016', { fecha_publicacion: null }),
  ]);
  assertDeep('agrupa por mes, en orden y sin repetir',
    paquetes.map(p => [p.mes, p.numeros]), [['2016-7', ['2-2016', '3-2016']], ['2016-10', ['1-2016']]]);
  assert('URL del paquete, sin cero en el mes', paquetes[0].url, 'https://ted.europa.eu/packages/monthly/2016-7');
  assertDeep('los que no tienen fecha van aparte', sinFecha, ['4-2016']);
  assertDeep('nombres dentro del paquete y de salida',
    [nombreEnPaquete('251100-2016'), nombreXml('251100-2016')], ['251100_2016.xml', 'ted-251100-2016.xml']);
  assert('con ceros a la izquierda hasta 6 cifras', nombreEnPaquete('4129-2017'), '004129_2017.xml');
}

console.log('\n📋 Tests: descargar-paquetes-ted.js');

{
  const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-')));
  process.on('exit', () => fs.rmSync(raiz, { recursive: true, force: true }));
  fs.cpSync(__dirname, path.join(raiz, 'scripts'), { recursive: true });
  // Sin él, Node no trata como módulos los ficheros copiados
  fs.cpSync(path.join(__dirname, '../package.json'), path.join(raiz, 'package.json'));

  const contratos = [deTed('251100-2016'), deTed('999999-2016')];
  const publicado = path.join(raiz, 'data/processed/contratos');
  fs.mkdirSync(publicado, { recursive: true });
  fs.writeFileSync(path.join(publicado, '2016.json'), JSON.stringify(contratos), 'utf-8');
  fs.writeFileSync(path.join(publicado, 'indice.json'),
    JSON.stringify({ total: contratos.length, archivos: [{ anio: '2016', archivo: '2016.json', total: contratos.length }] }), 'utf-8');

  const dia = '20160713_133';
  const contenido = path.join(raiz, 'contenido');
  const paquetes = path.join(raiz, 'paquetes');
  fs.mkdirSync(path.join(contenido, dia), { recursive: true });
  fs.mkdirSync(paquetes);
  fs.writeFileSync(path.join(contenido, dia, '251100_2016.xml'), '<buscado/>', 'utf-8');
  fs.writeFileSync(path.join(contenido, dia, '251101_2016.xml'), '<otro/>', 'utf-8');
  const tar = spawnSync('tar', ['-czf', path.join(paquetes, '2016-7.tar.gz'), '-C', contenido, dia]);
  assert('se crea el paquete de prueba', tar.status, 0);

  const salida = path.join(raiz, 'data/raw/ted');
  const ejecutar = (args = []) => spawnSync(process.execPath,
    [path.join(raiz, 'scripts/descargar-paquetes-ted.js'), ...args], { cwd: raiz, encoding: 'utf-8' });

  const simulacion = ejecutar();
  assert('sin opciones termina sin errores', simulacion.status, 0);
  assert('…mostrando la URL del paquete',
    simulacion.stdout.includes('https://ted.europa.eu/packages/monthly/2016-7'), true);
  assert('…sin extraer nada', fs.existsSync(salida), false);
  assert('con --dry-run tampoco extrae',
    [ejecutar(['--dry-run', `--paquetes=${paquetes}`]).status, fs.existsSync(salida)].join(), '0,false');

  const extraccion = ejecutar([`--paquetes=${paquetes}`]);
  assert('si falta algún anuncio termina con error', extraccion.status, 1);
  assertDeep('…con el resumen', ['Buscados: 2', 'Encontrados: 1', 'No encontrados: 1', '999999-2016', 'npm run parse:ted']
    .map(t => extraccion.stdout.includes(t)), [true, true, true, true, true]);
  assertDeep('solo extrae el buscado, con el nombre de parse-ted', fs.readdirSync(salida), ['ted-251100-2016.xml']);
  assert('…con su contenido', fs.readFileSync(path.join(salida, 'ted-251100-2016.xml'), 'utf-8'), '<buscado/>');

  fs.writeFileSync(path.join(publicado, '2016.json'),
    JSON.stringify([deTed('1-2016', { fecha_publicacion: '2016-06-01' }), deTed('251100-2016')]), 'utf-8');
  fs.rmSync(salida, { recursive: true });
  const conFallo = ejecutar([`--paquetes=${paquetes}`]);
  assertDeep('un paquete que falla no impide los demás',
    [conFallo.status, conFallo.stderr.includes('2016-6'), fs.readdirSync(salida)], [1, true, ['ted-251100-2016.xml']]);
}

terminar();
