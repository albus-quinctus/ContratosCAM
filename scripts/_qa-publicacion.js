/**
 * scripts/_qa-publicacion.js
 *
 * Suite de tests del flujo de publicación del almacén de contratos
 * (scripts/lib/almacen-contratos.js). Ejecuta de verdad transform, validate,
 * publicar y eliminar sobre una copia de los scripts en una carpeta temporal,
 * con datos de prueba, sin tocar los datos del proyecto.
 *
 * Comprueba las salvaguardas de las que depende no publicar nunca datos
 * perdidos o a medias: validación obligatoria antes de publicar, confirmación
 * con el número exacto, detección de borrados sin autorizar y de caídas del
 * total, errores de integridad y que una carga sin cambios deja lo publicado igual.
 * También que un corte al escribir o al publicar no mezcla ni pierde datos, y
 * qué meta.json acompaña a lo publicado.
 *
 * Uso: node scripts/_qa-publicacion.js
 */

import fs from 'fs';
import path from 'path';
import { ARCHIVO_SIN_FECHA } from './lib/almacen-contratos.js';
import { LONGITUD_DIA, ANIO_MINIMO_FECHA, ANIO_MAXIMO_FECHA } from './lib/fechas.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno } from './lib/entorno-temporal.js';

// ─────────────────────────────────────────────────────────────────────────────
// Entorno de prueba
// ─────────────────────────────────────────────────────────────────────────────

const RAIZ = crearEntornoTemporal();
fs.mkdirSync(path.join(RAIZ, 'data/raw'), { recursive: true });

const PUBLICADO = path.join(RAIZ, 'data/processed/contratos');
const TRABAJO = path.join(RAIZ, 'data/trabajo/contratos');
const META = path.join(RAIZ, 'data/processed/meta.json');
const ENTRADA_PLACSP = path.join(RAIZ, 'data/raw/parsed-licitaciones.json');

/** Fragmento del error de validate.js cuando el total cae más de lo permitido */
const MENSAJE_CAIDA = '% respecto a lo publicado';
/** Contratos nuevos que se publican para probar la caída del total */
const NUEVOS_CAIDA = 100;

/**
 * Ejecuta un script del pipeline en la copia temporal.
 * @param {string} script - Nombre del fichero en scripts/
 * @param {string[]} [args]
 * @returns {{ codigo: number, salida: string }}
 */
function ejecutar(script, args = []) {
  const r = ejecutarEnEntorno(RAIZ, script, args);
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

/**
 * Contrato tal como lo deja parse.js a partir del feed de PLACSP.
 * @param {number} n - Número de contrato (define su URL y por tanto su identidad)
 * @param {object} [cambios]
 * @returns {object}
 */
function crudo(n, cambios = {}) {
  return {
    expediente: `QA-${n}`,
    objeto: `Contrato de prueba ${n}`,
    estado: 'ADJ',
    tipo_code: '2',
    procedimiento_code: '1',
    organismo: 'Consejería de Prueba',
    jerarquia: ['Comunidad de Madrid', 'Consejería de Prueba'],
    importe_sin_iva: 1000 * n,
    importe_total: 1210 * n,
    importe_adjudicacion: 900 * n,
    importe_adjudicacion_iva: 1089 * n,
    adjudicatario: 'Empresa de Prueba SL',
    nif_adjudicatario: 'B12345678',
    fecha_adjudicacion: '2026-09-01',
    fecha_actualizacion: '2026-10-05T09:00:00.000+02:00',
    url_origen: `https://contrataciondelestado.es/qa/${n}`,
    fuente: 'placsp',
    duracion_meses: 12,
    ...cambios,
  };
}

/** Escribe la entrada de PLACSP que leerá transform.js */
function prepararEntrada(contratos) {
  fs.writeFileSync(ENTRADA_PLACSP, JSON.stringify(contratos), 'utf-8');
}

/** Lee el índice de una carpeta de contratos */
function indice(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'indice.json'), 'utf-8'));
}

/** Contenido de todos los ficheros de una carpeta, para comparar byte a byte */
function contenido(dir) {
  return fs.readdirSync(dir).sort().map(f => f + fs.readFileSync(path.join(dir, f), 'utf-8')).join('\n');
}

/** Contratos de la copia de trabajo */
function contratosTrabajo() {
  return indice(TRABAJO).archivos.flatMap(({ archivo }) =>
    JSON.parse(fs.readFileSync(path.join(TRABAJO, archivo), 'utf-8')));
}

/** Integra la entrada, valida y publica con la confirmación correcta */
function cargarYPublicar() {
  ejecutar('transform.js');
  ejecutar('validate.js');
  return ejecutar('publicar-datos.js', [`--confirmar=${indice(TRABAJO).total}`]);
}

/**
 * Simula un fallo del pipeline que pierde contratos de la copia de trabajo.
 * @param {number} n - Contratos que se pierden
 */
function perderContratosDeTrabajo(n) {
  const indiceTrabajo = indice(TRABAJO);
  let pendientes = n;
  for (const entrada of indiceTrabajo.archivos) {
    const ruta = path.join(TRABAJO, entrada.archivo);
    const restantes = JSON.parse(fs.readFileSync(ruta, 'utf-8')).slice(pendientes);
    pendientes -= entrada.total - restantes.length;
    entrada.total = restantes.length;
    fs.writeFileSync(ruta, JSON.stringify(restantes, null, 2), 'utf-8');
  }
  indiceTrabajo.total -= n;
  fs.writeFileSync(path.join(TRABAJO, 'indice.json'), JSON.stringify(indiceTrabajo, null, 2), 'utf-8');
}

/** Descarta la copia de trabajo, si la hay */
function descartarCopia() {
  if (!fs.existsSync(TRABAJO)) return;
  ejecutar('publicar-datos.js', ['--descartar', `--confirmar=${indice(TRABAJO).total}`]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: validar antes de publicar
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: validación y confirmación antes de publicar');

{
  prepararEntrada([crudo(1), crudo(2)]);
  assert('transform crea la copia de trabajo', ejecutar('transform.js').codigo, 0);
  assert('…con los dos contratos', indice(TRABAJO).total, 2);

  assert('publicar sin validar falla', ejecutar('publicar-datos.js', ['--confirmar=2']).codigo, 1);
  assert('…y no publica nada', fs.existsSync(PUBLICADO), false);

  const sinPublicados = ejecutar('validate.js');
  assert('validate aprueba la copia', sinPublicados.codigo, 0);
  assert('…sin mencionar la caída del total, porque no hay nada publicado', sinPublicados.salida.includes(MENSAJE_CAIDA), false);

  const simulacion = ejecutar('publicar-datos.js');
  assert('publicar sin --confirmar solo simula', simulacion.codigo, 0);
  assert('…muestra la orden con el número exacto', simulacion.salida.includes('--confirmar=2'), true);
  assert('…y no publica nada', fs.existsSync(PUBLICADO), false);

  assert('publicar con un número distinto falla', ejecutar('publicar-datos.js', ['--confirmar=3']).codigo, 1);
  assert('…y no publica nada', fs.existsSync(PUBLICADO), false);

  assert('publicar con el número exacto publica', ejecutar('publicar-datos.js', ['--confirmar=2']).codigo, 0);
  assert('…los dos contratos', indice(PUBLICADO).total, 2);
  assert('…y elimina la copia de trabajo', fs.existsSync(TRABAJO), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: cargas sin cambios
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: cargas sin cambios');

{
  const antes = contenido(PUBLICADO);
  const metaAntes = fs.readFileSync(META, 'utf-8');
  const { generado_en: fechaDatos, total_contratos: totalMeta } = JSON.parse(metaAntes);
  assertDeep('meta.json lleva la fecha de la última carga y el total publicado',
    [fechaDatos, totalMeta], [indice(PUBLICADO).cargas.at(-1).fecha, indice(PUBLICADO).total]);
  assert('Repetir la misma carga se publica sin errores', cargarYPublicar().codigo, 0);
  assert('…y deja lo publicado igual byte a byte', contenido(PUBLICADO), antes);
  assert('…sin añadir otra entrada al registro de cargas', indice(PUBLICADO).cargas.length, 1);
  assert('…y meta.json tampoco cambia', fs.readFileSync(META, 'utf-8'), metaAntes);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: cambios después de validar
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: cambios después de validar');

{
  prepararEntrada([crudo(1), crudo(2), crudo(3)]);
  ejecutar('transform.js');
  ejecutar('validate.js');
  const [archivo] = indice(TRABAJO).archivos;
  const ruta = path.join(TRABAJO, archivo.archivo);
  const contratos = JSON.parse(fs.readFileSync(ruta, 'utf-8'));
  contratos[0].objeto = 'Cambiado después de validar';
  fs.writeFileSync(ruta, JSON.stringify(contratos, null, 2), 'utf-8');

  assert('publicar falla si la copia cambió después de validar',
    ejecutar('publicar-datos.js', ['--confirmar=3']).codigo, 1);
  assert('…y lo publicado no cambia', indice(PUBLICADO).total, 2);

  const descartarSimulado = ejecutar('publicar-datos.js', ['--descartar']);
  assert('descartar sin --confirmar solo simula', descartarSimulado.codigo, 0);
  assert('…y conserva la copia de trabajo', fs.existsSync(TRABAJO), true);
  assert('descartar con el número exacto descarta la copia',
    ejecutar('publicar-datos.js', ['--descartar', '--confirmar=3']).codigo, 0);
  assert('…y la elimina', fs.existsSync(TRABAJO), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: borrados sin autorizar
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: borrados sin autorizar');

{
  prepararEntrada([crudo(1), crudo(2)]);
  ejecutar('transform.js');
  perderContratosDeTrabajo(1);

  const validacion = ejecutar('validate.js');
  assert('validate falla si desaparece un contrato sin autorización', validacion.codigo, 1);
  assert('…y lo explica', validacion.salida.includes('sin autorización'), true);
  assert('publicar sigue sin estar permitido', ejecutar('publicar-datos.js', ['--confirmar=1']).codigo, 1);
  ejecutar('publicar-datos.js', ['--descartar', '--confirmar=1']);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: eliminar contratos
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: eliminar contratos');

{
  assert('eliminar sin motivo falla', ejecutar('eliminar-contratos.js', ['--ids=x']).codigo, 1);
  assert('eliminar un id que no existe falla aunque se confirme 0',
    ejecutar('eliminar-contratos.js', ['--ids=no-existe', '--motivo=prueba', '--confirmar=0']).codigo, 1);
  assert('…y no crea la copia de trabajo ni registra el borrado', fs.existsSync(TRABAJO), false);

  const [primero] = JSON.parse(fs.readFileSync(path.join(PUBLICADO, indice(PUBLICADO).archivos[0].archivo), 'utf-8'));
  const id = primero.id;
  assert('eliminar sin --confirmar solo simula',
    ejecutar('eliminar-contratos.js', [`--ids=${id}`, '--motivo=prueba']).codigo, 0);
  assert('…y no crea la copia de trabajo', fs.existsSync(TRABAJO), false);

  assert('eliminar con el número exacto elimina',
    ejecutar('eliminar-contratos.js', [`--ids=${id}`, '--motivo=prueba', '--confirmar=1']).codigo, 0);
  assert('validate acepta el borrado autorizado', ejecutar('validate.js').codigo, 0);
  assert('…y se publica', ejecutar('publicar-datos.js', ['--confirmar=1']).codigo, 0);
  assert('…con un contrato menos', indice(PUBLICADO).total, 1);
  const meta = JSON.parse(fs.readFileSync(META, 'utf-8'));
  assertDeep('meta.json lleva el total nuevo y una eliminación no cambia la fecha de los datos',
    [meta.total_contratos, meta.generado_en], [1, indice(PUBLICADO).cargas[0].fecha]);

  prepararEntrada([crudo(1), crudo(2)]);
  cargarYPublicar();
  assert('Una carga posterior no vuelve a incorporar el contrato eliminado', indice(PUBLICADO).total, 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: fechas imposibles
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: fechas imposibles');

{
  const FECHA_ANIO_IMPOSIBLE = '0003-03-30';
  const FECHA_ADJUDICACION_IMPOSIBLE = '0001-01-03';
  const EXPEDIENTE_IMPOSIBLE = 'QA-5';
  const ARCHIVO_ANIO_IMPOSIBLE = `${FECHA_ANIO_IMPOSIBLE.substring(0, 4)}.json`;
  const DIA_ACTUALIZACION = crudo(1).fecha_actualizacion.substring(0, LONGITUD_DIA);

  /** Contrato de prueba de la copia de trabajo */
  const imposible = () => contratosTrabajo().find(c => c.expediente === EXPEDIENTE_IMPOSIBLE);
  /** Nombres de los ficheros de contratos de una carpeta */
  const ficheros = dir => indice(dir).archivos.map(({ archivo }) => archivo);

  // transform descarta las fechas imposibles de una carga nueva
  prepararEntrada([crudo(5, { fecha_publicacion: FECHA_ANIO_IMPOSIBLE, fecha_adjudicacion: FECHA_ADJUDICACION_IMPOSIBLE })]);
  assert('transform termina con una carga con fechas imposibles', ejecutar('transform.js').codigo, 0);
  assertDeep('…la publicación es el día de la última modificación y la adjudicación queda vacía',
    [imposible().fecha_publicacion, imposible().fecha_adjudicacion], [DIA_ACTUALIZACION, null]);
  assert('…y no crea el fichero del año imposible', ficheros(TRABAJO).includes(ARCHIVO_ANIO_IMPOSIBLE), false);
  assert('…ni años fuera de rango en el índice',
    indice(TRABAJO).archivos.every(({ anio }) => anio === null || (Number(anio) >= ANIO_MINIMO_FECHA && Number(anio) <= ANIO_MAXIMO_FECHA)), true);
  assert('…y se publica', cargarYPublicar().codigo, 0);

  // Un contrato ya publicado con fechas imposibles: validate lo rechaza y la siguiente carga lo corrige
  const rutaPublicada = path.join(PUBLICADO, indice(PUBLICADO).archivos.find(({ archivo }) =>
    JSON.parse(fs.readFileSync(path.join(PUBLICADO, archivo), 'utf-8')).some(c => c.expediente === EXPEDIENTE_IMPOSIBLE)).archivo);
  const publicados = JSON.parse(fs.readFileSync(rutaPublicada, 'utf-8'));
  const publicado = publicados.find(c => c.expediente === EXPEDIENTE_IMPOSIBLE);
  publicado.fecha_publicacion = FECHA_ANIO_IMPOSIBLE;
  publicado.fecha_adjudicacion = FECHA_ADJUDICACION_IMPOSIBLE;
  fs.writeFileSync(rutaPublicada, JSON.stringify(publicados, null, 2), 'utf-8');

  const validacion = ejecutar('validate.js');
  assert('validate rechaza un contrato con fechas imposibles', validacion.codigo, 1);
  assert('…y lo explica', validacion.salida.includes('fecha imposible'), true);

  prepararEntrada([crudo(6)]);
  assert('una carga que no trae el contrato termina sin errores', ejecutar('transform.js').codigo, 0);
  assertDeep('…y le anula las fechas imposibles',
    [imposible().fecha_publicacion, imposible().fecha_adjudicacion], [null, null]);
  assert('…lo deja sin fecha de publicación', ficheros(TRABAJO).includes(ARCHIVO_SIN_FECHA), true);
  assert('…sin crear el fichero del año imposible', ficheros(TRABAJO).includes(ARCHIVO_ANIO_IMPOSIBLE), false);
  assert('validate aprueba la copia corregida', ejecutar('validate.js').codigo, 0);
  assert('…y se publica', ejecutar('publicar-datos.js', [`--confirmar=${indice(TRABAJO).total}`]).codigo, 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: integridad
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: errores de integridad');

{
  prepararEntrada([crudo(1), crudo(2), crudo(4, { fecha_actualizacion: null })]);
  ejecutar('transform.js');
  assert('La copia de trabajo tiene un contrato sin fecha de versión',
    contratosTrabajo().filter(c => !c.fecha_actualizacion).length, 1);
  const validacion = ejecutar('validate.js');
  assert('Un solo error de integridad hace fallar validate', validacion.codigo, 1);
  assert('…y no se puede publicar', ejecutar('publicar-datos.js', [`--confirmar=${indice(TRABAJO).total}`]).codigo, 1);
}

console.log('\n📋 Tests: NIF de persona física sin enmascarar');

{
  // DNI de prueba: transform lo guarda completo; lo enmascara resolve
  const dni = '12345678Z';
  prepararEntrada([crudo(7, { nif_adjudicatario: dni })]);
  ejecutar('transform.js');
  const validacion = ejecutar('validate.js');
  assert('validate falla con un DNI sin enmascarar', validacion.codigo, 1);
  assert('…lo explica', validacion.salida.includes('sin enmascarar'), true);
  assert('…sin escribir el DNI', validacion.salida.includes(dni), false);
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: caída del total
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: caída del total');

{
  descartarCopia();
  prepararEntrada(Array.from({ length: NUEVOS_CAIDA }, (_, i) => crudo(100 + i)));
  assert('Se publica una carga grande', cargarYPublicar().codigo, 0);
  const publicados = indice(PUBLICADO).total;
  // Muy por encima del umbral de validate.js
  const grande = Math.ceil(publicados * 0.05);

  ejecutar('transform.js');
  perderContratosDeTrabajo(grande);
  const caida = ejecutar('validate.js');
  assert('validate falla si el total cae más del umbral', caida.codigo, 1);
  assert('…lo explica', caida.salida.includes(MENSAJE_CAIDA), true);
  assert('…con las cifras',
    caida.salida.includes(`Publicados: ${publicados}`) && caida.salida.includes(`copia de trabajo: ${publicados - grande} (${grande} menos)`), true);
  descartarCopia();

  ejecutar('transform.js');
  perderContratosDeTrabajo(1);
  const caidaPequena = ejecutar('validate.js');
  assert('Perder un solo contrato no llega al umbral de caída', caidaPequena.salida.includes(MENSAJE_CAIDA), false);
  // Falla por la otra barrera: la de eliminaciones sin autorizar
  assert('…pero validate lo detecta como borrado', caidaPequena.salida.includes('sin autorización'), true);
  descartarCopia();

  const ids = JSON.parse(fs.readFileSync(path.join(PUBLICADO, indice(PUBLICADO).archivos[0].archivo), 'utf-8'))
    .slice(0, grande).map(c => c.id);
  const argsEliminar = [`--ids=${ids.join(',')}`, '--motivo=prueba', `--confirmar=${grande}`];
  assert('Se eliminan con autorización más contratos que el umbral', ejecutar('eliminar-contratos.js', argsEliminar).codigo, 0);
  const autorizada = ejecutar('validate.js');
  assert('…validate lo acepta', autorizada.codigo, 0);
  assert('…sin contarlos como caída', autorizada.salida.includes(MENSAJE_CAIDA), false);

  perderContratosDeTrabajo(1);
  const mezcla = ejecutar('validate.js');
  assert('Autorizados más uno perdido: no hay caída', mezcla.salida.includes(MENSAJE_CAIDA), false);
  assert('…pero se detecta el borrado sin autorizar', mezcla.salida.includes('sin autorización'), true);
  descartarCopia();
}

// ─────────────────────────────────────────────────────────────────────────────
// Tests: cortes a mitad de una escritura
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n📋 Tests: cortes a mitad de una escritura');

{
  const almacen = await import(path.join(RAIZ, 'scripts/lib/almacen-contratos.js'));
  descartarCopia();
  ejecutar('transform.js');
  const antes = contenido(TRABAJO);

  // El disco falla al escribir el segundo fichero
  const escribir = fs.writeFileSync;
  let escrituras = 0;
  fs.writeFileSync = (...args) => {
    if (++escrituras === 2) throw new Error('disco lleno');
    return escribir(...args);
  };
  let fallo = null;
  try {
    almacen.guardarContratos([{ id: 'x', fecha_publicacion: '2020-01-01' }, { id: 'y', fecha_publicacion: '2019-01-01' }]);
  } catch (err) {
    fallo = err.message;
  } finally {
    fs.writeFileSync = escribir;
  }
  assert('guardar falla si no se puede escribir un fichero', fallo, 'disco lleno');
  assert('…y la copia de trabajo queda como estaba', contenido(TRABAJO), antes);

  // Corte entre los dos renombrados al publicar: solo queda la versión anterior
  const publicado = contenido(PUBLICADO);
  fs.renameSync(PUBLICADO, `${PUBLICADO}.anterior`);
  assert('el siguiente arranque recupera lo publicado', almacen.hayContratosEn(PUBLICADO), true);
  assert('…tal como estaba', contenido(PUBLICADO), publicado);

  fs.renameSync(PUBLICADO, `${PUBLICADO}.anterior`);
  ejecutar('validate.js');
  assert('publicar tras el corte termina sin errores',
    ejecutar('publicar-datos.js', [`--confirmar=${indice(TRABAJO).total}`]).codigo, 0);
  assert('…sin dejar la carpeta anterior', fs.existsSync(`${PUBLICADO}.anterior`), false);

  // Corte al publicar tras sustituir los contratos y antes de escribir meta.json,
  // con una versión anterior de la copia de trabajo todavía en disco
  prepararEntrada([crudo(900)]);
  ejecutar('transform.js');
  fs.cpSync(TRABAJO, `${TRABAJO}.anterior`, { recursive: true });
  ejecutar('validate.js');
  const metaViejo = fs.readFileSync(META, 'utf-8');
  const totalNuevo = indice(TRABAJO).total;
  fs.writeFileSync = (ruta, ...args) => {
    if (String(ruta).startsWith(META)) throw new Error('corte');
    return escribir(ruta, ...args);
  };
  let corte = null;
  try {
    almacen.publicarTrabajo();
  } catch (err) {
    corte = err.message;
  } finally {
    fs.writeFileSync = escribir;
  }
  assert('el corte deja los contratos publicados', [corte, indice(PUBLICADO).total].join(), ['corte', totalNuevo].join());
  assert('…con meta.json sin actualizar', fs.readFileSync(META, 'utf-8'), metaViejo);
  assert('…y sin resucitar la versión anterior de la copia de trabajo', almacen.hayContratosEn(TRABAJO), false);

  const simulada = ejecutar('publicar-datos.js', ['--dry-run']);
  assert('publicar --dry-run avisa de que meta.json no corresponde', simulada.salida.includes('meta.json no corresponde'), true);
  assert('…sin escribirlo', fs.readFileSync(META, 'utf-8'), metaViejo);
  assert('publicar sin copia pendiente termina bien', ejecutar('publicar-datos.js').codigo, 0);
  assert('…y regenera meta.json', JSON.parse(fs.readFileSync(META, 'utf-8')).total_contratos, totalNuevo);
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen
// ─────────────────────────────────────────────────────────────────────────────

terminar();
