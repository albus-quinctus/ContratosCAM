/**
 * scripts/_qa-textos.js
 *
 * Suite de tests unitarios de la limpieza de textos de la fuente
 * (entidades HTML, saltos y espacios).
 *
 * Uso: node scripts/_qa-textos.js
 */

import { ENTIDADES_HTML, limpiarTexto } from './lib/texto.js';
import { assert, terminar } from './lib/qa.js';

console.log('\n📋 Tests: limpiarTexto() — entidades HTML');

for (const [nombre, caracter] of Object.entries(ENTIDADES_HTML)) {
  assert(`&${nombre}; se decodifica`, limpiarTexto(`a&${nombre};b`), `a${caracter}b`.replace(/\s+/g, ' '));
}
assert('&#13; y &#xD; se tratan como espacio en blanco',
  limpiarTexto('uno&#13;dos&#xD;tres'), 'uno dos tres');
assert('&#xA; se trata como salto', limpiarTexto('uno&#xA;dos'), 'uno dos');
assert('&#160; se trata como espacio', limpiarTexto('uno&#160;dos'), 'uno dos');
assert('Mezcla de entidades', limpiarTexto('A &amp; B &lt;C&gt; &quot;D&quot;'), 'A & B <C> "D"');
assert('Entidad doblemente codificada: una sola pasada', limpiarTexto('&amp;amp;'), '&amp;');
assert('Entidad desconocida intacta', limpiarTexto('a &foo; b'), 'a &foo; b');
assert('Código fuera de rango intacto', limpiarTexto('a &#99999999; b'), 'a &#99999999; b');

console.log('\n📋 Tests: limpiarTexto() — saltos y espacios');

assert('«&lt;br /&gt;» → espacio', limpiarTexto('uno&lt;br /&gt;dos'), 'uno dos');
assert('«<br>» → espacio', limpiarTexto('uno<br>dos<BR/>tres'), 'uno dos tres');
assert('Variante rota de &nbsp;', limpiarTexto("uno&' || 'nbsp;dos"), 'uno dos');
assert('Espacios, tabuladores y saltos colapsan y se recortan',
  limpiarTexto('  a \r\n\t b  '), 'a b');

console.log('\n📋 Tests: limpiarTexto() — sin cambios');

assert('Sin entidades, idéntico', limpiarTexto('Suministro de papel'), 'Suministro de papel');
assert('null tal cual', limpiarTexto(null), null);
assert('undefined tal cual', limpiarTexto(undefined), undefined);
assert('Número tal cual', limpiarTexto(5), 5);

terminar();
