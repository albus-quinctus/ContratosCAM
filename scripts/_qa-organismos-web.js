/**
 * scripts/_qa-organismos-web.js
 *
 * Suite de tests de las fichas de organismo (resumenOrganismosWeb de
 * scripts/lib/datos-web.js) y de lo que comparten con la web: las personas
 * físicas, sin ficha propia, y los socios en UTE de una empresa.
 *
 * Uso: node scripts/_qa-organismos-web.js
 */

import {
  CAMPOS_LISTADO, DERIVADOS_LISTADO, VERSION_ORGANISMOS, DIR_ORGANISMOS,
  compactar, resumenOrganismosWeb, archivosOrganismos, MAX_RECIENTES,
} from './lib/datos-web.js';
import { CalculosCAM, RankingCAM, Comun } from './lib/calculos-web.js';
import { calcularIndicadores, INDICADOR } from './lib/indicadores.js';
import { PREFIJO_ID_PERSONA } from './lib/entity-resolver.js';
import { CARACTER_OCULTO, enmascararNif } from './lib/enmascarar-nif.js';
import { ESTADO } from './lib/estados.js';
import { RESULTADO } from './lib/resultados.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const WEB = { CalculosCAM, RankingCAM, Comun };
const GENERADO_EN = '2026-12-21T16:00:00.000Z';
const ORGANISMO = 'Organismo A';
const PERSONA = `${PREFIJO_ID_PERSONA}00001`;
const NIF_ENMASCARADO = enmascararNif('00000000T');

/** Las cifras de cada organismo, en el orden del índice. */
const fichas = lote => resumenOrganismosWeb(lote, GENERADO_EN, WEB, indicadoresDe(lote))
  .fichas.map(ficha => ficha.contenido);
const indicadoresDe = lote => calcularIndicadores(lote, GENERADO_EN, CalculosCAM).porOrganismo;

/** Contrato de prueba, tal como va en el listado. */
function contrato(n, cambios = {}) {
  return compactar({
    id: `id-${n}`,
    organismo: ORGANISMO,
    categoria_organismo: 'consejerias',
    objeto: `Objeto ${n}`,
    procedimiento: 'abierto',
    importe: 100,
    adjudicatario: `Empresa ${n}`,
    entity_id: `ent-${n}`,
    fecha_publicacion: '2025-03-01',
    ...cambios,
  }, CAMPOS_LISTADO, DERIVADOS_LISTADO);
}

console.log('\n📋 Tests: cifras de un organismo');

{
  const lote = [
    contrato(1, { importe: 500, entity_id: 'alfa', adjudicatario: 'Alfa' }),
    contrato(2, { importe: 300, entity_id: 'alfa', adjudicatario: 'Alfa', fecha_publicacion: '2026-02-01' }),
    contrato(3, { importe: 200, entity_id: PERSONA, adjudicatario: 'Ana Pérez', procedimiento: 'restringido' }),
    contrato(4, { importe: 90000, objeto: 'Acuerdo marco de papel', adjudicatario: 'Beta' }),
    // Copia de otra publicación: se cuenta, pero no suma
    contrato(5, { importe: 500, duplicado_de: 'id-1', adjudicatario: 'Alfa', entity_id: 'alfa' }),
    contrato(6, { importe: null, adjudicatario: null, entity_id: null, fecha_publicacion: null, procedimiento: null }),
    contrato(7, { organismo: 'Organismo B', importe: 7 }),
    contrato(8, { organismo: null }),
  ];
  const resumen = resumenOrganismosWeb(lote, GENERADO_EN, WEB, indicadoresDe(lote));
  const [a, b] = fichas(lote);
  const suyos = lote.filter(c => c.organismo === ORGANISMO);

  assertDeep('Índice y fichas llevan la versión del formato',
    [resumen.indice.version, a.version], [VERSION_ORGANISMOS, VERSION_ORGANISMOS]);
  assert('El índice lleva la fecha de los datos', resumen.indice.generadoEn, GENERADO_EN);
  assertDeep('Un organismo por nombre, de más a menos adjudicado',
    resumen.indice.organismos.map(o => o.nombre), [ORGANISMO, 'Organismo B']);
  assertDeep('El índice solo lleva el nombre y el fichero', Object.keys(resumen.indice.organismos[0]), ['nombre', 'archivo']);
  assertDeep('Cada fichero del índice es el de su ficha',
    resumen.indice.organismos.map(o => DIR_ORGANISMOS + o.archivo), resumen.fichas.map(f => f.ruta));
  assert('Cuenta todas sus publicaciones, como la portada', a.contratos, suyos.length);
  assertDeep('Los importes son los de resumenImportes', a.importes, CalculosCAM.resumenImportes(suyos));
  assertDeep('Sin copias ni acuerdos marco en lo adjudicado, y su techo aparte',
    [a.importes.adjudicado, a.importes.techo, a.importes.duplicados], [1000, 90000, 1]);
  assert('Categoría', a.categoria, 'consejerias');
  assertDeep('Adjudicatarios sin acuerdos marco ni copias, con la clave del ranking', a.primeros, [
    { nombre: 'Alfa', clave: 'alfa', importe: 800, esPersonaFisica: false, anio: '2026' },
    { nombre: 'Ana Pérez', clave: PERSONA, importe: 200, esPersonaFisica: true, anio: '2025' },
  ]);
  assertDeep('Años en los que tiene contratos, sin cifras por año', a.aniosConContratos, ['2025', '2026', null]);
  assertDeep('Por procedimiento, de más a menos contratos', a.procedimientos, [
    { procedimiento: 'abierto', contratos: 4, adjudicado: 800 },
    { procedimiento: 'restringido', contratos: 1, adjudicado: 200 },
    { procedimiento: null, contratos: 1, adjudicado: 0 },
  ]);
  assert('El otro organismo tiene solo lo suyo', b.importes.adjudicado, 7);
  assertDeep('La ficha lleva los indicadores de calcularIndicadores para su organismo',
    a.indicadores, indicadoresDe(lote)[ORGANISMO]);
  assertDeep('Los tres, por separado', Object.keys(a.indicadores), Object.values(INDICADOR));
}

console.log('\n📋 Tests: sin adjudicatario en la ficha');

{
  const sinAdjudicar = { adjudicatario: null, entity_id: null };
  const [{ importes }] = fichas([
    contrato(1, { ...sinAdjudicar, estado: ESTADO.EN_LICITACION, importe: 10 }),
    contrato(2, { ...sinAdjudicar, estado: ESTADO.RESUELTO, importe: 20 }),
    contrato(3, { ...sinAdjudicar, estado: ESTADO.RESUELTO, resultado: RESULTADO.DESISTIMIENTO, importe: 40 }),
  ]);
  assertDeep('Lo abierto, lo cerrado y lo que quedó sin adjudicación van por separado',
    [importes.adjudicado, importes.enLicitacion, importes.cerradosSinAdjudicatario, importes.sinAdjudicacion],
    [0, 10, 20, 1]);
}

console.log('\n📋 Tests: concentración con muchos adjudicatarios y con lotes que suman de más');

{
  const TOP = CalculosCAM.TOP_CONCENTRACION;
  const muchos = [
    ...Array.from({ length: TOP + 1 }, (_, i) => contrato(i + 1)),
    // Sin adjudicatario todavía: está en el adjudicado de la ficha
    contrato(TOP + 2, { adjudicatario: null, entity_id: null }),
  ];
  const [organismo] = fichas(muchos);
  const concentracion = organismo.indicadores[INDICADOR.CONCENTRACION];
  assert('Lista tantos como cuenta el indicador', organismo.primeros.length, concentracion.numero);
  assert('Como máximo TOP_CONCENTRACION', concentracion.numero, TOP);
  assert('El denominador es el adjudicado de la ficha', concentracion.denominador, organismo.importes.adjudicado);
  assert('El numerador es la suma de la lista',
    concentracion.numerador, organismo.primeros.reduce((suma, p) => suma + p.importe, 0));

  // Sin NIF ni entity_id, el nombre escrito de dos formas es la misma empresa
  const escritoDistinto = ['Alfa, S.L.', 'ALFA SL'].map((adjudicatario, i) =>
    contrato(i + 1, { adjudicatario, entity_id: null }));
  const [deNombres] = fichas(escritoDistinto);
  assertDeep('El indicador agrupa como la lista',
    [deNombres.primeros.length, deNombres.indicadores[INDICADOR.CONCENTRACION].numero], [1, 1]);

  const conLotes = contrato(1, {
    nif_adjudicatario: 'A00000001',
    lotes: [
      { lote: '1', adjudicatario: 'Empresa 1', nif_adjudicatario: 'A00000001', importe: 100 },
      { lote: '2', adjudicatario: 'Empresa 2', nif_adjudicatario: 'A00000002', importe: 100 },
    ],
  });
  const [deLotes] = fichas([conLotes]);
  assert('La concentración no pasa del total', deLotes.indicadores[INDICADOR.CONCENTRACION].pct, 100);
}

console.log('\n📋 Tests: fichero de cada organismo');

{
  const [alfa, beta] = ['Organismo A', 'Organismo B'];
  assert('No depende del orden ni de los demás',
    archivosOrganismos([beta, alfa]).get(alfa), archivosOrganismos([alfa]).get(alfa));
  assert('Nombres distintos, ficheros distintos', new Set(archivosOrganismos([alfa, beta]).values()).size, 2);
  let colision = false;
  try {
    // Con un solo carácter hexadecimal, 17 nombres repiten alguno
    archivosOrganismos(Array.from({ length: 17 }, (_, i) => `Organismo ${i}`), 1);
  } catch {
    colision = true;
  }
  assert('Una colisión hace fallar el build', colision, true);
}

console.log('\n📋 Tests: personas físicas');

console.log('\n📋 Tests: contratos recientes y reparto por tema de la ficha');

{
  const lote = [
    ...Array.from({ length: MAX_RECIENTES + 5 }, (_, i) => contrato(i + 1, {
      fecha_publicacion: `2025-01-${String(i + 1).padStart(2, '0')}`, cpv: '45000000', importe: 10,
    })),
    contrato(90, { fecha_publicacion: null, cpv: '33000000', importe: 5000 }),
    contrato(91, { cpv: null, importe: 9000, fecha_publicacion: '2024-01-01' }),
  ];
  const [ficha] = fichas(lote);

  assert('Trae como máximo MAX_RECIENTES', ficha.recientes.length, MAX_RECIENTES);
  assertDeep('Los publicados más recientemente primero', ficha.recientes.slice(0, 2).map(c => c.id), ['id-25', 'id-24']);
  assertDeep('Cada uno con lo que pinta la ficha y su año', ficha.recientes[0], {
    id: 'id-25', objeto: 'Objeto 25', importe: 10, fecha_publicacion: '2025-01-25', adjudicatario: 'Empresa 25', anio: '2025',
  });
  assertDeep('El reparto por tema va de más a menos adjudicado, con lo que no tiene tema al final',
    ficha.temas.map(t => [t.tema, t.contratos, t.adjudicado]),
    [['sanidad', 1, 5000], ['obras', MAX_RECIENTES + 5, (MAX_RECIENTES + 5) * 10], [null, 1, 9000]]);
}

assert('El prefijo de la web es el del ETL', Comun.PREFIJO_ID_PERSONA, PREFIJO_ID_PERSONA);
assert('Reconoce a una persona física', Comun.esPersonaFisica(PERSONA), true);
assert('Una empresa no lo es', Comun.esPersonaFisica('A28541639'), false);
assert('El carácter oculto de la web es el del enmascarado', Comun.CARACTER_OCULTO, CARACTER_OCULTO);
assert('Un NIF enmascarado es de una persona física', Comun.esPersonaFisica(NIF_ENMASCARADO), true);
assert('Un nombre con el carácter en medio no lo es', Comun.esPersonaFisica('q*bird bv'), false);
{
  const [organismo] = fichas([contrato(1, { entity_id: null, nif_adjudicatario: NIF_ENMASCARADO })]);
  assert('En la ficha del organismo va marcada como persona física', organismo.primeros[0].esPersonaFisica, true);
}

console.log('\n📋 Tests: socios habituales en UTE');

{
  const ute = (n, miembros, importe) => contrato(n, {
    adjudicatario: `UTE ${n}`, es_ute: true, miembros_ute: miembros, importe,
  });
  const empresas = ['Propia, S.A.', 'Socio Uno', 'Socio Dos', 'Socio Tres']
    .map((adjudicatario, i) => contrato(10 + i, { adjudicatario }));
  const [vista] = CalculosCAM.VISTAS_IMPORTE;
  const { ranking } = RankingCAM.rankingDeVista([
    ...empresas,
    ute(1, ['PROPIA SA', 'SOCIO UNO;'], 200),
    ute(2, ['Propia, S.A.', 'Socio Uno', 'Socio Dos'], 300),
    ute(3, ['Propia, S.A.', 'Socio Tres'], 1000),
    ute(4, ['Propia, S.A.', 'Fuera del ranking;'], 100),
  ], vista);
  const propia = ranking.find(e => e.nombre === 'Propia, S.A.');

  assertDeep('Por UTE compartidas y, a igualdad, por importe estimado', RankingCAM.sociosUte(propia), [
    { nombre: 'Socio Uno', numUtes: 2, importeEstimado: 200 },
    { nombre: 'Socio Tres', numUtes: 1, importeEstimado: 500 },
    { nombre: 'Socio Dos', numUtes: 1, importeEstimado: 100 },
    { nombre: 'Fuera del ranking', numUtes: 1, importeEstimado: 50 },
  ]);
  assertDeep('Sin UTE no hay socios', RankingCAM.sociosUte(ranking.find(e => e.nombre === 'UTE 1')), []);

  const socios = Array.from({ length: RankingCAM.MAX_SOCIOS_UTE + 1 }, (_, i) => `Otra ${i}`);
  const grande = RankingCAM.rankingDeVista([empresas[0], ute(1, ['Propia, S.A.', ...socios], 100)], vista);
  assert('Muestra como máximo MAX_SOCIOS_UTE',
    RankingCAM.sociosUte(grande.ranking.find(e => e.nombre === 'Propia, S.A.')).length, RankingCAM.MAX_SOCIOS_UTE);
}

terminar();
