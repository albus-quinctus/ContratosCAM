/**
 * scripts/_qa-unificacion-nif.js
 *
 * Tests de la unificación de empresas con el NIF mal escrito
 * (scripts/lib/unificacion-nif.js), de las sociedades publicadas con un NIF
 * de persona física y de los adjudicatarios genéricos en la resolución de
 * entidades. Los NIF son inventados, salvo los de la lista
 * de erratas revisadas.
 *
 * Uso: node scripts/_qa-unificacion-nif.js
 */

import { esSociedadPorNombre, cifrasCoinciden, candidatosDeErrata, equivalenciasNif } from './lib/unificacion-nif.js';
import {
  EntityResolver,
  construirRegistro,
  aplicarResolucion,
  seudonimizarPersonas,
  quitarNifsPersonaDelRegistro,
  esAdjudicatarioGenerico,
  claveEmpresa,
  esIdPersona,
} from './lib/entity-resolver.js';
import { enmascararDatos, enmascararNif } from './lib/enmascarar-nif.js';
import { NIF_MAL_ESCRITOS } from './lib/empresas-conocidas.js';
import { nifFiable } from './lib/nif.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

const CIF_A = 'A12345674';
const CIF_B = 'B12345674';          // mismas cifras, otra letra
const CIF_FILIAL = 'A28002335';     // válido y distinto
const CIF_MAL_CONTROL = 'A12345678';
const DNI = '12345678Z';

const contrato = (id, adjudicatario, nif, extra = {}) => ({ id, adjudicatario, nif_adjudicatario: nif, ...extra });
const repetidos = (n, prefijo, adjudicatario, nif) => Array.from({ length: n }, (_, i) => contrato(`${prefijo}${i}`, adjudicatario, nif));

/** La resolución como la hace resolve-entities.js, sin leer ni escribir ficheros */
function resolver(contratos, registroPrevio = { empresas: {}, aliases_sin_nif: {}, organismos: {} }) {
  const personas = seudonimizarPersonas(contratos, registroPrevio);
  const registro = construirRegistro(personas.contratos, quitarNifsPersonaDelRegistro(registroPrevio, personas.idPorNif));
  const { contratos: resueltos } = aplicarResolucion(personas.contratos, new EntityResolver(registro));
  return {
    registro: enmascararDatos(registro),
    contratos: resueltos.map((c, i) => enmascararDatos({ ...c, nif_adjudicatario: contratos[i].nif_adjudicatario })),
  };
}

const idDe = ({ contratos }, id) => contratos.find(c => c.id === id).entity_id;

console.log('\n📋 Tests: esSociedadPorNombre()');
for (const nombre of [
  'ACME, S.L', 'ACME S.A.U.', 'ACME, S.L.P.', 'ACME S. COOP.', 'Acme SLU', 'ACME, S.A.L.', 'ACME, S.A.S.,',
  'ACME, S.L. (antes OTRA)', 'Sociedad Limitada Acme', 'Fundación Acme (ACM)', 'UTE ACME S.L.P. Y OTRA S.L.P.',
]) {
  assert(`«${nombre}» es una sociedad`, esSociedadPorNombre(nombre), true);
}
for (const nombre of ['JUAN PÉREZ GARCÍA', 'ROSA', 'MARIA DE SÁ', 'ANA SALA', 'UTE ANA PÉREZ-LUIS GIL', 'SA', null]) {
  assert(`«${nombre}» no lo es`, esSociedadPorNombre(nombre), false);
}

console.log('\n📋 Tests: equivalenciasNif()');
const empresa = (nif, contratos, ...nombres) => ({ nif, contratos, claves: new Set(nombres.map(claveEmpresa)) });
assertDeep('La letra de la forma jurídica decide el principal',
  equivalenciasNif([empresa(CIF_B, 9, 'Acme S.A.'), empresa(CIF_A, 1, 'ACME, SA')]), { [CIF_B]: CIF_A });
assertDeep('Sin forma jurídica, el que más contratos tiene',
  equivalenciasNif([empresa(CIF_A, 1, 'Fundación Acme'), empresa(CIF_B, 9, 'Fundación Acme')]), { [CIF_A]: CIF_B });
assertDeep('Con nombres distintos no se unen',
  equivalenciasNif([empresa(CIF_A, 1, 'Acme SA'), empresa(CIF_B, 9, 'Acme SL')]), {});
assertDeep('Con cifras distintas no se unen, aunque se llamen igual',
  equivalenciasNif([empresa(CIF_A, 1, 'Acme SA'), empresa(CIF_FILIAL, 9, 'Acme SA')]), {});

console.log('\n📋 Tests: NIF mal escrito');
const [[ERRATA, CORRECTO]] = Object.entries(NIF_MAL_ESCRITOS);
assertDeep('Una errata revisada va a su NIF correcto', candidatosDeErrata(ERRATA, [CORRECTO, CIF_FILIAL]), [CORRECTO]);
assertDeep('Solo si el correcto usa el mismo nombre', candidatosDeErrata(ERRATA, [CIF_A, CIF_FILIAL]), []);
assertDeep('Un parecido no basta', candidatosDeErrata(CIF_MAL_CONTROL, [CIF_A, CIF_FILIAL]), []);
for (const [errata, correcto] of Object.entries(NIF_MAL_ESCRITOS)) {
  assert(`La errata ${errata} no es un NIF válido y ${correcto} sí`, !nifFiable(errata) && nifFiable(correcto), true);
}

const variantes = resolver([
  ...repetidos(3, 'a', 'Acme, S.A.', CIF_A),
  contrato('b', 'ACME SA', CIF_B),
  contrato('f', 'Acme SA', CIF_FILIAL),
  contrato('mal', 'Acme SA', CIF_MAL_CONTROL),
  contrato('e1', 'Errata SA', CORRECTO),
  contrato('e2', 'Errata SA', CIF_FILIAL),
  contrato('errata', 'Errata SA', ERRATA),
  contrato('sin', 'Acme SA', null),
]);
assert('La otra letra pasa al NIF principal', idDe(variantes, 'b'), CIF_A);
assert('La filial con otro NIF válido sigue aparte', idDe(variantes, 'f'), CIF_FILIAL);
assert('Con dos candidatos, un control erróneo no se atribuye', idDe(variantes, 'mal'), `${CIF_MAL_CONTROL}|${claveEmpresa('Acme SA')}`);
assert('La errata revisada sí', idDe(variantes, 'errata'), CORRECTO);
assert('Sin NIF y con dos empresas del mismo nombre, no se atribuye', idDe(variantes, 'sin'), claveEmpresa('Acme SA'));
assert('El NIF del contrato no se modifica', variantes.contratos.find(c => c.id === 'b').nif_adjudicatario, CIF_B);
assertDeep('La equivalencia queda en el registro', variantes.registro.nifs_equivalentes, { [CIF_B]: CIF_A });
assertDeep('Es idempotente', resolver(variantes.contratos, variantes.registro).contratos, variantes.contratos);

console.log('\n📋 Tests: sociedades con un NIF de persona física');
const COINCIDENTE = '***4567*';       // cifras visibles de CIF_A escrito sin su letra
const NO_COINCIDENTE = '***9999**';
assert('Las cifras visibles coinciden', cifrasCoinciden(COINCIDENTE, CIF_A), true);
assert('O no coinciden', cifrasCoinciden(NO_COINCIDENTE, CIF_A), false);

const previo = {
  empresas: { 'pf-00007': { nombre_canonico: 'ACME, S.A.', aliases: [], fuente: 'auto' } },
  aliases_sin_nif: {},
  organismos: {},
};
const sociedades = resolver([
  contrato('a', 'Acme, S.A.', CIF_A),
  contrato('coincide', 'ACME SA', COINCIDENTE),
  contrato('no', 'ACME, S.A.', NO_COINCIDENTE, { entity_id: 'pf-00007' }),
  contrato('dni', 'OTRA, S.L.', DNI),
  contrato('persona', 'JUAN PÉREZ', DNI),
], previo);
assert('Nombre y cifras coinciden: se agrupa con la empresa', idDe(sociedades, 'coincide'), CIF_A);
assert('Las cifras no coinciden: aparte, por su nombre', idDe(sociedades, 'no'), claveEmpresa('ACME, S.A.'));
assert('La entrada de persona de la sociedad sale del registro', 'pf-00007' in sociedades.registro.empresas, false);
assert('Una sociedad con un DNI no recibe id de persona', idDe(sociedades, 'dni'), claveEmpresa('OTRA, S.L.'));
assert('Su DNI se sigue enmascarando', sociedades.contratos.find(c => c.id === 'dni').nif_adjudicatario, enmascararNif(DNI));
assert('La persona física conserva su id de persona', esIdPersona(idDe(sociedades, 'persona')), true);
assert('El DNI no queda completo en ningún sitio', JSON.stringify(sociedades).includes(DNI), false);
assertDeep('Es idempotente', resolver(sociedades.contratos, sociedades.registro).contratos, sociedades.contratos);

const personas = resolver([
  contrato('a', 'JUAN PÉREZ SA', CIF_A),
  contrato('p', 'JUAN PÉREZ', COINCIDENTE, { entity_id: 'pf-00001' }),
]);
assert('Una persona física enmascarada no se desenmascara ni se une a una sociedad', idDe(personas, 'p'), 'pf-00001');

console.log('\n📋 Tests: adjudicatarios genéricos');
for (const nombre of ['Varios adjudicatarios', 'VARIOS', 'ANA PÉREZ y 171 adjudicatarios más']) {
  assert(`«${nombre}» es genérico`, esAdjudicatarioGenerico(nombre), true);
}
assert('Una empresa que empieza por «Varios» no lo es', esAdjudicatarioGenerico('Varios Servicios, S.L.'), false);
const genericos = resolver([contrato('v', 'Varios adjudicatarios', null, { entity_id: 'varios adjudicatarios' })]);
assert('No recibe identidad', idDe(genericos, 'v'), null);
assert('Conserva el texto de la fuente', genericos.contratos[0].adjudicatario, 'Varios adjudicatarios');

terminar();
