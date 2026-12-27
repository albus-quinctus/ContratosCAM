/**
 * scripts/lib/calculos-web.js
 *
 * Los cálculos de la web (src/web/js/calculos.js) para Node. Así el build y el
 * navegador comparten una sola fuente: lo que se precalcula en el resumen de la
 * portada es lo mismo que la página calcularía con los listados.
 *
 * calculos.js es un script clásico (lo carga un <script>), no un módulo, así
 * que no se puede importar: se ejecuta con node:vm en un contexto vacío, donde
 * deja su API en globalThis.CalculosCAM.
 */

import fs from 'fs';
import vm from 'vm';
import { fileURLToPath } from 'url';

const RUTA_CALCULOS = fileURLToPath(new URL('../../src/web/js/calculos.js', import.meta.url));

const contexto = {};
vm.runInNewContext(fs.readFileSync(RUTA_CALCULOS, 'utf8'), contexto, { filename: RUTA_CALCULOS });

export const { CalculosCAM } = contexto;
