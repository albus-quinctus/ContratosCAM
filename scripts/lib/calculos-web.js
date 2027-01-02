/**
 * scripts/lib/calculos-web.js
 *
 * Los cálculos de la web (src/web/js/calculos.js, ranking-calculos.js y
 * administraciones-calculos.js) para Node. Así el build y el navegador comparten una sola fuente: lo que se
 * precalcula en los resúmenes de la portada y del ranking (y en las fichas de
 * los organismos) es lo mismo que la página calcularía con los listados. Los
 * enlaces a las fichas (estado-url.js) se escriben igual que en la web.
 *
 * Son scripts clásicos (los carga un <script>), no módulos, así que no se
 * pueden importar: se ejecutan con node:vm en un contexto aparte, donde dejan
 * sus API en `window`.
 */

import fs from 'fs';
import vm from 'vm';
import { fileURLToPath } from 'url';

// En el orden en que los carga ranking.html. comun.js aporta la normalización
// de textos y cómo se reconoce a una persona física; al cargarse lee el locale de window.I18n.
// estado-url.js aporta las páginas y los parámetros de los enlaces
const SCRIPTS = ['calculos.js', 'comun.js', 'ranking-calculos.js', 'administraciones-calculos.js', 'estado-url.js'];
const LOCALE = 'es-ES';

const contexto = { I18n: { locale: LOCALE } };
contexto.window = contexto;
vm.createContext(contexto);
for (const script of SCRIPTS) {
  const ruta = fileURLToPath(new URL(`../../src/web/js/${script}`, import.meta.url));
  vm.runInContext(fs.readFileSync(ruta, 'utf8'), contexto, { filename: ruta });
}

export const { CalculosCAM, RankingCAM, AdministracionesCAM, Comun, EstadoUrl } = contexto;
