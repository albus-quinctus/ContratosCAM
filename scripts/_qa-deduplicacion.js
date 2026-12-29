/**
 * scripts/_qa-deduplicacion.js
 *
 * Suite de tests unitarios para el módulo de resolución de entidades.
 * Verifica: claveEmpresa, claveOrganismo, nombreCanónico, diceCoefficient,
 * EntityResolver, construirRegistro y aplicarResolucion, incluida la
 * resolución con NIF no fiables y el nombre original de la fuente.
 *
 * Uso: node scripts/_qa-deduplicacion.js
 */

import {
  claveEmpresa,
  claveOrganismo,
  nombreCanónico,
  diceCoefficient,
  EntityResolver,
  construirRegistro,
  aplicarResolucion,
  indiceNifsPorNombre,
  esNifDeUte,
  VIA_RESOLUCION,
  MOTIVO_REVISION,
  FUENTE_EMPRESA,
} from './lib/entity-resolver.js';
import { NOMBRES_SIN_ASIGNAR } from './lib/empresas-conocidas.js';
import { assert, assertApprox, assertDeep, terminar } from './lib/qa.js';

// ─────────────────────────────────────────────────────────────────────────────
// Tests: claveEmpresa
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: claveEmpresa()');

assert('Minúsculas y sin puntos',
  claveEmpresa('RECIO, S.L.'), 'recio sl');

assert('Sin tildes',
  claveEmpresa('Construcción Técnica, S.A.'), 'construccion tecnica sa');

assert('Variantes de ACSA convergen',
  claveEmpresa('ACSA, Obras e Infraestructuras, S.A.U.'),
  claveEmpresa('ACSA Obras e Infraestructuras SAU'));

assert('Conserva forma jurídica (SL ≠ SA)',
  claveEmpresa('RECIO S.L.') !== claveEmpresa('RECIO S.A.'), true);

assert('Espacios múltiples se colapsan',
  claveEmpresa('  Empresa   Test   S.L.  '), 'empresa test sl');

assert('Punto y coma se elimina',
  claveEmpresa('Empresa; Test; S.L.'), 'empresa test sl');

assert('String vacío con espacios',
  claveEmpresa('   '), '');

for (const variante of ['RECIO, S. L.', 'RECIO - S.L.', 'RECIO- SL', 'RECIO -S L', 'RECIO – S . L .']) {
  assert(`«${variante}» es «recio sl»`, claveEmpresa(variante), 'recio sl');
}
assert('Junta la sigla más larga', claveEmpresa('ACME S. A. U.'), 'acme sau');
assert('El guion dentro de una palabra se conserva', claveEmpresa('Coca-Cola, S.A.'), 'coca-cola sa');
assert('Las letras que no son una sigla societaria no se juntan', claveEmpresa('M Y J GARCIA'), 'm y j garcia');
assert('Una letra que abre el nombre no se junta', claveEmpresa('S A GARCIA'), 's a garcia');

// ─────────────────────────────────────────────────────────────────────────────
// Tests: claveOrganismo
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: claveOrganismo()');

assert('Elimina toda puntuación',
  claveOrganismo('Consejería de Educación, Ciencia y Universidades'),
  'consejeria de educacion ciencia y universidades');

assert('Paréntesis y guiones se eliminan',
  claveOrganismo('Canal de Isabel II (Gestión)'),
  'canal de isabel ii gestion');

assert('Variantes convergen',
  claveOrganismo('CONSEJERÍA DE EDUCACIÓN'),
  claveOrganismo('Consejeria de Educacion'));

assert('Puntuación se reemplaza por espacio (D.G. → d g)',
  claveOrganismo('D.G. de Patrimonio / Cultura'),
  'd g de patrimonio cultura');

// ─────────────────────────────────────────────────────────────────────────────
// Tests: nombreCanónico
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: nombreCanónico()');

assert('Elige el más frecuente',
  nombreCanónico(new Map([['ACSA S.A.U.', 3], ['ACSA, S.A.U.', 1], ['Acsa SAU', 1]])),
  'ACSA S.A.U.');

assert('Empate → elige el más largo',
  nombreCanónico(new Map([['RECIO S.L.', 2], ['RECIO, S.L.', 2]])),
  'RECIO, S.L.');

assert('Un solo nombre',
  nombreCanónico(new Map([['Empresa Única', 5]])),
  'Empresa Única');

// ─────────────────────────────────────────────────────────────────────────────
// Tests: diceCoefficient
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: diceCoefficient()');

assert('Strings idénticos → 1',
  diceCoefficient('hello', 'hello'), 1);

assert('Strings totalmente distintos → 0',
  diceCoefficient('ab', 'cd'), 0);

assert('String corto (1 char) → 0',
  diceCoefficient('a', 'ab'), 0);

assertApprox('Strings similares → alto',
  diceCoefficient('ofipapel center', 'ofi papel center'), 0.86, 0.1);

assertApprox('Strings muy distintos → bajo',
  diceCoefficient('empresa abc', 'xyz corporation'), 0.1, 0.15);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: EntityResolver
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: EntityResolver');

const registroTest = {
  empresas: {
    'A12345674': {
      nombre_canonico: 'ACSA Obras e Infraestructuras S.A.U.',
      aliases: ['ACSA, Obras e Infraestructuras, S.A.U.', 'ACSA S.A.U.', 'Acsa SAU'],
      fuente: 'auto',
    },
    'B87654323': {
      nombre_canonico: 'Recio S.L.',
      aliases: ['RECIO, S.L.', 'RECIO S.L.'],
      fuente: 'auto',
    },
  },
  aliases_sin_nif: {
    'recio sl': 'B87654323',
  },
  organismos: {
    'org1': {
      nombre_canonico: 'Consejería de Educación, Ciencia y Universidades',
      aliases: ['Consejeria de Educacion', 'CONSEJERÍA DE EDUCACIÓN, CIENCIA Y UNIVERSIDADES'],
    },
  },
};

const resolverBase = new EntityResolver(registroTest);

// Resolución por NIF exacto
{
  const r = resolverBase.resolverEmpresa('ACSA S.A.U.', 'A12345674');
  assert('Resolver por NIF → entityId correcto', r.entityId, 'A12345674');
  assert('Resolver por NIF → nombre canónico', r.nombreCanónico, 'ACSA Obras e Infraestructuras S.A.U.');
}

// Resolución por clave normalizada (alias)
{
  const r = resolverBase.resolverEmpresa('ACSA, Obras e Infraestructuras, S.A.U.', null);
  assert('Resolver por alias → entityId correcto', r.entityId, 'A12345674');
  assert('Resolver por alias → nombre canónico', r.nombreCanónico, 'ACSA Obras e Infraestructuras S.A.U.');
}

// Resolución por alias_sin_nif
{
  const r = resolverBase.resolverEmpresa('RECIO SL', null);
  assert('Resolver por alias_sin_nif → entityId', r.entityId, 'B87654323');
  assert('Resolver por alias_sin_nif → nombre canónico', r.nombreCanónico, 'Recio S.L.');
}

// NIF no fiable y sin candidato → id compuesto
{
  const r = resolverBase.resolverEmpresa('Empresa Desconocida', 'X99999999');
  assert('NIF no fiable y sin candidato → id con su NIF y su nombre', r.entityId, 'X99999999|empresa desconocida');
  assert('NIF no registrado → nombre = original', r.nombreCanónico, 'Empresa Desconocida');
}

// Sin NIF ni match → null
{
  const r = resolverBase.resolverEmpresa('Empresa Totalmente Nueva', null);
  assert('Sin match → entityId null', r.entityId, null);
  assert('Sin match → nombreCanónico null', r.nombreCanónico, null);
}

// Resolver organismo
{
  const r = resolverBase.resolverOrganismo('Consejeria de Educacion');
  assert('Organismo alias → nombre canónico',
    r, 'Consejería de Educación, Ciencia y Universidades');
}

{
  const r = resolverBase.resolverOrganismo('Organismo Desconocido');
  assert('Organismo sin match → devuelve original', r, 'Organismo Desconocido');
}

{
  const r = resolverBase.resolverOrganismo(null);
  assert('Organismo null → null', r, null);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: construirRegistro
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: construirRegistro()');

const contratosTest = [
  { adjudicatario: 'ACSA S.A.U.', nif_adjudicatario: 'A12345674', organismo: 'Test' },
  { adjudicatario: 'ACSA S.A.U.', nif_adjudicatario: 'A12345674', organismo: 'Test' },
  { adjudicatario: 'ACSA S.A.U.', nif_adjudicatario: 'A12345674', organismo: 'Test' },
  { adjudicatario: 'ACSA, Obras e Infraestructuras, S.A.U.', nif_adjudicatario: 'A12345674', organismo: 'Test' },
  { adjudicatario: 'Acsa SAU', nif_adjudicatario: 'A12345674', organismo: 'Test' },
  { adjudicatario: 'Recio S.L.', nif_adjudicatario: 'B11111119', organismo: 'Test' },
  { adjudicatario: 'RECIO, S.L.', nif_adjudicatario: 'B11111119', organismo: 'Test' },
  { adjudicatario: 'Empresa Sin NIF', nif_adjudicatario: null, organismo: 'Test' },
  { adjudicatario: 'Empresa Sin NIF', nif_adjudicatario: null, organismo: 'Test' },
];

const registroBase = construirRegistro(contratosTest);

assert('Registro tiene empresa A12345674',
  registroBase.empresas['A12345674'] !== undefined, true);

assert('Nombre canónico ACSA = más frecuente',
  registroBase.empresas['A12345674'].nombre_canonico, 'ACSA S.A.U.');

assert('Aliases ACSA incluye variantes',
  registroBase.empresas['A12345674'].aliases.length >= 2, true);

assert('Registro tiene empresa B11111119',
  registroBase.empresas['B11111119'] !== undefined, true);

assert('Nombre canónico Recio (empate → más largo)',
  registroBase.empresas['B11111119'].nombre_canonico, 'RECIO, S.L.');

// Tests: detección automática de organismos
const contratosOrg = [
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Adif, Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Adif, Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Adif, Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'ADIF-Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Adif — Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Adif Alta Velocidad' },
  { adjudicatario: 'X', nif_adjudicatario: null, organismo: 'Organismo Único' },
];

const registroOrg = construirRegistro(contratosOrg);
const claveAdif = claveOrganismo('Adif, Alta Velocidad');

assert('Detecta organismo ADIF con variantes',
  registroOrg.organismos[claveAdif] !== undefined, true);

assert('Nombre canónico ADIF = más frecuente',
  registroOrg.organismos[claveAdif].nombre_canonico, 'Adif, Alta Velocidad');

assert('Aliases ADIF incluye variantes',
  registroOrg.organismos[claveAdif].aliases.length >= 2, true);

assert('Organismo sin variantes NO se registra',
  registroOrg.organismos[claveOrganismo('Organismo Único')], undefined);

// Verificar que el resolver unifica ADIF
const resolverOrg = new EntityResolver(registroOrg);
assert('Resolver ADIF-Alta Velocidad → canónico',
  resolverOrg.resolverOrganismo('ADIF-Alta Velocidad'), 'Adif, Alta Velocidad');
assert('Resolver Adif — Alta Velocidad → canónico',
  resolverOrg.resolverOrganismo('Adif — Alta Velocidad'), 'Adif, Alta Velocidad');
assert('Resolver Adif Alta Velocidad → canónico',
  resolverOrg.resolverOrganismo('Adif Alta Velocidad'), 'Adif, Alta Velocidad');

// ─────────────────────────────────────────────────────────────────────────────
// Tests: aplicarResolucion
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: aplicarResolucion()');

const registroParaResolver = construirRegistro(contratosTest);
const resolverTest = new EntityResolver(registroParaResolver);

const { contratos: resueltosBase, stats } = aplicarResolucion(contratosTest, resolverTest);

assert('Todos los contratos se procesan',
  resueltosBase.length, contratosTest.length);

assert('Contratos con NIF tienen entity_id',
  resueltosBase[0].entity_id, 'A12345674');

assert('Nombre unificado para ACSA variante',
  resueltosBase[3].adjudicatario, 'ACSA S.A.U.');

assert('Stats: resueltos > 0',
  stats.resueltos > 0, true);

assert('Contratos sin NIF tienen entity_id provisional (clave)',
  resueltosBase[7].entity_id, claveEmpresa('Empresa Sin NIF'));

assert('entity_id provisional es consistente entre variantes iguales',
  resueltosBase[7].entity_id, resueltosBase[8].entity_id);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: integración con ranking (simulación)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: integración ranking (agrupación por entity_id)');

// Simular lo que haría construirRanking del frontend
function construirRankingSimple(contratos) {
  const mapa = new Map();
  for (const c of contratos) {
    if (!c.adjudicatario) continue;
    let clave;
    if (c.entity_id) {
      clave = 'EID:' + c.entity_id;
    } else if (c.nif_adjudicatario) {
      clave = 'NIF:' + c.nif_adjudicatario;
    } else {
      clave = 'NOMBRE:' + claveEmpresa(c.adjudicatario);
    }
    if (!mapa.has(clave)) mapa.set(clave, { nombre: c.adjudicatario, count: 0, importe: 0 });
    const e = mapa.get(clave);
    e.count++;
    e.importe += c.importe || 0;
  }
  return [...mapa.values()];
}

const contratosResueltos = resueltosBase;
const ranking = construirRankingSimple(contratosResueltos);

// ACSA (5 contratos con NIF A12345674) debe ser 1 entrada
const entradaACSA = ranking.find(e => e.nombre === 'ACSA S.A.U.');
assert('ACSA agrupa 5 contratos en 1 entrada', entradaACSA.count, 5);

// Recio (2 contratos con NIF B11111119) debe ser 1 entrada
const entradaRecio = ranking.find(e => e.nombre.includes('RECIO') || e.nombre.includes('Recio'));
assert('Recio agrupa 2 contratos en 1 entrada', entradaRecio.count, 2);

// Empresa Sin NIF (2 contratos) debe ser 1 entrada
const entradaSinNIF = ranking.find(e => e.nombre.includes('Sin NIF'));
assert('Empresa sin NIF agrupa por entity_id provisional', entradaSinNIF.count, 2);

// Total de entradas en el ranking
assert('Ranking tiene 3 entradas únicas', ranking.length, 3);

// ─────────────────────────────────────────────────────────────────────────────
// Tests: NIF no fiables, alias ajenos y nombre original
// Los NIF y los nombres son inventados; cada caso imita uno real.
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: resolución con NIF no fiables');

/** Contrato de prueba con la forma que llega a resolve-entities.js */
function contratoPrueba(id, adjudicatario, nif) {
  return { id, adjudicatario, nif_adjudicatario: nif, organismo: 'Test' };
}

/**
 * Construye el registro y aplica la resolución, como hace resolve-entities.js.
 * @param {object[]} contratos
 * @param {object} [opciones] - Opciones de construirRegistro y EntityResolver
 */
function resolverTodo(contratos, opciones = {}) {
  const registro = construirRegistro(contratos, null, opciones);
  const resolver = new EntityResolver(registro, opciones);
  return { registro, resolver, ...aplicarResolucion(contratos, resolver) };
}

const porId = (resueltos, id) => resueltos.find(c => c.id === id);
const revisionDe = (revision, id) => revision.find(fila => fila.id === id);

// F1: errata en el NIF (imita un caso real de una multinacional con varios NIF mal escritos)
{
  const { registro, resolver, contratos: resueltos, revision } = resolverTodo([
    contratoPrueba('f1-1', 'ELECTRO MEDICA SA', 'A12345674'),
    contratoPrueba('f1-2', 'ELECTRO MEDICA SA', 'A12345674'),
    contratoPrueba('f1-3', 'ELECTRO MEDICA SA', 'A12345674'),
    contratoPrueba('f1-4', 'ELECTRO MEDICA, S.A.', 'A123456774'),
    contratoPrueba('f1-5', 'ELECTRO MEDICA, S.A.', 'A12345678'),
  ]);
  for (const id of ['f1-4', 'f1-5']) {
    const c = porId(resueltos, id);
    assert(`F1 ${id}: se agrupa con el NIF válido`, c.entity_id, 'A12345674');
    assert(`F1 ${id}: muestra el nombre canónico`, c.adjudicatario, 'ELECTRO MEDICA SA');
    assert(`F1 ${id}: guarda el nombre original`, c.adjudicatario_original, 'ELECTRO MEDICA, S.A.');
  }
  assert('F1: el NIF del contrato no se modifica', porId(resueltos, 'f1-4').nif_adjudicatario, 'A123456774');
  assert('F1: la vía es NIF_AGRUPADO',
    resolver.resolverEmpresa('ELECTRO MEDICA, S.A.', 'A12345678').via, VIA_RESOLUCION.NIF_AGRUPADO);
  assert('F1: el NIF de formato desconocido no entra en el registro', 'A123456774' in registro.empresas, false);
  assert('F1: el NIF de formato desconocido queda fuera del índice',
    [...indiceNifsPorNombre(registro).values()].some(nifs => nifs.has('A123456774')), false);
  assert('F1: el NIF válido no cambia', porId(resueltos, 'f1-1').adjudicatario_original, undefined);
  assert('F1: no hay filas de revisión', revision.length, 0);
}

// F2: nombre de una empresa publicado con el NIF de otra (imita un caso real de alias ajeno)
{
  const contratosF2 = [
    contratoPrueba('f2-1', 'MAQUINAS VENDING SA', 'B87654323'),
    contratoPrueba('f2-2', 'MAQUINAS VENDING SA', 'B87654323'),
    contratoPrueba('f2-3', 'MAQUINAS VENDING SA', 'B87654323'),
    contratoPrueba('f2-4', 'CENTRO ARBITRAJE SAU', 'B87654323'),
    contratoPrueba('f2-5', 'CENTRO ARBITRAJE SAU', 'A23456783'),
    contratoPrueba('f2-6', 'CENTRO ARBITRAJE SAU', 'A23456783'),
    contratoPrueba('f2-7', 'CENTRO ARBITRAJE SAU', null),
  ];
  const { contratos: resueltos, revision } = resolverTodo(contratosF2);
  assert('F2: la empresa con NIF propio no se renombra', porId(resueltos, 'f2-5').adjudicatario, 'CENTRO ARBITRAJE SAU');
  assert('F2: …ni cambia de entidad', porId(resueltos, 'f2-5').entity_id, 'A23456783');
  assert('F2: con el NIF ajeno muestra el canónico', porId(resueltos, 'f2-4').adjudicatario, 'MAQUINAS VENDING SA');
  assert('F2: …y guarda el original', porId(resueltos, 'f2-4').adjudicatario_original, 'CENTRO ARBITRAJE SAU');
  assert('F2: sin NIF queda con id provisional', porId(resueltos, 'f2-7').entity_id, claveEmpresa('CENTRO ARBITRAJE SAU'));
  assert('F2: sin NIF conserva su nombre', porId(resueltos, 'f2-7').adjudicatario, 'CENTRO ARBITRAJE SAU');
  assertDeep('F2: sin NIF va a revisión con los dos candidatos',
    [revisionDe(revision, 'f2-7').motivo, revisionDe(revision, 'f2-7').candidatos],
    [MOTIVO_REVISION.SIN_NIF_NOMBRE_AMBIGUO, ['A23456783', 'B87654323']]);

  // Nombre que solo aparece con el NIF de otra empresa
  const contratosAjeno = [
    contratoPrueba('f2b-1', 'MAQUINAS VENDING SA', 'B87654323'),
    contratoPrueba('f2b-2', 'PRODUCTOS DEL NORTE SL', 'B87654323'),
    contratoPrueba('f2b-3', 'PRODUCTOS DEL NORTE SL', null),
  ];
  assert('F2: sin lista de excluidos, el nombre ajeno se asigna por nombre',
    porId(resolverTodo(contratosAjeno, { nombresExcluidos: [] }).contratos, 'f2b-3').entity_id, 'B87654323');
  const excluido = resolverTodo(contratosAjeno, { nombresExcluidos: ['PRODUCTOS DEL NORTE SL'] }).contratos;
  assert('F2: en la lista de excluidos, sin NIF queda provisional',
    porId(excluido, 'f2b-3').entity_id, claveEmpresa('PRODUCTOS DEL NORTE SL'));

  // Lista por defecto: ARBITRADE CENTRO publicada con el NIF de otra empresa
  const arbitrade = resolverTodo([
    contratoPrueba('f2c-1', 'MAQUINAS VENDING SA', 'B87654323'),
    contratoPrueba('f2c-2', 'ARBITRADE CENTRO, S.A.U.', 'B87654323'),
    contratoPrueba('f2c-3', 'ARBITRADE CENTRO S.A.U.', null),
  ]).contratos;
  assert('F2: la lista por defecto incluye ARBITRADE CENTRO', NOMBRES_SIN_ASIGNAR.includes('ARBITRADE CENTRO SAU'), true);
  assert('F2: ARBITRADE CENTRO sin NIF no se asigna a otra empresa',
    porId(arbitrade, 'f2c-3').entity_id, claveEmpresa('ARBITRADE CENTRO S.A.U.'));
}

// F3: nombre genérico que usan dos empresas distintas
{
  const base = [
    contratoPrueba('f3-1', 'SERVICIOS GENERALES SL', 'B11111119'),
    contratoPrueba('f3-2', 'SERVICIOS GENERALES SL', 'B22222228'),
  ];
  for (const [descripcion, orden] of [['en orden', base], ['en orden inverso', [...base].reverse()]]) {
    const contratosF3 = [
      ...orden,
      contratoPrueba('f3-3', 'SERVICIOS GENERALES SL', null),
      contratoPrueba('f3-4', 'SERVICIOS GENERALES SL', 'B11111111'),
    ];
    const { registro, contratos: resueltos, revision } = resolverTodo(contratosF3);
    assert(`F3 (${descripcion}): sin NIF queda provisional`,
      porId(resueltos, 'f3-3').entity_id, claveEmpresa('SERVICIOS GENERALES SL'));
    assert(`F3 (${descripcion}): sin NIF va a revisión`, revisionDe(revision, 'f3-3').motivo, MOTIVO_REVISION.SIN_NIF_NOMBRE_AMBIGUO);
    assert(`F3 (${descripcion}): aliases_sin_nif no tiene la clave`,
      claveEmpresa('SERVICIOS GENERALES SL') in registro.aliases_sin_nif, false);
    assert(`F3 (${descripcion}): con NIF no válido, id con su NIF y su nombre`,
      porId(resueltos, 'f3-4').entity_id, 'B11111111|servicios generales sl');
    assert(`F3 (${descripcion}): …y va a revisión por nombre ambiguo`,
      revisionDe(revision, 'f3-4').motivo, MOTIVO_REVISION.NIF_NO_VALIDO_NOMBRE_AMBIGUO);
  }
}

// F4: siglas legítimas de una empresa (imita un caso real de alias por siglas)
{
  const { resolver, contratos: resueltos } = resolverTodo([
    contratoPrueba('f4-1', 'SOCIEDAD IBERICA DE INSTALACIONES SA', 'A11111119'),
    contratoPrueba('f4-2', 'SOCIEDAD IBERICA DE INSTALACIONES SA', 'A11111119'),
    contratoPrueba('f4-3', 'SOCIEDAD IBERICA DE INSTALACIONES SA', 'A11111119'),
    contratoPrueba('f4-4', 'SII', 'A11111119'),
    contratoPrueba('f4-5', 'SII', null),
  ]);
  assertDeep('F4: las siglas con NIF y sin NIF son la misma entidad',
    [porId(resueltos, 'f4-4').entity_id, porId(resueltos, 'f4-5').entity_id], ['A11111119', 'A11111119']);
  assert('F4: las siglas muestran el canónico', porId(resueltos, 'f4-5').adjudicatario, 'SOCIEDAD IBERICA DE INSTALACIONES SA');
  assert('F4: sin NIF, la vía es NOMBRE', resolver.resolverEmpresa('SII', null).via, VIA_RESOLUCION.NOMBRE);
}

// F5: UTE con el mismo nombre y NIF distintos
{
  const { contratos: resueltos, revision } = resolverTodo([
    contratoPrueba('f5-1', 'UTE OBRAS NORTE', 'U11111119'),
    contratoPrueba('f5-2', 'UTE OBRAS NORTE', 'U22222228'),
    contratoPrueba('f5-3', 'UTE OBRAS NORTE', null),
  ]);
  assertDeep('F5: cada UTE conserva su NIF',
    [porId(resueltos, 'f5-1').entity_id, porId(resueltos, 'f5-2').entity_id], ['U11111119', 'U22222228']);
  assert('F5: sin NIF va a revisión', revisionDe(revision, 'f5-3').motivo, MOTIVO_REVISION.SIN_NIF_NOMBRE_AMBIGUO);
  assert('F5: esNifDeUte reconoce el NIF de una UTE', esNifDeUte('U11111119'), true);
  assert('F5: esNifDeUte no reconoce el de una sociedad', esNifDeUte('A11111119'), false);
}

// F6: NIF de relleno junto a un NIF válido
{
  const { contratos: resueltos, revision } = resolverTodo([
    contratoPrueba('f6-1', 'UTE LIMPIEZA SUR', 'A00000000'),
    contratoPrueba('f6-2', 'UTE LIMPIEZA SUR', 'U33333337'),
  ]);
  assert('F6: el de relleno se agrupa con el NIF válido', porId(resueltos, 'f6-1').entity_id, 'U33333337');
  assert('F6: …sin tocar su NIF', porId(resueltos, 'f6-1').nif_adjudicatario, 'A00000000');
  assert('F6: no hay revisión', revision.length, 0);

  const sinCandidato = resolverTodo([contratoPrueba('f6-3', 'EMPRESA SOLA SL', 'A00000000')]);
  assert('F6: de relleno y sin candidato, id con su NIF y su nombre',
    sinCandidato.contratos[0].entity_id, 'A00000000|empresa sola sl');
  assert('F6: …y va a revisión', sinCandidato.revision[0].motivo, MOTIVO_REVISION.NIF_NO_VALIDO_SIN_CANDIDATO);
}

// F8: dos adjudicatarios distintos con el mismo NIF de relleno o enmascarado
// Con un NIF enmascarado, una sociedad se identifica solo por su nombre: una
// clave que empiece por el NIF la web la trata como persona física
for (const [nif, idDe] of [
  ['A00000000', nombre => `A00000000|${nombre}`],
  ['***4567**', nombre => nombre],
]) {
  const { registro, contratos: resueltos } = resolverTodo([
    contratoPrueba('f8-1', 'ALFA SL', nif),
    contratoPrueba('f8-2', 'ALFA SL', nif),
    contratoPrueba('f8-3', 'BETA SA', nif),
  ]);
  assert(`F8 ${nif}: cada uno conserva su nombre`, porId(resueltos, 'f8-3').adjudicatario, 'BETA SA');
  assert(`F8 ${nif}: …sin nombre original`, 'adjudicatario_original' in porId(resueltos, 'f8-3'), false);
  assertDeep(`F8 ${nif}: son entidades distintas`,
    resueltos.map(c => c.entity_id), ['alfa sl', 'alfa sl', 'beta sa'].map(idDe));
  assert(`F8 ${nif}: el NIF no entra en el registro`, nif in registro.empresas, false);

  // Con una entrada heredada de una ejecución anterior tampoco se toma su nombre
  const heredado = new EntityResolver({ empresas: { [nif]: { nombre_canonico: 'ALFA SL', aliases: [] } } });
  assert(`F8 ${nif}: el nombre del registro no se aplica`,
    heredado.resolverEmpresa('BETA SA', nif).nombreCanónico, 'BETA SA');
}

// F9: el id de una persona con NIF no fiable no lleva su NIF completo y no cambia al publicarlo
for (const [nif, mascara] of [
  ['12345678A', '***4567**'],
  ['12345678', '***4567*'],
  ['12XX5678Z', '****567**'],
  ['X1234567A', '****4567*'],
]) {
  const id = `${mascara}|juan perez garcia`;
  const { resolver, contratos: resueltos } = resolverTodo([contratoPrueba('f9-1', 'JUAN PEREZ GARCIA', nif)]);
  assert(`F9 ${mascara}: el id lleva el NIF enmascarado`, resueltos[0].entity_id, id);
  assert(`F9 ${mascara}: con el NIF ya enmascarado da el mismo id`,
    resolver.resolverEmpresa('JUAN PEREZ GARCIA', mascara).entityId, id);
}

// F10: entradas heredadas con un identificador no fiable
{
  const entrada = fuente => ({ nombre_canonico: 'ALFA SL', aliases: [], fuente });
  const registro = construirRegistro([], {
    empresas: {
      A00000000: entrada(FUENTE_EMPRESA.AUTO),
      '***4567**': entrada(FUENTE_EMPRESA.AUTO),
      A12345678: entrada(FUENTE_EMPRESA.MANUAL),
      A12345674: entrada(FUENTE_EMPRESA.AUTO),
      'pf-00001': entrada(FUENTE_EMPRESA.AUTO),
    },
    aliases_sin_nif: {},
    organismos: {},
  });
  assertDeep('F10: se quitan las automáticas no fiables; quedan las manuales y las fiables',
    Object.keys(registro.empresas).sort(), ['A12345674', 'A12345678', 'pf-00001']);
}

// F7: nombre original, idempotencia y reconstrucción
{
  const crudos = [
    contratoPrueba('f7-1', 'ELECTRO MEDICA SA', 'A12345674'),
    contratoPrueba('f7-2', 'ELECTRO MEDICA SA', 'A12345674'),
    contratoPrueba('f7-3', 'ELECTRO MEDICA, S.A.', 'A12345674'),
    contratoPrueba('f7-4', 'ELECTRO MEDICA, S.A.', 'A12345678'),
    contratoPrueba('f7-5', 'OTRA EMPRESA SL', null),
  ];
  const primera = resolverTodo(crudos);
  const segunda = aplicarResolucion(primera.contratos, primera.resolver);
  assertDeep('F7: aplicar la resolución dos veces da el mismo resultado', segunda.contratos, primera.contratos);
  assert('F7: el original no cambia al repetir', porId(segunda.contratos, 'f7-3').adjudicatario_original, 'ELECTRO MEDICA, S.A.');
  assertDeep('F7: la segunda pasada no tiene cambios', segunda.cambios, []);
  assertDeep('F7: construir el registro sobre los resueltos es igual que sobre los crudos',
    construirRegistro(primera.contratos), construirRegistro(crudos));
  assert('F7: un contrato sin cambio de nombre no recibe el campo',
    'adjudicatario_original' in porId(primera.contratos, 'f7-1'), false);
  assert('F7: los cambios incluyen los que ganan original',
    primera.cambios.filter(c => c.gana_original).map(c => c.id).join(), 'f7-3,f7-4');
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen
// ─────────────────────────────────────────────────────────────────────────────

terminar();
