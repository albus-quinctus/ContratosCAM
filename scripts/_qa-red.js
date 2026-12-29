/**
 * scripts/_qa-red.js
 *
 * Suite de tests de scripts/lib/red.js y de cómo lo usa download.js, sin red:
 * fetch se sustituye por uno falso. download.js se ejecuta de verdad sobre una
 * copia de los scripts en una carpeta temporal.
 *
 * Uso: node scripts/_qa-red.js
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { pedir, esperar, crearAtomico, escribirAtomico, USER_AGENT } from './lib/red.js';
import { FEEDS_HISTORICO, urlAtomSemanal } from './lib/feeds-placsp.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearCarpetaTemporal, crearEntornoTemporal, ejecutarEnEntorno } from './lib/entorno-temporal.js';

const URL_PRUEBA = 'https://example.org/datos';
const OPCIONES = Object.freeze({ timeoutMs: 1000, pausaMs: 0 });

/**
 * Pide URL_PRUEBA con un fetch falso que da una respuesta (o lanza un error) por intento.
 * @param {Array<() => Response>} respuestas
 * @param {object} [opciones]
 * @returns {Promise<{ resultado: *, error: string|null, peticiones: object[] }>}
 */
async function pedirCon(respuestas, opciones = {}) {
  const original = globalThis.fetch;
  const peticiones = [];
  globalThis.fetch = async (url, peticion) => {
    peticiones.push(peticion);
    return respuestas[Math.min(peticiones.length, respuestas.length) - 1]();
  };
  try {
    const resultado = await pedir(URL_PRUEBA, { ...OPCIONES, leer: response => response.text(), ...opciones });
    return { resultado, error: null, peticiones };
  } catch (err) {
    return { resultado: null, error: err.message, peticiones };
  } finally {
    globalThis.fetch = original;
  }
}

const bien = () => new Response('datos');
const conEstado = status => () => new Response('', { status });
const corte = () => { throw new TypeError('fetch failed', { cause: new Error('conexión cortada') }); };
const sinTiempo = () => { throw new DOMException('timeout', 'TimeoutError'); };

console.log('\n📋 Tests: pedir()');
{
  const primera = await pedirCon([bien]);
  assertDeep('devuelve lo leído con un solo intento', [primera.resultado, primera.peticiones.length], ['datos', 1]);
  assert('se identifica con el User-Agent del proyecto', primera.peticiones[0].headers['User-Agent'], USER_AGENT);

  const recuperada = await pedirCon([corte, conEstado(503), bien]);
  assertDeep('reintenta cortes y errores del servidor', [recuperada.resultado, recuperada.peticiones.length], ['datos', 3]);

  const agotada = await pedirCon([corte]);
  assertDeep('tras los intentos falla con la causa', [agotada.error, agotada.peticiones.length], ['conexión cortada', 3]);

  const noExiste = await pedirCon([conEstado(404)]);
  assertDeep('un 404 no se reintenta', [noExiste.error.startsWith('HTTP 404'), noExiste.peticiones.length], [true, 1]);

  let lecturas = 0;
  const releida = await pedirCon([bien], {
    leer: () => { if (++lecturas === 1) throw new Error('incompleto'); return lecturas; },
  });
  assertDeep('reintenta si falla la lectura', [releida.resultado, releida.peticiones.length], [2, 2]);

  const sinPlazo = await pedirCon([sinTiempo], { plazoMs: OPCIONES.timeoutMs - 1 });
  assertDeep('no reintenta si otro intento completo no cabe en el plazo', [sinPlazo.error, sinPlazo.peticiones.length], ['Timeout (>1s)', 1]);

  const conPlazo = await pedirCon([corte, bien], { plazoMs: 10 * OPCIONES.timeoutMs });
  assertDeep('reintenta si cabe en el plazo', [conPlazo.resultado, conPlazo.peticiones.length], ['datos', 2]);

  const corteTardio = async () => { await esperar(100); corte(); };
  const tardio = await pedirCon([corteTardio, bien], { plazoMs: OPCIONES.timeoutMs + 50 });
  assertDeep('no reintenta un corte que llega cuando ya no queda plazo', [tardio.error, tardio.peticiones.length], ['conexión cortada', 1]);
}

console.log('\n📋 Tests: escritura atómica');
{
  const carpeta = crearCarpetaTemporal();
  const destino = path.join(carpeta, 'fichero');
  escribirAtomico(destino, 'completo');
  let fallo = null;
  try {
    await crearAtomico(destino, async provisional => {
      fs.writeFileSync(provisional, 'a med');
      throw new Error('corte');
    });
  } catch (err) {
    fallo = err.message;
  }
  assert('propaga el error', fallo, 'corte');
  assert('conserva el fichero anterior', fs.readFileSync(destino, 'utf-8'), 'completo');
  assertDeep('no deja el provisional', fs.readdirSync(carpeta), ['fichero']);
}

console.log('\n📋 Tests: download.js cuando falla una página intermedia');
{
  const raiz = crearEntornoTemporal();
  const [primero, ...resto] = FEEDS_HISTORICO;
  const siguiente = 'https://example.org/pagina-2';
  // La primera página del primer feed enlaza a otra que no existe
  const fetchFalso = path.join(raiz, 'fetch-falso.mjs');
  fs.writeFileSync(fetchFalso, `
    globalThis.fetch = async url => {
      if (url === '${siguiente}') return new Response('', { status: 404 });
      const enlace = url === '${urlAtomSemanal(primero)}' ? '<link rel="next" href="${siguiente}"/>' : '';
      return new Response('<feed>' + enlace + '<entry></entry></feed>');
    };`, 'utf-8');

  const r = ejecutarEnEntorno(raiz, 'download.js', [], {
    env: { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(fetchFalso)}` },
  });
  const ficheros = fs.readdirSync(path.join(raiz, 'data/raw'));
  assert('termina con error', r.status, 1);
  assert('…dice qué feed ha quedado incompleto', r.stderr.includes(`incompleta en los feeds: ${primero.clave}`), true);
  assert('…después de descargar los demás', resto.every(feed => ficheros.some(f => f.startsWith(feed.prefijoSemanal))), true);
  assert('…sin ficheros a medias', ficheros.length, FEEDS_HISTORICO.length);
}

terminar();
