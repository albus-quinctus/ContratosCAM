/**
 * scripts/_qa-datos-web.js
 *
 * Suite de tests de los datos que publica la web (scripts/lib/datos-web.js):
 * reparto de cada año en listado y trozos de detalle, formato compactado,
 * índice, y que la web no usa ningún campo que se haya quedado fuera.
 *
 * Uso: node scripts/_qa-datos-web.js
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  RUTA_DATOS_WEB, CAMPOS_LISTADO, DERIVADOS_LISTADO, CAMPOS_DETALLE,
  compactar, nombreTrozo, datosWebDeArchivo, indiceWeb,
} from './lib/datos-web.js';
import { ARCHIVO_SIN_FECHA } from './lib/almacen-contratos.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JS_WEB_DIR = path.join(__dirname, '../src/web/js');
const leerJsWeb = nombre => fs.readFileSync(path.join(JS_WEB_DIR, nombre), 'utf-8');

/**
 * Valor de una constante de texto declarada en el código fuente.
 * @param {string} codigo
 * @param {string} constante
 * @returns {string|null} El valor, o null si no está declarada
 */
function valorConstante(codigo, constante) {
  const declaracion = codigo.match(new RegExp(`const ${constante} = '([^']*)';`));
  return declaracion ? declaracion[1] : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Datos de prueba
// ─────────────────────────────────────────────────────────────────────────────

const TROZO_PRUEBA = 3;
const ENTRADA_2026 = Object.freeze({ anio: '2026', archivo: '2026.json' });

/**
 * Crea un contrato normalizado de prueba, con todos los campos que usa la web.
 * @param {number} n - Número de contrato (define su id)
 * @param {object} [cambios] - Campos que sustituyen a los de por defecto
 * @returns {object}
 */
function contrato(n, cambios = {}) {
  return {
    id: `id-${n}`,
    expediente: `EXP-${n}`,
    objeto: `Objeto ${n}`,
    tipo: 'Servicios',
    procedimiento: 'Abierto',
    estado: 'adjudicado',
    organismo: 'Consejería de Prueba',
    categoria_organismo: 'consejeria',
    importe: 1000 * n,
    adjudicatario: `Empresa ${n}`,
    nif_adjudicatario: `A0000000${n}`,
    fecha_publicacion: '2026-05-01',
    es_ute: true,
    miembros_ute: ['Miembro A', 'Miembro B'],
    entity_id: `ent-${n}`,
    importe_iva: 1210 * n,
    estado_xml: 'ADJ',
    fecha_adjudicacion: '2026-06-01',
    fecha_formalizacion: '2026-07-01',
    url_origen: `https://contrataciondelestado.es/contrato/${n}`,
    fuente: FUENTE.PLACSP,
    num_ofertas: 3,
    ted_publication_number: `${n}-2026`,
    criterios_adjudicacion: 'Precio',
    ...cambios,
  };
}

const contratos = n => Array.from({ length: n }, (_, i) => contrato(i + 1));
const fichero = (resultado, ruta) => resultado.ficheros.find(f => f.ruta === ruta);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: reparto en listado y trozos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: reparto de un año en listado y trozos de detalle');

{
  const lote = contratos(7);
  const resultado = datosWebDeArchivo(ENTRADA_2026, lote, TROZO_PRUEBA);
  const listado = fichero(resultado, resultado.entradaIndice.archivo).contenido;
  const trozos = resultado.entradaIndice.detalle.map(ruta => fichero(resultado, ruta).contenido);

  assertDeep('El listado tiene cada id una vez y en el orden original',
    listado.map(c => c.id), lote.map(c => c.id));
  assert('7 contratos con trozos de 3 dan 3 trozos', trozos.length, 3);
  assertDeep('Cada id está en un solo trozo',
    trozos.flatMap(t => Object.keys(t)).sort(), lote.map(c => c.id).sort());
  assertDeep('El trozo k tiene los ids de las posiciones [3k, 3k+3)',
    trozos.map(t => Object.keys(t)), [['id-1', 'id-2', 'id-3'], ['id-4', 'id-5', 'id-6'], ['id-7']]);

  console.log('\n📋 Tests: índice');
  assertDeep('Las rutas del índice son las de los ficheros generados',
    [resultado.entradaIndice.archivo, ...resultado.entradaIndice.detalle],
    resultado.ficheros.map(f => f.ruta));
  assert('La entrada del índice cuenta los contratos', resultado.entradaIndice.total, 7);
  assert('La entrada del índice conserva el año', resultado.entradaIndice.anio, '2026');

  const otro = datosWebDeArchivo({ anio: '2025', archivo: '2025.json' }, contratos(2), TROZO_PRUEBA);
  const indice = indiceWeb([resultado.entradaIndice, otro.entradaIndice], TROZO_PRUEBA);
  assert('El índice suma los totales', indice.total, 9);
  assert('El índice indica el tamaño de trozo', indice.tamanoTrozo, TROZO_PRUEBA);
  assertDeep('El índice conserva el orden de los años', indice.archivos.map(a => a.anio), ['2026', '2025']);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: compactado
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: compactado');

{
  const compacto = compactar(
    contrato(1, { importe: null, tipo: undefined, es_ute: false, miembros_ute: [], objeto: '', num_ofertas: 0 }),
    [...CAMPOS_LISTADO, ...CAMPOS_DETALLE]);
  assert('null no se publica', 'importe' in compacto, false);
  assert('undefined no se publica', 'tipo' in compacto, false);
  assert('false no se publica', 'es_ute' in compacto, false);
  assert('La lista vacía no se publica', 'miembros_ute' in compacto, false);
  assert('El texto vacío se conserva', compacto.objeto, '');
  assert('El 0 se conserva', compacto.num_ofertas, 0);

  const sinDetalle = datosWebDeArchivo(ENTRADA_2026, [{ id: 'solo-id', expediente: 'X' }], TROZO_PRUEBA);
  assertDeep('Un contrato sin campos de detalle tiene su entrada vacía',
    fichero(sinDetalle, sinDetalle.entradaIndice.detalle[0]).contenido, { 'solo-id': {} });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: indicador TED
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: indicador TED del listado');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  const sinTed = { ted_publication_number: null, fuente: FUENTE.PLACSP };
  assert('Con número de publicación TED, ted es true', listadoDe({ ...sinTed, ted_publication_number: '1-2026' }).ted, true);
  assert('Con fuente TED, ted es true', listadoDe({ ...sinTed, fuente: FUENTE.TED }).ted, true);
  assert('En otro caso, ted no aparece', 'ted' in listadoDe(sinTed), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: nombre original del adjudicatario
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: nombre original del listado');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  assert('Si difiere del adjudicatario, se publica',
    listadoDe({ adjudicatario: 'Nombre Canónico SL', adjudicatario_original: 'Nombre Original SL' }).adjudicatario_original,
    'Nombre Original SL');
  assert('Si coincide con el adjudicatario, no aparece',
    'adjudicatario_original' in listadoDe({ adjudicatario: 'Empresa 1', adjudicatario_original: 'Empresa 1' }), false);
  assert('Si el contrato no lo tiene, no aparece',
    'adjudicatario_original' in listadoDe({ adjudicatario_original: undefined }), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: sin fecha y datos incorrectos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: contratos sin fecha y datos incorrectos');

{
  const resultado = datosWebDeArchivo({ anio: null, archivo: ARCHIVO_SIN_FECHA }, contratos(2), TROZO_PRUEBA);
  assert('El listado de los contratos sin fecha tiene su nombre', resultado.entradaIndice.archivo, `listado/${ARCHIVO_SIN_FECHA}`);
  assertDeep('Su detalle tiene su nombre', resultado.entradaIndice.detalle, ['detalle/sin-fecha-000.json']);
  assert('nombreTrozo numera con ceros a la izquierda', nombreTrozo('2026.json', 12), 'detalle/2026-012.json');

  assert('Un contrato sin id lanza error',
    (() => { try { datosWebDeArchivo(ENTRADA_2026, [contrato(1, { id: null })]); } catch { return true; } return false; })(), true);
  assert('Un id repetido lanza error',
    (() => { try { datosWebDeArchivo(ENTRADA_2026, [contrato(1), contrato(1)]); } catch { return true; } return false; })(), true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: la web no pierde ningún campo
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: ningún campo que use la web se queda fuera');

{
  const publicados = new Set([...CAMPOS_LISTADO, ...Object.keys(DERIVADOS_LISTADO), ...CAMPOS_DETALLE]);
  // En el código de la web, el contrato siempre se llama `c`
  const CAMPO_DE_CONTRATO = /\bc\.([a-z_]+)/g;

  for (const nombre of ['app.js', 'ranking.js']) {
    const usados = new Set([...leerJsWeb(nombre).matchAll(CAMPO_DE_CONTRATO)].map(m => m[1]));
    assert(`${nombre}: se encuentran campos de contrato (el test no pasa en vacío)`,
      CAMPOS_LISTADO.some(campo => usados.has(campo)), true);
    assertDeep(`${nombre}: todos los campos que usa se publican`,
      [...usados].filter(campo => !publicados.has(campo)), []);
  }

  const usadosEnTotal = new Set(['app.js', 'ranking.js']
    .flatMap(nombre => [...leerJsWeb(nombre).matchAll(CAMPO_DE_CONTRATO)].map(m => m[1])));
  assert('Se encuentran campos del detalle en la web', CAMPOS_DETALLE.some(campo => usadosEnTotal.has(campo)), true);

  const columnasCsv = leerJsWeb('app.js').match(/const CAMPOS_CSV = Object\.freeze\(\[([^\]]*)\]\)/);
  assert('Se encuentran las columnas del CSV en app.js', columnasCsv !== null, true);
  assertDeep('Todas las columnas del CSV se publican',
    [...columnasCsv[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(campo => !publicados.has(campo)), []);

  const completo = contrato(1);
  const resultado = datosWebDeArchivo(ENTRADA_2026, [completo], TROZO_PRUEBA);
  const [listado] = fichero(resultado, resultado.entradaIndice.archivo).contenido;
  const detalle = fichero(resultado, resultado.entradaIndice.detalle[0]).contenido[completo.id];
  const fusionado = { ...listado, ...detalle };
  assertDeep('Listado y detalle fusionados devuelven los valores del contrato',
    [...CAMPOS_LISTADO, ...CAMPOS_DETALLE].map(campo => fusionado[campo]),
    [...CAMPOS_LISTADO, ...CAMPOS_DETALLE].map(campo => completo[campo]));
}

console.log('\n📋 Tests: configuración');

assertDeep('Ningún campo está a la vez en el listado y en el detalle',
  CAMPOS_LISTADO.filter(campo => CAMPOS_DETALLE.includes(campo)), []);

console.log('\n📋 Tests: ruta de los datos en la web (src/web/js/datos.js)');

// datos.js lleva la ruta con barra final; la librería, sin ella
assert('RUTA_DATOS_WEB de datos.js coincide con la de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'RUTA_DATOS_WEB'), `${RUTA_DATOS_WEB}/`);

terminar();
