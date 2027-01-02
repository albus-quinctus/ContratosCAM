/**
 * scripts/_qa-indicadores.js
 *
 * Suite de tests unitarios de los indicadores (scripts/lib/indicadores.js):
 * universo, dato y medida de cada uno, cobertura y agrupación por año y
 * organismo. Y lo que comparte con la web: los criterios de cada contrato
 * (src/web/js/calculos.js), las marcas «Para revisar» de su ficha
 * (presentacion.js), sus textos y las anclas de la metodología en datos.html.
 *
 * Uso: node scripts/_qa-indicadores.js
 */

import fs from 'fs';
import vm from 'vm';
import {
  calcularIndicadores, REGLAS_INDICADORES, INDICADOR, COBERTURA_MINIMA_PCT, MINIMO_CONTRATOS_EVALUABLES,
} from './lib/indicadores.js';
import { ETIQUETA_SIN_FECHA } from './lib/almacen-contratos.js';
import { CalculosCAM } from './lib/calculos-web.js';
import { ESTADO, ESTADOS_ABIERTOS } from './lib/estados.js';
import { PROCEDIMIENTO, PROCEDIMIENTOS_VALIDOS } from './lib/procedimientos.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

let siguienteId = 0;
const contrato = (cambios = {}) => ({
  id: `c${++siguienteId}`,
  objeto: 'Suministro de papel',
  procedimiento: PROCEDIMIENTO.ABIERTO,
  estado: ESTADO.ADJUDICADO,
  organismo: 'Organismo A',
  importe: 1000,
  adjudicatario: 'Empresa Uno SL',
  nif_adjudicatario: 'B12345674',
  fecha_publicacion: '2025-03-01',
  ...cambios,
});
const marco = (cambios = {}) => contrato({ objeto: 'Acuerdo marco de suministro', ...cambios });
const copia = (cambios = {}) => contrato({ duplicado_de: 'c1', ...cambios });
const calcular = contratos => calcularIndicadores(contratos, '2026-01-01T00:00:00Z', CalculosCAM);
const totalDe = (contratos, clave) => calcular(contratos).total[clave];
const cifras = ({ numerador, denominador, cobertura }) =>
  [numerador, denominador, cobertura.conDato, cobertura.universo];

console.log('\n📋 Tests: no competitivos');

{
  const resultado = totalDe([
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD }),
    contrato(),
    contrato({ procedimiento: PROCEDIMIENTO.BASADO_ACUERDO_MARCO }),
    contrato({ procedimiento: null }),
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO }),
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, estado: ESTADO.ANULADO }),
    marco({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD }),
    copia({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD }),
  ], INDICADOR.NO_COMPETITIVOS);
  assertDeep('Fuera copias, anulados y acuerdos marco; sin procedimiento o negociado de TED, sin dato',
    cifras(resultado), [1, 3, 3, 5]);
  assert('Porcentaje con un decimal', resultado.pct, 33.3);
}

console.log('\n📋 Tests: oferta única');

{
  const resultado = totalDe([
    contrato({ num_ofertas: 1 }),
    contrato({ num_ofertas: 2 }),
    contrato({ num_ofertas: 0 }),
    contrato({ num_ofertas: null }),
    contrato({ num_ofertas: 1, procedimiento: PROCEDIMIENTO.BASADO_ACUERDO_MARCO }),
    contrato({ num_ofertas: 1, adjudicatario: null }),
    copia({ num_ofertas: 1 }),
  ], INDICADOR.OFERTA_UNICA);
  assertDeep('Solo procedimientos con concurrencia y con adjudicatario', cifras(resultado), [1, 3, 3, 4]);
}

console.log('\n📋 Tests: concentración');

{
  const empresa = i => ({ adjudicatario: `Empresa ${i} SL`, nif_adjudicatario: null });
  const contratos = [
    ...Array.from({ length: 12 }, (_, i) => contrato({ importe: (i + 1) * 100, ...empresa(i) })),
    // Importe simbólico de un patrimonial que no es gasto: fuera de las sumas
    contrato({ objeto: 'Enajenación de parcelas', tipo: 'patrimonial', importe: 999999, ...empresa(90) }),
    contrato({
      importe: 3000,
      ...empresa(91),
      lotes: [
        { lote: '1', adjudicatario: 'Empresa 91 SL', importe: 1000 },
        { lote: '2', adjudicatario: 'Empresa 92 SL', importe: 2000 },
      ],
    }),
    marco({ importe: 500000, ...empresa(93) }),
    contrato({ importe: null, ...empresa(94) }),
    copia({ importe: 500000, ...empresa(95) }),
  ];
  const resultado = totalDe(contratos, INDICADOR.CONCENTRACION);
  // Adjudicado: 7800 de las doce más 1000 y 2000 de los lotes; las diez mayores: 9800
  assertDeep('Diez mayores sobre el adjudicado, con el reparto de lotes', cifras(resultado), [9800, 10800, 13, 15]);
  const conSinAdjudicar = [...contratos, contrato({ importe: 1200, adjudicatario: null, nif_adjudicatario: null })];
  assertDeep('El denominador no suma lo que aún no tiene adjudicatario',
    cifras(totalDe(conSinAdjudicar, INDICADOR.CONCENTRACION)), [9800, 10800, 13, 15]);
  assert('Cuántos adjudicatarios se cuentan', resultado.numero, 10);
  assert('Coincide con la cuota de la web', resultado.pct,
    Math.round(1000 * resultado.numerador / resultado.denominador) / 10);
  assert('Medida en importe',
    calcular(contratos).indicadores.find(i => i.clave === INDICADOR.CONCENTRACION).medida, 'importe');
}

console.log('\n📋 Tests: cobertura y publicable');

{
  const conCobertura = conDato => totalDe(
    Array.from({ length: 1000 }, (_, i) => contrato({ num_ofertas: i < conDato ? 1 : null })),
    INDICADOR.OFERTA_UNICA);
  assert('Con la cobertura mínima es publicable', conCobertura(COBERTURA_MINIMA_PCT * 10).publicable, true);
  assert('Por debajo no lo es', conCobertura(COBERTURA_MINIMA_PCT * 10 - 1).publicable, false);
  const conUniverso = universo => totalDe(
    Array.from({ length: universo }, () => contrato()), INDICADOR.NO_COMPETITIVOS);
  assert('El mínimo de contratos evaluables es 20', MINIMO_CONTRATOS_EVALUABLES, 20);
  assert('Con 19 contratos evaluables no es publicable', conUniverso(19).publicable, false);
  assert('Con 20 sí', conUniverso(20).publicable, true);
  assert('El JSON lleva el mínimo', calcular([]).minimo_contratos, MINIMO_CONTRATOS_EVALUABLES);
  const vacio = totalDe([], INDICADOR.NO_COMPETITIVOS);
  assertDeep('Universo vacío: ceros', [vacio.pct, vacio.cobertura.pct, vacio.publicable], [0, 0, false]);
}

console.log('\n📋 Tests: por año y organismo');

{
  const resultado = calcular([
    contrato(),
    contrato({ fecha_publicacion: '2024-05-05', organismo: 'Organismo B' }),
    contrato({ fecha_publicacion: null }),
    contrato({ organismo: null }),
    copia({ fecha_publicacion: '2019-01-01', organismo: 'Organismo C' }),
  ]);
  const clave = INDICADOR.NO_COMPETITIVOS;
  assertDeep('Años, con «sin fecha»', Object.keys(resultado.porAnio).sort(), ['2024', '2025', ETIQUETA_SIN_FECHA]);
  assertDeep('Organismos, sin los vacíos ni las copias',
    Object.keys(resultado.porOrganismo).sort(), ['Organismo A', 'Organismo B']);
  assert('La suma por año es el total',
    Object.values(resultado.porAnio).reduce((s, r) => s + r[clave].denominador, 0),
    resultado.total[clave].denominador);
  assert('Contratos por organismo', resultado.porOrganismo['Organismo A'][clave].denominador, 2);
  const texto = JSON.stringify(resultado);
  assert('El JSON no lleva adjudicatarios ni NIF',
    ['adjudicatario', 'Empresa Uno', 'B12345674'].some(dato => texto.includes(dato)), false);
}

assertDeep('Una regla por indicador',
  REGLAS_INDICADORES.map(r => r.clave), Object.values(INDICADOR));

console.log('\n📋 Tests: criterios compartidos con la web');

const leerWeb = ruta => fs.readFileSync(new URL(`../src/web/${ruta}`, import.meta.url), 'utf8');

{
  // Los valores de estado y procedimiento que escribe calculos.js
  const calculosJs = leerWeb('js/calculos.js');
  const literales = nombre => {
    const declaracion = calculosJs.match(new RegExp(`const ${nombre} = (?:Object\\.freeze\\()?\\[?([^\\];)]*)`));
    return [...declaracion[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  };
  assertDeep('El estado anulado es el de lib/estados.js', literales('ESTADO_ANULADO'), [ESTADO.ANULADO]);
  assertDeep('Los estados abiertos son los de lib/estados.js', literales('ESTADOS_ABIERTOS'), [...ESTADOS_ABIERTOS]);
  const listas = ['PROCEDIMIENTOS_NO_COMPETITIVOS', 'PROCEDIMIENTOS_SIN_DATO_PUBLICIDAD', 'PROCEDIMIENTOS_CON_CONCURRENCIA'];
  assertDeep('Los procedimientos de los criterios son de lib/procedimientos.js',
    listas.flatMap(literales).filter(valor => !PROCEDIMIENTOS_VALIDOS.includes(valor)), []);
  assert('Se leen las listas de procedimientos', listas.every(lista => literales(lista).length > 0), true);

  const ventana = {
    CalculosCAM,
    I18n: { t: clave => clave, locale: 'es-ES', formatearNumero: String, urlRaiz: '' },
  };
  ventana.window = ventana;
  vm.createContext(ventana);
  vm.runInContext(leerWeb('js/presentacion.js'), ventana);
  const { MARCAS_REVISION, anclaIndicador } = ventana.Presentacion;
  const marcasDe = c => MARCAS_REVISION.filter(marca => marca.aplica(c)).map(marca => marca.clave);

  assertDeep('Negociado sin publicidad: su marca',
    marcasDe(contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD })), [INDICADOR.NO_COMPETITIVOS]);
  assertDeep('Una oferta con concurrencia: su marca',
    marcasDe(contrato({ num_ofertas: 1 })), [INDICADOR.OFERTA_UNICA]);
  assertDeep('Sin marcas: varias ofertas, sin concurrencia, sin dato, sin adjudicatario, anulado o acuerdo marco', [
    contrato({ num_ofertas: 2 }),
    contrato({ num_ofertas: 1, procedimiento: PROCEDIMIENTO.BASADO_ACUERDO_MARCO }),
    contrato({ num_ofertas: null }),
    contrato({ num_ofertas: 1, adjudicatario: null }),
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO }),
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, estado: ESTADO.ANULADO }),
    contrato({ procedimiento: PROCEDIMIENTO.NEGOCIADO_SIN_PUBLICIDAD, acuerdo_marco: true }),
  ].flatMap(marcasDe), []);

  const anclas = new Set([...leerWeb('datos.html').matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const claves = Object.values(INDICADOR);
  assertDeep('datos.html tiene el ancla de cada indicador',
    claves.map(anclaIndicador).filter(ancla => !anclas.has(ancla)), []);
  for (const idioma of ['es', 'en']) {
    const { indicadores } = JSON.parse(leerWeb(`locales/${idioma}.json`));
    const texto = ruta => ruta.split('.').slice(1).reduce((nodo, parte) => nodo?.[parte], indicadores);
    assertDeep(`locales/${idioma}.json: etiqueta y explicación de cada marca`,
      MARCAS_REVISION.flatMap(m => [m.claveEtiqueta, m.claveExplicacion]).filter(clave => !texto(clave)), []);
    assertDeep(`locales/${idioma}.json: nombre, fórmula y metodología de cada indicador`,
      claves.filter(clave => !['nombre', 'formula', 'metodologia'].every(campo => indicadores[clave]?.[campo])), []);
  }
}

terminar();
