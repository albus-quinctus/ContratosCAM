/**
 * scripts/_qa-datos-web.js
 *
 * Suite de tests de los datos que publica la web (scripts/lib/datos-web.js):
 * reparto de cada año en listado por columnas, objetos y trozos de detalle,
 * formato compactado, índice, resúmenes de la portada y del ranking, completitud, avisos de fecha, y que la web no usa ningún campo que se haya
 * quedado fuera.
 *
 * Uso: node scripts/_qa-datos-web.js
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import {
  RUTA_DATOS_WEB, CAMPOS_LISTADO, DERIVADOS_LISTADO, CAMPOS_DETALLE, DERIVADOS_DETALLE,
  compactar, nombreTrozo, datosWebDeArchivo, indiceWeb, repartoLotes, primeraFechaMenor,
  ANIOS_POR_DEFECTO, ARCHIVO_RESUMEN, VERSION_RESUMEN, resumenPortada,
  ARCHIVO_COMPLETITUD, VERSION_COMPLETITUD, completitudWeb, AVISO_FECHA, avisosFecha,
  CAMPOS_TABLA_COMPLETITUD, CAMPOS_PENDIENTES_RECARGA,
  CAMPOS_APARTE, COLUMNAS_CON_DICCIONARIO, VERSION_LISTADO, columnar, rutaObjeto,
  ARCHIVO_RESUMEN_RANKING, VERSION_RESUMEN_RANKING, resumenRankingWeb,
  DIR_ORGANISMOS, ARCHIVO_INDICE_ORGANISMOS, VERSION_ORGANISMOS,
  DIR_AYUNTAMIENTOS, ARCHIVO_INDICE_AYUNTAMIENTOS, VERSION_AYUNTAMIENTOS,
  RUTA_DESCARGAS, ARCHIVO_INDICE_DESCARGAS, VERSION_DESCARGAS, csvDeArchivo, indiceDescargas,
  anotarEmpresasDeLotes, DIR_CSV_ORGANISMOS, DIR_CSV_AYUNTAMIENTOS,
} from './lib/datos-web.js';
import { EntityResolver } from './lib/entity-resolver.js';
import { UNIDAD_DURACION } from './lib/duracion.js';
import { RUTA_FEEDS, DIR_FEEDS_ORGANISMOS, DIR_FEEDS_EMPRESAS, DIR_FEEDS_AYUNTAMIENTOS, ARCHIVO_INDICE_FEEDS, VERSION_FEEDS, ARCHIVO_FEED_GLOBAL } from './lib/feeds-web.js';
import { CalculosCAM, RankingCAM, Comun } from './lib/calculos-web.js';
import { buscarNifsEnCarpeta } from './lib/privacidad.js';
import { nifsSinEnmascarar } from './lib/enmascarar-nif.js';
import { claveEmpresa } from './lib/entity-resolver.js';
import { sumarImportes } from './lib/importes.js';
import { AVISO_IMPORTE } from './lib/marcas-importe.js';
import { CASO_DUPLICADO, CASOS_DUPLICADO } from './lib/duplicados.js';
import { PROCEDIMIENTO, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { TIPOS_VALIDOS } from './lib/tipos.js';
import { ESTADO, ESTADOS_ABIERTOS, ESTADOS_VALIDOS } from './lib/estados.js';
import { RESULTADO } from './lib/resultados.js';
import { ARCHIVO_SIN_FECHA } from './lib/almacen-contratos.js';
import { calcularCompletitud, calcularAdjudicadosSinNif } from './lib/completitud.js';
import { ORIGEN_FECHA_PUBLICACION } from './lib/origen-campos.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JS_WEB_DIR = path.join(__dirname, '../src/web/js');
const LOCALES_DIR = path.join(__dirname, '../src/web/locales');
const METODOLOGIA_HTML = path.join(__dirname, '../src/web/datos.html');
const PLANTILLAS_ISSUE_DIR = path.join(__dirname, '../.github/ISSUE_TEMPLATE');
const leerJsWeb = nombre => fs.readFileSync(path.join(JS_WEB_DIR, nombre), 'utf-8');

/**
 * Valor de una constante numérica declarada en el código fuente.
 * @param {string} codigo
 * @param {string} constante
 * @returns {number|null} El valor, o null si no está declarada
 */
function numeroConstante(codigo, constante) {
  const declaracion = codigo.match(new RegExp(`const ${constante} = (\\d+);`));
  return declaracion ? Number(declaracion[1]) : null;
}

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

// ─────────────────────────────────────────────────────────────────────────────
// Datos de prueba
// ─────────────────────────────────────────────────────────────────────────────

const TROZO_PRUEBA = 3;
const ENTRADA_2026 = Object.freeze({ anio: '2026', archivo: '2026.json' });
// Cambios de un contrato que quedó desierto y no tiene adjudicatario
const DESIERTO_SIN_EMPRESA = Object.freeze({
  adjudicatario: null, nif_adjudicatario: null, resultado: RESULTADO.DESIERTO,
});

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

/** Los contratos del listado tal como los reconstruye la web, con su objeto. */
function leerListado(resultado) {
  const [listado, objetos] = [resultado.entradaIndice.archivo, resultado.entradaIndice.objeto]
    .map(ruta => fichero(resultado, ruta).contenido);
  // Como llegan al navegador: de un JSON
  const copia = datos => JSON.parse(JSON.stringify(datos));
  return CalculosCAM.completarFilas(CalculosCAM.filasDeColumnas(copia(listado)), copia(objetos));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: reparto en listado y trozos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: reparto de un año en listado y trozos de detalle');

{
  const lote = contratos(7);
  const resultado = datosWebDeArchivo(ENTRADA_2026, lote, TROZO_PRUEBA);
  const listado = leerListado(resultado);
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
    [resultado.entradaIndice.archivo, resultado.entradaIndice.objeto, ...resultado.entradaIndice.detalle],
    resultado.ficheros.map(f => f.ruta));
  assert('La entrada del índice cuenta los contratos', resultado.entradaIndice.total, 7);
  assert('La entrada del índice conserva el año', resultado.entradaIndice.anio, '2026');
  assert('Los objetos tienen su ruta', resultado.entradaIndice.objeto, rutaObjeto('2026.json'));

  const otro = datosWebDeArchivo({ anio: '2025', archivo: '2025.json' }, contratos(2), TROZO_PRUEBA);
  const indice = indiceWeb([resultado.entradaIndice, otro.entradaIndice], TROZO_PRUEBA);
  assert('El índice suma los totales', indice.total, 9);
  assert('El índice indica el tamaño de trozo', indice.tamanoTrozo, TROZO_PRUEBA);
  assertDeep('El índice conserva el orden de los años', indice.archivos.map(a => a.anio), ['2026', '2025']);
}

console.log('\n📋 Tests: listado por columnas y objetos aparte');

{
  const lote = [contrato(1), contrato(2, { organismo: 'Otro', tipo: null }), contrato(3)];
  const resultado = datosWebDeArchivo(ENTRADA_2026, lote, TROZO_PRUEBA);
  const listado = fichero(resultado, resultado.entradaIndice.archivo).contenido;
  const objetos = fichero(resultado, resultado.entradaIndice.objeto).contenido;

  assertDeep('Los dos ficheros llevan versión, marca y total', [listado, objetos].map(d => [d.version, d.marca, d.total]),
    Array(2).fill([VERSION_LISTADO, resultado.entradaIndice.marca, lote.length]));
  assertDeep('Los campos aparte no van en el listado',
    CAMPOS_APARTE.filter(campo => campo in listado.columnas), []);
  assertDeep('El fichero de objetos solo lleva los campos aparte', Object.keys(objetos.columnas), [...CAMPOS_APARTE]);
  assertDeep('Los campos con diccionario tienen el suyo',
    Object.keys(listado.diccionarios).sort(), [...COLUMNAS_CON_DICCIONARIO].sort());
  assertDeep('Una columna con diccionario lleva posiciones, y null si no consta',
    [listado.columnas.organismo, listado.diccionarios.organismo, listado.columnas.tipo],
    [[0, 1, 0], ['Consejería de Prueba', 'Otro'], [0, null, 0]]);
  // El objeto llega después, así que el orden de las claves no es el mismo
  const conClavesEnOrden = filas => filas.map(fila => Object.entries(fila).sort(([a], [b]) => a.localeCompare(b)));
  assertDeep('La web reconstruye los contratos del listado, sin los campos que no constan',
    conClavesEnOrden(leerListado(resultado)), conClavesEnOrden(resultado.filas));
  assert('Un campo null no se pone en el contrato reconstruido', 'tipo' in leerListado(resultado)[1], false);
  assert('Si cambia un objeto, cambia la marca',
    datosWebDeArchivo(ENTRADA_2026, [contrato(1, { objeto: 'Otro objeto' })]).entradaIndice.marca
      === datosWebDeArchivo(ENTRADA_2026, [contrato(1)]).entradaIndice.marca, false);
  assert('Los NIF de persona física se siguen detectando en las columnas',
    nifsSinEnmascarar(columnar([{ nif_adjudicatario: '12345678Z' }], ['nif_adjudicatario'])).length, 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: años por defecto y resumen de la portada
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: años por defecto del índice');

{
  const entrada = anio => ({ anio, archivo: `listado/${anio || 'sin-fecha'}.json`, total: 1, detalle: [] });
  const indice = indiceWeb([entrada(null), entrada('2026'), entrada('2025'), entrada('2024')]);
  assert('Se cargan por defecto ANIOS_POR_DEFECTO años', indice.porDefecto.length, ANIOS_POR_DEFECTO);
  assertDeep('Son los primeros con año, sin contar los contratos sin fecha',
    indice.porDefecto, ['listado/2026.json', 'listado/2025.json']);
  assertDeep('Con menos años se cargan los que haya',
    indiceWeb([entrada('2026'), entrada(null)]).porDefecto, ['listado/2026.json']);
}

console.log('\n📋 Tests: resumen de la portada');

{
  const GENERADO_EN = '2026-12-21T16:00:00.000Z';
  const propio = contrato(1, {
    organismo: 'Organismo A', adjudicatario: 'Alfa', entity_id: 'alfa', importe: 500,
    fecha_publicacion: '2026-03-10', tipo: 'Obras',
  });
  const marco = contrato(2, {
    organismo: 'Organismo A', adjudicatario: 'Beta', entity_id: 'beta', importe: 9000,
    objeto: 'Acuerdo marco de papel', fecha_publicacion: '2026-03-20', tipo: null, procedimiento: null,
  });
  const antiguo = contrato(3, {
    organismo: 'Organismo B', adjudicatario: 'Alfa', entity_id: 'alfa', importe: 300,
    fecha_publicacion: '2025-07-01',
  });
  // Fecha posterior a la de los datos: error de la fuente
  const futuro = contrato(4, {
    organismo: 'Organismo A', adjudicatario: null, entity_id: null, importe: null,
    fecha_publicacion: '2026-12-30',
  });
  const relleno = Array.from({ length: CalculosCAM.TAMANO_PAGINA }, (_, i) => contrato(100 + i, {
    organismo: 'Organismo B', adjudicatario: null, entity_id: null, importe: null, fecha_publicacion: '2025-01-15',
  }));
  const listadoDe = lista => lista.map(c => compactar(c, CAMPOS_LISTADO, DERIVADOS_LISTADO));
  const listados = [
    { archivo: 'listado/2026.json', marca: 'm2026', contratos: listadoDe([propio, marco, futuro]) },
    { archivo: 'listado/2025.json', marca: 'm2025', contratos: listadoDe([antiguo, ...relleno]) },
  ];
  const todos = listados.flatMap(l => l.contratos);
  const resumen = resumenPortada(listados, GENERADO_EN, CalculosCAM);
  const total = 4 + relleno.length;

  assert('Lleva la versión del formato', resumen.version, VERSION_RESUMEN);
  assertDeep('Lleva los listados que resume', resumen.archivos, ['listado/2026.json', 'listado/2025.json']);
  assertDeep('Lleva la marca de cada uno', resumen.marcas, ['m2026', 'm2025']);
  assertDeep('Cifras: total, importes, organismos y adjudicatarios', resumen.cifras, {
    total,
    importes: {
      adjudicado: 800, enLicitacion: 0, cerradosSinAdjudicatario: 0, techo: 9000, acuerdosMarco: 1, anulados: 0,
      sinAdjudicacion: 0, sinImporte: 1 + relleno.length, fueraDeTotales: 0, duplicados: 0,
    },
    organismos: 2,
    adjudicatarios: 2,
  });
  assertDeep('Periodo del año más reciente sin pasar de la fecha de los datos',
    resumen.periodo, { anio: 2026, corte: '2026-12-21', actual: 2 });
  assertDeep('Concentración sin contar los acuerdos marco', resumen.concentracion, { numero: 1, cuota: 1 });
  assertDeep('Tipos por código, en orden de primera aparición', resumen.graficas.tipos,
    [['Obras', 1], [null, 1], ['Servicios', 1 + 1 + relleno.length]]);
  assertDeep('Organismos de más a menos contratos', resumen.graficas.organismos,
    [['Organismo B', 1 + relleno.length], ['Organismo A', 3]]);
  assertDeep('Meses en orden cronológico', resumen.graficas.meses,
    [['2025-01', relleno.length], ['2025-07', 1], ['2026-03', 2], ['2026-12', 1]]);
  assertDeep('Procedimientos por código', resumen.graficas.procedimientos,
    [['Abierto', total - 1], [null, 1]]);
  assert('La primera página tiene TAMANO_PAGINA contratos', resumen.primeraPagina.length, CalculosCAM.TAMANO_PAGINA);
  assertDeep('Va de la publicación más reciente a la más antigua',
    resumen.primeraPagina.slice(0, 5).map(c => c.id), ['id-4', 'id-2', 'id-1', 'id-3', 'id-100']);
  assertDeep('Ordenar no cambia los listados', listados[0].contratos.map(c => c.id), ['id-1', 'id-2', 'id-4']);
  assertDeep('El resumen coincide con el cálculo directo de CalculosCAM', resumen, {
    version: VERSION_RESUMEN,
    generadoEn: GENERADO_EN,
    archivos: listados.map(l => l.archivo),
    marcas: listados.map(l => l.marca),
    cifras: CalculosCAM.cifrasPortada(todos),
    periodo: CalculosCAM.periodoReciente(todos, GENERADO_EN),
    concentracion: CalculosCAM.concentracionAdjudicado(todos),
    graficas: CalculosCAM.seriesGraficas(todos),
    primeraPagina: CalculosCAM.primeraPagina(todos),
  });

  const conAusentes = [{ importe: 300 }, {}, { importe: 9000 }, { importe: null }, { importe: 500 }];
  const importesOrdenados = dir =>
    CalculosCAM.ordenarContratos(conAusentes, 'importe', dir).map(c => c.importe ?? null);
  assertDeep('ordenarContratos ordena los importes como números, con los ausentes al final',
    importesOrdenados(CalculosCAM.DIRECCION_ASCENDENTE), [300, 500, 9000, null, null]);
  assertDeep('Los ausentes siguen al final de mayor a menor',
    importesOrdenados(CalculosCAM.DIRECCION_DESCENDENTE), [9000, 500, 300, null, null]);
  const nombres = ['Zeta', 'Ábaco', '', 'Árbol'].map(organismo => ({ organismo }));
  assertDeep('Los textos se ordenan en español, con los vacíos al final',
    CalculosCAM.ordenarContratos(nombres, 'organismo', CalculosCAM.DIRECCION_ASCENDENTE).map(c => c.organismo),
    ['Ábaco', 'Árbol', 'Zeta', '']);
  const repetidos = ['B', 'A', 'B', 'A'].map((organismo, i) => ({ organismo, i }));
  assertDeep('Con el mismo texto se conserva el orden de partida, en las dos direcciones',
    [CalculosCAM.DIRECCION_ASCENDENTE, CalculosCAM.DIRECCION_DESCENDENTE]
      .map(dir => CalculosCAM.ordenarContratos(repetidos, 'organismo', dir).map(c => c.i)),
    [[1, 3, 0, 2], [0, 2, 1, 3]]);

  console.log('\n📋 Tests: resumen del ranking');
  const ranking = resumenRankingWeb(listados, GENERADO_EN, RankingCAM);
  assert('Lleva la versión del formato del ranking', ranking.version, VERSION_RESUMEN_RANKING);
  assertDeep('Lleva los listados, sus marcas y la fecha de los datos',
    [ranking.archivos, ranking.marcas, ranking.generadoEn], [resumen.archivos, resumen.marcas, GENERADO_EN]);
  assertDeep('Cifras de la vista por defecto, sin los acuerdos marco',
    ranking.totales, { adjudicatarios: 1, contratos: 2, importe: 800, primero: 'Alfa' });
  assert('Cuenta aparte los acuerdos marco', ranking.nota.acuerdosMarcoAparte, 1);
  assertDeep('La fila de cada empresa lleva lo que pinta la tabla', ranking.filas, [{
    nombre: 'Alfa', nif: 'A00000001', esUte: true, numUtes: 0, numContratos: 2, importeTotal: 800,
    importeMedio: 400, tipos: ['Obras', 'Servicios'],
  }]);
  const muchas = Array.from({ length: RankingCAM.TAMANO_PAGINA + 1 }, (_, i) => contrato(i + 1, {
    adjudicatario: `Empresa ${i}`, entity_id: `e${i}`, importe: i + 1,
  }));
  const paginado = resumenRankingWeb(
    [{ archivo: 'listado/2026.json', marca: 'm', contratos: listadoDe(muchas) }], GENERADO_EN, RankingCAM);
  assertDeep('Lleva solo la primera página, de más a menos importe',
    [paginado.filas.length, paginado.filas[0].nombre, paginado.totales.adjudicatarios],
    [RankingCAM.TAMANO_PAGINA, `Empresa ${RankingCAM.TAMANO_PAGINA}`, RankingCAM.TAMANO_PAGINA + 1]);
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
  // comun.js (código de navegador) no puede importar el módulo: se ejecuta en
  // un contexto aparte, con lo mínimo de window.I18n que usa al cargarse
  const contexto = { window: { I18n: { locale: 'es-ES' } }, Intl };
  vm.runInNewContext(leerJsWeb('comun.js'), contexto);
  const { claveNombre, terminosDe, contieneTerminos, normalizarTexto } = contexto.window.Comun;
  for (const [nombre, clave] of [['RECIO, S. L.', 'recio sl'], ['RECIO - S.L.', 'recio sl'], ['Alfa S L U', 'alfa slu'], ['Alfa-Beta', 'alfa-beta']]) {
    assert(`claveNombre junta siglas y quita guiones sueltos en «${nombre}»`, claveNombre(nombre), clave);
  }
  assert('Buscar sin tildes encuentra el texto con ellas',
    contieneTerminos(normalizarTexto('Consejería de Educación'), terminosDe('educacion CONSEJERIA')), true);
  assert('Deben aparecer todos los términos',
    contieneTerminos(normalizarTexto('Consejería de Educación'), terminosDe('educacion sanidad')), false);
  assert('Buscar «ano» no encuentra «año»',
    contieneTerminos(normalizarTexto('Contrato del año'), terminosDe('ano')), false);
  assert('Buscar «AÑO» encuentra «año», también descompuesto',
    contieneTerminos(normalizarTexto('Contrato del an\u0303o'), terminosDe('AÑO')), true);
  assert('La diéresis no hace falta al buscar',
    contieneTerminos(normalizarTexto('Lingüística'), terminosDe('linguistica')), true);
  for (const nombre of ['RECIO, S. L.', 'RECIO - S.L.', 'RECIO, S.L.', 'Recio S.L.', 'Ñandú  Médica; S.A.', '  UTE  Alfa-Beta ', 'Acción.Verde']) {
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

console.log('\n📋 Tests: adjudicado, sin adjudicar y anulados');

{
  const sinAdjudicar = { adjudicatario: null, nif_adjudicatario: null };
  const anulado = contrato(3, { estado: 'anulado', importe: 400 });
  const resumen = CalculosCAM.resumenImportes([
    contrato(1, { importe: 100 }),
    contrato(2, { ...sinAdjudicar, estado: 'en_licitacion', importe: 200 }),
    anulado,
    contrato(4, { ...sinAdjudicar, estado: 'anulado', importe: 800 }),
    contrato(5, { estado: 'anulado', acuerdo_marco: true, importe: 1600 }),
    contrato(6, { ...sinAdjudicar, fuera_de_totales: true, importe: 3200 }),
    contrato(7, { ...sinAdjudicar, duplicado_de: 'id-2', fuera_de_totales: true, importe: 200 }),
  ]);
  assertDeep('Lo que no tiene adjudicatario va aparte y lo anulado no entra en ninguna suma', resumen, {
    adjudicado: 100, enLicitacion: 200, cerradosSinAdjudicatario: 0, techo: 0, acuerdosMarco: 0, anulados: 3,
    sinAdjudicacion: 0, sinImporte: 0, fueraDeTotales: 1, duplicados: 1,
  });
  assertDeep('Un anulado no atribuye importe a su adjudicatario',
    CalculosCAM.participaciones(anulado).map(p => p.importe), [0]);
}

{
  const sinAdjudicar = { adjudicatario: null, nif_adjudicatario: null };
  const abiertos = ESTADOS_ABIERTOS.map((estado, i) => contrato(i + 1, { ...sinAdjudicar, estado, importe: 1 }));
  const cerrados = ESTADOS_VALIDOS
    .filter(estado => !ESTADOS_ABIERTOS.includes(estado) && estado !== ESTADO.ANULADO)
    .map((estado, i) => contrato(i + 10, { ...sinAdjudicar, estado, importe: 10 }));
  const desierto = { ...sinAdjudicar, estado: ESTADO.RESUELTO, sin_adjudicacion: true };
  const resumen = CalculosCAM.resumenImportes([
    ...abiertos,
    ...cerrados,
    contrato(20, { ...desierto, importe: 100 }),
    contrato(21, { ...desierto, acuerdo_marco: true, importe: 1000 }),
    contrato(22, { ...desierto, estado: ESTADO.ANULADO, importe: 10000 }),
  ]);
  assertDeep('Lo abierto, lo cerrado y lo que quedó sin adjudicación van por separado', resumen, {
    adjudicado: 0, enLicitacion: abiertos.length, cerradosSinAdjudicatario: 10 * cerrados.length, techo: 0,
    acuerdosMarco: 0, anulados: 1, sinAdjudicacion: 2, sinImporte: 0, fueraDeTotales: 0, duplicados: 0,
  });
}

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  assert('El listado marca el contrato sin adjudicación', listadoDe(DESIERTO_SIN_EMPRESA).sin_adjudicacion, true);
  assert('…pero no el que tiene adjudicatario', 'sin_adjudicacion' in listadoDe({ resultado: RESULTADO.DESIERTO }), false);
}

console.log('\n📋 Tests: desde cuándo hay contratos menores');

{
  const menor = fecha => contrato(1, { procedimiento: PROCEDIMIENTO.MENOR, fecha_publicacion: fecha });
  assert('Es la primera fecha de publicación de un menor', primeraFechaMenor([
    contrato(1, { fecha_publicacion: '2020-01-01' }), menor('2026-11-03'), menor(null), menor('2026-09-25'),
  ]), '2026-09-25');
  assert('Sin menores no hay fecha', primeraFechaMenor(contratos(2)), null);
}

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

  for (const nombre of ['app.js', 'ranking.js', 'ranking-calculos.js', 'calculos.js']) {
    const usados = new Set([...leerJsWeb(nombre).matchAll(CAMPO_DE_CONTRATO)].map(m => m[1]));
    assert(`${nombre}: se encuentran campos de contrato (el test no pasa en vacío)`,
      CAMPOS_LISTADO.some(campo => usados.has(campo)), true);
    assertDeep(`${nombre}: todos los campos que usa se publican`,
      [...usados].filter(campo => !publicados.has(campo)), []);
  }

  // Las marcas y la vista de importes de datos.js (el resto del archivo llama `c` a otras cosas)
  const importesDatosJs = leerJsWeb('datos.js').split('// Importes: marcas y vista')[1].split(' * Valores elegidos')[0];
  const usadosEnImportes = new Set([...importesDatosJs.matchAll(CAMPO_DE_CONTRATO)].map(m => m[1]));
  assert('datos.js: las utilidades de importes leen campos de contrato', usadosEnImportes.has('acuerdo_marco'), true);
  assertDeep('datos.js: todos los campos que leen las utilidades de importes se publican',
    [...usadosEnImportes].filter(campo => !publicados.has(campo)), []);

  const usadosEnTotal = new Set(['app.js', 'ranking.js', 'ranking-calculos.js']
    .flatMap(nombre => [...leerJsWeb(nombre).matchAll(CAMPO_DE_CONTRATO)].map(m => m[1])));
  assert('Se encuentran campos del detalle en la web', CAMPOS_DETALLE.some(campo => usadosEnTotal.has(campo)), true);

  assert('El CSV tiene columnas', Comun.CAMPOS_CSV.length > 0, true);
  assertDeep('Todas las columnas del CSV se publican',
    Comun.CAMPOS_CSV.filter(campo => !publicados.has(campo)), []);
  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: cada columna del CSV, y ninguna más, tiene descripción`,
      Object.keys(locale.datos.columnas), [...Comun.CAMPOS_CSV]);
  }

  const completo = contrato(1);
  const resultado = datosWebDeArchivo(ENTRADA_2026, [completo], TROZO_PRUEBA);
  const [listado] = leerListado(resultado);
  const detalle = fichero(resultado, resultado.entradaIndice.detalle[0]).contenido[completo.id];
  const fusionado = { ...listado, ...detalle };
  assertDeep('Listado y detalle fusionados devuelven los valores del contrato',
    [...CAMPOS_LISTADO, ...CAMPOS_DETALLE].map(campo => fusionado[campo]),
    [...CAMPOS_LISTADO, ...CAMPOS_DETALLE].map(campo => completo[campo]));
}

console.log('\n📋 Tests: completitud de los datos');

{
  const GENERADO_EN = '2026-12-21T16:00:00.000Z';
  const porAnio = [
    { anio: '2026', contratos: [contrato(1), contrato(2, { nif_adjudicatario: null, num_ofertas: null })] },
    { anio: null, contratos: [contrato(3, { adjudicatario: null, fecha_publicacion: null, duplicado_de: 'id-1' })] },
  ];
  const todos = porAnio.flatMap(a => a.contratos);
  const completitud = completitudWeb(porAnio, GENERADO_EN);

  assert('Lleva la versión del formato', completitud.version, VERSION_COMPLETITUD);
  assert('Lleva la fecha de los datos', completitud.generado_en, GENERADO_EN);
  assertDeep('El total es calcularCompletitud de todos, copias incluidas',
    completitud.total.campos, calcularCompletitud(todos));
  assertDeep('El NIF del total es calcularAdjudicadosSinNif', completitud.total.nif, calcularAdjudicadosSinNif(todos));
  assertDeep('Cada año es calcularCompletitud de sus contratos, en el orden recibido',
    completitud.porAnio.map(a => [a.anio, a.campos, a.nif]),
    porAnio.map(a => [a.anio, calcularCompletitud(a.contratos), calcularAdjudicadosSinNif(a.contratos)]));
  assert('Los años suman el total',
    completitud.porAnio.reduce((suma, a) => suma + a.contratos, 0), completitud.total.contratos);
  assertDeep('Lleva las filas de la tabla', completitud.tabla, CAMPOS_TABLA_COMPLETITUD);
  assert('Cada fila de la tabla tiene su cifra',
    CAMPOS_TABLA_COMPLETITUD.every(campo => campo in completitud.total.campos), true);
  assertDeep('Los pendientes de recarga están en la tabla',
    CAMPOS_PENDIENTES_RECARGA.filter(campo => !CAMPOS_TABLA_COMPLETITUD.includes(campo)), []);
}

console.log('\n📋 Tests: avisos de fecha');

{
  const avisos = cambios => avisosFecha(contrato(1, cambios));
  assertDeep('Publicado y adjudicado el mismo año: sin avisos', avisos(), []);
  assertDeep('Años distintos',
    avisos({ fecha_adjudicacion: '2025-12-30' }), [AVISO_FECHA.OTRO_ANIO_ADJUDICACION]);
  assertDeep('Sin fecha de adjudicación no hay aviso', avisos({ fecha_adjudicacion: null }), []);
  assertDeep('Sin fecha de publicación no hay aviso', avisos({ fecha_publicacion: null }), []);
  assertDeep('Fecha de respaldo',
    avisos({ origen_fecha_publicacion: ORIGEN_FECHA_PUBLICACION.RESPALDO }), [AVISO_FECHA.FECHA_RESPALDO]);
  assertDeep('Fecha de anuncio: sin aviso',
    avisos({ origen_fecha_publicacion: ORIGEN_FECHA_PUBLICACION.ANUNCIO }), []);

  const resultado = datosWebDeArchivo(ENTRADA_2026,
    [contrato(1, { fecha_adjudicacion: '2025-12-30' }), contrato(2)], TROZO_PRUEBA);
  const detalle = fichero(resultado, resultado.entradaIndice.detalle[0]).contenido;
  assertDeep('Los avisos van en el detalle', detalle['id-1'].avisos_fecha, [AVISO_FECHA.OTRO_ANIO_ADJUDICACION]);
  assert('Sin avisos no se publica el campo', 'avisos_fecha' in detalle['id-2'], false);

  const sobre = fs.readFileSync(METODOLOGIA_HTML, 'utf-8');
  assert('datos.html tiene el ancla a la que enlazan los avisos',
    sobre.includes(`id="${valorConstante(leerJsWeb('datos.js'), 'ANCLA_FECHA_PUBLICACION')}"`), true);

  const clavesMetodologia = [...leerJsWeb('datos-pagina.js').matchAll(/\bt\('([a-zA-Z.]*[a-zA-Z])'/g)].map(m => m[1]);
  assert('Se encuentran las claves de traducción de datos-pagina.js', clavesMetodologia.includes('completitud.nif'), true);
  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: avisosFecha == AVISO_FECHA`,
      Object.keys(locale.avisosFecha).sort(), Object.values(AVISO_FECHA).sort());
    assertDeep(`locales/${idioma}.json: completitud.campos == filas de la tabla`,
      Object.keys(locale.completitud.campos), [...CAMPOS_TABLA_COMPLETITUD]);
    assertDeep(`locales/${idioma}.json: existen las claves que usa datos-pagina.js`,
      clavesMetodologia.filter(clave => !textoDeClave(locale, clave)), []);
  }
}

console.log('\n📋 Tests: configuración');

assertDeep('Ningún campo está a la vez en el listado y en el detalle',
  CAMPOS_LISTADO.filter(campo => CAMPOS_DETALLE.includes(campo)), []);

console.log('\n📋 Tests: ruta de los datos en la web (src/web/js/datos.js)');

// datos.js lleva la ruta con barra final; la librería, sin ella
assert('RUTA_DATOS_WEB de datos.js coincide con la de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'RUTA_DATOS_WEB'), `${RUTA_DATOS_WEB}/`);
assert('ARCHIVO_RESUMEN de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_RESUMEN'), ARCHIVO_RESUMEN);
assert('VERSION_RESUMEN de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_RESUMEN'), VERSION_RESUMEN);
assert('ARCHIVO_RESUMEN_RANKING de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_RESUMEN_RANKING'), ARCHIVO_RESUMEN_RANKING);
assert('VERSION_RESUMEN_RANKING de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_RESUMEN_RANKING'), VERSION_RESUMEN_RANKING);
assert('VERSION_LISTADO de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_LISTADO'), VERSION_LISTADO);

assert('ARCHIVO_COMPLETITUD de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_COMPLETITUD'), ARCHIVO_COMPLETITUD);
assert('VERSION_COMPLETITUD de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_COMPLETITUD'), VERSION_COMPLETITUD);
assert('DIR_ORGANISMOS de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'DIR_ORGANISMOS'), DIR_ORGANISMOS);
assert('ARCHIVO_INDICE_ORGANISMOS de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_INDICE_ORGANISMOS'), ARCHIVO_INDICE_ORGANISMOS);
assert('VERSION_ORGANISMOS de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_ORGANISMOS'), VERSION_ORGANISMOS);
assert('DIR_AYUNTAMIENTOS de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'DIR_AYUNTAMIENTOS'), DIR_AYUNTAMIENTOS);
assert('ARCHIVO_INDICE_AYUNTAMIENTOS de datos.js coincide con el de scripts/lib/datos-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_INDICE_AYUNTAMIENTOS'), ARCHIVO_INDICE_AYUNTAMIENTOS);
assert('VERSION_AYUNTAMIENTOS de datos.js coincide con la de scripts/lib/datos-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_AYUNTAMIENTOS'), VERSION_AYUNTAMIENTOS);

assert('RUTA_FEEDS de datos.js coincide con la de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'RUTA_FEEDS'), `${RUTA_FEEDS}/`);
assert('DIR_FEEDS_ORGANISMOS de datos.js coincide con el de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'DIR_FEEDS_ORGANISMOS'), DIR_FEEDS_ORGANISMOS);
assert('DIR_FEEDS_EMPRESAS de datos.js coincide con el de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'DIR_FEEDS_EMPRESAS'), DIR_FEEDS_EMPRESAS);
assert('DIR_FEEDS_AYUNTAMIENTOS de datos.js coincide con el de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'DIR_FEEDS_AYUNTAMIENTOS'), DIR_FEEDS_AYUNTAMIENTOS);
assert('ARCHIVO_INDICE_FEEDS de datos.js coincide con el de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_INDICE_FEEDS'), ARCHIVO_INDICE_FEEDS);
assert('ARCHIVO_FEED_GLOBAL de datos.js coincide con el de scripts/lib/feeds-web.js',
  valorConstante(leerJsWeb('datos.js'), 'ARCHIVO_FEED_GLOBAL'), ARCHIVO_FEED_GLOBAL);
assert('VERSION_FEEDS de datos.js coincide con la de scripts/lib/feeds-web.js',
  numeroConstante(leerJsWeb('datos.js'), 'VERSION_FEEDS'), VERSION_FEEDS);

console.log('\n📋 Tests: etiquetas de tipo y procedimiento (src/web/locales)');

for (const idioma of ['es', 'en']) {
  const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
  assertDeep(`locales/${idioma}.json: tipos == TIPOS_VALIDOS de lib/tipos.js`,
    Object.keys(locale.tipos).sort(), [...TIPOS_VALIDOS].sort());
  assertDeep(`locales/${idioma}.json: procedimientos == PROCEDIMIENTO de lib/procedimientos.js`,
    Object.keys(locale.procedimientos).sort(), [...PROCEDIMIENTOS_VALIDOS].sort());
}

console.log('\n📋 Tests: búsqueda en singular y plural');

{
  const { terminosDe, contieneTerminos, normalizarTexto, variantesTermino } = Comun;
  const encuentra = (texto, busqueda) => contieneTerminos(normalizarTexto(texto), terminosDe(busqueda));
  const PARES = [
    ['comedor', 'comedores'], ['ambulancia', 'ambulancias'], ['hospital', 'hospitales'],
    ['licitación', 'licitaciones'], ['autobús', 'autobuses'], ['luz', 'luces'], ['cruz', 'cruces'], ['cruce', 'cruces'],
  ];
  for (const [singular, plural] of PARES) {
    assert(`«${plural}» encuentra «${singular}»`, encuentra(`Servicio de ${singular}.`, plural), true);
    assert(`«${singular}» encuentra «${plural}»`, encuentra(`Servicio de ${plural}.`, singular), true);
  }
  assert('El orden de las palabras sigue sin importar',
    encuentra('Comedor del colegio público', 'colegios comedores'), true);
  assert('Siguen haciendo falta todos los términos', encuentra('Comedor escolar', 'comedores hospitales'), false);
  assert('Un término con cifras no tiene variantes', variantesTermino('a0000000s').length, 1);
  assert('Una palabra corta no se recorta («gas»)', variantesTermino('gas').length, 1);
  assertDeep('«torres» no se recorta a «torr»', variantesTermino('torres'), ['torres', 'torre']);
  assert('El término tal cual va el primero', variantesTermino('comedores')[0], 'comedores');
}

console.log('\n📋 Tests: temas del CPV y ayudas de la ficha (src/web/locales)');

{
  // Divisiones del CPV 2008 (Reglamento (CE) 213/2008)
  const DIVISIONES_CPV = ('03 09 14 15 16 18 19 22 24 30 31 32 33 34 35 37 38 39 41 42 43 44 45 48 50 51 55 '
    + '60 63 64 65 66 70 71 72 73 75 76 77 79 80 85 90 92 98').split(' ');
  assertDeep('Cada división del CPV está en un tema, y solo en uno',
    Comun.TEMAS.flatMap(tema => tema.divisiones).sort(), [...DIVISIONES_CPV].sort());
  const divisionDe = cpv => DERIVADOS_LISTADO.cpv_division(contrato(1, { cpv }));
  assert('La división son las dos primeras cifras del CPV', divisionDe('55523100'), '55');
  assert('Un CPV sin su cero inicial conserva su división', divisionDe('9134000'), '09');
  assert('Sin CPV no hay división', divisionDe(null), null);
  assert('La división 55 es de alimentación', Comun.temaDeDivision('55'), 'alimentacion');
  assert('Sin división no hay tema', Comun.temaDeDivision(undefined), null);

  const temas = Comun.TEMAS.map(tema => tema.id).sort();
  const PROCEDIMIENTOS_CON_AYUDA = PROCEDIMIENTOS_VALIDOS.filter(p => p !== PROCEDIMIENTO.OTROS);
  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: temas == TEMAS de comun.js`, Object.keys(locale.temas).sort(), temas);
    assertDeep(`locales/${idioma}.json: cada estado tiene su ayuda`,
      Object.keys(locale.ayudas.textos.estado).sort(), [...ESTADOS_VALIDOS].sort());
    assertDeep(`locales/${idioma}.json: cada procedimiento concreto tiene su ayuda`,
      Object.keys(locale.ayudas.textos.procedimiento).sort(), [...PROCEDIMIENTOS_CON_AYUDA].sort());
  }
}

console.log('\n📋 Tests: marcas de importe en la web (locales y datos.html)');

{
  const AVISOS = Object.values(AVISO_IMPORTE);
  // Claves de traducción con nombre en las utilidades compartidas de la web
  // (los prefijos como 'avisosImporte.' se comprueban aparte, con AVISO_IMPORTE)
  const CLAVE_LITERAL = /(?:clave|etiqueta): '([a-zA-Z.]*[a-zA-Z])'|\bt\('([a-zA-Z.]*[a-zA-Z])'/g;
  const clavesUsadas = ['datos.js', 'presentacion.js', 'comun.js']
    .flatMap(nombre => [...leerJsWeb(nombre).matchAll(CLAVE_LITERAL)].map(m => m[1] || m[2]));
  assert('Se encuentran las claves de traducción de datos.js, presentacion.js y comun.js',
    clavesUsadas.includes('notas.comoLeer'), true);

  for (const idioma of ['es', 'en']) {
    const locale = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${idioma}.json`), 'utf-8'));
    assertDeep(`locales/${idioma}.json: avisosImporte == AVISO_IMPORTE de lib/marcas-importe.js`,
      Object.keys(locale.avisosImporte).sort(), [...AVISOS].sort());
    assertDeep(`locales/${idioma}.json: sobre.avisosTexto explica cada AVISO_IMPORTE`,
      Object.keys(locale.sobre.avisosTexto).sort(), [...AVISOS].sort());
    assertDeep(`locales/${idioma}.json: existen las claves que usan datos.js, presentacion.js y comun.js`,
      clavesUsadas.filter(clave => !textoDeClave(locale, clave)), []);
  }

  // Cada marca enlaza a un ancla de datos.html que la explica
  const datosJs = leerJsWeb('datos.js');
  const sobre = fs.readFileSync(METODOLOGIA_HTML, 'utf-8');
  const anclas = new Set([...sobre.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  assert('datos.js enlaza a datos.html', valorConstante(datosJs, 'PAGINA_CIFRAS'), 'datos.html');
  const prefijo = valorConstante(datosJs, 'PREFIJO_ANCLA_AVISO');
  assertDeep('datos.html tiene el ancla de «Cómo leer las cifras», la de acuerdo marco, la de duplicados y una por aviso',
    [valorConstante(datosJs, 'ANCLA_COMO_LEER_CIFRAS'), valorConstante(datosJs, 'ANCLA_ACUERDO_MARCO'),
      valorConstante(datosJs, 'ANCLA_DUPLICADOS'),
      ...AVISOS.map(aviso => prefijo + aviso)].filter(ancla => !anclas.has(ancla)), []);
}

console.log('\n📋 Tests: descargas anuales (CSV e índice)');

{
  const PERSONA_ENMASCARADA = '***4567**';
  const lote = [
    contrato(1, { objeto: 'Obra "A"; fase 1\nsegunda línea' }),
    contrato(2, { adjudicatario: 'Persona Física', nif_adjudicatario: PERSONA_ENMASCARADA, importe: null }),
  ];
  const { nombre, contenido } = csvDeArchivo(ENTRADA_2026.archivo, lote, Comun);
  const [cabecera, ...resto] = contenido.split('\r\n');

  assert('El CSV se llama como su año', nombre, 'contratos-2026.csv');
  assert('El de los contratos sin fecha lo dice',
    csvDeArchivo(ARCHIVO_SIN_FECHA, [], Comun).nombre, 'contratos-sin-fecha.csv');
  assert('Lleva BOM y la cabecera son las columnas del CSV', cabecera, `\uFEFF${Comun.CAMPOS_CSV.join(';')}`);
  assert('Tiene una fila por contrato', resto.length, lote.length);
  assert('Escapa comillas, separadores y saltos de línea',
    resto[0].includes(';"Obra ""A""; fase 1\nsegunda línea";'), true);
  assert('La persona física va enmascarada', resto[1].includes(`;Persona Física;${PERSONA_ENMASCARADA};`), true);
  assert('Es el mismo texto que genera la web con el contrato completo',
    contenido, Comun.textoCsv(Comun.CAMPOS_CSV, Comun.filasContratosCsv(lote)));

  const valorDe = (texto, campo) => texto.split('\r\n')[1].split(';')[Comun.CAMPOS_CSV.indexOf(campo)];
  const conLotes = contrato(3, {
    objeto: 'Lotes', cpv: '50313000', importe: 140,
    lotes: [
      { lote: '1', adjudicatario: 'Empresa 3', nif_adjudicatario: 'A00000003', importe: 100 },
      { lote: '2', adjudicatario: 'Otra, S.L.', nif_adjudicatario: 'B11111111', importe: 40 },
      { lote: '3', adjudicatario: 'Tercera', importe: null },
    ],
  });
  const csvLotes = csvDeArchivo(ENTRADA_2026.archivo, [conLotes], Comun).contenido;
  assertDeep('Lleva el estado, la categoría del organismo y el CPV',
    ['estado', 'categoria_organismo', 'cpv'].map(campo => valorDe(csvLotes, campo)),
    ['adjudicado', 'consejeria', '50313000']);
  assert('El reparto de lotes dice lo de cada empresa, sin el importe que no consta',
    csvLotes.includes(';Empresa 3 (A00000003): 100 | Otra, S.L. (B11111111): 40 | Tercera;'), true);
  assert('Sin reparto la columna va vacía', valorDe(csvDeArchivo(ENTRADA_2026.archivo, [contrato(1)], Comun).contenido,
    'reparto_lotes'), '');
  assertDeep('Marca el contrato sin adjudicación y deja vacío el que tiene adjudicatario',
    [contrato(4, DESIERTO_SIN_EMPRESA), contrato(5, { resultado: RESULTADO.DESIERTO })].map(c =>
      valorDe(csvDeArchivo(ENTRADA_2026.archivo, [c], Comun).contenido, 'sin_adjudicacion')),
    ['true', '']);

  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'descargas-'));
  try {
    fs.writeFileSync(path.join(carpeta, nombre), contenido);
    assert('El CSV enmascarado pasa la comprobación de privacidad', buscarNifsEnCarpeta(carpeta).hallazgos.length, 0);
    fs.writeFileSync(path.join(carpeta, nombre),
      csvDeArchivo(ENTRADA_2026.archivo, [contrato(1, { nif_adjudicatario: '12345678Z' })], Comun).contenido);
    assert('La comprobación de privacidad detecta un NIF sin enmascarar en un CSV',
      buscarNifsEnCarpeta(carpeta).hallazgos.length, 1);
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }

  assertDeep('El índice lleva versión, fecha de los datos y archivos',
    indiceDescargas([], '2026-12-21T16:00:00.000Z'),
    { version: VERSION_DESCARGAS, generado_en: '2026-12-21T16:00:00.000Z', archivos: [] });
  const datosJs = leerJsWeb('datos.js');
  assertDeep('datos.js usa la carpeta, el índice y la versión de las descargas',
    [valorConstante(datosJs, 'RUTA_DESCARGAS'), valorConstante(datosJs, 'ARCHIVO_INDICE_DESCARGAS'),
      numeroConstante(datosJs, 'VERSION_DESCARGAS')],
    [`${RUTA_DESCARGAS}/`, ARCHIVO_INDICE_DESCARGAS, VERSION_DESCARGAS]);
}

console.log('\n📋 Tests: adjudicatarios genéricos («Varios adjudicatarios»)');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  const generico = listadoDe({ adjudicatario: 'Varios adjudicatarios', entity_id: null });
  const normal = listadoDe({ id: 'id-2', adjudicatario: 'Alfa, S.L.', entity_id: 'alfa' });

  assert('El listado marca el genérico', generico.adjudicatario_generico, true);
  assert('…y no marca una empresa', 'adjudicatario_generico' in normal, false);
  assert('Se reconoce por el nombre de la fuente, aunque se haya sustituido',
    listadoDe({ adjudicatario: 'Alfa, S.L.', adjudicatario_original: 'VARIOS' }).adjudicatario_generico, true);
  assertDeep('No se atribuye a nadie', CalculosCAM.participaciones(generico), []);
  assertDeep('No forma fila en el ranking',
    RankingCAM.rankingDeVista([generico, normal], CalculosCAM.VISTAS_IMPORTE[0]).ranking.map(e => e.nombre), ['Alfa, S.L.']);
  assert('La nota del ranking los cuenta',
    RankingCAM.rankingDeVista([generico, normal], CalculosCAM.VISTAS_IMPORTE[0]).notaVista.genericos, 1);
  assert('No cuenta como adjudicatario en las cifras', CalculosCAM.cifrasPortada([generico, normal]).adjudicatarios, 1);
  assert('Su importe sigue siendo adjudicado', CalculosCAM.resumenImportes([generico]).adjudicado, 1000);

  const lotes = [
    { lote: '1', adjudicatario: 'Beta, S.L.', nif_adjudicatario: 'B22222222', importe: 600 },
    { lote: '2', adjudicatario: 'Varios adjudicatarios', importe: 400 },
  ];
  const conLotes = listadoDe({ adjudicatario: 'Varios adjudicatarios', entity_id: null, lotes });
  assertDeep('Con lotes, solo cuentan sus empresas (no el genérico)',
    CalculosCAM.participaciones(conLotes).map(p => [p.empresa.adjudicatario, p.importe]), [['Beta, S.L.', 600]]);
}

console.log('\n📋 Tests: una empresa no sale partida por sus lotes');

{
  const resolver = new EntityResolver({
    empresas: {
      A82009812: { nombre_canonico: 'Orange Espagne, S.A.', aliases: [] },
      B82009812: { nombre_canonico: 'Orange Espagne, S.A.', aliases: [] },
    },
    aliases_sin_nif: {},
    organismos: {},
    nifs_equivalentes: { B82009812: 'A82009812' },
  });
  const orange = (lote, nif, importe) => ({ lote, adjudicatario: 'Orange Espagne, S.A.', nif_adjudicatario: nif, importe });
  const original = contrato(1, {
    adjudicatario: 'Otra, S.L.', nif_adjudicatario: 'B11111111', entity_id: 'B11111111',
    lotes: [
      { lote: '0', adjudicatario: 'Otra, S.L.', nif_adjudicatario: 'B11111111', importe: 1 },
      orange('1', 'A82009812', 10), orange('2', 'B82009812', 20), orange('3', null, 30),
      orange('4', '***0981**', 40),
    ],
  });
  const anotado = anotarEmpresasDeLotes(original, resolver);
  const fila = compactar(anotado, CAMPOS_LISTADO, DERIVADOS_LISTADO);

  assertDeep('El NIF equivalente, el lote sin NIF y la sociedad con el NIF enmascarado son la misma empresa',
    fila.reparto_lotes.otros.map(e => [CalculosCAM.claveEntidad(e), e.importe]), [['A82009812', 100]]);
  assert('No modifica el contrato original', 'entity_id' in original.lotes[1], false);
  assert('Sin lotes no cambia nada', anotarEmpresasDeLotes(contrato(1), resolver).lotes, undefined);
  const propio = anotarEmpresasDeLotes(contrato(1, {
    adjudicatario: 'Orange Espagne, S.A.', nif_adjudicatario: 'A82009812', entity_id: 'A82009812',
    lotes: [orange('1', 'B82009812', 5), { lote: '2', adjudicatario: 'Otra, S.L.', importe: 3 }],
  }), resolver);
  assert('El lote con el NIF equivalente es de la empresa del contrato', repartoLotes(propio).importe_propio, 5);
}

console.log('\n📋 Tests: licitaciones abiertas y duración');

{
  const listadoDe = cambios => compactar(contrato(1, cambios), CAMPOS_LISTADO, DERIVADOS_LISTADO);
  const licitacion = listadoDe({ estado: 'en_licitacion', fecha_fin_plazo: '2026-12-29' });

  assert('El listado trae el fin de plazo de lo que está en licitación', licitacion.fin_plazo, '2026-12-29');
  assert('…y no el de lo adjudicado',
    'fin_plazo' in listadoDe({ estado: 'adjudicado', fecha_fin_plazo: '2027-01-01' }), false);
  assertDeep('Abierta hasta el día límite incluido',
    ['2026-12-28', '2026-12-29', '2026-12-30'].map(hoy => CalculosCAM.plazoAbierto(licitacion, hoy)), [true, true, false]);
  assert('Sin fecha límite no consta abierta', CalculosCAM.plazoAbierto(listadoDe({ estado: 'en_licitacion' }), '2026-01-01'), false);
  assert('El día es el local', CalculosCAM.diaLocal(new Date(2027, 0, 5, 23, 30)), '2027-01-05');
  assertDeep('Se ordenan de la fecha límite más próxima a la más lejana, con las que no la tienen al final',
    CalculosCAM.ordenarContratos([{ id: 'a' }, { id: 'b', fin_plazo: '2027-02-01' }, { id: 'c', fin_plazo: '2027-01-01' }],
      CalculosCAM.COLUMNA_PLAZO, CalculosCAM.DIRECCION_ASCENDENTE).map(c => c.id), ['c', 'b', 'a']);
  assertDeep('El detalle lleva la duración como la publica la fuente',
    ['duracion_valor', 'duracion_unidad', 'duracion_meses'].filter(campo => !CAMPOS_DETALLE.includes(campo)), []);
  const appJs = leerJsWeb('app.js');
  const unidades = appJs.match(/const TEXTOS_UNIDAD_DURACION = Object\.freeze\(\{([^}]*)\}\)/)[1];
  assertDeep('app.js tiene un texto para cada unidad de duración',
    [...unidades.matchAll(/^\s*(\w+):/gm)].map(m => m[1]).sort(), Object.values(UNIDAD_DURACION).sort());
  assertDeep('datos.js usa las carpetas de los CSV de las fichas',
    [valorConstante(leerJsWeb('datos.js'), 'DIR_CSV_ORGANISMOS'), valorConstante(leerJsWeb('datos.js'), 'DIR_CSV_AYUNTAMIENTOS')],
    [DIR_CSV_ORGANISMOS, DIR_CSV_AYUNTAMIENTOS]);
}

console.log('\n📋 Tests: la plantilla de «Avisar de un error» (src/web/js/comun.js)');

{
  const comunJs = leerJsWeb('comun.js');
  const ruta = path.join(PLANTILLAS_ISSUE_DIR, valorConstante(comunJs, 'PLANTILLA_ERROR'));
  assert('Existe la plantilla de issue que abre la web', fs.existsSync(ruta), true);
  const titulo = fs.readFileSync(ruta, 'utf-8').match(/^title: "(.*)"$/m);
  assert('TITULO_ERROR es el título de la plantilla', valorConstante(comunJs, 'TITULO_ERROR'), titulo?.[1]);
}

terminar();
