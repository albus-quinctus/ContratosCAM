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
  RUTA_DATOS_WEB, CAMPOS_LISTADO, DERIVADOS_LISTADO, CAMPOS_DETALLE, DERIVADOS_DETALLE,
  compactar, nombreTrozo, datosWebDeArchivo, indiceWeb, repartoLotes,
} from './lib/datos-web.js';
import { claveEmpresa } from './lib/entity-resolver.js';
import { sumarImportes } from './lib/importes.js';
import { AVISO_IMPORTE } from './lib/marcas-importe.js';
import { CASO_DUPLICADO, CASOS_DUPLICADO } from './lib/duplicados.js';
import { PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { TIPOS_VALIDOS } from './lib/tipos.js';
import { ARCHIVO_SIN_FECHA } from './lib/almacen-contratos.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JS_WEB_DIR = path.join(__dirname, '../src/web/js');
const LOCALES_DIR = path.join(__dirname, '../src/web/locales');
const SOBRE_HTML = path.join(__dirname, '../src/web/sobre.html');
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
    valor_estimado: 1000 * n,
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
// Tests: reparto de los lotes
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: importes (scripts/lib/importes.js)');

{
  assert('sumarImportes suma los importes conocidos', sumarImportes([1, null, 2]), 3);
  assert('sumarImportes sin ningún importe conocido da null', sumarImportes([null, null]), null);
  assert('sumarImportes de una lista vacía da null', sumarImportes([]), null);
  assert('sumarImportes redondea a céntimos', sumarImportes([0.1, 0.2]), 0.3);
}

console.log('\n📋 Tests: reparto de los lotes entre empresas');

{
  const PROPIA = Object.freeze({ adjudicatario: 'Propia, S.A.', nif_adjudicatario: 'A11111111' });
  const OTRA = Object.freeze({ adjudicatario: 'Otra, S.L.', nif_adjudicatario: 'B22222222' });
  const TERCERA = Object.freeze({ adjudicatario: 'Tercera, S.L.', nif_adjudicatario: 'B33333333' });
  const UTE = Object.freeze({ adjudicatario: 'UTE ALFA, S.A. - BETA, S.L.', nif_adjudicatario: 'U44444444' });
  const lote = (numero, empresa, importe) => ({ lote: numero, ...empresa, importe });
  const conLotes = (lotes, cambios = {}) => contrato(1, { ...PROPIA, lotes, ...cambios });
  const listadoDe = c => compactar(c, CAMPOS_LISTADO, DERIVADOS_LISTADO);

  assert('Sin lotes no hay reparto', repartoLotes(contrato(1)), null);
  assert('Sin adjudicatario no hay reparto',
    repartoLotes(conLotes([lote(1, PROPIA, 5), lote(2, OTRA, 5)], { adjudicatario: null })), null);
  assert('Varios lotes de la misma empresa no hacen reparto',
    repartoLotes(conLotes([lote(1, PROPIA, 5), lote(2, PROPIA, 7)])), null);
  assert('Si ningún lote es de la empresa del contrato no hay reparto',
    repartoLotes(conLotes([lote(1, OTRA, 5), lote(2, TERCERA, 7)])), null);

  assertDeep('Dos empresas: cada una con el importe de sus lotes',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 40.5)])),
    { importe_propio: 100, otros: [{ adjudicatario: OTRA.adjudicatario, nif_adjudicatario: OTRA.nif_adjudicatario, importe: 40.5 }] });
  assertDeep('Dos lotes de otra empresa son una entrada con la suma y las otras salen por orden de aparición',
    repartoLotes(conLotes([lote(1, OTRA, 10), lote(2, PROPIA, 100), lote(3, TERCERA, 1), lote(4, OTRA, 20)])).otros
      .map(e => [e.adjudicatario, e.importe]),
    [[OTRA.adjudicatario, 30], [TERCERA.adjudicatario, 1]]);
  assertDeep('El lote de la empresa del contrato no tiene por qué ser el primero',
    repartoLotes(conLotes([lote(1, OTRA, 10), lote(2, PROPIA, 100)])).importe_propio, 100);

  const todosNulos = repartoLotes(conLotes([lote(1, PROPIA, null), lote(2, OTRA, null)]));
  assert('Con todos los importes nulos no hay importe_propio', 'importe_propio' in todosNulos, false);
  assert('Con todos los importes nulos la otra empresa no lleva importe', 'importe' in todosNulos.otros[0], false);
  const algunosNulos = repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, PROPIA, null), lote(3, OTRA, 5), lote(4, OTRA, null)]));
  assert('Con algunos importes nulos se suman solo los conocidos (propia)', algunosNulos.importe_propio, 100);
  assert('Con algunos importes nulos se suman solo los conocidos (otra)', algunosNulos.otros[0].importe, 5);

  const sinNif = { adjudicatario: 'PROPIA SA' };
  assertDeep('Un lote sin NIF con el mismo nombre normalizado es de la empresa del contrato',
    repartoLotes(conLotes([lote(1, sinNif, 100), lote(2, OTRA, 40)], { adjudicatario: 'Propia, S.A.' })).importe_propio, 100);

  assert('Un lote repetido exactamente (mismo número, empresa e importe) cuenta una vez',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 40), lote(2, OTRA, 40)])).otros[0].importe, 40);
  assert('El mismo importe en otro lote se suma',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 40), lote(3, OTRA, 40)])).otros[0].importe, 80);
  assert('Sin número de lote no se quita ninguna repetición',
    repartoLotes(conLotes([lote(null, PROPIA, 100), lote(null, OTRA, 40), lote(null, OTRA, 40)])).otros[0].importe, 80);

  assertDeep('Los lotes sin adjudicatario se ignoran',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, { adjudicatario: null }, 9), lote(3, OTRA, 40)])).otros
      .map(e => e.adjudicatario),
    [OTRA.adjudicatario]);
  assert('Si solo queda una empresa con adjudicatario no hay reparto',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, { adjudicatario: null }, 9)])), null);

  const [ute] = repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, UTE, 40)])).otros;
  assert('Otra empresa con NIF de UTE se marca como UTE', ute.es_ute, true);
  assertDeep('Se publican los miembros de la UTE', ute.miembros_ute, ['ALFA, S.A.', 'BETA, S.L.']);
  assert('Una empresa que no es UTE no lleva es_ute',
    'es_ute' in repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 40)])).otros[0], false);

  const sinNumero = (empresas, cambios) => repartoLotes(conLotes(
    empresas.map(([empresa, importe]) => lote(null, empresa, importe)), cambios,
  ));
  assert('Lotes sin número que suman más que el importe repiten la adjudicación: no se reparte',
    sinNumero([[PROPIA, 100], [OTRA, 100]], { importe: 100 }), null);
  assert('Lotes sin número que caben en el importe se reparten',
    sinNumero([[PROPIA, 60], [OTRA, 40]], { importe: 100 }).importe_propio, 60);
  assert('Sin importe del contrato no se puede saber si repiten: se reparte',
    sinNumero([[PROPIA, 100], [OTRA, 100]], { importe: null }).importe_propio, 100);
  assert('Con número de lote se reparte aunque sumen más que el importe',
    repartoLotes(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 100)], { importe: 100 })).importe_propio, 100);
  assert('Un lote sin número de un socio de la UTE no se reparte',
    sinNumero([[PROPIA, null], [OTRA, null]], { miembros_ute: ['OTRA SL', 'Tercera, S.L.'] }), null);
  assert('Con número de lote el socio de la UTE se reparte',
    repartoLotes(conLotes([lote(1, PROPIA, 5), lote(2, OTRA, 5)], { miembros_ute: [OTRA.adjudicatario] }))
      .otros.length, 1);

  assert('El listado de un contrato con reparto lo incluye',
    listadoDe(conLotes([lote(1, PROPIA, 100), lote(2, OTRA, 40)])).reparto_lotes.otros.length, 1);
  assert('El listado de un contrato sin reparto no lleva reparto_lotes',
    'reparto_lotes' in listadoDe(conLotes([lote(1, PROPIA, 100)])), false);
  assert('El detalle no lleva reparto_lotes ni lotes',
    CAMPOS_DETALLE.some(campo => ['reparto_lotes', 'lotes'].includes(campo)), false);
}

console.log('\n📋 Tests: la normalización de nombres del ranking es la de claveEmpresa');

{
  // ranking.js (código de navegador) no puede importar el módulo: se evalúa su función
  const declaracion = leerJsWeb('ranking.js').match(/function claveNombre\(nombre\) \{[\s\S]*?\n\}/);
  assert('Se encuentra claveNombre en ranking.js', declaracion !== null, true);
  const claveNombre = new Function(`${declaracion[0]}; return claveNombre;`)();
  for (const nombre of ['RECIO, S.L.', 'Recio S.L.', 'Ñandú  Médica; S.A.', '  UTE  Alfa-Beta ', 'Acción.Verde']) {
    assert(`claveNombre y claveEmpresa coinciden con «${nombre}»`, claveNombre(nombre), claveEmpresa(nombre));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: marcas de importe
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: marcas de importe del listado');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  const normal = listadoDe();
  assertDeep('Un contrato normal no lleva marcas',
    ['acuerdo_marco', 'avisos_importe', 'fuera_de_totales'].filter(campo => campo in normal), []);
  assert('Un acuerdo marco lleva acuerdo_marco',
    listadoDe({ objeto: 'Acuerdo marco de suministro de papel' }).acuerdo_marco, true);
  const escala = listadoDe({ importe: 100000000, valor_estimado: 1000000 });
  assertDeep('Un error de escala lleva su aviso', escala.avisos_importe, [AVISO_IMPORTE.ERROR_ESCALA]);
  assert('Un error de escala queda fuera de las sumas', escala.fuera_de_totales, true);
  const simbolico = listadoDe({ importe: 1, valor_estimado: null });
  assertDeep('Un importe simbólico lleva su aviso', simbolico.avisos_importe, [AVISO_IMPORTE.SIMBOLICO]);
  assert('Un importe simbólico se suma', 'fuera_de_totales' in simbolico, false);
  assert('El importe publicado no cambia', escala.importe, 100000000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: sin fecha y datos incorrectos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: copias de otra publicación');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  const copia = listadoDe({ duplicado_de: 'id-2', caso_duplicado: CASO_DUPLICADO.COPIA_EXACTA });
  assert('Una copia lleva duplicado_de', copia.duplicado_de, 'id-2');
  assert('…su caso', copia.caso_duplicado, CASO_DUPLICADO.COPIA_EXACTA);
  assert('…y queda fuera de las sumas', copia.fuera_de_totales, true);
  assert('…sin cambiar su importe', copia.importe, 1000);
  assert('Un contrato que no es copia no lleva duplicado_de', 'duplicado_de' in listadoDe(), false);

  const publicaciones = [{ id: 'id-2', fecha_publicacion: '2026-05-01', url_origen: 'https://example.org/2' }];
  const resultado = datosWebDeArchivo(ENTRADA_2026, [contrato(1, { otras_publicaciones: publicaciones })], TROZO_PRUEBA);
  assertDeep('Las demás publicaciones van en el detalle',
    fichero(resultado, resultado.entradaIndice.detalle[0]).contenido['id-1'].otras_publicaciones, publicaciones);

  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: casosDuplicado == casos que no suman`,
      Object.keys(locale.casosDuplicado), CASOS_DUPLICADO.filter(c => !c.cuentaEnTotales).map(c => c.caso));
  }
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
  const publicados = new Set([
    ...CAMPOS_LISTADO, ...Object.keys(DERIVADOS_LISTADO), ...CAMPOS_DETALLE, ...Object.keys(DERIVADOS_DETALLE),
  ]);
  // En el código de la web, el contrato siempre se llama `c`
  const CAMPO_DE_CONTRATO = /\bc\.([a-z_]+)/g;

  for (const nombre of ['app.js', 'ranking.js']) {
    const usados = new Set([...leerJsWeb(nombre).matchAll(CAMPO_DE_CONTRATO)].map(m => m[1]));
    assert(`${nombre}: se encuentran campos de contrato (el test no pasa en vacío)`,
      CAMPOS_LISTADO.some(campo => usados.has(campo)), true);
    assertDeep(`${nombre}: todos los campos que usa se publican`,
      [...usados].filter(campo => !publicados.has(campo)), []);
  }

  // Las utilidades de importes de datos.js (el resto del archivo llama `c` a otras cosas)
  const importesDatosJs = leerJsWeb('datos.js').split('// Importes: qué se suma')[1].split(' * Valores elegidos')[0];
  const usadosEnImportes = new Set([...importesDatosJs.matchAll(CAMPO_DE_CONTRATO)].map(m => m[1]));
  assert('datos.js: las utilidades de importes leen campos de contrato', usadosEnImportes.has('importe'), true);
  assertDeep('datos.js: todos los campos que leen las utilidades de importes se publican',
    [...usadosEnImportes].filter(campo => !publicados.has(campo)), []);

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

console.log('\n📋 Tests: etiquetas de tipo y procedimiento (src/web/locales)');

for (const idioma of ['es', 'en']) {
  const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
  assertDeep(`locales/${idioma}.json: tipos == TIPOS_VALIDOS de lib/tipos.js`,
    Object.keys(locale.tipos).sort(), [...TIPOS_VALIDOS].sort());
  assertDeep(`locales/${idioma}.json: procedimientos == PROCEDIMIENTO de lib/procedimientos.js`,
    Object.keys(locale.procedimientos).sort(), [...PROCEDIMIENTOS_VALIDOS].sort());
}

console.log('\n📋 Tests: marcas de importe en la web (locales y sobre.html)');

/**
 * Texto de una clave de traducción, aceptando sus formas de plural.
 * @param {object} locale
 * @param {string} clave - Clave con puntos (p. ej. 'notas.techo')
 * @returns {string|undefined}
 */
function textoDeClave(locale, clave) {
  const partes = clave.split('.');
  const ultima = partes.pop();
  const nodo = partes.reduce((n, parte) => (n ? n[parte] : undefined), locale);
  return nodo ? (nodo[ultima] ?? nodo[`${ultima}_other`]) : undefined;
}

{
  const AVISOS = Object.values(AVISO_IMPORTE);
  // Claves de traducción con nombre en las utilidades compartidas de la web
  // (los prefijos como 'avisosImporte.' se comprueban aparte, con AVISO_IMPORTE)
  const CLAVE_LITERAL = /(?:clave|etiqueta): '([a-zA-Z.]*[a-zA-Z])'|\bt\('([a-zA-Z.]*[a-zA-Z])'/g;
  const clavesUsadas = ['datos.js', 'presentacion.js']
    .flatMap(nombre => [...leerJsWeb(nombre).matchAll(CLAVE_LITERAL)].map(m => m[1] || m[2]));
  assert('Se encuentran las claves de traducción de datos.js y presentacion.js',
    clavesUsadas.includes('notas.comoLeer'), true);

  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: avisosImporte == AVISO_IMPORTE de lib/marcas-importe.js`,
      Object.keys(locale.avisosImporte).sort(), [...AVISOS].sort());
    assertDeep(`locales/${idioma}.json: sobre.avisosTexto explica cada AVISO_IMPORTE`,
      Object.keys(locale.sobre.avisosTexto).sort(), [...AVISOS].sort());
    assertDeep(`locales/${idioma}.json: existen las claves que usan datos.js y presentacion.js`,
      clavesUsadas.filter(clave => !textoDeClave(locale, clave)), []);
  }

  // Cada marca enlaza a un ancla de sobre.html que la explica
  const datosJs = leerJsWeb('datos.js');
  const sobre = fs.readFileSync(SOBRE_HTML, 'utf-8');
  const anclas = new Set([...sobre.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  assert('datos.js enlaza a sobre.html', valorConstante(datosJs, 'PAGINA_CIFRAS'), 'sobre.html');
  const prefijo = valorConstante(datosJs, 'PREFIJO_ANCLA_AVISO');
  assertDeep('sobre.html tiene el ancla de «Cómo leer las cifras», la de acuerdo marco, la de duplicados y una por aviso',
    [valorConstante(datosJs, 'ANCLA_COMO_LEER_CIFRAS'), valorConstante(datosJs, 'ANCLA_ACUERDO_MARCO'),
      valorConstante(datosJs, 'ANCLA_DUPLICADOS'),
      ...AVISOS.map(aviso => prefijo + aviso)].filter(ancla => !anclas.has(ancla)), []);
}

terminar();
