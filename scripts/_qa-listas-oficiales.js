/**
 * scripts/_qa-listas-oficiales.js
 *
 * Suite de tests de las listas oficiales de códigos (lib/listas-oficiales.js)
 * y de scripts/comprobar-listas.js, que se ejecuta de verdad sin red, contra
 * una carpeta temporal con copias de las listas y del índice de CODICE.
 *
 * Uso: node scripts/_qa-listas-oficiales.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  FORMATO, LISTA, LISTAS_OFICIALES, decodificarXml, leerLista, rutaCopia, leerCopia, compararListas, hayDiferencias,
  versionesEnIndice,
} from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Indica si una función lanza un error */
function lanza(fn) {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

/** XML de prueba en una codificación */
const xmlEn = (declarada, codificacion) => Buffer.from(`<?xml version="1.0" encoding="${declarada}"?><a>ñ</a>`, codificacion);

/**
 * Fila de genericode de prueba.
 * @param {string} codigo
 * @param {string} nombre
 */
const filaGenericode = (codigo, nombre) => `<Row><Value ColumnRef="code"><SimpleValue>${codigo}</SimpleValue></Value>`
  + `<Value ColumnRef="nombre"><SimpleValue>${nombre}</SimpleValue></Value></Row>`;

const genericode = filas => Buffer.from('<?xml version="1.0" encoding="UTF-8"?>'
  + `<gc:CodeList xmlns:gc="x"><SimpleCodeList>${filas}</SimpleCodeList></gc:CodeList>`, 'utf-8');

const listaDe = id => LISTAS_OFICIALES.find(l => l.id === id);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: lectura de los ficheros
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: decodificarXml()');

{
  assert('lee UTF-8', decodificarXml(xmlEn('UTF-8', 'utf-8')).includes('<a>ñ</a>'), true);
  assert('lee ISO-8859-1', decodificarXml(xmlEn('ISO-8859-1', 'latin1')).includes('<a>ñ</a>'), true);
  assert('sin declaración lee UTF-8', decodificarXml(Buffer.from('<a>ñ</a>', 'utf-8')), '<a>ñ</a>');
  assert('la codificación puede ir en minúsculas', decodificarXml(xmlEn('iso-8859-1', 'latin1')).includes('<a>ñ</a>'), true);
  assert('una codificación que no conoce da error', lanza(() => decodificarXml(xmlEn('UTF-16', 'utf-8'))), true);
}

console.log('\n📋 Tests: leerLista()');

{
  const placsp = listaDe(LISTA.TIPOS_PLACSP);
  assertDeep('genericode: decodifica las referencias de carácter',
    leerLista(genericode(filaGenericode('21', 'Gesti&#243;n') + filaGenericode('22', 'Concesión')), placsp),
    { '21': 'Gestión', '22': 'Concesión' });
  assertDeep('genericode: el código se lee como texto, sin convertirlo en número',
    Object.keys(leerLista(genericode(filaGenericode('007', 'Siete')), placsp)), ['007']);
  assertDeep('genericode: una lista de una sola fila', leerLista(genericode(filaGenericode('1', 'Uno')), placsp), { '1': 'Uno' });

  const ted = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><MARKET><NC code="1">'
    + '<elem lg="EN">1: Works</elem><elem lg="ES">1: Obras: civiles</elem></NC></MARKET>', 'utf-8');
  assertDeep('TED: elige el nombre en español y le quita el «código: », aunque haya una sola fila',
    leerLista(ted, listaDe(LISTA.TIPOS_TED)), { '1': 'Obras: civiles' });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: registro y copias
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: LISTAS_OFICIALES');

{
  assertDeep('hay una entrada por cada identificador', LISTAS_OFICIALES.map(l => l.id), Object.values(LISTA));
  assert('cada lista tiene su fichero', new Set(LISTAS_OFICIALES.map(l => l.fichero)).size, LISTAS_OFICIALES.length);
  for (const lista of LISTAS_OFICIALES) {
    assert(`${lista.id}: la copia existe y tiene códigos`,
      fs.existsSync(rutaCopia(lista)) && Object.keys(leerCopia(lista.id)).length > 0, true);
    assert(`${lista.id}: se descarga por https`, lista.url.startsWith('https://'), true);
    assert(`${lista.id}: el fichero lleva la versión`, path.basename(lista.fichero).includes(`-${lista.version}.`), true);
  }
  assertDeep('contenido de ContractCode 2.08', leerCopia(LISTA.TIPOS_PLACSP), {
    '1': 'Suministros',
    '2': 'Servicios',
    '3': 'Obras',
    '7': 'Administrativo especial',
    '8': 'Privado',
    '21': 'Gestión de Servicios Públicos',
    '22': 'Concesión de Servicios',
    '31': 'Concesión de Obras Públicas',
    '32': 'Concesión de Obras',
    '40': 'Colaboración entre el sector público y sector privado',
    '50': 'Patrimonial',
  });
  assertDeep('contenido de NC_CONTRACT_NATURE', leerCopia(LISTA.TIPOS_TED), {
    '1': 'Obras',
    '2': 'Suministros',
    '3': 'Contratos combinados',
    '4': 'Servicios',
    '9': 'No procede',
    'Z': 'Sin especificar',
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: comparación
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: compararListas() y versionesEnIndice()');

{
  const copia = { '1': 'Uno', '2': 'Dos' };
  const sinCambios = { nuevos: [], retirados: [], renombrados: [] };
  assertDeep('dos listas iguales', compararListas(copia, { ...copia }), sinCambios);
  assert('…no tienen diferencias', hayDiferencias(compararListas(copia, { ...copia })), false);
  assertDeep('el orden no importa', compararListas({ A: 'a', B: 'b' }, { B: 'b', A: 'a' }), sinCambios);
  assertDeep('códigos nuevos, ordenados como números', compararListas(copia, { ...copia, '10': 'Diez', '9': 'Nueve' }).nuevos,
    [{ codigo: '9', nombre: 'Nueve' }, { codigo: '10', nombre: 'Diez' }]);
  assertDeep('un código retirado', compararListas(copia, { '1': 'Uno' }).retirados, [{ codigo: '2', nombre: 'Dos' }]);
  assertDeep('un código renombrado', compararListas(copia, { ...copia, '2': 'Segundo' }).renombrados,
    [{ codigo: '2', antes: 'Dos', despues: 'Segundo' }]);
  assert('…es una diferencia', hayDiferencias(compararListas(copia, { ...copia, '2': 'Segundo' })), true);

  const html = '<a href="SyndicationTenderingProcessCode-2.13.gc">x</a><a href="TenderingProcessCode-2.09.gc">y</a>';
  assertDeep('versiones de una lista en el índice', versionesEnIndice(html, 'SyndicationTenderingProcessCode'), ['2.13']);
  assertDeep('no confunde una lista con otra cuyo nombre termina igual', versionesEnIndice(html, 'TenderingProcessCode'), ['2.09']);
  assertDeep('una lista que no está', versionesEnIndice(html, 'ContractCode'), []);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: scripts/comprobar-listas.js
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: comprobar-listas.js --directorio');

{
  const CARPETA = fs.mkdtempSync(path.join(os.tmpdir(), 'contratoscam-qa-'));
  process.on('exit', () => fs.rmSync(CARPETA, { recursive: true, force: true }));
  const enlaces = LISTAS_OFICIALES.filter(l => l.formato === FORMATO.GENERICODE)
    .map(l => `<a href="${l.nombre}-${l.version}.gc">${l.nombre}</a>`).join('\n');
  const indice = path.join(CARPETA, 'codice-latest.html');
  const fichero = id => path.join(CARPETA, path.basename(listaDe(id).fichero));
  const restaurar = () => {
    LISTAS_OFICIALES.forEach(l => fs.copyFileSync(rutaCopia(l), fichero(l.id)));
    fs.writeFileSync(indice, enlaces, 'utf-8');
  };
  const ejecutar = () => spawnSync(process.execPath, [path.join(__dirname, 'comprobar-listas.js'), `--directorio=${CARPETA}`], { encoding: 'utf-8' });
  const coinciden = salida => salida.split('\n').filter(linea => linea.startsWith('✅')).length;

  restaurar();
  const igual = ejecutar();
  assert('todo igual: termina sin errores', igual.status, 0);
  assert('…con todas las listas correctas', coinciden(igual.stdout), LISTAS_OFICIALES.length);

  const tiposTed = fs.readFileSync(fichero(LISTA.TIPOS_TED), 'utf-8');
  fs.writeFileSync(fichero(LISTA.TIPOS_TED), tiposTed.replace('4: Servicios', '4: Otros servicios'), 'utf-8');
  const renombrado = ejecutar();
  assert('un nombre cambiado: termina con error', renombrado.status, 1);
  assertDeep('…y nombra la lista y el código',
    [renombrado.stdout.includes('❌ NC_CONTRACT_NATURE'), renombrado.stdout.includes('código 4 renombrado: «Servicios» → «Otros servicios»')],
    [true, true]);

  restaurar();
  fs.writeFileSync(indice, `${enlaces}\n<a href="ContractCode-2.09.gc">ContractCode</a>`, 'utf-8');
  const versionNueva = ejecutar();
  assert('una versión nueva en el índice: termina con error', versionNueva.status, 1);
  assert('…y la dice', versionNueva.stdout.includes('en el índice: 2.08, 2.09'), true);

  restaurar();
  fs.rmSync(fichero(LISTA.PROCEDIMIENTOS_PLACSP));
  const sinFichero = ejecutar();
  assert('un fichero que falta: termina con error', sinFichero.status, 1);
  assert('…lo dice', sinFichero.stdout.includes('no se pudo comprobar'), true);
  assert('…y comprueba las demás', coinciden(sinFichero.stdout), LISTAS_OFICIALES.length - 1);
}

terminar();
