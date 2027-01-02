/**
 * scripts/lib/comprobaciones.js
 *
 * Utilidades compartidas por los scripts que comprueban el código del
 * proyecto (ejecutar-tests.js, comprobar-sintaxis.js, comprobar-tipos.js):
 * ejecutan Node sobre una lista de ficheros y resumen cuáles han fallado.
 */

import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.join(__dirname, '../..');

const MS_POR_SEGUNDO = 1000;
const PLAZO_PROCESO_MS = 5 * 60 * MS_POR_SEGUNDO;

/**
 * Ejecuta un proceso de Node y recoge su salida. Si no termina en
 * PLAZO_PROCESO_MS se mata y cuenta como fallido.
 * @param {string[]} args
 * @returns {Promise<{ correcto: boolean, salida: Buffer }>}
 */
function ejecutarNode(args) {
  return new Promise(resolve => {
    const proceso = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const trozos = [];
    proceso.stdout.on('data', trozo => trozos.push(trozo));
    proceso.stderr.on('data', trozo => trozos.push(trozo));
    proceso.on('error', error => trozos.push(Buffer.from(`${error.message}\n`)));
    const plazo = setTimeout(() => {
      trozos.push(Buffer.from(`suite colgada: ${path.relative(RAIZ, args.at(-1))}\n`));
      proceso.kill('SIGKILL');
      // Un proceso hijo suyo puede seguir con la salida abierta: no se le espera
      proceso.stdout.destroy();
      proceso.stderr.destroy();
    }, PLAZO_PROCESO_MS);
    proceso.on('close', codigo => {
      clearTimeout(plazo);
      resolve({ correcto: codigo === 0, salida: Buffer.concat(trozos) });
    });
  });
}

/**
 * Ejecuta `node <argsNode> <fichero>` para cada fichero, tantos a la vez como
 * permita la máquina, y sigue aunque alguno falle. La salida de cada uno se
 * muestra entera cuando termina, sin mezclarse con la de los demás.
 * @param {string[]} ficheros - Rutas absolutas
 * @param {object} [opciones]
 * @param {string[]} [opciones.argsNode] - Opciones de Node que van antes del fichero
 * @param {boolean} [opciones.mostrarProgreso] - Anunciar cada uno al arrancar y cerrar su salida con lo que ha tardado
 * @returns {Promise<string[]>} Ficheros cuya ejecución ha terminado con error, en el orden recibido
 */
export async function ejecutarCadaUno(ficheros, { argsNode = [], mostrarProgreso = false } = {}) {
  const correctos = [];
  const pendientes = ficheros.entries();
  const ejecutarPendientes = async () => {
    for (const [posicion, fichero] of pendientes) {
      const nombre = path.relative(RAIZ, fichero);
      if (mostrarProgreso) console.log(`▶ ${nombre}`);
      const inicio = performance.now();
      const { correcto, salida } = await ejecutarNode([...argsNode, fichero]);
      correctos[posicion] = correcto;
      process.stdout.write(salida);
      if (mostrarProgreso) {
        const segundos = ((performance.now() - inicio) / MS_POR_SEGUNDO).toFixed(1);
        console.log(`⏱  ${nombre}: ${segundos} s`);
      }
    }
  };
  // Todos consumen el mismo iterador: cada fichero lo ejecuta uno solo
  await Promise.all(Array.from({ length: os.availableParallelism() }, ejecutarPendientes));
  return ficheros.filter((_, posicion) => !correctos[posicion]);
}

/**
 * Muestra el resumen y termina con código 1 si algún fichero ha fallado.
 * @param {string} titulo - Qué se ha comprobado (p. ej. "suites de tests")
 * @param {number} total - Ficheros comprobados
 * @param {string[]} fallidos - Ficheros que han fallado
 */
export function terminarComprobacion(titulo, total, fallidos) {
  console.log('\n' + '═'.repeat(60));
  console.log(`📊 ${titulo}: ${total - fallidos.length}/${total} sin errores`);
  if (fallidos.length > 0) {
    fallidos.forEach(f => console.log(`   ❌ ${path.relative(RAIZ, f)}`));
    process.exit(1);
  }
  console.log('✅ Todo correcto');
}
