# Informe de riesgos: datos, unificación de entidades y selectores de la web

> **Fecha:** 13 de diciembre de 2026.

> **Base:** rama `develop` (HEAD `36a5ab0`), datos publicados en ella: 65.671
> contratos, carga del 02-11-2026. Solo se ha leído: no se ha cambiado código ni
> datos, ni se ha descargado nada de PLACSP ni de TED.
>
> **Para qué sirve:** inventario de lo que falla o puede fallar, con cifras, para
> preparar después un plan de arreglo. Cada hallazgo lleva un código (A1, B2…)
> para poder citarlo en el plan.
>
> **Cómo se ha medido:** scripts puntuales de solo lectura sobre una copia de
> `develop` (`git archive`), además de `npm run validate`, `npm run completitud`
> y pruebas con Playwright sobre la web construida en local. Los scripts no se
> han guardado en el repositorio: cada cifra indica qué se contó, para poder
> reproducirla.

> **Actualización (24-12-2026, `develop` en `b662924`):** la columna «Estado / PR» del resumen recoge lo resuelto desde este informe. Las cifras de cada hallazgo son las medidas el 13-12-2026 y no se reescriben; las actuales están en [`docs/estado-datos.md`](../docs/estado-datos.md).

> **Actualización (2-1-2027):** las descripciones de las secciones A a D son las del 13-12-2026 y no describen cómo está hoy el código ni los datos. El estado vigente de cada hallazgo está en la columna «Estado / PR» del resumen.

---

## Resumen

| Gravedad | Código | Problema | Alcance medido | Estado / PR |
|---|---|---|---|---|
| 🔴 Crítica | A1 | Contratos con lotes: todo el importe se atribuye a la empresa del primer lote | 5.712 contratos · **16.496 M€ (24 % del total)** mal repartidos en el ranking | Resuelto, #69 (`fa6c232`) |
| 🔴 Crítica | B1 | Un NIF con errata parte a una misma empresa en varias | 105 nombres con más de un NIF (2.582 contratos); Philips, GE Healthcare, Palex, Roche… | Corregido en el código, #65 (`f5eb002`), [#108](https://github.com/albus-quinctus/ContratosCAM/pull/108) y [#124](https://github.com/albus-quinctus/ContratosCAM/pull/124) (erratas revisadas a mano); sin volver a medir |
| 🔴 Crítica | B2 | Un NIF erróneo añade alias de otra empresa y renombra sus contratos | 367 alias dudosos; casos confirmados (ARBITRADE → GESTIÓN DE MÁQUINAS) | Corregido en el código, #65 (`f5eb002`), [#108](https://github.com/albus-quinctus/ContratosCAM/pull/108), [#124](https://github.com/albus-quinctus/ContratosCAM/pull/124); sin verificar en los alias ya guardados |
| 🟠 Alta | B3 | Nombres sin NIF asignados al azar entre varias empresas | 170 nombres ambiguos en el registro; 28 contratos (16 M€) | Resuelto, #65 |
| 🟠 Alta | B4 | Organismos duplicados por variantes de nombre (distritos, hospitales…) | Decenas de casos; p. ej. 18 de los 21 distritos de Madrid, duplicados | Resuelto, #69 (`1e8f4c4`); fichas de ayuntamiento ([#123](https://github.com/albus-quinctus/ContratosCAM/pull/123)) y categorías corregidas ([#124](https://github.com/albus-quinctus/ContratosCAM/pull/124)) |
| 🟠 Alta | A2 | Posibles contratos duplicados entre cargas | 267 grupos con el mismo organismo, expediente y objeto | Aviso en `validate` (`8c79546`); las copias se marcan y no suman ([#90](https://github.com/albus-quinctus/ContratosCAM/pull/90)); sin lotes ni UTE repetidos ([#120](https://github.com/albus-quinctus/ContratosCAM/pull/120), [#127](https://github.com/albus-quinctus/ContratosCAM/pull/127), [#132](https://github.com/albus-quinctus/ContratosCAM/pull/132)) |
| 🟠 Alta | A3 | Texto con entidades HTML sin decodificar (`&#xD;`, `&amp;`…) | 2.251 objetos y 3 adjudicatarios | Resuelto, #69 (`1e8f4c4`) y #80 |
| 🟠 Alta | C1 | Ranking: el número junto a cada categoría está inflado | p. ej. «Ayuntamiento de Madrid (14.358)», cuando son 7.220 | Resuelto, #68 (`ac73550`) |
| 🟠 Alta | C2 | Un filtro elegido se borra sin aviso al cambiar de años | Probado: de 9 resultados se pasa a 19.399 | Resuelto, #68 (`ac73550`) |
| 🟠 Alta | C3 | Buscar o filtrar por fechas de años no cargados da «Sin resultados», sin pista | Probado con fechas de 2019 y con el expediente 3770/2023 | Resuelto, #68 (`ac73550`) |
| 🟡 Media | A4 | La «fecha de publicación» de PLACSP puede no ser la de la licitación | En 43.120 contratos es posterior a la adjudicación | Parcial: `origen_fecha_publicacion` en el código (`8c79546`); el histórico espera a la recarga |
| 🟡 Media | A5 | Estados incoherentes | 263 «adjudicado» sin adjudicatario; 14 «en evaluación» con adjudicatario | Tratado: la adjudicación se fusiona como un bloque ([#83](https://github.com/albus-quinctus/ContratosCAM/pull/83)) y lo cerrado sin adjudicatario se separa de lo que está en licitación ([#150](https://github.com/albus-quinctus/ContratosCAM/pull/150)); sin volver a medir |
| 🟡 Media | A6 | Importes dudosos | Acuerdos marco por 10.766 M€; 55 contratos con el importe por encima del doble del valor estimado; 373 contratos de menos de 10 € | Marcado sin corregir importes, #70 (`36b26d8`), [#90](https://github.com/albus-quinctus/ContratosCAM/pull/90) y [#150](https://github.com/albus-quinctus/ContratosCAM/pull/150) |
| 🟡 Media | B5 | NIF de persona física en sociedades y NIF de relleno | 19 sociedades con DNI; `A00000000`, `I99999999` y NIF parcialmente tachados (`XXXXX665H`) | Resuelto, [#81](https://github.com/albus-quinctus/ContratosCAM/pull/81) y [#96](https://github.com/albus-quinctus/ContratosCAM/pull/96) (DNI y NIE enmascarados) y #65 (NIF de relleno) |
| 🟡 Media | C4 | Los selectores de tipo y de procedimiento muestran claves internas, también en inglés | `negociado_sin_publicidad`, `basado_acuerdo_marco`… | Resuelto, #68 (`ac73550`) |
| 🟡 Media | C5 | Combinaciones de filtros vacías sin aviso; importe mínimo mayor que el máximo | Probado | Parcial, #68 (avisa si el mínimo supera al máximo) |
| 🔵 Baja | A7 | Campos que el código ya extrae pero que los datos de develop aún no traen | `fecha_formalizacion` 0 %, `num_ofertas` 0,1 % | Pendiente: las cargas semanales los rellenarán; el histórico espera a la recarga |
| 🔵 Baja | C6 | La selección no se guarda en la URL y «Limpiar filtros» no toca los años | — | Parcial: la selección, con los años, se guarda en la URL ([#100](https://github.com/albus-quinctus/ContratosCAM/pull/100)); «Limpiar filtros» sigue sin cambiar los años |
| 🔵 Baja | D1 | Lógica de los selectores duplicada en `app.js` y `ranking.js`; resolver con pocos tests | C1 es un fallo de esa divergencia | Resuelto, #68 (`filtros.js`) y #79 (`comun.js`); utilidades de los tests compartidas ([#113](https://github.com/albus-quinctus/ContratosCAM/pull/113)) |

---

## Lo que sí funciona (comprobado)

- **Adif como organismo está unificado.** Solo aparece «Adif, Alta Velocidad»
  (58 contratos), gracias a los alias manuales de `ORGANISMOS_CONOCIDOS`
  (`scripts/resolve-entities.js:133`).
  - Como **adjudicatario**, «Administrador de Infraestructuras Ferroviarias
    (ADIF)» (`Q2801660H`) y «… ADIF» (`Q2802152E`) siguen separados.
  - Es correcto: son dos entidades jurídicas distintas, ADIF y ADIF Alta
    Velocidad, cada una con su NIF.
- **Siglas y nombre completo se unifican cuando comparten NIF.** Ejemplos:
  - «Sice S.A» con SOCIEDAD IBÉRICA DE CONSTRUCCIONES ELÉCTRICAS (`A28002335`).
  - CONURMA y NEBEXT.

  Sin NIF, solo se unifican si el nombre coincide exactamente, sin contar
  mayúsculas, tildes ni puntuación (ver B1–B3).
- **IDs únicos**, sin duplicados exactos según `validate`. El 94,2 % de los
  contratos adjudicados lleva NIF.
- **Selector de años:**
  - No está fijo: los años salen del índice publicado (`src/web/js/datos.js:185`).
  - Por defecto se cargan los dos más recientes.
  - **No se puede quedar vacío**: no deja desmarcar el último año. Probado en la
    portada y en el ranking.
- **Un valor de filtro que deja de existir al cambiar de años vuelve a
  «Todos».** No deja la tabla vacía, pero lo hace sin avisar (C2).
- **Las fechas imposibles** («0003», «03/01/0001») ya están resueltas (PR #62,
  fusionada en `develop`).

---

## A. Procesado de contratos

### A1 🔴 Contratos con lotes: el importe total va al ganador del primer lote

**Qué pasa**
- `parse.js` toma como adjudicatario del contrato el del **primer** resultado.
  Como importe toma la **suma** de todos los lotes (`scripts/parse.js:297-302`).
- El ranking suma `c.importe` al adjudicatario del contrato
  (`src/web/js/ranking.js:210`).
- La web no usa el campo `lotes` para nada.

**Cifras**
- Hay 7.719 contratos con más de un lote. En 5.712 los lotes los ganan
  empresas distintas.
- Esos contratos suman **16.496 M€** atribuidos a una empresa que solo ganó una
  parte. El total de todos los contratos es de 67.555 M€.
- Las demás adjudicatarias de esos lotes **no aparecen** ni en el ranking ni en
  la búsqueda.

**Ejemplos**
- Acuerdo marco de 18 lotes con 18 adjudicatarias: **4.492 M€** a «C0382
  ASOCIACIÓN NUEVO HORIZONTE».
- Recogida de residuos de Madrid (6 lotes, 5 empresas): 2.145 M€ a FCC.
- Limpieza de espacios públicos (6 lotes, 5 empresas): 1.488 M€ a PreZero.

**Riesgo.** El primer puesto del ranking y los importes por empresa pueden ser
falsos. Es el fallo con más efecto en lo que ve el público.

**Además:** los nombres de los lotes no pasan por la resolución de entidades.
Están sin unificar.

### A2 🟠 Posibles duplicados entre cargas

- **Qué se ha encontrado:**
  - 349 grupos con el mismo organismo y expediente en varios registros (700
    contratos).
  - En **267** de esos grupos el objeto también es el mismo.
  - Casi todos vienen de `placsp_agregadas`, con años de diferencia y el mismo
    importe. Ejemplo: `eb254b66b11b` (2019) y `5564fa5d66c1` (2024), ambos de
    247.282,57 €.
- **Por qué no salta en `validate`:** su comprobación de duplicados no los
  detecta.
- **Riesgo:** se cuenta dos veces el mismo contrato.
- **Por verificar:** si son republicaciones del mismo expediente o expedientes
  reutilizados de verdad.

### A3 🟠 Entidades HTML y codificación

- 2.251 objetos y 3 adjudicatarios llevan `&#xD;`, `&amp;`, `&lt;`, `&gt;` o
  `&nbsp;` sin decodificar.
- Se ven así en la web («Rehabilitación del Parque de la Viña de
  Entrevías.&#xD;») y en el CSV.
- Además:
  - 4 contratos con posible mojibake («ampliaciÃ³n»).
  - 4.583 contratos con espacios o saltos de línea sobrantes.

### A4 🟡 Qué es la «fecha de publicación» en PLACSP

**Qué hace el código.** `extraerFechaPublicacion` toma la fecha más antigua de
los documentos de `AdditionalPublicationStatus` (`scripts/parse.js:182`).

**Qué sale en los datos**
- En 43.120 contratos de PLACSP, la fecha de adjudicación es **anterior** a la
  de publicación.
- La diferencia tiene una mediana de 15 días y un percentil 90 de 323 días.

**Por qué importa.** Esta fecha decide:
- en qué fichero de año cae cada contrato;
- qué contratos se cargan por defecto;
- qué devuelve el filtro de fechas;
- qué se ve en la columna «Fecha».

**Por verificar.** Hay que revisarlo con XML reales, sin descargar: con los
`data/raw` que ya existan o con los fixtures de los tests. La duda es si esos
anuncios son los de adjudicación o formalización, y si existe un anuncio de
licitación más fiable.

### A5 🟡 Estados

- 263 contratos «adjudicado» sin adjudicatario.
- 14 contratos «en evaluación» que ya tienen adjudicatario.
- 1.155 «posiblemente resuelto» y 21 «publicado».

Esas dos últimas son etiquetas poco claras para el público.

### A6 🟡 Importes

- **Acuerdos marco:** 2.972 contratos (detectados por el objeto) suman
  10.766 M€. Es un **techo de gasto**, no gasto real, y se suma con lo
  demás sin distinguirlo.
- **Por encima del valor estimado:** 55 contratos con el importe por encima
  del doble del valor estimado, con 4.959 M€ de exceso. Pueden ser lotes
  sumados o errores de la fuente.

  Actualización (24-12-2026): desde #70, `scripts/lib/marcas-importe.js` marca
  los importes que pasan del doble del valor estimado con al menos 100.000 € de
  exceso (`SUPERA_VALOR_ESTIMADO`) y deja fuera de los totales los errores
  evidentes de escala (`ERROR_ESCALA`: el importe es 100, 1.000… veces el valor
  estimado), como el contrato que por sí solo aporta 4.448 M€ de exceso. Los
  importes no se corrigen: se publican como los da la fuente.

- **Importes de menos de 10 €:** 373 contratos (p. ej. «comedor para
  campamentos», 5 €). Probablemente son precios unitarios.
- **Sin importe:** 1.287 contratos, que quedan fuera de las sumas sin aviso.
- **Importe con IVA:**
  - 177 contratos con `importe_iva` menor que el importe o mayor que 1,25
    veces el importe.
  - 4.239 contratos con `importe_iva` igual al importe.
- `validate` marca **2 errores** en los datos ya publicados
  (`8a0914dcf13b` y `a31a60f5c960`, con un `importe_iva` de 100 € y 20 €). Los
  trata como «errores menores» y deja publicar.

### A7 🔵 Datos sin reprocesar

El código de `develop` ya extrae `fecha_formalizacion` y `num_ofertas`, pero los
datos publicados son anteriores:

| Campo | Rellenado |
|---|---|
| `fecha_formalizacion` | 0 % |
| `num_ofertas` | 0,1 % |

En la web, esos campos salen «—» en todos los contratos.

Otros huecos:
- 2016 tiene el 100 % de los adjudicados sin NIF.
- 33 contratos sin organismo, 744 sin tipo y 1.234 sin procedimiento.
- 4.883 contratos están en la categoría «otros»: son 60 organismos sin
  categorizar.

---

## B. Unificación de empresas y organismos

**Cómo funciona hoy** (`scripts/lib/entity-resolver.js`):
1. Si el contrato trae NIF, la empresa es ese NIF.
2. Si no, se busca el nombre, sin mayúsculas, tildes, puntos ni comas, en
   el índice de nombres y alias del registro (`data/processed/entities.json`).
3. Si no aparece, el «id» es el propio nombre normalizado.

Los alias de cada NIF se acumulan con todos los nombres que han aparecido con
ese NIF, y **nunca se borran**. Al aplicar la resolución, el campo
`adjudicatario` del contrato **se sobrescribe** con el nombre canónico
(`entity-resolver.js:369-371`).

Los organismos se unifican solo si coinciden en minúsculas y sin puntuación,
o si están en la lista manual `ORGANISMOS_CONOCIDOS`.

### B1 🔴 Una errata en el NIF parte la empresa

El NIF manda sobre el nombre. Un NIF con un dígito cambiado crea otra empresa:

| Empresa | NIF (contratos) |
|---|---|
| Philips Ibérica | `A28017143` (245), `A280177143` (1), `A2801714` (1) |
| GE Healthcare España | `A28061737` (241), `A2861737` (2), `A28031737` (1), `A2806173` (1) |
| Palex Medical | `A58710740` (152), `A58710710`, `A28710740`, `A57710740` |
| Roche Farma | `A08023145` (65), `A08012145`, `A080023145` |
| Canon Medical, Stryker, Sanofi, Fujifilm, UCM… | igual |

**Cifras**
- 105 nombres aparecen con más de un NIF, en 2.582 contratos.
- 179 grupos coincidirían si se quitara la forma jurídica (SA, SL…).
- Hay **42 NIF con el dígito de control mal** (47 contratos).
- Hay 126 NIF con un formato que no es español o que está mal (140
  contratos): longitudes de 9 o 10 cifras, `0A28013050`…

**Qué falta.** Nadie comprueba el dígito de control, como ya decía
`plans/nif-desde-contratos.md`. Varias de estas UTE son legítimas: cada UTE
tiene NIF propio aunque los miembros se repitan.

### B2 🔴 Un NIF erróneo añade alias de otra empresa y renombra sus contratos

**Mecanismo**
1. Si un contrato trae el nombre de una empresa con el NIF de otra, ese nombre
   pasa a ser alias de la segunda.
2. Desde ese momento, el contrato se publica con el nombre de la segunda.
3. Además, cualquier contrato **sin NIF** con ese nombre se le atribuye
   también a ella.
4. El alias no se borra aunque luego se corrija el dato.

**Casos confirmados**
- **ARBITRADE CENTRO:** en los datos publicados ya no aparece ningún contrato
  con ese nombre. Se muestran como «GESTIÓN DE MÁQUINAS, S.A.»
  (`A78951035`). El nombre original solo queda en el detalle de los lotes.
- **Renombrados en la muestra con lotes:** en 78 de 7.014 contratos (1,1 %),
  el nombre publicado no se parece al original del lote. Ejemplos:
  - «INGENIERIA SANPE SL» → «Servicios Integrales en madera de exteriores SL».
  - «UTE COTODISA-CORESBA» → «UTE ACUERDO MARCO 22-24».
  - «BIOMET 3i DENTAL IBERICA» → «Zimmer Biomet».
- **Alias ajenos en el registro:** hay 367 alias muy distintos de su nombre
  canónico. Una parte son siglas legítimas (SICE, NEBEXT); otros son de otra
  empresa:
  - EULEN ← «UTE OPS - AXIAL».
  - COPYPOC ← «GUTHERSA S.A.» y «OFIPAPEL CENTER».
  - Seidor ← «DISPAL ASTUR».

**Riesgo.** Hay empresas que desaparecen del buscador, porque su nombre ya no
está en los datos. Y hay importes que se suman a otra empresa.

**Para el plan del NIF.** Esto afecta al plan 5.1 (inferir el NIF desde otros
contratos): si se infiere sobre alias contaminados, el error se propaga. Habría
que arreglar B1 y B2 antes de ponerlo en marcha.

*Nota (2-1-2027): ese plan se descartó el 25-12-2026 ([`nif-desde-contratos.md`](nif-desde-contratos.md)).*

### B3 🟠 Nombres ambiguos: el último gana

- **El fallo:** el índice nombre → NIF se construye con un `Map`, y si dos NIF
  comparten nombre normalizado, **gana el último** sin avisar
  (`entity-resolver.js:121-134`).
- **Cifras:** 170 nombres del registro apuntan a más de un NIF. Los contratos
  sin NIF con esos nombres son 28 (16 M€), y se asignan a uno de ellos
  arbitrariamente.
- **Por qué no se corrige con el tiempo:** `aliases_sin_nif` se fija la
  primera vez y no se revisa (`entity-resolver.js:263`).

### B4 🟠 Organismos duplicados

La lista manual arregló Adif y otros casos, pero quedan variantes sin unificar:

| Caso | Variantes (contratos) |
|---|---|
| **Distritos de Madrid** (18 de 21) | «Distrito de Villa de Vallecas» (485) y «Ayuntamiento de Madrid, Distrito de Villa de Vallecas» (9); «Distrito Centro» (405) y «Ayuntamiento de Madrid — Distrito de Centro» (2)… |
| Hospital 12 de Octubre | «Hospital Universitario 12 de Octubre» (586) y «Servicio Madrileño de Salud, Hospital Universitario 12 de Octubre» (39). **La lista manual elige como canónica la variante minoritaria** y deja fuera la mayoritaria |
| Otros hospitales | Puerta de Hierro («de Majadahonda» 17 y «Majadahonda» 189), Príncipe de Asturias, Cruz Roja, Infanta Leonor, Rodríguez Lafora, Fuenlabrada («Ente Público…») |
| Consejerías | «Consejería de Transportes, Vivienda e Infraestructuras» y «Consejería de Vivienda, Transportes e Infraestructuras» |
| Consorcio de Transportes | «Consorcio Regional de Transportes de Madrid» (4) y «Organismo Autónomo Consorcio Regional de Transportes Regulares de Madrid.» (99) |
| Otros | Madrid Destino («EM Madrid Destino…»), BOCM («Organismo autónomo…» y «… Mercantil…»), Limpieza de Getafe («Consejero/Consejería Delegada»), EMSV de Boadilla |

**A decidir, no son errores seguros:**
- Las fundaciones de investigación de los hospitales son entidades distintas
  del hospital, y está bien que estén separadas.
- «Canal de Isabel II» (S.A.) y «Canal de Isabel II, Ente Público» también son
  entidades distintas. La lista manual ya funde la S.A. con «Canal de Isabel
  II».
- 126 de 208 municipios tienen varios órganos de contratación (Pleno, Junta de
  Gobierno, Alcaldía). Hay que decidir si se agrupan por ayuntamiento.

*Nota (2-1-2027): decidido y hecho: las fichas de ayuntamiento agrupan sus órganos de contratación ([#123](https://github.com/albus-quinctus/ContratosCAM/pull/123)).*

### B5 🟡 NIF de persona física y NIF de relleno

- **Sociedades con un DNI como NIF:** 19 (p. ej. «JUEGOS KOMPAN S.A.»).
  «Telefónica de España SAU» aparece además con 2 DNI de personas, en 4
  contratos. Ese DNI acaba publicado junto al nombre de la empresa. Es un
  riesgo de protección de datos y un error de agrupación.
- **NIF de relleno:** `A00000000` (7 contratos, de una UTE que tiene NIF
  propio en otros 67) e `I99999999`.
- **NIF tachados:** `XXXXX665H` y `0XXXXX65H`.
- **Contratos con NIF de persona física:** 1.494, de autónomos. Son legítimos
  y públicos en PLACSP, pero conviene tenerlos en cuenta en la política de
  datos.

---

## C. Web: selectores y filtros

Probado con Playwright en la portada, el ranking y la versión en inglés, sobre
el build local de `develop`.

### C1 🟠 Ranking: contadores de categoría inflados

- **El fallo:** `poblarSelectCategoria` suma, para cada categoría, **todos** los
  contratos de cada empresa que haya trabajado en ella, aunque fuera una sola
  vez (`src/web/js/ranking.js:797-808`).
- **Ejemplo:** con 2025 y 2026, el selector muestra «Ayuntamiento de Madrid
  (14.358)». La portada, que cuenta bien, muestra 7.220.
- **Qué no falla:** el filtro en sí, que recalcula bien (`ranking.js:310-330`).
  El error está solo en el número de la etiqueta.

### C2 🟠 Un filtro se borra sin avisar al cambiar los años

- **Prueba:**
  1. Marcar «Todos».
  2. Elegir un organismo que solo tiene contratos antiguos (9 resultados).
  3. Dejar solo 2026.
- **Resultado:** el organismo vuelve a «Todos» y la tabla pasa a 19.399
  contratos. No hay ningún aviso de que el filtro se ha quitado
  (`datos.js:287-293`, `restaurarValores`).
- **Dónde pasa:** igual en la portada y en el ranking.

### C3 🟠 Búsquedas y fechas fuera de los años cargados

El filtro de fechas y el buscador solo miran los años marcados, y no lo dicen:

- **Fechas fuera de rango:** con los años por defecto, «Fecha publicación» de
  2019-01-01 a 2019-12-31 da «Sin resultados».
- **Expediente de un año no cargado:** buscar «3770/2023» da «Sin resultados».

No se sugiere cargar más años, ni se marcan solos los años del rango de fechas.
Un usuario concluye que «no existe».

### C4 🟡 Etiquetas internas en los selectores

Los selectores de «Tipo» y «Procedimiento» muestran el valor crudo
(`app.js:616-627`): `administrativo_especial`, `concesion_obras`,
`negociado_sin_publicidad`, `basado_acuerdo_marco`, `abierto_simplificado_sumario`…

- **En español:** se ven las claves con guiones bajos.
- **En inglés:** salen igual, sin traducir. El selector de estado sí está
  traducido.

### C5 🟡 Combinaciones vacías

- **Opciones que no se adaptan:** las de cada selector no dependen de lo
  elegido en los demás. Por ejemplo, «Tipo = obras» con
  «Procedimiento = menor» da «Sin resultados» y nada indica qué combinación
  falla.
- **Contadores fijos:** los números de las categorías no cambian al filtrar
  por otra cosa.
- **Importe mínimo mayor que el máximo:** se acepta sin avisar y da «Sin
  resultados».
- **El mensaje de vacío:** es genérico, aunque al menos existe («No se
  encontraron contratos con los filtros aplicados»).

### C6 🔵 Estado de la selección

- Ni los años ni los filtros se guardan en la URL. Recargar la página o
  compartir el enlace pierde la selección.
- «Limpiar filtros» no devuelve los años a los de por defecto. Es discutible,
  pero conviene decidirlo.

### Selector de años: riesgos que **no** se dan hoy

- Los años no son fijos y la selección no puede quedarse vacía (ver «Lo que sí
  funciona»).
- Si volviera a colarse un año imposible, aparecería como una casilla más. Ya
  pasó con «0003» en `main`. La rama de fechas lo evita.
- En enero, «por defecto» serán el año nuevo, con pocos contratos, y el
  anterior. Es aceptable, pero conviene decidir si el criterio debe ser «los
  últimos 12 meses».

*Nota (2-1-2027): el selector de años se rehízo ([#140](https://github.com/albus-quinctus/ContratosCAM/pull/140)); por defecto se siguen cargando los dos años más recientes.*

---

## D. Mantenimiento

### D1 🔵 Código duplicado y cobertura de tests

**Código duplicado entre `app.js` y `ranking.js`**
- Funciones duplicadas: `poblarSelect`, `poblarSelectOrganismoConOptgroup`,
  `poblarSelectCategoria` y `filtrarOrganismosPorCategoria`.
- C1 es justo una divergencia entre las dos copias.

**Lista de estados repetida.** `app.js` repite la lista de estados como
literales (`ORDEN_ESTADOS`) en lugar de una constante compartida.

**Tests del resolver** (`scripts/_qa-deduplicacion.js`)
- Prueban la normalización y la elección del nombre canónico.
- **No** cubren:
  - nombres ambiguos (B3);
  - NIF erróneos que añaden alias (B2);
  - el caso Adif;
  - la sobrescritura del nombre original.

**Tests de la web.** `tests/humo-web.spec.js` no prueba los selectores
(cambiar de años con un filtro puesto, contadores, etiquetas).

---

## Preguntas para decidir antes del plan

1. **Lotes (A1):** hay que elegir cómo repartir el importe en el ranking.
   - Recomendado: por lote, con su adjudicatario y su importe.
   - Alternativa: mantener el contrato entero y avisar de que «incluye
     lotes de otras empresas».
2. **Nombre original (B2):** ¿se guarda en un campo aparte
   (`adjudicatario_original`) y se deja el canónico solo para agrupar?
   Recomendado: sí, porque permite buscar y revertir.
3. **NIF con errata (B1):** ¿se unifican automáticamente cuando el nombre
   coincide y el NIF falla el dígito de control? ¿O se hace una lista de
   correcciones revisada a mano?
4. **Organismos (B4):**
   - ¿Se agrupan los órganos de un mismo ayuntamiento (Pleno, Junta,
     Alcaldía)?
   - ¿Se separa «Canal de Isabel II, S.A.» del Ente Público?
5. **Acuerdos marco (A6):** ¿se excluyen del total, o se muestran aparte como
   «techo»?
6. **Años en la web (C3):** ¿se cargan solos los años al filtrar por fechas o
   al buscar un expediente? ¿O basta con un aviso con botón «Buscar en todos
   los años»?
7. **Fecha de publicación (A4):** ¿se revisa con XML ya guardados antes de
   tocar nada?

## Orden sugerido para el plan (para discutir)

1. **A1, B2 y B1**, que cambian cifras públicas.
   - Primero, tests que reproduzcan cada caso.
   - Después, la regeneración de `entities.json` con `--rebuild` y
     `--dry-run` con cifras.
2. **C1, C2, C3 y C4**: arreglos acotados en la web, con tests de Playwright.
3. **B4, A3 y B3**: normalización de organismos y textos.
4. **A2, A4, A5 y A6**: necesitan verificación con datos guardados antes de
   decidir.
5. **D1**: limpieza para que no vuelvan a divergir.
