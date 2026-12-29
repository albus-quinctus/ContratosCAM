/**
 * scripts/_qa-privacidad.js
 *
 * Suite de tests de la privacidad de los NIF de persona física:
 * - el enmascarado de la AEPD (scripts/lib/enmascarar-nif.js);
 * - los ids de persona física, que no salen del DNI (seudonimizarPersonas y
 *   quitarNifsPersonaDelRegistro, scripts/lib/entity-resolver.js);
 * - que los datos de data/processed/ no llevan ningún DNI ni NIE sin
 *   enmascarar (scripts/lib/privacidad.js). Debe dar 0;
 * - que scripts/build-web.js comprueba lo mismo en el sitio que genera y falla
 *   si encuentra alguno. Se ejecuta sobre una copia en una carpeta temporal.
 *
 * Uso: node scripts/_qa-privacidad.js
 */

import fs from 'fs';
import path from 'path';
import {
  enmascararNif,
  esNifPersonaFisica,
  esNifEnmascarado,
  esNifEnmascaradoPorFuente,
  enmascararTexto,
  enmascararDatos,
  nifsEnTexto,
  nifsSinEnmascarar,
  CAMPOS_NIF,
  SEPARADOR_NIF_NOMBRE,
} from './lib/enmascarar-nif.js';
import {
  EntityResolver,
  construirRegistro,
  aplicarResolucion,
  seudonimizarPersonas,
  quitarNifsPersonaDelRegistro,
  esIdPersona,
} from './lib/entity-resolver.js';
import { buscarNifsEnCarpeta } from './lib/privacidad.js';
import { RAIZ } from './lib/comprobaciones.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarConSalida, publicarEnEntorno } from './lib/entorno-temporal.js';

/** DNI de prueba (control correcto). Los tres primeros comparten el enmascarado ***4567** */
const DNI = '12345678Z';
const DNI_MISMA_MASCARA = '11145670P';
const DNI_MISMA_MASCARA_2 = '99945679F';
const DNI_OTRO = '87654321X';
const DNI_CONTROL_ERRONEO = '12345678A';
const NIE = 'X1234567L';
const CIF = 'B78949799';
/** El DNI de prueba con un cero de más y tapado en parte con X, como lo publica a veces la fuente */
const DNI_CON_CERO = `0${DNI}`;
const DNI_TAPADOS = Object.freeze(['XXX4567XX', '1XXXXX78Z', 'XXXXX678Z']);
/** NIE cuya letra de control es X: no es un DNI tapado */
const NIE_LETRA_X = 'X1234567X';

/** Datos que se suben a git: no pueden llevar ningún NIF sin enmascarar */
const DATOS_PUBLICADOS = path.join(RAIZ, 'data/processed');

// ─────────────────────────────────────────────────────────────────────────────
// Tests: enmascarado de un NIF
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: enmascararNif() — formato de la AEPD');

const CASOS_NIF = Object.freeze([
  ['DNI: cuarta a séptima cifra', DNI, '***4567**'],
  ['DNI con control erróneo: también se enmascara', DNI_CONTROL_ERRONEO, '***4567**'],
  ['DNI sin letra', '12345678', '***4567*'],
  ['NIE: sin contar la letra inicial', NIE, '****4567*'],
  ['NIE sin letra final', 'X1234567', '****4567'],
  ['NIF K/L/M como el NIE', 'K1234567L', '****4567*'],
  ['CIF de persona jurídica: sin cambios', CIF, CIF],
  ['NIF de UTE: sin cambios', 'U12345674', 'U12345674'],
  ['Ya enmascarado: sin cambios', '***4567**', '***4567**'],
  ['Vacío: sin cambios', null, null],
  ['DNI con un cero delante: la misma máscara que sin él', DNI_CON_CERO, '***4567**'],
  ['Tapado por la fuente con las cifras visibles', DNI_TAPADOS[0], '***4567**'],
  ['Tapado por la fuente en el centro: las X siguen ocultas', DNI_TAPADOS[1], '******7**'],
  ['Tapado por la fuente al principio: las X siguen ocultas', DNI_TAPADOS[2], '*****67**'],
  ['NIE con letra X: como cualquier NIE', NIE_LETRA_X, '****4567*'],
]);

for (const [descripcion, nif, esperado] of CASOS_NIF) {
  assert(descripcion, enmascararNif(nif), esperado);
}

assert('Un DNI es de persona física', esNifPersonaFisica(DNI), true);
assert('Un CIF no es de persona física', esNifPersonaFisica(CIF), false);
assert('Un NIF enmascarado ya no es de persona física sin enmascarar', esNifPersonaFisica('***4567**'), false);
assert('El DNI enmascarado se reconoce', esNifEnmascarado('***4567**'), true);
assert('El NIE enmascarado se reconoce', esNifEnmascarado('****4567*'), true);
assert('Un DNI completo no está enmascarado', esNifEnmascarado(DNI), false);
for (const tapado of DNI_TAPADOS) {
  const mascara = enmascararNif(tapado);
  assert(`${tapado} es un DNI tapado por la fuente`, esNifEnmascaradoPorFuente(tapado), true);
  assert(`${tapado} es de persona física sin enmascarar`, esNifPersonaFisica(tapado), true);
  assert(`${mascara} se reconoce como enmascarado`, esNifEnmascarado(mascara), true);
  assert(`${mascara} no cambia al repetir`, enmascararNif(mascara), mascara);
}
for (const nif of [DNI, NIE, NIE_LETRA_X]) {
  assert(`${nif} no es un DNI tapado por la fuente`, esNifEnmascaradoPorFuente(nif), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: texto libre
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: enmascararTexto() — DNI y NIE en texto libre');

const CASOS_TEXTO = Object.freeze([
  ['DNI dentro de un nombre', `JUAN PÉREZ (${DNI})`, 'JUAN PÉREZ (***4567**)'],
  ['DNI en minúsculas', `dni ${DNI.toLowerCase()}`, 'dni ***4567**'],
  ['NIE dentro de un texto', `NIE ${NIE}.`, 'NIE ****4567*.'],
  ['Código de ruta escolar con control erróneo: sin cambios', 'Ruta (RUTA 28045049X).', 'Ruta (RUTA 28045049X).'],
  ['Cifras pegadas a otras letras: sin cambios', `EXP${DNI}`, `EXP${DNI}`],
  ['Sin DNI: sin cambios', 'Suministro de papel', 'Suministro de papel'],
  ['Un número: sin cambios', 5, 5],
  ['DNI con un cero delante', `dni ${DNI_CON_CERO}.`, 'dni ***4567**.'],
  ['Cero de más con control erróneo (p. ej. el código de una sociedad): sin cambios', `S.L.N.E. 0${DNI_CONTROL_ERRONEO}`, `S.L.N.E. 0${DNI_CONTROL_ERRONEO}`],
  ['DNI con puntos y guion', 'dni 12.345.678-Z.', 'dni ***4567**.'],
  ['DNI con guion', 'dni 12345678-z', 'dni ***4567**'],
  ['DNI con espacios', 'dni 12 345 678 Z', 'dni ***4567**'],
  ['DNI con guion entre espacios', 'dni 12345678 - Z', 'dni ***4567**'],
  ['NIE con guiones', 'NIE X-1234567-L', 'NIE ****4567*'],
  ['Con separadores y control erróneo: sin cambios', 'ref 12.345.678-A', 'ref 12.345.678-A'],
  ['Parte de un número mayor: sin cambios', '1.12.345.678 Z', '1.12.345.678 Z'],
  ['Ruta escolar con guion y letra válida: sin cambios', '(RUTA 28000000-F).', '(RUTA 28000000-F).'],
  ['El mismo número sin la palabra «ruta»: se enmascara', 'ref 28000000-F', 'ref ***0000**'],
  ['Ruta escolar seguida: sin cambios', 'RUTA 28000000F', 'RUTA 28000000F'],
  ['Rutas, con signos tras la palabra: sin cambios', 'Rutas: (28000000 F)', 'Rutas: (28000000 F)'],
  ['Espacio y letra minúscula (conjunción): sin cambios', 'entre 10.000.008 e 20.000.000', 'entre 10.000.008 e 20.000.000'],
  ['Espacio y letra minúscula con control correcto: sin cambios', 'dni 12345678 z', 'dni 12345678 z'],
]);

for (const [descripcion, texto, esperado] of CASOS_TEXTO) {
  assert(descripcion, enmascararTexto(texto), esperado);
}
assertDeep('nifsEnTexto() solo da los de control correcto', nifsEnTexto(`${DNI} y 28045049X`), [DNI]);
assertDeep('nifsEnTexto() los da tal como están escritos', nifsEnTexto('dni 12.345.678-Z'), ['12.345.678-Z']);

console.log('\n📋 Tests: identificadores compuestos (NIF y nombre)');

/** NIF que identifican a una persona y no son fiables, y su máscara */
const NIF_PERSONA_NO_FIABLES = Object.freeze([
  ['DNI con control erróneo', DNI_CONTROL_ERRONEO, '***4567**'],
  ['DNI sin letra', '12345678', '***4567*'],
  ['DNI tapado por la fuente', '12XX5678Z', '****567**'],
  ['NIE con control erróneo', 'X1234567A', '****4567*'],
]);
const NOMBRE_PERSONA = 'juan perez garcia';
const compuesto = nif => `${nif}${SEPARADOR_NIF_NOMBRE}${NOMBRE_PERSONA}`;

for (const [descripcion, nif, mascara] of NIF_PERSONA_NO_FIABLES) {
  for (const campo of CAMPOS_NIF) {
    assertDeep(`${descripcion}: se enmascara en ${campo}`,
      enmascararDatos({ [campo]: compuesto(nif) }), { [campo]: compuesto(mascara) });
  }
  assertDeep(`${descripcion}: se enmascara en una clave`,
    enmascararDatos({ [compuesto(nif)]: 1 }), { [compuesto(mascara)]: 1 });
  assert(`${descripcion}: nifsSinEnmascarar() lo ve`, nifsSinEnmascarar({ entity_id: compuesto(nif) }).length, 1);
  assert(`${descripcion}: ya enmascarado no se señala`, nifsSinEnmascarar({ entity_id: compuesto(mascara) }).length, 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: contrato y registro enteros
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: enmascararDatos() — todos los campos');

const URL_CON_DNI = `https://contrataciondelestado.es/wps/poc?idEvl=a-${DNI}-b`;
const contratoConDni = {
  id: 'c1',
  objeto: `Servicio prestado por ${DNI}`,
  adjudicatario: 'JUAN PÉREZ',
  nif_adjudicatario: DNI,
  entity_id: DNI,
  url_origen: URL_CON_DNI,
  importe: 1000,
  lotes: [
    { lote: '1', adjudicatario: 'JUAN PÉREZ', nif_adjudicatario: NIE },
    { lote: '2', adjudicatario: 'EMPRESA, S.L.', nif_adjudicatario: CIF },
  ],
  miembros_ute: [`JUAN PÉREZ ${DNI}`],
};
const contratoEnmascarado = enmascararDatos(contratoConDni);

assert('NIF del adjudicatario', contratoEnmascarado.nif_adjudicatario, '***4567**');
assert('entity_id con forma de DNI', contratoEnmascarado.entity_id, '***4567**');
assert('Objeto', contratoEnmascarado.objeto, 'Servicio prestado por ***4567**');
assert('NIF de un lote de persona física', contratoEnmascarado.lotes[0].nif_adjudicatario, '****4567*');
assert('NIF de un lote de persona jurídica: sin cambios', contratoEnmascarado.lotes[1].nif_adjudicatario, CIF);
assertDeep('Miembros de UTE', contratoEnmascarado.miembros_ute, ['JUAN PÉREZ ***4567**']);
assert('El enlace a la fuente no se toca', contratoEnmascarado.url_origen, URL_CON_DNI);
assert('Los números no se tocan', contratoEnmascarado.importe, 1000);
assert('No modifica el original', contratoConDni.nif_adjudicatario, DNI);
assertDeep('Es idempotente', enmascararDatos(contratoEnmascarado), contratoEnmascarado);

const registroConDni = { empresas: { [DNI]: { nombre_canonico: 'JUAN PÉREZ' }, '12345678': { nombre_canonico: 'X' } } };
assertDeep('Las claves con forma de NIF se enmascaran',
  Object.keys(enmascararDatos(registroConDni).empresas).sort(), ['***4567*', '***4567**']);

console.log('\n📋 Tests: nifsSinEnmascarar()');

const encontrados = nifsSinEnmascarar(contratoConDni, 'c1');
assert('Encuentra todos los NIF sin enmascarar del contrato', encontrados.length, 5);
assert('Los da ya enmascarados, para poder mostrarlos', encontrados.some(({ enmascarado }) => enmascarado.includes(DNI)), false);
assert('Da la ruta de cada uno', encontrados.some(({ ruta }) => ruta === 'c1.lotes[0].nif_adjudicatario'), true);
assert('Nada en un contrato ya enmascarado', nifsSinEnmascarar(contratoEnmascarado).length, 0);

const contratoDeFuente = {
  nif_adjudicatario: DNI_CON_CERO,
  entity_id: DNI_TAPADOS[0],
  lotes: [{ nif_adjudicatario: DNI_TAPADOS[1] }],
};
assert('Encuentra los NIF con cero delante y los tapados por la fuente', nifsSinEnmascarar(contratoDeFuente).length, 3);
assert('…y no queda ninguno tras enmascarar', nifsSinEnmascarar(enmascararDatos(contratoDeFuente)).length, 0);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: ids de persona física
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: seudonimizarPersonas() — ids que no salen del DNI');

/**
 * Contrato mínimo para la resolución.
 * @param {string} id
 * @param {string} adjudicatario
 * @param {string|null} nif
 * @param {string} [entityId]
 * @returns {object}
 */
function contrato(id, adjudicatario, nif, entityId) {
  return { id, adjudicatario, nif_adjudicatario: nif, ...(entityId ? { entity_id: entityId } : {}) };
}

{
  const { contratos, idPorNif, nuevas, reutilizadas } = seudonimizarPersonas([
    contrato('b', 'JUAN PÉREZ', DNI),
    contrato('a', 'Juan Pérez', DNI),
    contrato('c', 'ANA GÓMEZ', DNI_OTRO),
    contrato('d', 'EMPRESA, S.L.', CIF),
  ]);
  assert('Un id por persona', idPorNif.size, 2);
  assert('Mismo DNI, mismo id', contratos[0].nif_adjudicatario, contratos[1].nif_adjudicatario);
  assert('El id es de persona física', esIdPersona(contratos[0].nif_adjudicatario), true);
  assert('El id no contiene el DNI', contratos[0].nif_adjudicatario.includes('4567'), false);
  assert('Numeración por el primer id de contrato, no por el DNI', idPorNif.get(DNI), 'pf-00001');
  assert('Segunda persona', idPorNif.get(DNI_OTRO), 'pf-00002');
  assert('Las dos son nuevas', `${nuevas}/${reutilizadas}`, '2/0');
  assert('Un CIF no cambia', contratos[3].nif_adjudicatario, CIF);
}

{
  const publicados = [
    contrato('p1', 'JUAN PÉREZ', '***4567**', 'pf-00007'),
    contrato('p2', 'ANA GÓMEZ', '***4567**', 'pf-00003'),
  ];
  const { contratos, idPorNif, nuevas, reutilizadas } = seudonimizarPersonas([
    ...publicados,
    contrato('n1', 'Juan Pérez', DNI_MISMA_MASCARA),
    contrato('n2', 'PEDRO RUIZ', DNI_MISMA_MASCARA_2),
  ], { empresas: { 'pf-00010': { nombre_canonico: 'BORRADA' } } });
  assert('Un publicado conserva su id', contratos[0].nif_adjudicatario, 'pf-00007');
  assert('Mismo NIF enmascarado y mismo nombre: toma el id publicado', idPorNif.get(DNI_MISMA_MASCARA), 'pf-00007');
  assert('Mismo NIF enmascarado y otro nombre: id nuevo, tras el mayor del registro', idPorNif.get(DNI_MISMA_MASCARA_2), 'pf-00011');
  assert('Una reutilizada y una nueva', `${nuevas}/${reutilizadas}`, '1/1');
}

{
  const { idPorNif, ambiguas } = seudonimizarPersonas([
    contrato('p1', 'JUAN PÉREZ', '***4567**', 'pf-00001'),
    contrato('p2', 'JUAN PÉREZ', '***4567**', 'pf-00002'),
    contrato('n1', 'JUAN PÉREZ', DNI),
  ]);
  assert('Casa con dos personas publicadas: id nuevo', idPorNif.get(DNI), 'pf-00003');
  assert('Se cuenta como ambigua', ambiguas, 1);
}

{
  const { contratos, idPorNif } = seudonimizarPersonas([contrato('e', 'JUAN PÉREZ', DNI_CONTROL_ERRONEO)]);
  assert('NIF de persona física no fiable: sin id', idPorNif.size, 0);
  assert('NIF de persona física no fiable: queda enmascarado', contratos[0].nif_adjudicatario, '***4567**');
}

console.log('\n📋 Tests: quitarNifsPersonaDelRegistro()');

{
  const registro = {
    empresas: {
      [DNI]: { nombre_canonico: 'JUAN PÉREZ', aliases: ['J. PÉREZ'], fuente: 'manual' },
      [DNI_OTRO]: { nombre_canonico: 'SIN CONTRATOS', aliases: [] },
      [CIF]: { nombre_canonico: 'EMPRESA, S.L.', aliases: [] },
    },
    aliases_sin_nif: {},
    organismos: { o: { nombre_canonico: 'Ayuntamiento' } },
  };
  const limpio = quitarNifsPersonaDelRegistro(registro, new Map([[DNI, 'pf-00001']]));
  assertDeep('La entrada del DNI pasa a su id; la de un DNI sin id se descarta', Object.keys(limpio.empresas).sort(), [CIF, 'pf-00001']);
  assert('Conserva el nombre canónico manual', limpio.empresas['pf-00001'].fuente, 'manual');
  assert('No modifica el original', DNI in registro.empresas, true);
  assert('Conserva los organismos', limpio.organismos.o.nombre_canonico, 'Ayuntamiento');
}

{
  const registro = { empresas: Object.fromEntries([DNI_CON_CERO, ...DNI_TAPADOS].map(clave => [clave, { nombre_canonico: 'JUAN PÉREZ' }])) };
  assertDeep('Descarta las claves con cero delante o tapadas por la fuente',
    Object.keys(quitarNifsPersonaDelRegistro(registro, new Map()).empresas), []);
}

console.log('\n📋 Tests: resolución con ids de persona física');

{
  const { contratos } = seudonimizarPersonas([
    contrato('a', 'JUAN PÉREZ', DNI),
    contrato('b', 'J. PÉREZ', DNI),
    contrato('c', 'J. PÉREZ', null),
  ]);
  const registro = construirRegistro(contratos);
  const { contratos: resueltos } = aplicarResolucion(contratos, new EntityResolver(registro));
  assertDeep('Los contratos de la persona toman su id', resueltos.map(c => c.entity_id), ['pf-00001', 'pf-00001', 'pf-00001']);
  assert('El registro no tiene el DNI', DNI in registro.empresas, false);
  assert('El alias sin NIF apunta al id', registro.aliases_sin_nif['j perez'], 'pf-00001');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: lo publicado no lleva DNI ni NIE
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: lo publicado no lleva NIF de persona física sin enmascarar');

{
  const { ficheros, hallazgos } = buscarNifsEnCarpeta(DATOS_PUBLICADOS);
  hallazgos.slice(0, 5).forEach(({ fichero, ruta, enmascarado }) => console.error(`     ${fichero}${ruta}: ${enmascarado}`));
  assert(`data/processed/: 0 NIF sin enmascarar en ${ficheros} ficheros`, hallazgos.length, 0);
}

console.log('\n📋 Tests: build-web.js no genera un sitio con NIF sin enmascarar');

{
  const raiz = crearEntornoTemporal();
  fs.cpSync(path.join(RAIZ, 'src/web'), path.join(raiz, 'src/web'), { recursive: true });
  const construir = async (objeto) => {
    await publicarEnEntorno(raiz, [{ id: 'qa-1', objeto, fecha_publicacion: '2026-09-01' }]);
    return ejecutarConSalida(raiz, 'build-web.js');
  };

  const limpio = await construir('Suministro de papel');
  assert('sin NIF genera el sitio', limpio.codigo, 0);
  const conNif = await construir(`Servicio prestado por ${DNI}`);
  assert('con un DNI en un contrato termina con error', conNif.codigo, 1);
  assert('…que lo explica', conNif.salida.includes('NIF de persona física sin enmascarar'), true);
  assert('…sin mostrar el DNI', conNif.salida.includes(DNI), false);
}

terminar();
