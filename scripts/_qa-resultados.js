/**
 * scripts/_qa-resultados.js
 *
 * Suite de tests de los resultados de licitación (scripts/lib/resultados.js),
 * con la tabla comprobada contra la lista oficial TenderResultCode de CODICE,
 * copiada en tests/fixtures/codice/.
 *
 * Uso: node scripts/_qa-resultados.js
 */

import {
  RESULTADO, RESULTADOS_PLACSP, RESULTADOS_SIN_ADJUDICACION, RESULTADOS_VALIDOS, codigoResultadoDelContrato,
  esSinAdjudicacion,
} from './lib/resultados.js';
import { LISTA, leerCopia } from './lib/listas-oficiales.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

/** Nombre en la lista oficial que se espera de cada resultado */
const NOMBRE_ESPERADO_POR_RESULTADO = Object.freeze({
  [RESULTADO.ADJUDICADO_PROVISIONAL]: 'Adjudicado Provisionalmente',
  [RESULTADO.ADJUDICADO_DEFINITIVO]: 'Adjudicado Definitivamente',
  [RESULTADO.DESIERTO]: 'Desierto',
  [RESULTADO.DESISTIMIENTO]: 'Desistimiento',
  [RESULTADO.RENUNCIA]: 'Renuncia',
  [RESULTADO.DESIERTO_PROVISIONAL]: 'Desierto Provisionalmente',
  [RESULTADO.DESIERTO_DEFINITIVO]: 'Desierto Definitivamente',
  [RESULTADO.ADJUDICADO]: 'Adjudicado',
  [RESULTADO.FORMALIZADO]: 'Formalizado',
  [RESULTADO.MEJOR_VALORADO]: 'Licitador mejor valorado',
  [RESULTADO.ENCARGO_FORMALIZADO]: 'Encargo Formalizado',
});

const ordenados = (valores) => [...valores].sort();

/** Código de la fuente de un resultado */
const codigoDe = resultado => Object.keys(RESULTADOS_PLACSP).find(codigo => RESULTADOS_PLACSP[codigo] === resultado);

console.log('\n📋 Tests: resultados contra la lista CODICE TenderResultCode 2.09');

{
  const lista = leerCopia(LISTA.RESULTADOS_PLACSP);
  assertDeep('RESULTADOS_PLACSP tiene exactamente los códigos de la lista oficial',
    ordenados(Object.keys(RESULTADOS_PLACSP)), ordenados(Object.keys(lista)));
  assertDeep('cada resultado tiene su código', ordenados(Object.values(RESULTADOS_PLACSP)), ordenados(RESULTADOS_VALIDOS));
  for (const [codigo, resultado] of Object.entries(RESULTADOS_PLACSP)) {
    const nombre = NOMBRE_ESPERADO_POR_RESULTADO[resultado];
    assert(`código ${codigo}: la lista oficial lo llama «${nombre}»`, lista[codigo], nombre);
  }
}

console.log('\n📋 Tests: codigoResultadoDelContrato()');

{
  const desierto = { adjudicatario: null, resultado_code: codigoDe(RESULTADO.DESIERTO) };
  const desistido = { adjudicatario: null, resultado_code: codigoDe(RESULTADO.DESISTIMIENTO) };
  const provisional = { adjudicatario: null, resultado_code: codigoDe(RESULTADO.DESIERTO_PROVISIONAL) };
  const adjudicado = { adjudicatario: 'Empresa Uno SL', resultado_code: codigoDe(RESULTADO.ADJUDICADO) };
  const formalizado = { adjudicatario: 'Empresa Dos SL', resultado_code: codigoDe(RESULTADO.FORMALIZADO) };
  const sinCodigo = { adjudicatario: null, resultado_code: null };

  assert('el del primer lote con empresa',
    codigoResultadoDelContrato([desierto, provisional, formalizado, adjudicado]), formalizado.resultado_code);
  assert('un lote con empresa sin código no toma el de otro lote',
    codigoResultadoDelContrato([desierto, { ...adjudicado, resultado_code: null }]), null);
  assert('sin empresa, el primero que no sea sin adjudicación',
    codigoResultadoDelContrato([sinCodigo, desierto, provisional]), provisional.resultado_code);
  assert('si todos son sin adjudicación, el primero',
    codigoResultadoDelContrato([sinCodigo, desistido, desierto]), desistido.resultado_code);
  assert('sin ningún código, null', codigoResultadoDelContrato([sinCodigo]), null);
  assert('sin resultados, null', codigoResultadoDelContrato([]), null);
}

console.log('\n📋 Tests: esSinAdjudicacion()');

{
  for (const resultado of RESULTADOS_VALIDOS) {
    assert(`${resultado} sin adjudicatario`,
      esSinAdjudicacion({ adjudicatario: null, resultado }), RESULTADOS_SIN_ADJUDICACION.includes(resultado));
  }
  assert('el desierto provisional aún puede cambiar',
    esSinAdjudicacion({ adjudicatario: null, resultado: RESULTADO.DESIERTO_PROVISIONAL }), false);
  assert('con adjudicatario no lo es',
    esSinAdjudicacion({ adjudicatario: 'Empresa Uno SL', resultado: RESULTADO.DESIERTO }), false);
  assert('sin resultado no lo es', esSinAdjudicacion({ adjudicatario: null, resultado: null }), false);
}

terminar();
