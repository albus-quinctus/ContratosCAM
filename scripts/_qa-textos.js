/**
 * scripts/_qa-textos.js
 *
 * Suite de tests unitarios de la limpieza de textos de la fuente
 * (entidades HTML, variantes rotas, etiquetas HTML, mojibake, saltos y
 * espacios).
 *
 * Uso: node scripts/_qa-textos.js
 */

import {
  ENTIDADES_HTML,
  ETIQUETAS_HTML,
  MAX_PASADAS,
  VALORES_VACIOS,
  limpiarCampoTexto,
  limpiarTexto,
  limpiarVacio,
  normalizarOrganismo,
} from './lib/texto.js';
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
assert('Entidad doblemente codificada: se decodifica hasta estabilizarse (la fuente publica «&amp;quot;»)',
  limpiarTexto('&amp;amp;'), '&');
assert('«&amp;quot;Arial&amp;quot;» → «"Arial"»', limpiarTexto('&amp;quot;Arial&amp;quot;'), '"Arial"');
assert('«&amp;#160;» → espacio', limpiarTexto('aparatos&amp;#160;elevadores'), 'aparatos elevadores');
assert(`Codificación más profunda que ${MAX_PASADAS} pasadas: se detiene en el tope`,
  limpiarTexto(`&${'amp;'.repeat(MAX_PASADAS + 1)}`), '&amp;');
assert('Entidad desconocida doblemente codificada: queda la entidad', limpiarTexto('a &amp;foo; b'), 'a &foo; b');
assert('Entidad desconocida intacta', limpiarTexto('a &foo; b'), 'a &foo; b');
assert('Código fuera de rango intacto', limpiarTexto('a &#99999999; b'), 'a &#99999999; b');

console.log('\n📋 Tests: limpiarTexto() — saltos y espacios');

assert('«&lt;br /&gt;» → espacio', limpiarTexto('uno&lt;br /&gt;dos'), 'uno dos');
assert('«<br>» → espacio', limpiarTexto('uno<br>dos<BR/>tres'), 'uno dos tres');
assert('Variante rota de &nbsp;', limpiarTexto("uno&' || 'nbsp;dos"), 'uno dos');
assert('Variante rota de «&» suelto', limpiarTexto("MERCK SHARP &' || ' DOHME"), 'MERCK SHARP & DOHME');
assert('Variante rota de «&» pegado', limpiarTexto("COX T&' || 'I, S.L.U."), 'COX T&I, S.L.U.');
assert('Variante rota de &amp;', limpiarTexto("Kaufman &' || 'amp; A. Gronich"), 'Kaufman & A. Gronich');
assert('Variante rota que aparece al decodificar', limpiarTexto("uno&amp;' || 'nbsp;dos"), 'uno dos');
assert('Variante rota de &nbsp; tras punto', limpiarTexto("PER.&' || 'nbsp; y otros"), 'PER. y otros');
assert('Espacios, tabuladores y saltos colapsan y se recortan',
  limpiarTexto('  a \r\n\t b  '), 'a b');

console.log('\n📋 Tests: limpiarTexto() — etiquetas HTML');

for (const etiqueta of ETIQUETAS_HTML) {
  assert(`<${etiqueta}>…</${etiqueta}> se quita`, limpiarTexto(`uno<${etiqueta}>dos</${etiqueta}>tres`), 'uno dos tres');
}
assert('Etiquetas en mayúsculas', limpiarTexto('<P>uno</P>'), 'uno');
assert('span de Word con comillas anidadas tras decodificar',
  limpiarTexto('&lt;span style="font-size: 11pt; font-family: &amp;quot;Calibri&amp;quot;,sans-serif; '
    + 'mso-fareast-font-family: &amp;quot;Times New Roman&amp;quot;"&gt;CONSULTORIA&lt;/span&gt; final'),
  'CONSULTORIA final');
assert('No se come texto más allá del «>» que cierra la etiqueta',
  limpiarTexto('<span style="font-family: "Calibri",sans-serif">uno</span> > dos'), 'uno > dos');
assert('Etiqueta sin cerrar: se conserva', limpiarTexto('uno <span style="x   dos'), 'uno <span style="x dos');
assert('Etiqueta con «/>» y atributos', limpiarTexto('uno<span style="x" />dos'), 'uno dos');
assert('<p> codificado', limpiarTexto('&lt;p&gt;Control de calidad&lt;/p&gt;'), 'Control de calidad');
assert('<p><p><span> anidados con atributos vacíos',
  limpiarTexto('&lt;p&gt;&lt;p&gt;&lt;span style="sans-serif: ; span: "&gt;Mantenimiento ORACLE'
    + '&lt;/span&gt;&lt;/p&gt;&lt;/p&gt;'),
  'Mantenimiento ORACLE');
assert('<font> y <span> de Word',
  limpiarTexto('&lt;font face="Calibri"&gt;&lt;span style="font-size: 12pt; mso-bidi-font-family: Arial"&gt;'
    + 'Elaboración de manuales&lt;/span&gt;&lt;/font&gt;'),
  'Elaboración de manuales');
assert('<a href> y <font color>',
  limpiarTexto('portales de &lt;a href="http://www.comunidad.madrid/"&gt;&lt;font color="#0563c1"&gt;'
    + 'www.comunidad.madrid&lt;/font&gt;&lt;/a&gt;'),
  'portales de www.comunidad.madrid');
assert('<span lang>', limpiarTexto('<span lang="ES-TRAD" style="font-size: 11pt">Mantenimiento</span>'),
  'Mantenimiento');
assert('<p>&amp;#160;</p> vacío', limpiarTexto('SAP&lt;/span&gt;&lt;p&gt;&amp;#160;&lt;/p&gt;'), 'SAP');
assert('<o:p> de Word', limpiarTexto('uno<o:p></o:p>'), 'uno');
assert('«<CE>» es texto real: se conserva',
  limpiarTexto('Servicios de verificación <CE> de interoperabilidad'),
  'Servicios de verificación <CE> de interoperabilidad');
assert('«<<Plan…>>» es texto real: se conserva',
  limpiarTexto('en el marco del <<Plan de Recuperación, Transformación y Resiliencia>>'),
  'en el marco del <<Plan de Recuperación, Transformación y Resiliencia>>');
assert('«&lt;ANIVERSARIO PRADO&gt;» es texto real: se conserva',
  limpiarTexto('&lt;ANIVERSARIO PRADO&gt;, contrato basado'), '<ANIVERSARIO PRADO>, contrato basado');
assert('«<a definir>» no es una etiqueta: se conserva', limpiarTexto('importe <a definir>'), 'importe <a definir>');
assert('«(<6GHz)» se conserva', limpiarTexto('FR1 (<6GHz) Y FR2'), 'FR1 (<6GHz) Y FR2');

console.log('\n📋 Tests: limpiarTexto() — mojibake');

assert('«Ã³» → «ó»', limpiarTexto('construcciÃ³n'), 'construcción');
assert('Mojibake doble (con controles U+0080–U+009F)', limpiarTexto('construcci\u00C3\u0083\u00C2\u00B3n'),
  'construcción');
assert('Mojibake triple «soluciÃÂÃÂ³n»',
  limpiarTexto('soluci\u00C3\u0083\u00C2\u0083\u00C3\u0082\u00C2\u00B3n'), 'solución');
assert('Mojibake triple «tÃÂÃÂ©rmino»',
  limpiarTexto('t\u00C3\u0083\u00C2\u0083\u00C3\u0082\u00C2\u00A9rmino'), 'término');
assert('Mojibake triple «CÃÂÃÂ¡ceres» y «BiogÃÂÃÂ¡s»',
  limpiarTexto('C\u00C3\u0083\u00C2\u0083\u00C3\u0082\u00C2\u00A1ceres, Biog\u00C3\u0083\u00C2\u0083\u00C3\u0082\u00C2\u00A1s'),
  'Cáceres, Biogás');
assert('Mojibake junto a «–» y «€» fuera de Latin-1', limpiarTexto('ampliaciÃ³n – 100 €'), 'ampliación – 100 €');
assert('Tramo con mojibake que no es UTF-8 válido: intacto', limpiarTexto('añÃ³o'), 'añÃ³o');
assert('Portugués legítimo «INFORMAÇÃO» intacto',
  limpiarTexto('BULLET SOLUTIONS – SISTEMAS DE INFORMAÇÃO, S.A.'),
  'BULLET SOLUTIONS – SISTEMAS DE INFORMAÇÃO, S.A.');
assert('Portugués legítimo «FABRICAÇÃO CARROÇARIAS» intacto',
  limpiarTexto('CAETANOBUS-FABRICAÇÃO CARROÇARIAS, S.A.'), 'CAETANOBUS-FABRICAÇÃO CARROÇARIAS, S.A.');
assert('Castellano con tildes, ñ, «–», «€» y «º» intacto',
  limpiarTexto('Señalización – Fase 2ª, nº 3: 1.000 € ¿ÁÉÍÓÚÜÑ?'), 'Señalización – Fase 2ª, nº 3: 1.000 € ¿ÁÉÍÓÚÜÑ?');
assert('«�» (dato perdido en origen) se deja como está', limpiarTexto('contrataci\uFFFDn'), 'contrataci\uFFFDn');
assert('«�?» (dato perdido en origen) se deja como está', limpiarTexto('INGENIER\uFFFD?A'), 'INGENIER\uFFFD?A');

console.log('\n📋 Tests: limpiarTexto() — sin cambios');

assert('Sin entidades, idéntico', limpiarTexto('Suministro de papel'), 'Suministro de papel');
assert('null tal cual', limpiarTexto(null), null);
assert('undefined tal cual', limpiarTexto(undefined), undefined);
assert('Número tal cual', limpiarTexto(5), 5);

console.log('\n📋 Tests: limpiarVacio(), limpiarCampoTexto() y normalizarOrganismo()');

for (const vacio of VALORES_VACIOS) {
  assert(`limpiarVacio(${JSON.stringify(vacio)}) → null`, limpiarVacio(vacio), null);
}
assert('limpiarVacio deja el resto tal cual', limpiarVacio(' - '), ' - ');
assert('limpiarVacio(null) → null', limpiarVacio(null), null);
assert('limpiarCampoTexto: un resultado vacío pasa a null', limpiarCampoTexto(' N/A&#xD;'), null);
assert('limpiarCampoTexto limpia el texto', limpiarCampoTexto('A&amp;B  S.L.'), 'A&B S.L.');
assert('normalizarOrganismo: un resultado vacío pasa a null', normalizarOrganismo(' &nbsp; '), null);
assert('normalizarOrganismo: «-» no es vacío', normalizarOrganismo('-'), '-');
assert('normalizarOrganismo(null) → null', normalizarOrganismo(null), null);

terminar();
