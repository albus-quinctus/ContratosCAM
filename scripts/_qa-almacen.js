/**
 * scripts/_qa-almacen.js
 *
 * Suite de tests de la integración de lotes en el almacén de contratos
 * (scripts/lib/integrar-lote.js). Comprueba las garantías de las que depende
 * poder ir incorporando datos de cualquier año y fuente sin perder nada:
 * idempotencia, independencia del orden de carga, no pérdida de contratos,
 * no sustitución por valores vacíos, prioridad de fuentes e IDs estables.
 *
 * Uso: node scripts/_qa-almacen.js
 */

import { integrarLote, fusionarContrato, ordenarContratos, idDeContrato, esVacio, normalizarFechaVersion, CAMPO_FECHA_ALTA, CAMPO_ORIGEN, CAMPOS_ADJUDICACION, CAMPOS_DURACION, BLOQUES, bajaMasReciente } from './lib/integrar-lote.js';
import { RESULTADO } from './lib/resultados.js';
import { claveContrato } from './lib/clave-contrato.js';
import { FUENTE } from './lib/fuentes.js';
import { TIPO } from './lib/tipos.js';
import { TIPO_OTROS_ANTIGUO } from './correcciones/004-tipos-contrato.js';
import { CAMPO_BAJA_EN_ORIGEN, ORIGEN_FECHA_PUBLICACION } from './lib/origen-campos.js';
import { CODIGO_ESTADO_XML, ESTADOS_XML, ESTADO, ESTADO_DE_BAJA, MOTIVO_BAJA } from './lib/estados.js';
import { esFechaImposible, anularFechasImposibles, ANIO_MINIMO_FECHA, ANIO_MAXIMO_FECHA } from './lib/fechas.js';
import { assert, assertDeep, terminar } from './lib/qa.js';

// ─────────────────────────────────────────────────────────────────────────────
// Datos de prueba
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Crea un contrato normalizado de prueba, como lo deja transform.js.
 * @param {number} n - Número de contrato (define su URL y por tanto su identidad)
 * @param {object} [cambios] - Campos que sustituyen a los de por defecto
 * @returns {object}
 */
function contrato(n, cambios = {}) {
  return {
    id: null,
    expediente: `EXP-${n}`,
    objeto: `Objeto ${n}`,
    organismo: 'Consejería de Prueba',
    importe: 1000 * n,
    adjudicatario: null,
    fecha_publicacion: '2026-05-01',
    url_origen: `https://contrataciondelestado.es/contrato/${n}`,
    fuente: FUENTE.PLACSP,
    fuentes: [FUENTE.PLACSP],
    fecha_actualizacion: '2026-05-01T10:00:00Z',
    num_ofertas: null,
    ...cambios,
  };
}

/** Resultado comparable de una integración: contratos ordenados */
function resultado(contratos) {
  return JSON.stringify(ordenarContratos([...contratos]));
}

/** Generador pseudoaleatorio con semilla, para tests reproducibles */
function aleatorio(semilla) {
  let s = semilla;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** Baraja una copia de un array con el generador dado */
function barajar(array, azar) {
  const copia = [...array];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

/** Valores de los campos de un bloque */
function valoresDe(campos, c) {
  return campos.map(campo => c[campo] ?? null);
}

/** Contrato 1 como lo deja transform.js: con todos los campos del bloque, aunque vacíos */
function versionConBloque(campos, cambios) {
  return contrato(1, { ...Object.fromEntries(campos.map(campo => [campo, null])), ...cambios });
}

/** Integra los contratos de uno en uno, en el orden dado */
function integrarEnOrden(...cargas) {
  return cargas.reduce((almacen, c) => integrarLote(almacen, [c]).contratos, []);
}

/** Resultados comparables de cargar dos contratos en cada orden */
function enAmbosOrdenes(a, b) {
  return [resultado(integrarEnOrden(a, b)), resultado(integrarEnOrden(b, a))];
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: alta de contratos e IDs
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: alta de contratos e IDs estables');

{
  const { contratos, resumen } = integrarLote([], [contrato(1), contrato(2)]);
  assertDeep('Integrar en un almacén vacío añade todo',
    resumen, { recibidos: 2, anadidos: 2, modificados: 0, sin_cambios: 0 });
  assert('El id se deriva de la clave del contrato',
    contratos[0].id, idDeContrato(contrato(1)));
  assert('El id no depende de campos que cambian (importe)',
    idDeContrato(contrato(1)), idDeContrato(contrato(1, { importe: 5 })));

  const nueva = contrato(1, { objeto: 'Objeto 1 corregido', fecha_actualizacion: '2026-06-01T00:00:00.000Z' });
  const { contratos: tras } = integrarLote([contratos[0]], [nueva]);
  assert('Una versión más nueva conserva el id almacenado', tras[0].id, contratos[0].id);
  assert('…y aporta sus datos', tras[0].objeto, 'Objeto 1 corregido');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: idempotencia
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: idempotencia');

{
  const almacen = integrarLote([], [contrato(1), contrato(2), contrato(3)]).contratos;
  const lote = [
    contrato(2, { adjudicatario: 'Empresa SA', fecha_actualizacion: '2026-06-01T00:00:00Z' }),
    contrato(4),
  ];
  const primera = integrarLote(almacen, lote);
  const segunda = integrarLote(primera.contratos, lote);
  assertDeep('La primera carga añade 1 y modifica 1',
    [primera.resumen.anadidos, primera.resumen.modificados], [1, 1]);
  assertDeep('Repetir la misma carga no cambia nada',
    [segunda.resumen.anadidos, segunda.resumen.modificados], [0, 0]);
  assert('…y el contenido es idéntico', resultado(segunda.contratos), resultado(primera.contratos));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: versiones (gana la más reciente en origen)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: versiones');

{
  const nueva = contrato(1, { objeto: 'Versión 2026', fecha_actualizacion: '2026-06-01T00:00:00Z', importe: null });
  const antigua = contrato(1, { objeto: 'Versión 2019', fecha_actualizacion: '2019-03-01T00:00:00Z', adjudicatario: 'Antigua SL' });

  const almacen = integrarLote([], [nueva]).contratos;
  const { contratos } = integrarLote(almacen, [antigua]);
  assert('Cargar después una versión antigua no pisa la nueva', contratos[0].objeto, 'Versión 2026');
  assert('…pero rellena los campos que la nueva no tiene', contratos[0].adjudicatario, 'Antigua SL');
  assert('Un valor nunca se sustituye por uno vacío (importe)', contratos[0].importe, 1000);
  assert('Se queda la fecha de la versión ganadora',
    contratos[0].fecha_actualizacion, '2026-06-01T00:00:00Z');

  const almacenado = { ...contrato(1), entity_id: 'emp-1', organismo: 'Consejería de Prueba (normalizado)' };
  const mismaVersion = contrato(1, { organismo: 'CONSEJERIA DE PRUEBA' });
  const { contratos: tras, resumen } = integrarLote([{ ...almacenado, id: idDeContrato(almacenado) }], [mismaVersion]);
  assert('La misma versión de origen conserva lo calculado después (organismo normalizado)',
    tras[0].organismo, 'Consejería de Prueba (normalizado)');
  assert('…y los campos derivados (entity_id)', tras[0].entity_id, 'emp-1');
  assert('…sin contar como modificación', resumen.modificados, 0);
}

{
  // Antes se guardaba como fecha de publicación la de la última modificación
  const conFechaModificacion = contrato(1, { fecha_publicacion: '2026-05-01', fecha_actualizacion: '2026-05-01T10:00:00Z' });
  const conFechaAnuncio = contrato(1, { fecha_publicacion: '2023-02-14', fecha_actualizacion: '2026-05-01T10:00:00Z' });
  const almacen = integrarLote([], [conFechaModificacion]).contratos;

  const { contratos, resumen } = integrarLote(almacen, [conFechaAnuncio]);
  assert('Recargar la misma versión con la fecha del primer anuncio la corrige', contratos[0].fecha_publicacion, '2023-02-14');
  assert('…y cuenta como modificación', resumen.modificados, 1);

  const posterior = contrato(1, { fecha_publicacion: '2026-09-01', fecha_actualizacion: '2026-09-01T10:00:00Z', objeto: 'Objeto 1 modificado' });
  const [modificado] = integrarLote(contratos, [posterior]).contratos;
  assert('Una versión posterior no cambia la fecha de publicación', modificado.fecha_publicacion, '2023-02-14');
  assert('…aunque sí el resto de campos', modificado.objeto, 'Objeto 1 modificado');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: códigos y origen de la fecha de publicación
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: el código va con su valor');

{
  const ANTERIOR = '2019-01-01T00:00:00Z';
  const tipoYCodigo = c => [c.tipo, c.tipo_codigo];
  const integrar = (almacenado, nuevo) => integrarLote(integrarLote([], [almacenado]).contratos, [nuevo]).contratos[0];

  assertDeep('Recargar la misma versión no añade el código de otro valor',
    tipoYCodigo(integrar(contrato(1, { tipo: TIPO_OTROS_ANTIGUO }), contrato(1, { tipo: TIPO.PATRIMONIAL, tipo_codigo: '50' }))),
    [TIPO_OTROS_ANTIGUO, null]);

  const sinValor = contrato(1, { tipo: null, tipo_codigo: '99' });
  const antigua = contrato(1, { tipo: TIPO.SERVICIOS, tipo_codigo: '2', fecha_actualizacion: ANTERIOR });
  const mezcla = integrar(sinValor, antigua);
  assertDeep('El código sale de la versión que aporta el valor, aunque otra de más rango traiga código',
    tipoYCodigo(mezcla), [TIPO.SERVICIOS, '2']);
  assertDeep('…con el mismo origen en el valor y en el código', mezcla[CAMPO_ORIGEN].tipo_codigo, mezcla[CAMPO_ORIGEN].tipo);
  assertDeep('…y repetir las cargas no cambia nada',
    integrarLote([mezcla], [sinValor, antigua]).resumen, { recibidos: 2, anadidos: 0, modificados: 0, sin_cambios: 1 });

  assertDeep('Si ninguna versión tiene valor, queda el código de la de mayor rango',
    tipoYCodigo(integrar(contrato(1, { tipo: null, tipo_codigo: '98', fecha_actualizacion: ANTERIOR }), sinValor)),
    [null, '99']);
}

console.log('\n📋 Tests: origen de la fecha de publicación');

{
  const { ANUNCIO, RESPALDO } = ORIGEN_FECHA_PUBLICACION;
  const conFecha = (fecha_publicacion, origen_fecha_publicacion) => contrato(1, { fecha_publicacion, origen_fecha_publicacion });
  const fechaYOrigen = (a, b) => {
    const [c] = integrarLote(integrarLote([], [a]).contratos, [b]).contratos;
    return [c.fecha_publicacion, c.origen_fecha_publicacion];
  };

  assertDeep('Una fecha anterior gana con su origen, también si es de respaldo',
    fechaYOrigen(conFecha('2026-05-01', ANUNCIO), conFecha('2026-04-01', RESPALDO)), ['2026-04-01', RESPALDO]);
  assertDeep('El mismo día gana el origen de anuncio, en cualquier orden',
    [fechaYOrigen(conFecha('2026-05-01', RESPALDO), conFecha('2026-05-01', ANUNCIO)),
      fechaYOrigen(conFecha('2026-05-01', ANUNCIO), conFecha('2026-05-01', RESPALDO))],
    [['2026-05-01', ANUNCIO], ['2026-05-01', ANUNCIO]]);
  assertDeep('…también frente a una fecha almacenada sin origen',
    fechaYOrigen(conFecha('2026-05-01', null), conFecha('2026-05-01', ANUNCIO)), ['2026-05-01', ANUNCIO]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fuentes
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: prioridad de fuentes');

{
  const placsp = contrato(1, { fecha_actualizacion: '2026-01-01T00:00:00Z' });
  const ted = contrato(1, {
    fuente: FUENTE.TED, fuentes: [FUENTE.TED], objeto: 'Título TED',
    num_ofertas: 7, fecha_actualizacion: '2026-09-01',
  });
  const { contratos } = integrarLote([], [ted, placsp]);
  assert('PLACSP gana a TED aunque TED sea más reciente', contratos[0].objeto, 'Objeto 1');
  assert('…la fuente principal es PLACSP', contratos[0].fuente, FUENTE.PLACSP);
  assert('…y TED aporta sus campos exclusivos', contratos[0].num_ofertas, 7);
  assertDeep('Se registran todas las fuentes', contratos[0].fuentes, [FUENTE.PLACSP, FUENTE.TED]);
}

{
  const OFERTAS_PLACSP = 3;
  const OFERTAS_TED = 7;
  const tedMasReciente = contrato(1, {
    fuente: FUENTE.TED, fuentes: [FUENTE.TED], num_ofertas: OFERTAS_TED, fecha_actualizacion: '2026-09-01',
  });
  const conOfertas = contrato(1, { num_ofertas: OFERTAS_PLACSP, fecha_actualizacion: '2026-01-01T00:00:00Z' });
  assert('Las ofertas de PLACSP ganan a las de TED aunque TED sea más reciente',
    integrarLote([], [tedMasReciente, conOfertas]).contratos[0].num_ofertas, OFERTAS_PLACSP);

  const desierto = contrato(1, { num_ofertas: 0, fecha_actualizacion: '2026-01-01T00:00:00Z' });
  assert('Un 0 de PLACSP (desierto) no se sustituye por las ofertas de TED',
    integrarLote([], [tedMasReciente, desierto]).contratos[0].num_ofertas, 0);
}

{
  const desconocida = contrato(1, { fuente: 'fuente_nueva', fuentes: ['fuente_nueva'], fecha_actualizacion: '2026-07-01T00:00:00.000Z' });
  let error = null;
  try {
    integrarLote(integrarLote([], [contrato(1)]).contratos, [desconocida]);
  } catch (err) {
    error = err.message;
  }
  assert('Una fuente sin prioridad asignada detiene la integración en lugar de perder prioridad',
    Boolean(error && error.includes('fuente_nueva')), true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: la adjudicación va en bloque
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: adjudicación en bloque');

{
  const FECHA_ANTIGUA = '2019-01-01T00:00:00Z';
  const FECHA_NUEVA = '2026-06-01T00:00:00Z';
  const bloqueDe = c => valoresDe(CAMPOS_ADJUDICACION, c);
  const version = cambios => versionConBloque(CAMPOS_ADJUDICACION, cambios);

  const antigua = version({
    fecha_actualizacion: FECHA_ANTIGUA,
    lotes: [{ adjudicatario: 'Antigua SL', nif_adjudicatario: 'B12345678' }],
    adjudicatario: 'Antigua SL',
    adjudicatario_original: 'ANTIGUA, S.L.',
    nif_adjudicatario: 'B12345678',
    fecha_adjudicacion: '2018-12-01',
    fecha_formalizacion: '2018-12-15',
    num_ofertas: 3,
    adjudicatario_pyme: false,
    oferta_minima: 900,
    oferta_maxima: 1100,
    resultado: RESULTADO.ADJUDICADO,
  });

  const conGanador = version({
    fecha_actualizacion: FECHA_NUEVA,
    lotes: [{ adjudicatario: 'Nueva SA', nif_adjudicatario: 'A87654321' }],
    adjudicatario: 'Nueva SA',
    nif_adjudicatario: 'A87654321',
    fecha_adjudicacion: '2026-05-20',
  });
  const [sustituido] = integrarEnOrden(antigua, conGanador);
  assertDeep('Una versión más nueva con ganador sustituye el bloque entero, con lotes y NIF',
    bloqueDe(sustituido), bloqueDe(conGanador));
  assert('…sin anotar origen de ningún campo del bloque',
    CAMPOS_ADJUDICACION.some(campo => Object.hasOwn(sustituido[CAMPO_ORIGEN] || {}, campo)), false);
  assert('…y da igual el orden de carga', ...enAmbosOrdenes(antigua, conGanador));

  // El resultado por sí solo también gana el bloque: la fuente dice que se
  // desistió, así que el ganador de la versión antigua ya no vale
  for (const [dato, cambios] of [
    ['fecha de adjudicación', { fecha_adjudicacion: '2026-05-20' }],
    ['0 ofertas', { num_ofertas: 0 }],
    ['resultado de desistimiento', { resultado: RESULTADO.DESISTIMIENTO }],
  ]) {
    const sinGanador = version({ fecha_actualizacion: FECHA_NUEVA, ...cambios });
    const [vaciado] = integrarEnOrden(antigua, sinGanador);
    assertDeep(`Una versión más nueva con ${dato} y sin ganador no toma el de la antigua`,
      bloqueDe(vaciado), bloqueDe(sinGanador));
    assertDeep('…que queda sin adjudicatario, NIF ni lotes',
      [vaciado.adjudicatario, vaciado.nif_adjudicatario, vaciado.lotes ?? null], [null, null, null]);
    assert('…y da igual el orden de carga', ...enAmbosOrdenes(antigua, sinGanador));
  }

  const sinBloque = version({ fecha_actualizacion: FECHA_NUEVA });
  const [conservado] = integrarEnOrden(antigua, sinBloque);
  assertDeep('Una versión más nueva sin ningún campo del bloque conserva el almacenado',
    bloqueDe(conservado), bloqueDe(antigua));
  assertDeep('…anotando en todos sus campos la versión antigua',
    CAMPOS_ADJUDICACION.map(campo => conservado[CAMPO_ORIGEN][campo]),
    CAMPOS_ADJUDICACION.map(() => ({ fuente: antigua.fuente, fecha_actualizacion: antigua.fecha_actualizacion })));

  const incompleta = version({ adjudicatario: 'Empresa SA' });
  const reparseada = version({ adjudicatario: 'Empresa SA', num_ofertas: 4, fecha_formalizacion: '2026-04-20' });
  const [rellenado] = integrarEnOrden(incompleta, reparseada);
  assertDeep('La misma versión reparseada rellena las ofertas y la formalización',
    [rellenado.adjudicatario, rellenado.num_ofertas, rellenado.fecha_formalizacion], ['Empresa SA', 4, '2026-04-20']);

  for (const lote of [[antigua, conGanador], [antigua, sinBloque], [incompleta, reparseada]]) {
    const almacen = integrarLote([], lote).contratos;
    assertDeep('Repetir el mismo lote no cambia el bloque',
      integrarLote(almacen, lote).resumen, { recibidos: 2, anadidos: 0, modificados: 0, sin_cambios: 1 });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: la duración va en bloque
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: duración en bloque');

{
  const FECHA_ANTIGUA = '2019-01-01T00:00:00Z';
  const FECHA_NUEVA = '2026-06-01T00:00:00Z';
  const bloqueDe = c => valoresDe(CAMPOS_DURACION, c);
  const version = cambios => versionConBloque(CAMPOS_DURACION, cambios);
  const duracion = (duracion_valor, duracion_unidad, duracion_meses) => ({ duracion_valor, duracion_unidad, duracion_meses });

  // Almacenada antes de guardar valor y unidad: 4 años anotados como 4 meses
  const soloMeses = contrato(1, { duracion_meses: 4 });
  const reparseada = version(duracion(4, 'ANN', 48));
  for (const [orden, cargas] of [['antigua primero', [soloMeses, reparseada]], ['reparseada primero', [reparseada, soloMeses]]]) {
    assertDeep(`La misma versión con valor y unidad sustituye los meses antiguos (${orden})`,
      bloqueDe(integrarEnOrden(...cargas)[0]), [4, 'ANN', 48]);
  }

  const antigua = version({ fecha_actualizacion: FECHA_ANTIGUA, ...duracion(3, 'ANN', 36) });
  const nueva = version({ fecha_actualizacion: FECHA_NUEVA, ...duracion(2, 'MON', 2) });
  assertDeep('Una versión más nueva con duración sustituye el bloque entero',
    bloqueDe(integrarEnOrden(antigua, nueva)[0]), [2, 'MON', 2]);
  assert('…y da igual el orden de carga', ...enAmbosOrdenes(antigua, nueva));

  const sinDuracion = version({ fecha_actualizacion: FECHA_NUEVA });
  const origenAntiguo = { fuente: antigua.fuente, fecha_actualizacion: FECHA_ANTIGUA };
  for (const almacenada of [antigua, version({ fecha_actualizacion: FECHA_ANTIGUA, ...duracion(10, 'DAY', null) })]) {
    const [conservado] = integrarEnOrden(almacenada, sinDuracion);
    assertDeep('Una versión más nueva sin duración conserva la almacenada',
      bloqueDe(conservado), bloqueDe(almacenada));
    assertDeep('…anotando la versión antigua en sus campos con valor',
      CAMPOS_DURACION.map(campo => conservado[CAMPO_ORIGEN][campo] ?? null),
      CAMPOS_DURACION.map(campo => (esVacio(almacenada[campo]) ? null : origenAntiguo)));
  }

  const sinMeses = version({ fecha_actualizacion: FECHA_NUEVA, ...duracion(10, 'DAY', null) });
  assertDeep('Una versión más nueva sin meses no toma los de la antigua',
    bloqueDe(integrarEnOrden(antigua, sinMeses)[0]), [10, 'DAY', null]);
  assert('…y da igual el orden de carga', ...enAmbosOrdenes(antigua, sinMeses));

  for (const lote of [[soloMeses, reparseada], [antigua, nueva], [antigua, sinDuracion], [antigua, sinMeses]]) {
    const almacen = integrarLote([], lote).contratos;
    assertDeep('Repetir el mismo lote no cambia la duración',
      integrarLote(almacen, lote).resumen, { recibidos: 2, anadidos: 0, modificados: 0, sin_cambios: 1 });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: duplicados ya almacenados
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: duplicados en el almacén');

{
  const a = { ...contrato(1), id: 'a' };
  const b = { ...contrato(1, { adjudicatario: 'Empresa SA' }), id: 'a' };
  const { contratos } = integrarLote([a, b], []);
  assert('Dos registros con la misma clave se fusionan en uno', contratos.length, 1);
  assert('…sin perder datos', contratos[0].adjudicatario, 'Empresa SA');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: propiedades con datos aleatorios
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: propiedades con cargas aleatorias');

{
  const azar = aleatorio(20261005);
  const FECHAS = ['2019-01-01T00:00:00Z', '2022-06-15T00:00:00Z', '2024-02-01T00:00:00Z', '2026-05-01T10:00:00Z'];
  // Campos que se fusionan cada uno por su cuenta (los de un bloque, no)
  const CAMPOS_VARIABLES = ['objeto', 'importe'];
  const UNIDADES_DURACION = ['DAY', 'MON', 'ANN'];
  const valorOVacio = (probVacio, valor) => (azar() < probVacio ? null : valor);
  // Campos que se fusionan emparejados: cada par final tiene que ser de una versión
  const PARES = [['tipo', 'tipo_codigo'], ['resultado', 'resultado_codigo'], ['fecha_publicacion', 'origen_fecha_publicacion']];

  // Cada contrato llega en 1 a 4 versiones de origen, de PLACSP o de TED,
  // y cualquiera de ellas puede traer vacío cualquier campo
  const versiones = [];
  for (let n = 1; n <= 80; n++) {
    const numVersiones = 1 + Math.floor(azar() * FECHAS.length);
    for (let v = 0; v < numVersiones; v++) {
      const deTed = azar() < 0.25;
      const fechaPublicacion = valorOVacio(0.2, FECHAS[Math.floor(azar() * FECHAS.length)].substring(0, 10));
      const version = contrato(n, {
        tipo: valorOVacio(0.4, `Tipo ${n}-${v}`),
        tipo_codigo: valorOVacio(0.4, `Código ${n}-${v}`),
        origen_fecha_publicacion: fechaPublicacion && valorOVacio(0.3,
          azar() < 0.5 ? ORIGEN_FECHA_PUBLICACION.ANUNCIO : ORIGEN_FECHA_PUBLICACION.RESPALDO),
        fuente: deTed ? FUENTE.TED : FUENTE.PLACSP,
        fuentes: [deTed ? FUENTE.TED : FUENTE.PLACSP],
        fecha_actualizacion: FECHAS[v],
        objeto: valorOVacio(0.2, `Objeto ${n} v${v}${deTed ? ' TED' : ''}`),
        importe: valorOVacio(0.4, 1000 * n + v),
        lotes: valorOVacio(0.8, [{ adjudicatario: `Empresa ${n}-${v}` }]),
        adjudicatario: valorOVacio(0.5, `Empresa ${n}-${v}`),
        adjudicatario_original: valorOVacio(0.8, `EMPRESA ${n}-${v}`),
        nif_adjudicatario: valorOVacio(0.7, `B${n}-${v}`),
        fecha_adjudicacion: valorOVacio(0.6, FECHAS[v].substring(0, 10)),
        fecha_formalizacion: valorOVacio(0.8, FECHAS[v].substring(0, 10)),
        num_ofertas: valorOVacio(0.7, v + 1),
        adjudicatario_pyme: valorOVacio(0.6, v % 2 === 0),
        oferta_minima: valorOVacio(0.6, 100 * n + v),
        oferta_maxima: valorOVacio(0.6, 200 * n + v),
        resultado: valorOVacio(0.6, `Resultado ${n}-${v}`),
        resultado_codigo: valorOVacio(0.6, `Código de resultado ${n}-${v}`),
        duracion_valor: valorOVacio(0.35, v + 1),
        duracion_unidad: valorOVacio(0.35, UNIDADES_DURACION[Math.floor(azar() * UNIDADES_DURACION.length)]),
        duracion_meses: valorOVacio(0.4, 12 * (v + 1)),
        fecha_publicacion: fechaPublicacion,
      });
      versiones.push(version);
      // La misma versión parseada con otro código: le faltan datos de la adjudicación
      if (azar() < 0.2) {
        versiones.push({ ...version, ...Object.fromEntries(CAMPOS_ADJUDICACION.filter(() => azar() < 0.5).map(campo => [campo, null])) });
      }
      // La misma versión guardada antes de tener valor y unidad, con otros meses
      if (version.duracion_valor && version.duracion_unidad && azar() < 0.4) {
        versiones.push({ ...version, duracion_valor: null, duracion_unidad: null, duracion_meses: valorOVacio(0.3, v + 1) });
      }
    }
  }

  // Cargar todas las versiones en lotes de tamaño variable, en el orden dado
  const cargar = orden => {
    let almacen = [];
    let i = 0;
    while (i < orden.length) {
      const tamano = 1 + Math.floor(azar() * 25);
      almacen = integrarLote(almacen, orden.slice(i, i + tamano)).contratos;
      i += tamano;
    }
    return almacen;
  };

  const referencia = cargar(versiones);
  let mismoResultado = true;
  for (let intento = 0; intento < 100; intento++) {
    if (resultado(cargar(barajar(versiones, azar))) !== resultado(referencia)) mismoResultado = false;
  }
  assert('El orden de carga no cambia el resultado (100 órdenes y tamaños de lote distintos)', mismoResultado, true);

  // Cada campo debe tener el valor de la versión de mayor rango que lo traiga
  const rango = c => `${c.fuente === FUENTE.PLACSP ? 2 : 1}|${c.fecha_actualizacion}`;
  const porRango = lista => [...lista].sort((a, b) => compararRango(rango(b), rango(a)));
  const compararRango = (a, b) => Number(a > b) - Number(a < b);
  // Cada bloque es el de la versión de mayor rango que traiga algo de él; entre
  // las copias de esa versión, solo las que traen los campos de la fuente (si
  // alguna los trae), completando huecos entre ellas
  const bloqueEsperado = ({ campos, camposDeLaFuente }, suyas) => {
    const conBloque = porRango(suyas).filter(v => campos.some(campo => !esVacio(v[campo])));
    const delRango = conBloque.filter(v => rango(v) === rango(conBloque[0]));
    const completas = delRango.filter(v => camposDeLaFuente.every(campo => !esVacio(v[campo])));
    const validas = completas.length > 0 ? completas : delRango;
    return JSON.stringify(campos.map(campo => validas.find(v => !esVacio(v[campo]))?.[campo] ?? null));
  };
  const bloquesCorrectos = (c, cargadas) => {
    const suyas = cargadas.filter(v => v.url_origen === c.url_origen);
    return BLOQUES.every(bloque => JSON.stringify(valoresDe(bloque.campos, c)) === bloqueEsperado(bloque, suyas));
  };
  let campoCorrecto = true;
  for (const c of referencia) {
    const suyas = porRango(versiones.filter(v => v.url_origen === c.url_origen));
    for (const campo of CAMPOS_VARIABLES) {
      const esperada = suyas.find(v => !esVacio(v[campo]));
      if ((esperada ? esperada[campo] : null) !== c[campo]) campoCorrecto = false;
    }
    if (c.fecha_actualizacion !== suyas[0].fecha_actualizacion || c.fuente !== suyas[0].fuente) campoCorrecto = false;
  }
  assert('Cada campo tiene el valor de la versión más prioritaria y reciente que lo trae', campoCorrecto, true);
  assert('Cada bloque sale entero de la versión más prioritaria y reciente que trae algo de él',
    referencia.every(c => bloquesCorrectos(c, versiones)), true);

  const fechaPublicacionCorrecta = referencia.every(c => {
    const fechas = versiones.filter(v => v.url_origen === c.url_origen && !esVacio(v.fecha_publicacion)).map(v => v.fecha_publicacion).sort();
    return c.fecha_publicacion === (fechas[0] ?? null);
  });
  assert('La fecha de publicación es la más antigua de las versiones que la traen', fechaPublicacionCorrecta, true);

  const paresDeUnaVersion = referencia.every(c => {
    const suyas = versiones.filter(v => v.url_origen === c.url_origen);
    return PARES.every(([campo, acompanante]) => esVacio(c[campo])
      || suyas.some(v => v[campo] === c[campo] && v[acompanante] === c[acompanante]));
  });
  assert('El tipo y el resultado con su código, y la fecha y su origen, salen de una misma versión', paresDeUnaVersion, true);

  // Ninguna carga hace desaparecer un contrato ni vacía un campo con valor
  // (origen_campos es una anotación: desaparece cuando ya no hace falta; el
  // código y el origen de la fecha acompañan a su valor, que puede pasar a
  // venir de una versión que no los trae). Los de un bloque solo se vacían con
  // el bloque: tras cada carga se comprueban los bloques enteros
  const CAMPOS_QUE_PUEDEN_VACIARSE = new Set([CAMPO_ORIGEN, ...PARES.map(([, acompanante]) => acompanante),
    ...BLOQUES.flatMap(({ campos }) => campos)]);
  let sinPerdidas = true;
  let bloquesSinPerdidas = true;
  let almacen = [];
  for (let i = 0; i < versiones.length; i += 11) {
    const antes = new Map(almacen.map(c => [claveContrato(c), c]));
    almacen = integrarLote(almacen, versiones.slice(i, i + 11)).contratos;
    const despues = new Map(almacen.map(c => [claveContrato(c), c]));
    const cargadas = versiones.slice(0, i + 11);
    if (!almacen.every(c => bloquesCorrectos(c, cargadas))) bloquesSinPerdidas = false;
    for (const [clave, anterior] of antes) {
      const actual = despues.get(clave);
      if (!actual) { sinPerdidas = false; continue; }
      for (const [campo, valor] of Object.entries(anterior)) {
        if (!CAMPOS_QUE_PUEDEN_VACIARSE.has(campo) && !esVacio(valor) && esVacio(actual[campo])) sinPerdidas = false;
      }
    }
  }
  assert('Ninguna carga elimina contratos ni vacía campos con valor', sinPerdidas, true);
  assert('Tras cada carga, cada bloque es el de las versiones cargadas hasta entonces', bloquesSinPerdidas, true);
  assert('Hay un contrato por clave', referencia.length, 80);

  const otraVez = integrarLote(referencia, versiones);
  assertDeep('Volver a cargar todas las versiones no cambia nada',
    [otraVez.resumen.anadidos, otraVez.resumen.modificados], [0, 0]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fusionarContrato y ordenarContratos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fusión y orden');

{
  const existente = { ...contrato(1), id: 'x', entity_id: 'e1' };
  const nuevo = contrato(1, { fecha_actualizacion: '2026-07-01T00:00:00Z' });
  assertDeep('La fusión conserva el orden de campos almacenado',
    Object.keys(fusionarContrato(existente, nuevo)), Object.keys(existente));

  // Un contrato con origen_campos al que después se le añaden campos derivados
  const v2026 = contrato(1, { fecha_actualizacion: '2026-06-01T00:00:00Z', adjudicatario: null });
  const v2019 = contrato(1, { fecha_actualizacion: '2019-01-01T00:00:00Z', adjudicatario: 'Antigua SL' });
  const conOrigen = integrarLote([], [v2026, v2019]).contratos;
  const resuelto = [{ ...conOrigen[0], entity_id: 'emp-1', categoria_organismo: 'consejeria' }];
  const repetido = integrarLote(resuelto, [v2026, v2019]);
  assert('Repetir versiones sobre un contrato ya resuelto no cuenta como modificación',
    repetido.resumen.modificados, 0);
  assert('…y conserva la posición de origen_campos',
    JSON.stringify(repetido.contratos[0]), JSON.stringify(resuelto[0]));

  const desordenados = [
    { id: 'b', fecha_publicacion: '2026-01-01' },
    { id: 'a', fecha_publicacion: '2026-01-01' },
    { id: 'c', fecha_publicacion: '2026-03-01' },
    { id: 'd', fecha_publicacion: null },
  ];
  assertDeep('Orden determinista: fecha descendente, luego id, sin fecha al final',
    ordenarContratos(desordenados).map(c => c.id), ['c', 'a', 'b', 'd']);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fechas de versión
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fechas de versión comparables');

{
  assert('Una fecha con zona horaria se pasa a UTC',
    normalizarFechaVersion('2026-10-04T10:00:00.000+02:00'), '2026-10-04T08:00:00.000Z');
  assert('Una fecha sin hora se deja igual', normalizarFechaVersion('2026-10-04'), '2026-10-04');
  assert('Una fecha no válida queda vacía', normalizarFechaVersion('ayer'), null);

  // El 25/10/2026 a las 02:10 (+01:00) es posterior a las 02:30 (+02:00) del mismo día
  const verano = contrato(1, { objeto: 'Antes del cambio de hora', fecha_actualizacion: normalizarFechaVersion('2026-10-25T02:30:00+02:00') });
  const invierno = contrato(1, { objeto: 'Después del cambio de hora', fecha_actualizacion: normalizarFechaVersion('2026-10-25T02:10:00+01:00') });
  const { contratos: tras } = integrarLote(integrarLote([], [invierno]).contratos, [verano]);
  assert('El cambio de hora no desordena las versiones', tras[0].objeto, 'Después del cambio de hora');

  // Contrato migrado: solo tiene el día. La misma versión llega del feed con hora.
  const migrado = { ...contrato(2, { fecha_actualizacion: '2026-10-04' }), id: idDeContrato(contrato(2)) };
  const delFeed = contrato(2, { fecha_actualizacion: '2026-10-04T08:00:00.000Z' });
  const mismaVersion = integrarLote([migrado], [delFeed]);
  assertDeep('La misma versión con y sin hora no cuenta como modificada',
    mismaVersion.resumen, { recibidos: 1, anadidos: 0, modificados: 0, sin_cambios: 1 });

  const masNueva = contrato(2, { objeto: 'Objeto 2 corregido', fecha_actualizacion: '2026-10-05T08:00:00.000Z' });
  assert('Una versión de un día posterior sí gana',
    integrarLote([migrado], [masNueva]).contratos[0].objeto, 'Objeto 2 corregido');
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: estado comprobado fuera de las fuentes
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: estado comprobado');

{
  const id = idDeContrato(contrato(1));
  const comprobado = {
    ...contrato(1, { estado: 'adjudicado', fecha_actualizacion: '2026-10-04' }),
    id,
    estado_verificado_en: '2026-10-06',
  };

  const feedAnterior = contrato(1, { estado: 'en_licitacion', estado_verificado_en: null, fecha_actualizacion: '2026-10-04T10:00:00.000Z' });
  const [conservado] = integrarLote([comprobado], [feedAnterior]).contratos;
  assert('Una versión del feed anterior a la comprobación no pisa el estado', conservado.estado, 'adjudicado');
  assert('…ni la fecha de comprobación', conservado.estado_verificado_en, '2026-10-06');
  assert('…ni anota un origen para el estado', (conservado[CAMPO_ORIGEN] || {}).estado, undefined);

  const feedPosterior = contrato(1, { estado: 'anulado', estado_verificado_en: null, fecha_actualizacion: '2026-10-08T10:00:00.000Z' });
  const [actualizado] = integrarLote([comprobado], [feedPosterior]).contratos;
  assert('Una versión del feed posterior a la comprobación aporta su estado', actualizado.estado, 'anulado');
  assert('…y vacía la fecha de comprobación para volver a comprobarlo', actualizado.estado_verificado_en, null);

  assertDeep('La fecha de comprobación conserva su posición en el contrato',
    Object.keys(conservado), Object.keys(comprobado));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: identidad de contratos sin URL
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: contratos sin URL de origen');

{
  const crudo = contrato(1, { url_origen: null, organismo: 'CONSEJERIA X' });
  const { contratos: almacenados } = integrarLote([], [crudo]);
  // resolve-entities.js normaliza el nombre del organismo después de guardar
  const resueltos = almacenados.map(c => ({ ...c, organismo: 'Consejería X' }));

  const { contratos, resumen } = integrarLote(resueltos, [crudo]);
  assert('Un contrato sin URL con el organismo resuelto no se duplica', contratos.length, 1);
  assertDeep('…y la recarga no lo cambia',
    resumen, { recibidos: 1, anadidos: 0, modificados: 0, sin_cambios: 1 });
}

{
  const sinSubtipo = { ...contrato(1), subtipo: undefined };
  const { contratos: almacenados } = integrarLote([], [sinSubtipo]);
  const guardados = JSON.parse(JSON.stringify(almacenados));
  assert('Un campo undefined se guarda como null', guardados[0].subtipo, null);
  assertDeep('…y recargar el mismo lote no lo cuenta como cambio',
    integrarLote(guardados, [sinSubtipo]).resumen, { recibidos: 1, anadidos: 0, modificados: 0, sin_cambios: 1 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fechas imposibles
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fechas imposibles');

{
  const FECHA_ANIO_IMPOSIBLE = '0003-03-30';
  const FECHA_ADJUDICACION_IMPOSIBLE = '0001-01-03';
  const FECHA_LOTE_IMPOSIBLE = '0021-04-08';
  const FECHA_LOTE_VALIDA = '2026-01-10';
  const PUBLICACION_POSTERIOR = '2026-08-06';

  for (const fecha of [FECHA_ANIO_IMPOSIBLE, FECHA_ADJUDICACION_IMPOSIBLE, '2023-02-30', '2023-02-29', `${FECHA_ANIO_IMPOSIBLE}T10:00:00Z`,
    `${ANIO_MINIMO_FECHA - 1}-12-31`, `${ANIO_MAXIMO_FECHA + 1}-01-01`]) {
    assert(`${fecha} es una fecha imposible`, esFechaImposible(fecha), true);
  }
  for (const fecha of ['2024-02-29', `${ANIO_MINIMO_FECHA}-01-01`, `${ANIO_MAXIMO_FECHA}-12-31`]) {
    assert(`${fecha} es una fecha posible`, esFechaImposible(fecha), false);
  }
  for (const fecha of ['30/03/2023', null, undefined, '']) {
    assert(`${JSON.stringify(fecha)} no se juzga`, esFechaImposible(fecha), false);
  }

  const sinImposibles = contrato(1, { fecha_adjudicacion: FECHA_LOTE_VALIDA });
  assert('sin fechas imposibles se devuelve el mismo contrato', anularFechasImposibles(sinImposibles), sinImposibles);
  assert('…y no se crean lotes que no existían', 'lotes' in anularFechasImposibles(contrato(1, { fecha_adjudicacion: FECHA_ADJUDICACION_IMPOSIBLE })), false);

  // Contrato ya almacenado con fechas imposibles (de una carga anterior a esta regla)
  const almacenado = contrato(1, {
    fecha_publicacion: FECHA_ANIO_IMPOSIBLE,
    fecha_adjudicacion: FECHA_ADJUDICACION_IMPOSIBLE,
    lotes: [{ fecha_adjudicacion: FECHA_LOTE_IMPOSIBLE }, { fecha_adjudicacion: FECHA_LOTE_VALIDA }],
  });
  almacenado.id = idDeContrato(almacenado);

  const { contratos, resumen } = integrarLote([almacenado], []);
  assertDeep('integrar anula las fechas imposibles ya almacenadas, también las de los lotes',
    [contratos[0].fecha_publicacion, contratos[0].fecha_adjudicacion, contratos[0].lotes],
    [null, null, [{ fecha_adjudicacion: null }, { fecha_adjudicacion: FECHA_LOTE_VALIDA }]]);
  assertDeep('…y cuenta como contrato modificado',
    resumen, { recibidos: 0, anadidos: 0, modificados: 1, sin_cambios: 0 });
  assertDeep('integrar de nuevo no cambia nada',
    integrarLote(contratos, []).resumen, { recibidos: 0, anadidos: 0, modificados: 0, sin_cambios: 1 });

  const { contratos: corregidos } = integrarLote([almacenado], [contrato(1, { fecha_publicacion: PUBLICACION_POSTERIOR })]);
  assert('una versión con fecha válida sustituye a la imposible almacenada', corregidos[0].fecha_publicacion, PUBLICACION_POSTERIOR);

  const { contratos: recargados } = integrarLote([almacenado], [{ ...contrato(1), fecha_adjudicacion: null }]);
  assert('recargar la misma versión sin la fecha no conserva la imposible', recargados[0].fecha_adjudicacion, null);

  const { contratos: nuevos } = integrarLote([], [contrato(2, { fecha_publicacion: FECHA_ANIO_IMPOSIBLE, fecha_adjudicacion: FECHA_ADJUDICACION_IMPOSIBLE })]);
  assertDeep('un contrato nuevo con fechas imposibles no las almacena',
    [nuevos[0].fecha_publicacion, nuevos[0].fecha_adjudicacion], [null, null]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: bajas del feed
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: bajas del feed');

{
  const ANTIGUA = '2026-04-01T10:00:00.000Z';
  const VERSION = '2026-05-01T10:00:00.000Z';
  const INTERMEDIA = '2026-05-15T10:00:00.000Z';
  const BAJA = '2026-06-01T10:00:00.000Z';
  const POSTERIOR = '2026-07-01T10:00:00.000Z';
  const FECHA_ALTA = '2026-06-02T08:00:00.000Z';

  /** id de la entrada del contrato `n` */
  const idEntrada = n => `https://contrataciondelestado.es/sindicacion/licitacion/${n}`;

  /** Versión del contrato `n` con el id de su entrada y en estado adjudicado */
  const deEntrada = (n, cambios = {}) => contrato(n, {
    id_entrada: idEntrada(n),
    estado: ESTADO.ADJUDICADO,
    estado_xml: ESTADOS_XML[CODIGO_ESTADO_XML.ADJ],
    estado_codigo: CODIGO_ESTADO_XML.ADJ,
    fecha_actualizacion: VERSION,
    ...cambios,
  });

  /** Baja de la entrada del contrato `n`, como la deja transform.js */
  const baja = (n, motivo, fecha) => {
    const codigo = ESTADO_DE_BAJA[motivo];
    return {
      id_entrada: idEntrada(n),
      [CAMPO_BAJA_EN_ORIGEN]: { motivo, fecha },
      version: codigo && {
        fuente: FUENTE.PLACSP,
        fuentes: [FUENTE.PLACSP],
        fecha_actualizacion: fecha,
        estado: ESTADO.ANULADO,
        estado_xml: ESTADOS_XML[codigo],
        estado_codigo: codigo,
      },
    };
  };

  const estadoDe = c => [c.estado, c.estado_xml, c.estado_codigo];
  const ANULADO = [ESTADO.ANULADO, ESTADOS_XML[CODIGO_ESTADO_XML.ANUL], CODIGO_ESTADO_XML.ANUL];
  const ADJUDICADO = [ESTADO.ADJUDICADO, ESTADOS_XML[CODIGO_ESTADO_XML.ADJ], CODIGO_ESTADO_XML.ADJ];
  const ANULADA = baja(1, MOTIVO_BAJA.ANULADA, BAJA);
  const CERRADA = baja(1, MOTIVO_BAJA.CERRADA, BAJA);
  const almacen = integrarLote([], [deEntrada(1)]).contratos;

  const anulado = integrarLote(almacen, [], undefined, [ANULADA]);
  const [trasAnular] = anulado.contratos;
  assertDeep('una ANULADA posterior anula el contrato', estadoDe(trasAnular), ANULADO);
  assertDeep('…con la fecha de la baja, que queda anotada',
    [trasAnular.fecha_actualizacion, trasAnular[CAMPO_BAJA_EN_ORIGEN]], [BAJA, { motivo: MOTIVO_BAJA.ANULADA, fecha: BAJA }]);
  assertDeep('…sin perder id, objeto ni importe',
    [trasAnular.id, trasAnular.objeto, trasAnular.importe], [almacen[0].id, almacen[0].objeto, almacen[0].importe]);
  assert('…y anota que el objeto viene de la versión anterior',
    trasAnular[CAMPO_ORIGEN].objeto.fecha_actualizacion, VERSION);
  assertDeep('…cuenta como modificado y como baja ANULADA', [anulado.resumen.modificados, anulado.bajas],
    [1, { recibidas: 1, sin_contrato: 0, por_motivo: { [MOTIVO_BAJA.ANULADA]: 1, [MOTIVO_BAJA.CERRADA]: 0 } }]);

  const [anterior] = integrarLote(almacen, [], undefined, [baja(1, MOTIVO_BAJA.ANULADA, ANTIGUA)]).contratos;
  assertDeep('una ANULADA anterior a la versión no cambia el estado ni la fecha',
    [...estadoDe(anterior), anterior.fecha_actualizacion], [...ADJUDICADO, VERSION]);
  assert('…pero queda anotada', anterior[CAMPO_BAJA_EN_ORIGEN].fecha, ANTIGUA);

  const [cerrado] = integrarLote(almacen, [], undefined, [CERRADA]).contratos;
  assertDeep('una CERRADA solo se anota', cerrado, { ...almacen[0], [CAMPO_BAJA_EN_ORIGEN]: CERRADA[CAMPO_BAJA_EN_ORIGEN] });
  assert('…y queda al final de los campos', Object.keys(cerrado).at(-1), CAMPO_BAJA_EN_ORIGEN);

  const sinContrato = integrarLote(almacen, [], undefined, [baja(2, MOTIVO_BAJA.ANULADA, BAJA)]);
  assertDeep('una baja sin contrato se ignora y se cuenta',
    [sinContrato.bajas.sin_contrato, sinContrato.resumen.modificados], [1, 0]);

  const mismoLote = integrarLote([], [deEntrada(1)], FECHA_ALTA, [ANULADA]);
  assertDeep('una baja se aplica a la entrada que llega en el mismo lote',
    [...estadoDe(mismoLote.contratos[0]), mismoLote.resumen.anadidos, mismoLote.contratos[0][CAMPO_FECHA_ALTA]],
    [...ANULADO, 1, FECHA_ALTA]);

  const repetida = integrarLote(anulado.contratos, [], undefined, [ANULADA]);
  assertDeep('repetir la baja no cambia nada',
    [repetida.resumen.modificados, resultado(repetida.contratos)], [0, resultado(anulado.contratos)]);
  assert('…ni repetirla con su entrada',
    integrarLote(anulado.contratos, [deEntrada(1)], undefined, [ANULADA]).resumen.modificados, 0);

  const E1 = deEntrada(1);
  const E2 = deEntrada(1, { objeto: 'Objeto 1 vuelto a publicar', fecha_actualizacion: POSTERIOR });
  const [republicado] = integrarLote(anulado.contratos, [E2]).contratos;
  assertDeep('una entrada posterior a la ANULADA gana, con su estado y su fecha',
    [...estadoDe(republicado), republicado.fecha_actualizacion], [...ADJUDICADO, POSTERIOR]);
  assertDeep('…y conserva la baja, sin origen del estado',
    [republicado[CAMPO_BAJA_EN_ORIGEN], republicado[CAMPO_ORIGEN]?.estado], [ANULADA[CAMPO_BAJA_EN_ORIGEN], undefined]);

  const intermedia = deEntrada(1, { objeto: 'Objeto 1 intermedio', fecha_actualizacion: INTERMEDIA });
  const [conIntermedia] = integrarLote(anulado.contratos, [intermedia]).contratos;
  assertDeep('una entrada anterior a la ANULADA no quita la anulación, pero su objeto gana al previo',
    [...estadoDe(conIntermedia), conIntermedia.objeto], [...ANULADO, intermedia.objeto]);

  const cargar = pasos => resultado(pasos.reduce(
    (contratos, { lote = [], bajas = [] }) => integrarLote(contratos, lote, undefined, bajas).contratos, []));
  const enOrden = cargar([{ lote: [E1] }, { bajas: [ANULADA] }, { lote: [E2] }]);
  assert('la baja puede cargarse antes o después de la entrada posterior',
    cargar([{ lote: [E1] }, { lote: [E2] }, { bajas: [ANULADA] }]), enOrden);
  assert('…o en el mismo lote que la anterior',
    cargar([{ lote: [E1], bajas: [ANULADA] }, { lote: [E2] }]), enOrden);

  const cerradaAntigua = baja(1, MOTIVO_BAJA.CERRADA, INTERMEDIA);
  for (const bajas of [[cerradaAntigua, ANULADA], [ANULADA, cerradaAntigua]]) {
    const [c] = integrarLote(almacen, [], undefined, bajas).contratos;
    assertDeep(`con dos bajas (${bajas.map(b => b[CAMPO_BAJA_EN_ORIGEN].motivo).join(' y ')}) queda la más reciente`,
      [...estadoDe(c), c[CAMPO_BAJA_EN_ORIGEN]], [...ANULADO, ANULADA[CAMPO_BAJA_EN_ORIGEN]]);
  }
  assertDeep('a igual fecha decide el motivo, en cualquier orden',
    bajaMasReciente(ANULADA[CAMPO_BAJA_EN_ORIGEN], CERRADA[CAMPO_BAJA_EN_ORIGEN]),
    bajaMasReciente(CERRADA[CAMPO_BAJA_EN_ORIGEN], ANULADA[CAMPO_BAJA_EN_ORIGEN]));

  const duplicados = integrarLote([trasAnular, cerrado], []).contratos;
  assertDeep('al fusionar duplicados del almacén se queda la baja más reciente',
    [duplicados.length, duplicados[0][CAMPO_BAJA_EN_ORIGEN]],
    [1, bajaMasReciente(trasAnular[CAMPO_BAJA_EN_ORIGEN], cerrado[CAMPO_BAJA_EN_ORIGEN])]);
  assert('…también si la otra copia es anterior',
    integrarLote([anterior, trasAnular], []).contratos[0][CAMPO_BAJA_EN_ORIGEN].fecha, BAJA);

  const sinIdEnLaNueva = deEntrada(1, { id_entrada: null, fecha_actualizacion: POSTERIOR });
  assert('el id de la entrada de una versión antigua rellena el hueco y no se vacía',
    integrarLote(almacen, [sinIdEnLaNueva]).contratos[0].id_entrada, idEntrada(1));
  assert('…y lo rellena una versión antigua en un contrato sin él',
    integrarLote(integrarLote([], [sinIdEnLaNueva]).contratos, [E1]).contratos[0].id_entrada, idEntrada(1));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fecha de alta
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fecha de alta');

{
  const PRIMERA_CARGA = '2026-06-01T08:00:00.000Z';
  const SEGUNDA_CARGA = '2026-06-08T08:00:00.000Z';
  const sinFecha = integrarLote([], [contrato(1)]).contratos;
  assert('sin fecha de la carga no se anota', CAMPO_FECHA_ALTA in sinFecha[0], false);

  const posterior = contrato(1, { objeto: 'Objeto 1 corregido', fecha_actualizacion: '2026-06-07T00:00:00Z' });
  const { contratos, resumen } = integrarLote(sinFecha, [posterior, contrato(2)], SEGUNDA_CARGA);
  const [viejo, nuevo] = contratos;
  assert('un contrato nuevo lleva la fecha de la carga', nuevo[CAMPO_FECHA_ALTA], SEGUNDA_CARGA);
  assert('uno que ya estaba sin ella sigue sin tenerla, aunque cambie', CAMPO_FECHA_ALTA in viejo, false);
  assertDeep('…y el resumen no cambia', [resumen.anadidos, resumen.modificados], [1, 1]);

  const almacen = integrarLote([], [contrato(3)], PRIMERA_CARGA).contratos;
  const otraVersion = contrato(3, { objeto: 'Objeto 3 corregido', fecha_actualizacion: '2026-06-07T00:00:00Z' });
  const [fusionado] = integrarLote(almacen, [otraVersion], SEGUNDA_CARGA).contratos;
  assert('al fusionar se conserva la fecha de alta almacenada', fusionado[CAMPO_FECHA_ALTA], PRIMERA_CARGA);
  assert('…que no se anota como origen de campos', fusionado[CAMPO_ORIGEN]?.[CAMPO_FECHA_ALTA], undefined);
  assertDeep('repetir la carga otro día no cambia nada',
    integrarLote(almacen, [contrato(3)], SEGUNDA_CARGA).resumen, { recibidos: 1, anadidos: 0, modificados: 0, sin_cambios: 1 });
  assert('dos veces el mismo contrato nuevo en un lote lleva la fecha de la carga',
    integrarLote([], [contrato(4), otraVersion, contrato(4)], PRIMERA_CARGA).contratos[0][CAMPO_FECHA_ALTA], PRIMERA_CARGA);
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen
// ─────────────────────────────────────────────────────────────────────────────

terminar();
