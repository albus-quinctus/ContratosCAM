/**
 * scripts/_qa-salud.js
 *
 * Suite de tests de la vigilancia de la actualización semanal: enlace con lo
 * publicado (lib/enlace-feed.js y download.js), salud del lote y antigüedad
 * (lib/salud-lote.js) e issues de aviso (lib/issues-github.js). Sin red: fetch
 * y el cliente de GitHub se sustituyen por falsos.
 *
 * Uso: node scripts/_qa-salud.js
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { FACTOR_MAXIMO_ENLACE, ultimaFechaConocida, paginaEnlaza } from './lib/enlace-feed.js';
import {
  CARGAS_MINIMAS_PARA_CAIDA, DIAS_MAXIMOS_SIN_CARGA, aportePorFuente, avisosDeLote, avisoDeAntiguedad,
} from './lib/salud-lote.js';
import { avisarEnIssue } from './lib/issues-github.js';
import { FEEDS_HISTORICO } from './lib/feeds-placsp.js';
import { FUENTE } from './lib/fuentes.js';
import { assert, assertDeep, terminar } from './lib/qa.js';
import { crearEntornoTemporal, ejecutarEnEntorno, publicarEnEntorno } from './lib/entorno-temporal.js';

const CONOCIDA = '2026-12-01T10:00:00.000Z';
const ANTERIOR = '2026-11-30T10:00:00+01:00';
const POSTERIOR = '2026-12-20T10:00:00+01:00';

const pagina = (...fechas) =>
  `<feed><updated>2020-01-01T00:00:00Z</updated>${fechas.map(f => `<entry><updated>${f}</updated></entry>`).join('')}</feed>`;

console.log('\n📋 Tests: enlace con lo publicado');
{
  const contratos = [
    { fuente: FUENTE.PLACSP, fecha_actualizacion: ANTERIOR },
    { fuente: FUENTE.PLACSP, fecha_actualizacion: CONOCIDA },
    { fuente: FUENTE.PLACSP_MENORES, fecha_actualizacion: POSTERIOR },
  ];
  assert('última fecha conocida de una fuente', ultimaFechaConocida(contratos, FUENTE.PLACSP), CONOCIDA);
  assert('…ninguna si no hay contratos suyos', ultimaFechaConocida(contratos, FUENTE.PLACSP_AGREGADAS), null);
  assert('enlaza si alguna entrada es anterior', paginaEnlaza(pagina(POSTERIOR, ANTERIOR), CONOCIDA), true);
  assert('no enlaza si todas son posteriores', paginaEnlaza(pagina(POSTERIOR), CONOCIDA), false);
  assert('no cuenta la fecha del propio feed ni un feed vacío', paginaEnlaza(pagina(), CONOCIDA), false);
}

console.log('\n📋 Tests: download.js y los huecos');
{
  const [feed] = FEEDS_HISTORICO;
  const maximo = feed.paginasSemanales * FACTOR_MAXIMO_ENLACE;

  /**
   * Ejecuta download.js sobre el primer feed, con un contrato publicado y un
   * servidor falso cuyas páginas se enlazan sin fin o hasta `paginas`.
   * @param {object} servidor
   * @param {number} [servidor.enlaceEn] - Página que ya trae una entrada anterior a la publicada
   * @param {number} [servidor.paginas] - Páginas que hay
   * @param {boolean} [servidor.vacio] - Sin entradas
   */
  async function descargar({ enlaceEn = Infinity, paginas = Infinity, vacio = false }) {
    const raiz = crearEntornoTemporal();
    await publicarEnEntorno(raiz, [{ id: 'a', fuente: feed.fuente, fecha_actualizacion: CONOCIDA }]);
    const fetchFalso = path.join(raiz, 'fetch-falso.mjs');
    // Las pausas entre páginas se anulan: el test pide cientos
    fs.writeFileSync(fetchFalso, `
      import timers from 'timers/promises';
      import { syncBuiltinESMExports } from 'module';
      timers.setTimeout = async () => {};
      syncBuiltinESMExports();
      let n = 0;
      globalThis.fetch = async () => {
        n++;
        const enlace = n < ${paginas} ? '<link rel="next" href="https://example.org/' + n + '"/>' : '';
        const fecha = n >= ${enlaceEn} ? '${ANTERIOR}' : '${POSTERIOR}';
        const entrada = ${vacio} ? '' : '<entry><updated>' + fecha + '</updated></entry>';
        return new Response('<feed>' + enlace + entrada + '</feed>');
      };`, 'utf-8');
    const r = ejecutarEnEntorno(raiz, 'download.js', [`--feed=${feed.clave}`], {
      env: { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(fetchFalso)}` },
    });
    return { codigo: r.status, error: r.stderr, paginas: fs.readdirSync(path.join(raiz, 'data/raw')).length };
  }

  const semanal = await descargar({ enlaceEn: 2 });
  assertDeep('si enlaza, descarga las páginas semanales', [semanal.codigo, semanal.paginas], [0, feed.paginasSemanales]);

  const atrasada = await descargar({ enlaceEn: feed.paginasSemanales + 3 });
  assertDeep('si no, sigue hasta enlazar', [atrasada.codigo, atrasada.paginas], [0, feed.paginasSemanales + 3]);

  const hueco = await descargar({});
  assertDeep('falla al llegar al máximo sin enlazar', [hueco.codigo, hueco.paginas], [1, maximo]);
  assert('…con el feed del hueco', hueco.error.includes(`Hueco en los feeds: ${feed.clave}`), true);

  const vacio = await descargar({ paginas: 1, vacio: true });
  assertDeep('un feed vacío tampoco enlaza', [vacio.codigo, vacio.error.includes('Hueco en los feeds')], [1, true]);
}

console.log('\n📋 Tests: salud del lote');
{
  const contrato = (id, fuente, objeto = 'x') => ({ id, fuente, objeto });
  const almacenados = [contrato('a', FUENTE.PLACSP), contrato('b', FUENTE.PLACSP)];
  const lote = [contrato('a', FUENTE.PLACSP), contrato('b', FUENTE.PLACSP, 'y'), contrato('c', FUENTE.PLACSP_MENORES)];
  const aporte = aportePorFuente(almacenados, lote, lote);
  assertDeep('recibidos y novedades por fuente', [aporte[FUENTE.PLACSP], aporte[FUENTE.PLACSP_MENORES], aporte[FUENTE.PLACSP_AGREGADAS]],
    [{ recibidos: 2, novedades: 1 }, { recibidos: 1, novedades: 1 }, { recibidos: 0, novedades: 0 }]);

  const normal = { recibidos: 1000, novedades: 100 };
  const todos = valor => Object.fromEntries(FEEDS_HISTORICO.map(f => [f.fuente, valor]));
  const con = (fuente, valor) => ({ ...todos(normal), [fuente]: valor });
  const cargas = (n, valor = todos(normal)) => Array.from({ length: n }, () => ({ por_fuente: valor }));
  const historial = cargas(CARGAS_MINIMAS_PARA_CAIDA);
  const [{ fuente, clave }] = FEEDS_HISTORICO;

  assertDeep('una semana normal no avisa', avisosDeLote(historial, con(fuente, { recibidos: 750, novedades: 40 })), []);
  assertDeep('una sola carga sin novedades no avisa', avisosDeLote(historial, con(fuente, { recibidos: 1000, novedades: 0 })), []);
  assert('dos seguidas sin novedades avisan',
    avisosDeLote(cargas(1, con(fuente, { recibidos: 1000, novedades: 0 })), con(fuente, { recibidos: 1000, novedades: 0 }))[0],
    `Feed ${clave}: 2 cargas seguidas sin ningún contrato nuevo ni modificado`);
  assert('dos seguidas sin contratos de Madrid avisan, aun sin historial para la caída',
    avisosDeLote(cargas(1, con(fuente, { recibidos: 0, novedades: 0 })), con(fuente, { recibidos: 0, novedades: 0 }))[0],
    `Feed ${clave}: 2 cargas seguidas sin ningún contrato de Madrid`);
  assertDeep('una caída brusca avisa', avisosDeLote(historial, con(fuente, { recibidos: 400, novedades: 40 })),
    [`Feed ${clave}: 400 contratos de Madrid, cuando lo habitual son 1000`]);
  assertDeep('sin historial suficiente no hay caída',
    avisosDeLote(cargas(CARGAS_MINIMAS_PARA_CAIDA - 1), con(fuente, { recibidos: 3, novedades: 3 })), []);
  assertDeep('las cargas sin por_fuente no cuentan', avisosDeLote([{}, {}, {}, {}], con(fuente, { recibidos: 3, novedades: 3 })), []);
}

console.log('\n📋 Tests: antigüedad de los datos');
{
  const hoy = new Date('2026-12-29T18:00:00Z');
  const haceDias = dias => new Date(hoy.getTime() - dias * 24 * 60 * 60 * 1000).toISOString();
  assert('dentro del plazo no avisa', avisoDeAntiguedad(haceDias(DIAS_MAXIMOS_SIN_CARGA), hoy), null);
  assert('pasado el plazo avisa', avisoDeAntiguedad(haceDias(DIAS_MAXIMOS_SIN_CARGA + 1), hoy)?.includes('2026-12-18'), true);
  assert('sin fecha avisa', avisoDeAntiguedad(null, hoy), 'No consta la fecha de la última carga de datos');
}

console.log('\n📋 Tests: issues de aviso');
{
  const TITULO = 'Aviso de prueba';

  /** @param {object[]} abiertas - Issues abiertas en el GitHub falso */
  async function avisar(abiertas) {
    const llamadas = [];
    const anotar = tipo => async datos => { llamadas.push([tipo, datos]); };
    const github = { rest: { issues: {
      listForRepo: async () => ({ data: abiertas }), create: anotar('crear'), createComment: anotar('comentar'),
    } } };
    await avisarEnIssue({ github, context: { repo: { owner: 'o', repo: 'r' } }, etiqueta: 'e', titulo: TITULO, cuerpo: 'c' });
    return llamadas;
  }

  const [[tipoNueva, nueva]] = await avisar([{ number: 1, title: 'Otra cosa' }]);
  assertDeep('sin issue abierta la crea', [tipoNueva, nueva.title.startsWith(TITULO), nueva.labels], ['crear', true, ['e', 'automated']]);
  const [[tipo, comentario]] = await avisar([{ number: 7, title: `${TITULO} — 2026-12-01` }]);
  assertDeep('con ella abierta comenta', [tipo, comentario.issue_number, comentario.body], ['comentar', 7, 'c']);
}

terminar();
