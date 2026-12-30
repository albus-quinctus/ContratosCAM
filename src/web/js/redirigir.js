/**
 * src/web/js/redirigir.js
 *
 * Lleva una página que ha cambiado de dirección a la nueva (data-destino de su
 * <script>), conservando la query y el ancla de los enlaces ya publicados.
 */

;(function () {
'use strict';

location.replace(document.currentScript.dataset.destino + location.search + location.hash);

})();
