/**
 * eslint.config.js
 *
 * Configuración de ESLint (npm run lint). Reglas recomendadas de ESLint y unas
 * pocas más contra errores habituales, sin reglas de estilo: el objetivo es
 * detectar errores y código muerto.
 */

import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['_site/', 'data/', 'tmp/', 'src/web/js/vendor/'],
  },
  js.configs.recommended,
  {
    rules: {
      // Se admite «== null», que cubre a la vez null y undefined
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-shadow': 'error',
      'no-implicit-coercion': 'error',
      // Errores de lógica: retornos olvidados, comparaciones y bucles sin
      // efecto, plantillas entre comillas normales y parámetros mal ordenados
      'array-callback-return': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unreachable-loop': 'error',
      'consistent-return': 'error',
      'default-param-last': 'error',
      'no-promise-executor-return': 'error',
    },
  },
  {
    // Pipeline de datos y configuración: módulos ES ejecutados con Node
    files: ['scripts/**/*.js', '*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.node,
    },
  },
  {
    // Pruebas de la web (Playwright). Las que ejecutan funciones en la página
    // declaran los globales del navegador que usan
    files: ['tests/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.node,
    },
  },
  {
    // Frontend: scripts clásicos que se cargan con <script> en el navegador
    files: ['src/web/js/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        // Definidos por otros <script> de la página: Chart.js (js/vendor/, se
        // carga cuando se ven las gráficas), i18next (js/vendor/), CalculosCAM
        // (js/calculos.js), DatosCAM (js/datos.js), Filtros (js/filtros.js) y
        // Presentacion (js/presentacion.js)
        Chart: 'readonly',
        i18next: 'readonly',
        CalculosCAM: 'readonly',
        DatosCAM: 'readonly',
        Filtros: 'readonly',
        Presentacion: 'readonly',
      },
    },
  },
];
