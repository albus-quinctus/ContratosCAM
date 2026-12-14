# Verificación de datos: duplicados, fecha de publicación, estados, importes y NIF

> **Fecha:** 13 de diciembre de 2026.

> **Estado:** solo verificación y propuesta. No se ha cambiado código ni datos,
> ni se ha descargado nada de PLACSP ni de TED. **Las decisiones las toma el
> responsable del proyecto** (ver [Preguntas para decidir](#preguntas-para-decidir)).
>
> **Para qué sirve:** comprobar con cifras reproducibles los puntos A2, A4, A5,
> A6 y B5 del [informe de riesgos](informe-riesgos.md), explicar su causa en el
> código y proponer qué hacer con cada uno. Respeta las decisiones ya tomadas:
>
> - **D5:** acuerdos marco e importes dudosos, solo verificación y propuesta;
>   no se cambia ninguna cifra publicada.
> - **D7:** fecha de publicación de PLACSP, solo verificación.
>
> **Base:** rama `develop` (HEAD `38b5b5a`), datos publicados en ella: 65.671
> contratos, carga del 02-11-2026 (commit de datos `017cb6b`). Para A4 se
> contrasta además con los datos de `main` a 07-12-2026 (`7f53b6a`, 67.100
> contratos), extraídos en local con `git archive`.
>
> **Cómo se ha medido:** un único script de solo lectura,
> `medir-verificacion.mjs`, copiado entero en el [Anexo](#anexo-script-de-medida).
> Lee `data/processed/contratos/indice.json` y los ficheros que lista, no
> escribe nada y no imprime nombres de adjudicatarios. Los XML de PLACSP no se
> han podido consultar: no hay ninguno guardado (`data/raw` solo tiene
> `.gitkeep`), así que lo que depende de ellos se ha revisado con el código de
> `scripts/parse.js` y con los XML de prueba de `scripts/_qa-parse.js`, y lo que
> no se puede confirmar así queda como pregunta.
>
> **Protección de datos:** los NIF de persona física (DNI y NIE) aparecen
> siempre enmascarados (solo sus 3 últimos caracteres) y no se citan nombres de
> personas físicas.

---

## Resumen

| Código | Qué se ha comprobado | Medido en `develop` | Causa (comprobada salvo que se diga) | Propuesta |
|---|---|---|---|---|
| A2 | Mismo organismo y expediente en varios contratos | 329 grupos (660 contratos); **260** con el mismo objeto, 257 de ellos solo de `placsp_agregadas` | La identidad del contrato es su URL. El portal de la Comunidad publica el mismo expediente con **URL distintas** (dominio antiguo y nuevo, o dos direcciones en el nuevo) | Marcar como «posible duplicado» y decidir la regla de fusión; no fusionar a ciegas |
| A4 | La «fecha de publicación» de PLACSP | Coincide con el día de `fecha_actualizacion` en el **100 %** de PLACSP y agregadas (salvo el desfase horario) | Los datos de `develop` son **anteriores** al cambio que usa la fecha del primer anuncio (`8d41432`, 05-11-2026). En `main`, los contratos que han vuelto a llegar ya traen otra fecha | Recargar el histórico cuando se pueda; aclarar con XML reales qué anuncio usar |
| A5 | Estados incoherentes | 263 «adjudicado» sin adjudicatario; 14 «en evaluación» con adjudicatario | TED sin ganador (167); el primer lote sin ganador (37); los 14, adjudicatario heredado de una versión anterior al fusionar | Arreglar el primer caso con A1; decidir la regla de fusión de los campos de adjudicación |
| A6a | Acuerdos marco | 2.973 por objeto (10.766 M€); unión con «basado en acuerdo marco»: 8.259 (11.172 M€, 16,5 % del total) | El techo del acuerdo se suma como gasto, junto con los contratos basados en él | Marcar el acuerdo marco y mostrarlo aparte (D5) |
| A6b | Importe mayor que el doble del valor estimado | **128** contratos, 4.960 M€ de exceso; **un solo contrato aporta 4.448 M€** | Valor estimado de céntimos; lotes; un presupuesto 100 veces mayor que el valor estimado | Marcar `importe dudoso` con motivo; revisar a mano el caso grande |
| A6c | Importes de menos de 10 € | 373 (19 de 0,01 €; 213 con valor estimado ≥ 1.000 €) | La fuente trae importes simbólicos o unitarios | Marcar y dejar fuera de rankings, según se decida |
| A6d | Sin importe | 1.287 (518 de TED) | `normalizarImporte` descarta 0 y negativos; TED casi nunca trae importe | Avisar en la web de que no suman |
| A6e | Importe con IVA | 2 con IVA menor; 175 con IVA > 1,25 ×; 4.239 iguales | TED copia el mismo valor en los dos campos; el resto viene de la fuente | Tratar `importe_iva` de TED como desconocido; ver qué hace `validate` |
| B5 | NIF de persona física y de relleno | 1.494 contratos con DNI/NIE; 18 sociedades con DNI; 42 NIF de relleno o tachados | Nadie valida el tipo de NIF; un NIF de relleno **agrupa empresas distintas** en una sola | Lista de NIF no válidos y comprobación del dígito de control |

### Diferencias con el informe de riesgos

| Punto | Informe | Medido aquí | Por qué cambia |
|---|---|---|---|
| A2, grupos | 349 grupos (700 contratos) | 329 (660) | No reproducido. Con organismo y expediente exactos salen 329; normalizándolos (sin tildes ni puntuación), 451 (908). El informe no guardó su criterio |
| A2, mismo objeto | 267 | 260 a 271 | Depende de la normalización del objeto: 260 con minúsculas y espacios; 268 quitando además tildes y puntuación; 271 si también se decodifican las entidades HTML (A3), incluida la variante rota `&' \|\| 'nbsp;` que trae la fuente |
| A4, adjudicación anterior a la publicación | 43.120 | 43.120 (93,5 % de 46.111) | Coincide. Una medición previa dio 43.108 de 46.098; no se ha reproducido su filtro |
| A4, p90 | 323 días | 329 días | El 323 sale al incluir los 619 contratos de TED (diferencia de 4–5 días) en el percentil; solo con PLACSP es 329. Mediana: 15 días en ambos casos |
| A5 | 263 y 14 | 263 y 14 | Coincide |
| A6a, por objeto | 2.972 | 2.973 | Diferencia de una unidad por la expresión regular (aquí `acuerdos? marco` sin tildes) |
| A6b | 55 contratos, 4.959 M€ | 128, 4.960 M€ | El informe solo contó los que superan el valor estimado en **100.000 € o más** (con ese filtro salen exactamente 55 y 4.959 M€). Los 73 restantes son pequeños: aportan menos de 1 M€ |
| A6e | 177 con IVA menor o > 1,25 × | 2 + 175 = 177 | Coincide |
| B5, sociedades con DNI | 19 | 18 (19 contando las `S.L.P.`) | El caso 19 es una oferta conjunta de una sociedad profesional (`SLP`) y una persona física, con el DNI de la persona: no es claramente un error |
| B5, relleno | `A00000000`, `I99999999` y tachados | 42 contratos | Se suman `U00000000` (18), `B00000000` (6), `G00000000` (3), `X00000000`, `00000000T` y 5 tachados |

---

## A2 · Posibles duplicados entre cargas

### Cifras

| Medida | `develop` |
|---|---:|
| Grupos con el mismo organismo y expediente (contratos) | 329 (660) |
| … con el mismo objeto (minúsculas y espacios) | **260** |
| … tamaño: 2 contratos / 3 contratos | 258 / 2 |
| … fuentes: solo `placsp_agregadas` / `placsp` + agregadas / solo `placsp` | 257 / 2 / 1 |
| … mismo importe | 195 |
| … mismo adjudicatario (mismo NIF o mismo nombre normalizado) | 174 |
| … estados distintos | 115 |
| … mismo `url_origen` | **0** |
| Grupos con objeto distinto aunque se normalice | 58 |

Diferencia de años de publicación dentro del grupo (los 260):

| Años | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Grupos | 117 | 68 | 47 | 6 | 16 | 1 | 5 |

Dominio de las URL de cada grupo:

| Combinación | Grupos |
|---|---:|
| `contratos-publicos.comunidad.madrid` + `contratos-publicos.comunidad.madrid` | 198 (+2 de tres) |
| `contratos-publicos.comunidad.madrid` + `www.madrid.org` | 55 |
| `www.madrid.org` + `www.madrid.org` | 2 |
| `contrataciondelestado.es` + `contratos-publicos.comunidad.madrid` | 2 |
| `contrataciondelestado.es` + `contrataciondelestado.es` | 1 |

### Causa probable

- **La identidad de un contrato es su URL.** `claveContrato` usa
  `URL:${url_origen}` y solo si falta recurre a expediente + organismo
  (`scripts/lib/clave-contrato.js:18-21`). El `id` es
  `sha1(claveContrato)` truncado a 12 caracteres
  (`scripts/lib/integrar-lote.js:95-97`). Comprobado: el `id` coincide con esa
  fórmula en los 65.671 contratos, y ninguno carece de `url_origen`.
- **En las plataformas agregadas la URL no es estable.** En los 260 grupos la
  URL es distinta:
  - 55 grupos mezclan el portal antiguo (`www.madrid.org/cs/Satellite?…&cid=…`)
    y el nuevo (`contratos-publicos.comunidad.madrid/contrato-publico/<texto>`).
  - 198 tienen las dos URL en el portal nuevo, con textos distintos. Lo
    habitual es que una lleve el expediente delante y la otra no; por ejemplo,
    `…/sistemas-estimulacion-tratamiento-dolor-hospital-universitario-paz` y
    `…/pa-am-2021-0-15-sistemas-estimulacion-tratamiento-dolor-hospital-universitario-paz`.
  - Cada URL nueva da un `id` nuevo y entra como contrato nuevo:
    `integrarLote` solo fusiona por `id` (`integrar-lote.js:306-318`).
- **Por qué `validate` no lo detecta.** Busca duplicados por `claveContrato`
  (`scripts/validate.js:381-390`), que es justo lo que determina el `id`. Como
  los `id` son únicos, esa comprobación no puede encontrar nada.
- **Los años de diferencia no prueban que sean contratos distintos.** En estos
  datos la «fecha de publicación» es la de la última modificación (ver A4), así
  que un mismo expediente modificado en 2019 y en 2024 aparece con años
  distintos.

### Ejemplos

| id | Expediente | Organismo | Publicación | Importe | Estado | Dominio |
|---|---|---|---|---:|---|---|
| `eb254b66b11b` | A/SER-013107/2019 | Agencia de la Comunidad de Madrid para la Reeducación y Reinserción del Menor Infractor | 2019-11-05 | 247.282,57 € | en evaluación | `www.madrid.org` |
| `5564fa5d66c1` | A/SER-013107/2019 | (el mismo) | 2024-04-05 | 247.282,57 € | adjudicado | `contratos-publicos…` |
| `51e536a6ea44` | A/GSP-019474/2017 | (el mismo) | 2019-09-07 | 963.000 € | resuelto | `www.madrid.org` |
| `36b65c3f68b3` | A/GSP-019474/2017 | (el mismo) | 2023-06-13 | 963.000 € | resuelto | `contratos-publicos…` |
| `0b1a64f376d0` | ECON/000131/2019 | Agencia para la Administración Digital de la Comunidad de Madrid | 2019-07-05 | 67.894,08 € | posiblemente resuelto | `www.madrid.org` |
| `4ccc0365117d` | ECON/000131/2019 | (el mismo) | 2019-10-11 | 67.380 € | adjudicado | `www.madrid.org` |

El tercero es distinto: las dos URL son del portal antiguo, con `cid`
distintos y un importe que cambia (¿presupuesto y adjudicación publicados
como dos fichas?). No todos los grupos son el mismo caso.

### Recomendación

- **Qué cambiar (propuesta):** añadir a `validate.js` un aviso, no un error, de
  «posibles duplicados por organismo + expediente + objeto normalizado», con el
  recuento y ejemplos. Es de bajo riesgo: no cambia datos.
- **Qué no hacer todavía:** fusionar automáticamente. Hay grupos con importe o
  estado distintos (115 con estados distintos) que podrían ser fichas de fases
  distintas, y 58 grupos con objeto distinto que podrían ser lotes publicados
  por separado.
- **Si se decide fusionar:**
  - **Dónde:** en `integrar-lote.js`, con una segunda clave de identidad
    (organismo + expediente + objeto normalizado) solo para `placsp_agregadas`.
    Se reutilizaría la normalización de `claveEmpresa`/`claveOrganismo`
    (`scripts/lib/entity-resolver.js`), sin crear otra.
  - **Riesgo:** alto. Cambia `id` públicos y hay que autorizar la eliminación
    de los duplicados con `scripts/eliminar-contratos.js` (`--dry-run` y
    confirmación).
- **Qué hay que decidir:** ver preguntas 1 y 2.

---

## A4 · Qué es la «fecha de publicación» de PLACSP (D7: solo verificación)

### Cifras

| Medida | `placsp` | `placsp_agregadas` | `ted_ue` |
|---|---:|---:|---:|
| Contratos | 49.522 | 15.530 | 619 |
| Con fecha de publicación y de adjudicación | 46.111 | **0** | 619 |
| Adjudicación anterior a la publicación | 43.120 (93,5 %) | — | 619 (100 %) |
| … días de diferencia: mediana / p90 | 15 / 329 | — | 4 / 5 |
| `fecha_publicacion` = día de `fecha_actualizacion` | 49.507 (99,97 %) | 15.409 (99,22 %) | 619 (100 %) |
| … las que no coinciden: la publicación es el día siguiente | 15 | 121 | — |
| `fecha_formalizacion` rellena | 0 | 0 | 0 |

Las 136 que no coinciden tienen `fecha_actualizacion` entre las 22:00 y las
23:59 UTC, es decir, entre las 00:00 y las 02:00 hora de Madrid. **Teniendo en
cuenta la zona horaria, la fecha de publicación es la de la última
modificación en el 100 % de los contratos de PLACSP y de agregadas.** Los
percentiles se calculan por rango más cercano (nearest-rank).

### Causa: comprobada

1. **Los datos de `develop` se generaron con el código anterior.** La última
   carga de datos de `develop` es del 02-11-2026 (`017cb6b`). El cambio que usa
   la fecha del primer anuncio es posterior: `8d41432`, del 05-11-2026
   («Usar la fecha del primer anuncio como fecha de publicación de PLACSP»).
   Antes de ese commit, `transform.js` hacía:

   ```js
   const fechaPub = normalizarFecha(crudo.fecha_actualizacion);
   ```

   Es decir, la fecha de publicación **era** el `<updated>` de la entrada del
   feed.
2. **El desfase de un día es de zona horaria.** El código antiguo cortaba el
   `<updated>` original, con su zona (`+01:00`/`+02:00`), por la `T`
   (`formatearFecha`, `scripts/transform.js:155-175`). En cambio,
   `fecha_actualizacion` se guarda en UTC (`normalizarFechaVersion`,
   `scripts/lib/integrar-lote.js:124-129`).
3. **Lo mismo explica `fecha_formalizacion` vacía.** Se extrae desde
   `c970b7c` (06-12-2026), también posterior a la carga.

### Qué hace el código actual: comprobado en el código y en los tests

- `extraerFechaPublicacion` toma la fecha más antigua de **todos** los
  documentos `AdditionalPublicationDocumentReference/IssueDate`. Mira todos los
  `ValidNoticeInfo` y sus `AdditionalPublicationStatus`, sin filtrar por tipo de
  anuncio ni por medio, y descarta solo las fechas imposibles
  (`scripts/parse.js:184-190`, con `fechaMasTemprana` en `parse.js:121-124`).
- Si el contrato no trae anuncios, `transform.js` usa el día de
  `<updated>` (`scripts/transform.js:286-287`). Lo confirma el test «sin
  anuncios, la fecha de publicación es la de la última modificación»
  (`scripts/_qa-parse.js:514`).
- Al fusionar versiones se queda la fecha de publicación **más antigua**
  (`integrar-lote.js:83-87`). Así se corrigen las fechas guardadas con el
  código antiguo cuando el contrato vuelve a llegar.
- Los XML de prueba solo tienen anuncios `DOC_CN` y `DOC_CAN_ADJ`, en el medio
  «Perfil del contratante» (`_qa-parse.js:135-145` y `:246-250`). En ellos la
  extracción funciona como se espera: el contrato con lotes queda con
  `2025-12-10` (`_qa-parse.js:438` y `:495`).

### Contraste con `main` (cargas semanales posteriores al cambio)

| Medida en `main` (07-12-2026) | `placsp` | `placsp_agregadas` |
|---|---:|---:|
| Versiones modificadas en origen desde el 03-11-2026 | 2.544 | 1.681 |
| … con fecha de publicación **anterior** a la modificación | 1.678 | 1.527 |
| … con fecha de publicación el mismo día | 866 | 154 |
| Contratos «corregidos» (`placsp`) con fecha de adjudicación | 966 | — |
| … adjudicación anterior a la publicación | 91 (9,4 %) | — |
| … días de publicación a adjudicación: mediana / p90 | 67 / 175 | — |
| `fecha_publicacion` = día de `fecha_actualizacion` (todo el conjunto) | 96,65 % | 89,7 % |

Lectura:
- En los contratos que han vuelto a llegar después del cambio, la fecha nueva
  es casi siempre **anterior** a la adjudicación. La mediana es de 67 días
  antes, lo esperable para una licitación.
- Esto indica que el código actual funciona con los feeds reales. Es un
  indicio, no una prueba: el XML no se ha visto.
- El resto del histórico sigue con la fecha antigua hasta que vuelva a
  llegar.

### Hipótesis y lo que no se puede verificar sin XML reales

- **Hipótesis:** los 866 + 154 contratos que siguen con fecha igual a la de
  modificación pueden ser:
  - licitaciones nuevas, cuyo primer anuncio es del mismo día (en `placsp`,
    265 están «en licitación»);
  - o entradas sin anuncios, que usan la fecha de modificación como
    respaldo.

  El dato no permite distinguirlas: no se guarda de dónde sale la fecha.
- **Sin verificar:** si en los feeds reales hay anuncios previos (`DOC_PIN`).
  Al tomar la fecha más antigua de **cualquier** tipo, un anuncio previo
  adelantaría la fecha de publicación meses antes de la licitación.
- **Sin verificar:** por qué las agregadas **nunca** traen fecha de
  adjudicación (0 de 15.530, aunque 13.616 tienen adjudicatario). O sus
  `TenderResult` no llevan `cbc:AwardDate`, o la llevan en otro sitio.

### Recomendación (D7: no se cambia nada ahora)

- **Lo que ya está resuelto en el código:** el criterio. Lo pendiente es
  reprocesar los datos antiguos. La regla de fusión de `integrar-lote.js`
  corregirá cada contrato cuando vuelva a llegar.
  - Para corregirlo todo de una vez hay que recargar el histórico de PLACSP
    (`carga-historica.yml`), lo que exige descargar. Hoy está vetado.
  - **Riesgo de la recarga:**
    - Miles de contratos cambiarán de fichero de año. En `main`, de los
      3.205 que ya tienen la fecha nueva, 571 han pasado a un año anterior
      (221 de ellos a 2025).
    - Cambia lo que la web carga por defecto.
    - `validate` avisará de que se modifica más del 50 % de algún año
      (`validate.js:255-258`). Es lo esperado.
- **Propuesta de bajo riesgo para más adelante:** guardar de dónde sale la
  fecha (anuncio o respaldo de la última modificación). Así se podría medir
  cuántas son de respaldo y marcarlas en la web.
- **Qué hay que decidir:** ver preguntas 3 y 4.

---

## A5 · Estados incoherentes

### Cifras

| Medida | `develop` |
|---|---:|
| «adjudicado» sin adjudicatario | **263** |
| … por fuente: `ted_ue` / `placsp` / `placsp_agregadas` | 167 / 83 / 13 |
| … `estado_xml` adjudicado / sin campo `estado_xml` | 254 / 9 |
| … de TED, todos publicados en | 2016 |
| … con detalle de lotes | 41 |
| … … con algún lote **que sí tiene** adjudicatario | 37 |
| «en evaluación» con adjudicatario | **14** |
| … `estado_xml` en evaluación | 14 |
| … con fecha de adjudicación | 13 |
| … con el adjudicatario tomado de una **versión anterior** (`origen_campos`) | **14** |
| … con estado comprobado en la ficha (`estado_verificado_en`) | 0 |

### Causa

Cómo se deriva el estado (`derivarEstado`, `scripts/lib/estados.js:103-131`),
en orden de prioridad:
1. Anulado o resuelto, si lo dice el XML.
2. Formalizado, si hay fecha de formalización.
3. **Adjudicado si hay adjudicatario y fecha de adjudicación** (`estados.js:112`).
4. Si no, el estado del XML: `ADJ`, `PRE` o `EV` (`estados.js:115-117`).

**«Adjudicado» sin adjudicatario (263).** Comprobado:
- **TED (167):** `parse-ted.js:355` pone `ADJ` a todo anuncio de adjudicación
  (`td_document_type` 7), tenga o no ganador. La prioridad 4 lo convierte en
  «adjudicado». Los 9 sin `estado_xml` son de una carga de TED anterior a ese
  campo.
- **El primer lote sin ganador (37):** `parse.js:301-303` toma el
  adjudicatario del **primer** resultado. Si ese lote quedó desierto o no trae
  `WinningParty`, el contrato se queda sin adjudicatario aunque otros lotes sí
  lo tengan. Es el mismo defecto que A1.
- **El resto (unos 59 de PLACSP y agregadas):** el XML dice `ADJ` y no trae
  nombre de ganador. El estado sale de la fuente oficial.

**«En evaluación» con adjudicatario (14).** Comprobado:
- Con los datos de una misma versión es imposible: con adjudicatario y fecha,
  la prioridad 3 da «adjudicado».
- Lo que pasa es que la **fusión de versiones** mezcla campos de versiones
  distintas (`integrar-lote.js:228-238`):
  - el estado sale de la versión más reciente, que está «en evaluación» y no
    trae ganador;
  - el adjudicatario (y a menudo su NIF, la fecha y los lotes) se rellena desde
    una versión **anterior** que sí lo tenía, porque «nunca se sustituye un
    valor por uno vacío».
- El estado no se vuelve a derivar después de fusionar: `derivarEstado` solo
  se llama en `transform.js:293` y `:354`.
- **Hipótesis:** si el expediente volvió a evaluación (adjudicación anulada,
  recurso), el adjudicatario heredado está **caducado** y el estado es el
  bueno. Sin el XML no se puede saber.

### Ejemplos

| id | Expediente | Organismo | Caso |
|---|---|---|---|
| `15ba2082d5fd` | 2016/S 195-352319 | EM Madrid Destino Cultura Turismo y Negocio, S.A. | TED, adjudicado sin ganador |
| `bf466ac66e13` | 7318/2026 | Junta de Gobierno Local del Ayuntamiento de Paracuellos de Jarama | PLACSP, adjudicado sin ganador |
| `bf2af6db0587` | A/SUM-032656/2026 | Gerencia Asistencial de Atención Primaria | agregadas, adjudicado sin ganador |
| `4eba25b5954e` | 2021001SUM | Junta de Gobierno del Ayuntamiento Las Rozas | En evaluación (versión 2021-09-24); adjudicatario de la versión 2021-06-09 |
| `b7725c1c5d99` | L04-24 | Consejo de Administración de la Empresa de Servicios Municipales de Alcorcón, S.A.U. | En evaluación (2024-11-14); adjudicatario, fecha y lotes de la versión 2024-08-01 |
| `866bf2636334` | 1593/2023 | Alcaldía del Ayuntamiento de La Cabrera | En evaluación (2024-03-14); adjudicatario y fecha de la versión 2024-01-30 |

### Recomendación

- **El primer lote sin ganador (37):** se resuelve con A1 (adjudicatario por
  lote). Riesgo bajo si se hace dentro de A1. No conviene un arreglo aparte que
  luego A1 cambie otra vez.
- **TED y XML `ADJ` sin ganador:** no cambiar el estado, que es el de la
  fuente. En la ficha, mostrar «adjudicatario no informado» en lugar de «—».
- **Los 14 «en evaluación» con adjudicatario:** hay tres opciones, de menos a
  más riesgo:
  1. Dejarlos a `update-estados.js`, que ya los revisa: «en evaluación» está en
     `ESTADOS_ACTIVOS` (`estados.js:83-88`). Riesgo nulo, pero lento y depende
     de la ficha web.
  2. Tratar los campos de adjudicación (`adjudicatario`, `nif_adjudicatario`,
     `fecha_adjudicacion`, `lotes`) **como un bloque** en
     `fusionarContrato`. Si la versión principal no trae ganador, no se toman
     de otra. Así se quitaría el adjudicatario caducado.
     - **Riesgo medio:** cambia contratos publicados.
     - Necesita un test nuevo en `scripts/_qa-almacen.js`.
  3. Volver a derivar el estado después de fusionar. Pasaría los 14 a
     «adjudicado», lo que puede ser falso si la adjudicación se anuló.
     **No recomendado.**
- **Qué hay que decidir:** ver pregunta 5.

---

## A6 · Importes (D5: solo verificación y propuesta)

Importe total del conjunto: 67.555 M€.

### A6a · Acuerdos marco

| Criterio | Contratos | Importe |
|---|---:|---:|
| Objeto con «acuerdo marco» o «acuerdos marco» (sin tildes) | 2.973 (281 sin importe) | 10.766 M€ |
| Procedimiento `basado_acuerdo_marco` | 6.327 | 569 M€ |
| Ambos a la vez | 1.041 | — |
| Unión | 8.259 | 11.172 M€ (16,5 %) |
| Por objeto y **no** «basado en» (el acuerdo en sí) | 1.932 | 10.603 M€ |

**Causa.**
- Lo que se publica como importe de un acuerdo marco es su **techo de gasto**.
  Los contratos «basados en» ese acuerdo son el gasto real.
- Hoy los dos se suman en los totales y en el ranking, así que el gasto se
  cuenta dos veces: una como techo y otra como contrato basado.
- Detectar el acuerdo por el texto del objeto es impreciso: 1.041 contratos
  basados también lo mencionan.
- El código no extrae ningún dato del sistema de contratación. En `scripts/`
  no aparece `ContractingSystemCode`.

**Ejemplos (los mayores).**

| id | Expediente | Organismo | Importe |
|---|---|---|---:|
| `c2e069de1f9c` | AM-007/2019 | Consejería de Familia, Juventud y Asuntos Sociales | 4.492 M€ (ver A6b) |
| `eaf3dc0c0288` | AM PNSP SUM-27/2022 | Servicio Madrileño de Salud | 631 M€ |
| `eb44518884d0` | AM-002/2023 | Consejería de Familia, Juventud y Asuntos Sociales | 350 M€ |

**Recomendación.**
- **Qué cambiar:** derivar en `transform.js` un campo `es_acuerdo_marco`, sin
  tocar el importe.
- **Dónde obtener el dato:** a ser posible, del XML. Hay que verificar con XML
  reales si PLACSP informa el tipo de sistema de contratación en
  `cac:TenderingProcess`; si no, del objeto. La web (totales, ranking) lo
  mostraría aparte como «techo».
- **Riesgo:** bajo para los datos, porque no cambia cifras. Medio para la web:
  cambian los totales visibles.
- **Qué hay que decidir:** ver pregunta 6.

### A6b · Importe por encima del doble del valor estimado

| Medida | Contratos | Exceso (importe − valor estimado) |
|---|---:|---:|
| Con importe y valor estimado | 63.110 | — |
| `importe > 2 × valor_estimado` | **128** | 4.960 M€ |
| … con valor estimado < 1 € | 5 | — |
| … con valor estimado < 1.000 € | 41 | — |
| … con `num_lotes > 1` | 28 | 4.703 M€ |
| … sin `num_lotes > 1` | 100 | 257 M€ |
| … con exceso ≥ 100.000 € (criterio del informe) | 55 | 4.959 M€ |
| **Solo `c2e069de1f9c`** | 1 | **4.448 M€** |

**Causa probable.** Son tres casos distintos:
1. **Valor estimado de céntimos.** Es un valor de relleno de la fuente. Por
   eso salen ratios enormes: `167030e0ead5` (E-07/26 FR, UPM), con 49.920 € y
   valor estimado de 0,02 €; `43153eff0265` (E-20/25 ML), 10.851,84 € frente a
   0,02 €; `3ba5d61c44b6` (E-22/24 MB), 1.259,50 € frente a 0,01 €. Todos son
   del Rectorado de la Universidad Politécnica de Madrid.
2. **Lotes.** El importe es la suma de los lotes adjudicados
   (`parse.js:305`) y el valor estimado puede no estar en la misma base
   (anualidad, prórrogas, lotes). Ejemplo: `46d112cbe5e0` (300/2020/00733,
   Área de Gobierno de Hacienda y Personal, 9 lotes): 109 M€ frente a 41 M€.
3. **Error de escala.** `c2e069de1f9c` (AM-007/2019, Consejería de Familia,
   Juventud y Asuntos Sociales):
   - Importe: 4.492.492.136 €. Valor estimado: 44.924.921,36 €. Son las mismas
     cifras con la coma dos posiciones más a la derecha: **100 veces más**.
   - Sus 18 lotes no traen importe, así que el importe es el presupuesto sin
     IVA (`transform.js:283`). Ese presupuesto viene así de la fuente.
   - **Es el contrato de 4.492 M€ que encabeza el ejemplo de A1** en el informe
     de riesgos. Él solo aporta el 90 % del exceso.

**Recomendación (D5).**
- **Qué cambiar:** no tocar importes. Añadir en `transform.js` una marca
  `importe_dudoso` con su motivo, a partir de una **lista de reglas**
  (configuración que se recorre, no condicionales encadenados):
  - valor estimado < 1 €;
  - importe > 2 × valor estimado sin lotes;
  - importe < 10 €;
  - etcétera.
- La web podría excluir los marcados del ranking o avisar.
- **El caso `c2e069de1f9c`:** pedir la corrección a la fuente o mantener una
  lista de correcciones revisada a mano, con su origen anotado.
- **Riesgo:** bajo si solo se marca; alto si se corrige el importe, porque
  cambia el ranking.
- **Qué hay que decidir:** ver pregunta 7.

### A6c · Importes de menos de 10 €

| Medida | Contratos |
|---|---:|
| `importe < 10 €` | **373** (371 `placsp`, 2 agregadas) |
| … de 0,01 € / de menos de 1 € / de 1 € / de 1 a 10 € | 19 / 70 / 13 / 271 |
| … con valor estimado ≥ 1.000 € | 213 |
| … por procedimiento: abierto / negociado sin publicidad / restringido / basado en acuerdo marco | 116 / 104 / 94 / 54 |

**Causa probable.**
- El importe es el de adjudicación si existe y, si no, el presupuesto
  (`transform.js:283`).
- La fuente trae aquí importes simbólicos (0,01 €) o precios unitarios. El
  valor estimado, cuando existe, es muy superior.
- Solo 1 objeto dice expresamente «precio unitario», así que no se puede
  confirmar con el texto.

**Ejemplos.**

| id | Expediente | Organismo | Importe | Valor estimado |
|---|---|---|---:|---:|
| `7591c110408e` | 2018014SER | Junta de Gobierno del Ayuntamiento Las Rozas | 5 € | 22.560 € |
| `231f9586c084` | 300/2022/00663 | Organismo Autónomo Agencia para el Empleo de Madrid | 0,01 € | 1.240.000 € |
| `13160865a76c` | 02.07.01.01 2022/76-SS_REYES | Junta de Gobierno del Ayuntamiento de San Sebastián de los Reyes | 0,01 € | 6.600 € |

**Recomendación.** Es una regla más de `importe_dudoso` (A6b). No sustituir
por el valor estimado: no es el importe adjudicado (D5).

### A6d · Sin importe

| Medida | Contratos |
|---|---:|
| Sin importe | **1.287** |
| … por fuente: `ted_ue` / `placsp` / `placsp_agregadas` | 518 / 505 / 264 |
| … por estado: resuelto / posiblemente resuelto / adjudicado / en evaluación / otros | 514 / 404 / 205 / 78 / 86 |
| … con valor estimado | 579 |

**Causa.**
- `normalizarImporte` devuelve `null` para el 0 y los negativos
  (`transform.js:196` y `:210`).
- TED casi nunca trae importe: 518 de sus 619 contratos no lo tienen.
- Ejemplos: los TED de 2016 de A5 (`15ba2082d5fd`, `bc29e07a0e3e`).

**Recomendación.**
- Que la web diga cuántos contratos no suman, por ejemplo «1.287 contratos sin
  importe no incluidos».
- Mostrar el valor estimado solo como referencia, nunca sumado (D5). Riesgo
  bajo.

### A6e · Importe con IVA

| Medida | Contratos |
|---|---:|
| Con importe e importe con IVA | 49.118 |
| `importe_iva < importe` | **2** |
| `importe_iva > 1,25 × importe` | 175 (todos `placsp`) |
| `importe_iva == importe` | **4.239** (`placsp` 4.138, `ted_ue` 101) |

**Causa.**
- **TED (101):** `parse-ted.js:359-360` pone el mismo valor en
  `importe_sin_iva` y en `importe_total`. En TED, `importe_iva` no significa
  «con IVA»: los 101 contratos de TED con importe lo tienen igual.
- **PLACSP iguales (4.138):**
  - Pueden ser servicios exentos de IVA (sanitarios, educativos, seguros: hay
    2.537 de servicios y 319 privados) o un dato mal introducido.
  - No se puede distinguir sin el XML.
- **Mayor que 1,25 × (175):** `importe` e `importe_iva` se eligen por separado
  (`transform.js:283-284`):
  - el importe, de la adjudicación o del presupuesto sin IVA;
  - el importe con IVA, de la adjudicación o del presupuesto con IVA.
  - Ejemplos:
    - `6563c955e52b` (CONC-279 (2023/1296), Junta de Gobierno del Ayuntamiento
      de Daganzo de Arriba): 17,50 € frente a 24.032 €.
    - `de8a87d6d591` (2025002_ASEsa, Junta de Gobierno del Ayuntamiento de
      Alcorcón): 39 € frente a 20.002,51 €.
  - Casi siempre el importe es un precio simbólico o unitario (A6c).
- **Con IVA menor (2):** `8a0914dcf13b` (105/2024/01076, Distrito de
  Chamartín): 79.160,87 € con `importe_iva` de 100 €. `a31a60f5c960`
  (JGL 02/2023, Junta de Gobierno Local del Ayuntamiento de El Álamo):
  98.736 € con `importe_iva` de 20 €. Parece el tipo o la cuota de IVA en lugar
  del total.
- **Por qué `validate` los deja pasar:**
  - Los cuenta como error si `importe_iva < 0,9 × importe`
    (`validate.js:162-167`).
  - Pero no son errores de integridad, y con 10 errores o menos el resultado
    es «VALIDACIÓN CON ADVERTENCIAS» y no bloquea (`validate.js:431-433`).
  - Hoy hay exactamente 2, así que pasa. Con 11 errores de cualquier tipo, la
    publicación se bloquearía.

**Recomendación.**
- En `transform.js`, para TED: `importe_iva: null` cuando la fuente no
  distingue. Cambia 101 contratos de TED; riesgo bajo, la web lo muestra solo
  en la ficha.
- Para PLACSP, regla `importe_dudoso` (A6b) cuando el IVA esté fuera de
  [importe, 1,25 × importe].
- **En `validate.js`:** separar las «advertencias de calidad» de los
  «errores». Hoy el umbral fijo de 10 mezcla las dos cosas.
- **Qué hay que decidir:** ver pregunta 8.

---

## B5 · NIF de persona física y NIF de relleno

### Cifras

| Medida | `develop` |
|---|---:|
| Contratos con NIF | 53.596 |
| Con NIF de persona física (DNI · NIE) | **1.494** (1.439 · 55), 958 NIF distintos |
| … con la letra de control válida | 1.493 (la otra es `00000000T`, de relleno) |
| … con `entity_id` = el propio NIF (se publica en la web y el CSV) | 1.494 |
| Sociedad (`S.A.`, `S.L.`, `S.A.U.`, `S.L.U.`, `S.L.L.`, `S.COOP`) con NIF de formato DNI | **18** contratos, 16 NIF |
| … contando también `S.L.P.`, `S.R.L.` y «sociedad anónima/limitada/cooperativa» | 19 contratos, 17 NIF |
| NIF de relleno o tachados | **42** contratos |

| NIF de relleno | Contratos | Organismos distintos | Importe | Nombres distintos en sus lotes |
|---|---:|---:|---:|---:|
| `U00000000` | 18 | 10 | 3 M€ | 2 |
| `A00000000` | 7 | 7 | 80 M€ | 1 |
| `B00000000` | 6 | 4 | 26 M€ | 3 |
| `G00000000` | 3 | 3 | 1 M€ | — |
| `I99999999`, `X00000000`, `00000000T` | 1 cada uno | — | — | — |
| Tachados en origen (`******65H` ×2, `******44D`, `******7XX`, `******10V`) | 5 | — | — | — |

### Causa

- **Nadie comprueba el tipo ni el control del NIF:**
  - `normalizarNIF` solo quita signos y exige de 8 a 10 caracteres
    (`transform.js:140-147`).
  - `validate.js` solo comprueba `NIF_REGEX = /^[A-Z0-9]{8,10}$/`
    (`validate.js:39`).
  - Un NIF de relleno o tachado pasa como si fuera bueno.
- **Un NIF de relleno junta empresas distintas:**
  - `resolverEmpresa` usa el NIF como identidad
    (`scripts/lib/entity-resolver.js:157-162`).
  - `aplicarResolucion` sustituye el nombre del adjudicatario por el canónico
    de ese NIF (`entity-resolver.js:360-371`).
  - Resultado: los 18 contratos con `U00000000`, de 10 organismos distintos,
    salen como **una sola UTE con un solo nombre**. En sus lotes aparecen UTE
    con nombres distintos. Lo mismo pasa con `B00000000` y `A00000000`.
  - Es una variante de B2: el ranking suma bajo una misma «empresa» contratos
    de varias.
- **Sociedades con DNI:**
  - La fuente trae el DNI de una persona, probablemente un representante, en
    el NIF de la sociedad.
  - Ese DNI se publica junto al nombre de la empresa y parte la empresa en
    dos (B1).
  - El caso 19 (`7c2cdbabe027`) es una oferta conjunta de una sociedad
    profesional y una persona física; el DNI es el de la persona.

### Ejemplos (NIF enmascarados)

| id | Expediente | Organismo | NIF | Caso |
|---|---|---|---|---|
| `bc1632763473` | EXP31.2026 | Consejería Delegada del Consejo de Administración de Limpieza y Medio Ambiente de Getafe, Sociedad Anónima Municipal | `******59V` | Sociedad con DNI |
| `2bf62d7e1a44` | 68/2026 | Consejería Delegada de la Empresa Municipal del Suelo y Vivienda de Getafe S.L.U. | `******78C` | Sociedad con DNI |
| `5d1dee85ace1` | CPA 1/2026 | Junta de Gobierno de la Mancomunidad de Municipios del Noroeste | `U00000000` | Relleno; agrupado con otras UTE |
| `8cfe1de3af01` | CS-03/2025 | Gerencia de la Empresa Municipal del Suelo y Vivienda de Boadilla del Monte MP SA | `U00000000` | Relleno; agrupado con otras UTE |
| `40f0e46bf467` | V-AB/2024/013957 | Rectorado de la Universidad Complutense de Madrid | `A00000000` | Relleno |

### Recomendación

- **Lista de NIF no válidos.** Crear una lista de configuración en
  `scripts/lib/` con patrones de relleno (todo ceros o nueves tras la letra) y
  de tachado (dos o más `X` sin formato de NIE). Usarla:
  1. en `transform.js` (`normalizarNIF`), para guardar `nif_adjudicatario: null`
     y conservar el valor original en un campo aparte, si se decide;
  2. en `entity-resolver.js`, para no usar esos NIF como identidad.

  Riesgo medio: cambia `entity_id` de 42 contratos y separa UTE hoy fundidas.
  Necesita tests en `scripts/_qa-deduplicacion.js`.
- **Dígito de control.** Comprobar el dígito o la letra de control, como ya
  piden B1 y [`nif-desde-contratos.md`](nif-desde-contratos.md). El script de
  medida incluye la comprobación de la letra del DNI/NIE: 1.493 de 1.494 son
  válidas.
- **Sociedad con DNI.**
  - Avisar en `validate` (advertencia, no error) cuando el nombre lleva forma
    de sociedad y el NIF es de persona física.
  - No corregir automáticamente: el NIF correcto de la sociedad no se conoce.
  - Se podría proponer desde otros contratos del mismo nombre (ver
    `nif-desde-contratos.md`).
- **Personas físicas (1.494):** son autónomos y el dato es público en PLACSP.
  Aun así, hay que decidir la política de publicación (pregunta 9).

---

## Preguntas para decidir

1. **A2, regla de duplicados:** ¿se considera el mismo contrato el que coincide
   en organismo, expediente y objeto normalizado dentro de
   `placsp_agregadas`?
   - Recomendado: de momento, solo un aviso en `validate`.
   - Antes de fusionar, revisar una muestra a mano, sobre todo los 115 grupos
     con estados distintos.
2. **A2, si se fusiona:**
   - ¿Qué `id` sobrevive? Recomendado: el más antiguo, para no romper enlaces.
   - ¿Qué URL se muestra? Recomendado: la del portal nuevo.
3. **A4, anuncio que manda:** ¿la fecha de publicación debe ser la del primer
   anuncio de **cualquier** tipo, como ahora, o la del anuncio de licitación
   (`DOC_CN`) cuando exista?
   - Solo se puede decidir viendo XML reales con anuncio previo (`DOC_PIN`).
4. **A4, recarga del histórico:** ¿se recarga en cuanto se puedan volver a
   descargar los ZIP de PLACSP, o se deja que se corrija solo con las cargas
   semanales?
   - Lo segundo deja años de contratos con la fecha de la última modificación.
   - ¿Se guarda además el origen de la fecha (anuncio o respaldo)?
5. **A5, «en evaluación» con adjudicatario:** ¿se tratan los campos de
   adjudicación como un bloque al fusionar (opción 2), o se deja a
   `update-estados.js` (opción 1)?
6. **A6a, acuerdos marco:** ¿se excluyen de los totales y del ranking y se
   muestran aparte como «techo»? ¿O se mantienen sumados con una etiqueta?
   (D5 impide cambiar cifras sin decidirlo.)
7. **A6b/A6c, importes dudosos:**
   - ¿Se crea la marca `importe_dudoso`, con su lista de reglas?
   - ¿La web los excluye del ranking o solo avisa?
   - ¿Se corrige a mano `c2e069de1f9c` (4.492 M€, 100 veces el valor estimado)
     o se pide a la fuente?
8. **A6e, IVA:** ¿se vacía `importe_iva` de TED? ¿Se separan en `validate` las
   advertencias de calidad de los errores, en lugar del umbral fijo de 10?
9. **B5, datos personales:** ¿se publican tal cual los DNI y NIE de los 1.494
   contratos de autónomos (ficha, búsqueda, CSV, ranking)? ¿O se enmascaran en
   la web? ¿Y los 18 DNI que aparecen como NIF de sociedades?
10. **B5, NIF de relleno:** ¿se anulan en el contrato (`nif_adjudicatario:
    null`), conservando el valor original aparte? ¿O solo se excluyen de la
    resolución de entidades?

---

## Otras tareas propuestas (no implementadas)

Detectadas durante la verificación; quedan fuera del alcance de esta tarea.

| Tarea | Por qué | Alcance medido |
|---|---|---|
| **Revisar A1 empezando por `c2e069de1f9c`** | El mayor caso de A1 (4.492 M€ a una sola adjudicataria) es en realidad un presupuesto 100 veces mayor que el valor estimado, con los 18 lotes sin importe | 1 contrato, 4.448 M€ de exceso |
| **`fecha_actualizacion` usada como fecha de publicación en los datos antiguos** | Es la causa de A4 y también afecta a A2 (los años de diferencia) y a `update-estados.js`, que elige candidatos por antigüedad de la publicación (`update-estados.js:189`) | ~100 % de los contratos de PLACSP de `develop`; 3.205 ya corregidos en `main` |
| **Las agregadas no traen fecha de adjudicación** | 0 de 15.530, aunque 13.616 tienen adjudicatario. La prioridad 3 de `derivarEstado` nunca se aplica a ellas | 15.530 contratos |
| **DNI publicados** | 1.494 contratos con NIF de persona física visibles en la ficha, la búsqueda, el CSV y el ranking; 18 son sociedades con el DNI de una persona | Ver pregunta 9 |
| **Artefacto `&' \|\| 'nbsp;` en objetos** | La fuente trae `&nbsp;` partido como en una concatenación SQL. Es una variante de A3 que una decodificación normal de entidades no corrige | Visto en varios objetos de `placsp_agregadas` (La Paz, Rivas) |
| **El aviso de duplicados de `validate` no puede saltar** | Compara `claveContrato`, que es lo mismo que define el `id` único (`validate.js:381-390`) | — |
| **C6: el estado de la selección en la URL** | Ya está en el informe (C6). Se recuerda porque, con A4 corregido, los contratos cambian de año y los enlaces compartidos perderían el contexto | — |
| **TED sin importe** | 518 de 619 contratos de TED no tienen importe | 518 contratos |

---

## Anexo: script de medida

**Cómo ejecutarlo** (Node 22, sin dependencias; solo lee):

```bash
node medir-verificacion.mjs <raíz que contiene data/processed/contratos>
```

Para medir una rama sin tocar el repositorio, extraer antes sus datos a una
carpeta temporal:

```bash
mkdir -p /tmp/datos-main
git archive origin/main data/processed/contratos | tar -x -C /tmp/datos-main
node medir-verificacion.mjs /tmp/datos-main
```

Tarda unos 2 segundos con los 65.671 contratos de `develop`. Las cifras de
este documento salen de su salida sobre `develop` (HEAD `38b5b5a`) y, para el
contraste de A4, sobre `main` (`7f53b6a`).

```js
/**
 * medir-verificacion.mjs
 *
 * Medidas de solo lectura para plans/verificacion-datos.md (puntos A2, A4, A5,
 * A6 y B5 del informe de riesgos). No escribe nada: solo lee
 * <raíz>/data/processed/contratos/indice.json y los ficheros que lista.
 *
 * Uso: node medir-verificacion.mjs <raíz con data/processed/contratos>
 *
 * Los NIF de persona física se muestran enmascarados (solo los 3 últimos
 * caracteres) y no se imprimen nombres de adjudicatarios.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// ─────────────────────────────────────────────────────────────────────────────
// Lectura
// ─────────────────────────────────────────────────────────────────────────────

const raiz = process.argv[2];
if (!raiz) {
  console.error('Uso: node medir-verificacion.mjs <raíz con data/processed/contratos>');
  process.exit(1);
}
const DIR = path.join(raiz, 'data/processed/contratos');
const indice = JSON.parse(fs.readFileSync(path.join(DIR, 'indice.json'), 'utf-8'));
const contratos = indice.archivos.flatMap(({ archivo }) =>
  JSON.parse(fs.readFileSync(path.join(DIR, archivo), 'utf-8')));

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades
// ─────────────────────────────────────────────────────────────────────────────

const FUENTE = { PLACSP: 'placsp', AGREGADAS: 'placsp_agregadas', TED: 'ted_ue' };
const DIA_MS = 24 * 60 * 60 * 1000;
const MILLON = 1e6;

const fmt = n => n.toLocaleString('es-ES');
const meur = n => `${(n / MILLON).toLocaleString('es-ES', { maximumFractionDigits: 0 })} M€`;
const pct = (a, b) => `${((a / b) * 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`;
const titulo = t => console.log(`\n${'═'.repeat(70)}\n${t}\n${'═'.repeat(70)}`);
const linea = (etiqueta, valor) => console.log(`  ${etiqueta.padEnd(58)} ${valor}`);
const suma = (lista, f) => lista.reduce((t, c) => t + (f(c) || 0), 0);

/** Recuento por clave, ordenado de mayor a menor */
function contar(lista, clave) {
  const m = new Map();
  for (const x of lista) { const k = clave(x); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}
const verRecuento = (etiqueta, lista, clave) =>
  linea(etiqueta, contar(lista, clave).map(([k, n]) => `${k}: ${fmt(n)}`).join(' · '));

/** Percentil por rango más cercano (nearest-rank): valor en la posición ceil(p·n) */
function percentil(ordenados, p) {
  return ordenados[Math.max(0, Math.ceil(p * ordenados.length) - 1)];
}

/** Ejemplo identificable sin datos personales */
const ejemplo = c => `${c.id} | ${c.expediente} | ${c.organismo} | ${c.fecha_publicacion} | ${c.fuente}`;

/** Minúsculas y espacios colapsados */
const normalizarBasico = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Además sin tildes ni puntuación */
const normalizarFuerte = s => normalizarBasico((s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-zA-Z0-9\s]/g, ' '));
/** Además decodifica las entidades HTML que deja la fuente (ver A3) */
const decodificarEntidades = s => (s || '')
  .replace(/&' \|\| 'nbsp;/g, ' ') // artefacto de la fuente: «&nbsp;» partido como en SQL
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const host = url => { try { return new URL(url).host; } catch { return '(sin url)'; } };

/** Enmascara un NIF de persona física: solo los 3 últimos caracteres */
const enmascarar = nif => `${'*'.repeat(Math.max(0, nif.length - 3))}${nif.slice(-3)}`;

// ─────────────────────────────────────────────────────────────────────────────
// 0. Identidad: id = sha1(claveContrato).slice(0, 12) (scripts/lib/clave-contrato.js)
// ─────────────────────────────────────────────────────────────────────────────

const claveContrato = c => (c.url_origen ? `URL:${c.url_origen}` : `EXP:${c.expediente || ''}|${c.organismo || ''}`);
const idDe = c => crypto.createHash('sha1').update(claveContrato(c)).digest('hex').substring(0, 12);

titulo('0. Conjunto e identidad');
linea('Contratos', fmt(contratos.length));
verRecuento('Por fuente', contratos, c => c.fuente);
linea('id = sha1(claveContrato)[0..12]', `${fmt(contratos.filter(c => idDe(c) === c.id).length)} de ${fmt(contratos.length)}`);
linea('Contratos sin url_origen', fmt(contratos.filter(c => !c.url_origen).length));

// ─────────────────────────────────────────────────────────────────────────────
// A2. Duplicados: mismo organismo + expediente
// ─────────────────────────────────────────────────────────────────────────────

titulo('A2. Grupos con el mismo organismo y expediente');
const porExpediente = new Map();
for (const c of contratos) {
  if (!c.expediente || !c.organismo) continue;
  const k = `${c.organismo}|${c.expediente}`;
  if (!porExpediente.has(k)) porExpediente.set(k, []);
  porExpediente.get(k).push(c);
}
const grupos = [...porExpediente.values()].filter(g => g.length > 1);
linea('Grupos (registros)', `${fmt(grupos.length)} (${fmt(suma(grupos, g => g.length))})`);

const mismoValor = (g, f) => new Set(g.map(f)).size === 1;
const variantesObjeto = [
  ['minúsculas + espacios', normalizarBasico],
  ['+ sin tildes ni puntuación', normalizarFuerte],
  ['+ entidades HTML decodificadas', s => normalizarFuerte(decodificarEntidades(s))],
];
for (const [nombre, f] of variantesObjeto) {
  linea(`Mismo objeto (${nombre})`, fmt(grupos.filter(g => mismoValor(g, c => f(c.objeto))).length));
}
const gruposObjeto = grupos.filter(g => mismoValor(g, c => normalizarBasico(c.objeto)));
const gruposObjetoFuerte = grupos.filter(g => mismoValor(g, c => normalizarFuerte(decodificarEntidades(c.objeto))));
const soloFuerte = gruposObjetoFuerte.filter(g => !gruposObjeto.includes(g));
for (const g of soloFuerte.slice(0, 3)) {
  linea('  Ej. solo iguales sin tildes/puntuación', g.map(c => c.id).join(' / '));
}

const G = gruposObjeto;
const anio = c => Number((c.fecha_publicacion || '').substring(0, 4));
verRecuento('Tamaño de grupo (mismo objeto)', G, g => g.length);
verRecuento('Fuentes del grupo', G, g => [...new Set(g.map(c => c.fuente))].sort().join('+'));
verRecuento('Diferencia de años (máx − mín)', G, g => Math.max(...g.map(anio)) - Math.min(...g.map(anio)));
linea('Mismo importe', fmt(G.filter(g => mismoValor(g, c => c.importe)).length));
linea('Mismo adjudicatario (o mismo NIF)', fmt(G.filter(g =>
  mismoValor(g, c => c.nif_adjudicatario || normalizarFuerte(c.adjudicatario))).length));
linea('Mismo url_origen', fmt(G.filter(g => mismoValor(g, c => c.url_origen)).length));
linea('Estados distintos', fmt(G.filter(g => !mismoValor(g, c => c.estado)).length));
verRecuento('Combinación de hosts de url_origen', G, g => g.map(c => host(c.url_origen)).sort().join(' + '));
const misma = G.filter(g => mismoValor(g, c => c.importe) && g.length === 2);
for (const expediente of ['A/SER-013107/2019', 'ECON/000131/2019', 'A/GSP-019474/2017']) {
  const g = G.find(x => x[0].expediente === expediente);
  if (!g) continue;
  console.log(`  Ejemplo ${expediente}:`);
  for (const c of g) console.log(`    ${ejemplo(c)} | importe ${c.importe} | ${c.estado} | ${host(c.url_origen)}`);
}
linea('Grupos de 2 con mismo importe', fmt(misma.length));
// Grupos con distinto objeto: ¿expediente reutilizado?
const distintoObjeto = grupos.filter(g => !gruposObjetoFuerte.includes(g));
linea('Grupos con objeto distinto (aun normalizando)', fmt(distintoObjeto.length));
verRecuento('  … sus fuentes', distintoObjeto, g => [...new Set(g.map(c => c.fuente))].sort().join('+'));

// ─────────────────────────────────────────────────────────────────────────────
// A4. Fecha de publicación en PLACSP
// ─────────────────────────────────────────────────────────────────────────────

titulo('A4. Fecha de publicación frente a adjudicación y actualización');
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const dias = (a, b) => Math.round((new Date(a) - new Date(b)) / DIA_MS);
/** Día siguiente a la última carga de develop (017cb6b, 02-11-2026) */
const VERSION_POSTERIOR_A = '2026-11-03';
/** Tramo de la diferencia entre fecha_publicacion y el día UTC de fecha_actualizacion */
function tramoDiferencia(c) {
  const d = dias(c.fecha_publicacion, c.fecha_actualizacion.substring(0, 10));
  if (d === 1) return '+1 día (00:00–02:00 hora de Madrid)';
  if (d < 0) return 'anterior';
  return `otra (${d})`;
}
for (const fuente of [FUENTE.PLACSP, FUENTE.AGREGADAS, FUENTE.TED]) {
  const deFuente = contratos.filter(c => c.fuente === fuente);
  const ambas = deFuente.filter(c => FECHA.test(c.fecha_publicacion || '') && FECHA.test(c.fecha_adjudicacion || ''));
  const adjAntes = ambas.filter(c => c.fecha_adjudicacion < c.fecha_publicacion);
  const difs = adjAntes.map(c => dias(c.fecha_publicacion, c.fecha_adjudicacion)).sort((a, b) => a - b);
  console.log(`  [${fuente}]`);
  linea('  Contratos', fmt(deFuente.length));
  linea('  Con fecha de publicación y de adjudicación', fmt(ambas.length));
  linea('  Adjudicación anterior a la publicación', `${fmt(adjAntes.length)} (${pct(adjAntes.length, ambas.length || 1)})`);
  if (difs.length) {
    linea('  … días: mediana / p90 (nearest-rank)', `${percentil(difs, 0.5)} / ${percentil(difs, 0.9)}`);
  }
  const conAct = deFuente.filter(c => c.fecha_publicacion && c.fecha_actualizacion);
  const igualDia = conAct.filter(c => c.fecha_actualizacion.substring(0, 10) === c.fecha_publicacion);
  linea('  fecha_publicacion = día de fecha_actualizacion', `${fmt(igualDia.length)} de ${fmt(conAct.length)} (${pct(igualDia.length, conAct.length || 1)})`);
  const distintas = conAct.filter(c => c.fecha_actualizacion.substring(0, 10) !== c.fecha_publicacion);
  verRecuento('  … las distintas: publicación respecto al día UTC de actualización', distintas, tramoDiferencia);
  // Las que ya tienen la fecha del primer anuncio (anterior a la última modificación)
  const anteriores = distintas.filter(c => dias(c.fecha_publicacion, c.fecha_actualizacion.substring(0, 10)) < 0);
  const anterioresConAdj = anteriores.filter(c => FECHA.test(c.fecha_adjudicacion || ''));
  linea('  … anteriores con fecha de adjudicación', fmt(anterioresConAdj.length));
  linea('  … … de ellas, adjudicación anterior a la publicación', fmt(anterioresConAdj.filter(c => c.fecha_adjudicacion < c.fecha_publicacion).length));
  if (anterioresConAdj.length) {
    const d = anterioresConAdj.map(c => dias(c.fecha_adjudicacion, c.fecha_publicacion)).sort((a, b) => a - b);
    linea('  … … días de publicación a adjudicación: mediana / p90', `${percentil(d, 0.5)} / ${percentil(d, 0.9)}`);
  }
  // Versiones modificadas en origen después de la última carga de develop
  // (02-11-2026): en main solo pueden venir de cargas con el código de 8d41432
  const posteriores = conAct.filter(c => c.fecha_actualizacion >= VERSION_POSTERIOR_A);
  verRecuento(`  Versiones con fecha_actualizacion ≥ ${VERSION_POSTERIOR_A}`, posteriores,
    c => (c.fecha_actualizacion.substring(0, 10) === c.fecha_publicacion ? 'mismo día' : tramoDiferencia(c)));
  verRecuento('  Formato de fecha_actualizacion (longitud)', deFuente, c => (c.fecha_actualizacion || '').length);
  linea('  fecha_formalizacion rellena', fmt(deFuente.filter(c => c.fecha_formalizacion).length));
}
const placsp = contratos.filter(c => c.fuente === FUENTE.PLACSP);
const ambasP = placsp.filter(c => FECHA.test(c.fecha_publicacion || '') && FECHA.test(c.fecha_adjudicacion || ''));
const ejemplosA4 = ambasP.filter(c => dias(c.fecha_publicacion, c.fecha_adjudicacion) > 300).slice(0, 3);
for (const c of ejemplosA4) {
  linea('  Ej. PLACSP adj ≪ pub', `${ejemplo(c)} | adj ${c.fecha_adjudicacion} | act ${c.fecha_actualizacion}`);
}
// Fecha de actualización a las 00:00–02:00 hora peninsular: el día UTC es el anterior
const horaUTC = contratos.filter(c => (c.fecha_actualizacion || '').length > 10)
  .filter(c => c.fecha_actualizacion.substring(0, 10) !== c.fecha_publicacion);
linea('Con hora y día UTC ≠ fecha_publicacion (todas las fuentes)', fmt(horaUTC.length));
verRecuento('  … hora UTC de esas fechas_actualizacion', horaUTC, c => c.fecha_actualizacion.substring(11, 13));

// ─────────────────────────────────────────────────────────────────────────────
// A5. Estados incoherentes
// ─────────────────────────────────────────────────────────────────────────────

titulo('A5. Estados incoherentes');
const adjSin = contratos.filter(c => c.estado === 'adjudicado' && !c.adjudicatario);
linea('«adjudicado» sin adjudicatario', fmt(adjSin.length));
verRecuento('  … por fuente', adjSin, c => c.fuente);
verRecuento('  … por estado_xml', adjSin, c => c.estado_xml);
verRecuento('  … por año (fecha_publicacion)', adjSin, c => (c.fecha_publicacion || '').substring(0, 4));
verRecuento('  … con fecha_adjudicacion', adjSin, c => Boolean(c.fecha_adjudicacion));
verRecuento('  … con importe', adjSin, c => c.importe != null);
verRecuento('  … con detalle de lotes', adjSin, c => Boolean(c.lotes));
linea('  … con algún lote con adjudicatario (el primero no lo tiene)', fmt(adjSin.filter(c => c.lotes && c.lotes.some(l => l.adjudicatario)).length));
verRecuento('  … TED: con campo estado_xml', adjSin.filter(c => c.fuente === FUENTE.TED), c => 'estado_xml' in c);
for (const fuente of [FUENTE.TED, FUENTE.PLACSP, FUENTE.AGREGADAS]) {
  for (const c of adjSin.filter(x => x.fuente === fuente).slice(0, 2)) linea('  Ej.', ejemplo(c));
}
const evalCon = contratos.filter(c => c.estado === 'en_evaluacion' && c.adjudicatario);
linea('«en_evaluacion» con adjudicatario', fmt(evalCon.length));
verRecuento('  … por estado_xml', evalCon, c => c.estado_xml);
verRecuento('  … por fuente', evalCon, c => c.fuente);
verRecuento('  … con fecha_adjudicacion', evalCon, c => Boolean(c.fecha_adjudicacion));
verRecuento('  … con origen_campos', evalCon, c => (c.origen_campos ? Object.keys(c.origen_campos).sort().join(',') : '-'));
verRecuento('  … con estado_verificado_en', evalCon, c => Boolean(c.estado_verificado_en));
verRecuento('  … adjudicatario de una versión anterior (origen_campos)', evalCon, c => Boolean(c.origen_campos && c.origen_campos.adjudicatario));
for (const c of evalCon.slice(0, 3)) linea('  Ej.', `${ejemplo(c)} | adj ${c.fecha_adjudicacion} | act ${c.fecha_actualizacion}`);
verRecuento('Estados (todos)', contratos, c => c.estado);

// ─────────────────────────────────────────────────────────────────────────────
// A6. Importes
// ─────────────────────────────────────────────────────────────────────────────

titulo('A6. Importes');
const AM_OBJETO = /acuerdos? marco/;
const esAMObjeto = c => AM_OBJETO.test(normalizarFuerte(c.objeto));
const esAMProc = c => c.procedimiento === 'basado_acuerdo_marco';
const total = suma(contratos, c => c.importe);
linea('Importe total del conjunto', meur(total));

console.log('  a) Acuerdos marco');
const amObj = contratos.filter(esAMObjeto);
const amProc = contratos.filter(esAMProc);
const amUnion = contratos.filter(c => esAMObjeto(c) || esAMProc(c));
linea('  Por objeto («acuerdo(s) marco»)', `${fmt(amObj.length)} · ${meur(suma(amObj, c => c.importe))} · sin importe ${fmt(amObj.filter(c => c.importe == null).length)}`);
linea('  Por procedimiento basado_acuerdo_marco', `${fmt(amProc.length)} · ${meur(suma(amProc, c => c.importe))}`);
linea('  Ambos (intersección)', fmt(contratos.filter(c => esAMObjeto(c) && esAMProc(c)).length));
linea('  Unión', `${fmt(amUnion.length)} · ${meur(suma(amUnion, c => c.importe))} (${pct(suma(amUnion, c => c.importe), total)} del total)`);
const amObjNoBasado = amObj.filter(c => !esAMProc(c));
linea('  Por objeto y no «basado en» (el acuerdo en sí)', `${fmt(amObjNoBasado.length)} · ${meur(suma(amObjNoBasado, c => c.importe))}`);
for (const c of [...amObjNoBasado].sort((a, b) => (b.importe || 0) - (a.importe || 0)).slice(0, 3)) {
  linea('  Ej. mayores', `${ejemplo(c)} | ${meur(c.importe)} | lotes ${c.num_lotes ?? '-'}`);
}

console.log('  b) Importe por encima del doble del valor estimado');
const conVE = contratos.filter(c => c.importe != null && c.valor_estimado != null);
const mayor2 = conVE.filter(c => c.importe > 2 * c.valor_estimado);
linea('  Con importe y valor estimado', fmt(conVE.length));
linea('  importe > 2 × valor_estimado', `${fmt(mayor2.length)} · exceso ${meur(suma(mayor2, c => c.importe - c.valor_estimado))}`);
linea('  … con num_lotes > 1', fmt(mayor2.filter(c => (c.num_lotes || 0) > 1).length));
linea('  … con detalle de lotes', fmt(mayor2.filter(c => c.lotes).length));
verRecuento('  … por fuente', mayor2, c => c.fuente);
for (const umbral of [1, 100, 1000, 10000]) {
  const f = mayor2.filter(c => c.valor_estimado >= umbral);
  linea(`  … con valor_estimado ≥ ${fmt(umbral)} €`, `${fmt(f.length)} · exceso ${meur(suma(f, c => c.importe - c.valor_estimado))}`);
}
const VARIANTES_B = [
  ['importe ≥ 2 × valor_estimado', c => c.importe >= 2 * c.valor_estimado],
  ['importe_iva > 2 × valor_estimado', c => c.importe_iva != null && c.importe_iva > 2 * c.valor_estimado],
  ['importe > 2 × valor_estimado, sin num_lotes > 1', c => c.importe > 2 * c.valor_estimado && !((c.num_lotes || 0) > 1)],
  ['importe > 2 × valor_estimado, sin detalle de lotes', c => c.importe > 2 * c.valor_estimado && !c.lotes],
  ['importe > 2 × valor_estimado y valor_estimado > 0,01·importe', c => c.importe > 2 * c.valor_estimado && c.valor_estimado * 100 > c.importe],
  ['importe > 2 × valor_estimado y exceso ≥ 100.000 €', c => c.importe > 2 * c.valor_estimado && c.importe - c.valor_estimado >= 100000],
];
for (const [nombre, f] of VARIANTES_B) {
  const l = conVE.filter(f);
  linea(`  Variante: ${nombre}`, `${fmt(l.length)} · exceso ${meur(suma(l, c => c.importe - c.valor_estimado))}`);
}
for (const c of [...mayor2].sort((a, b) => b.importe / b.valor_estimado - a.importe / a.valor_estimado).slice(0, 3)) {
  linea('  Ej. ratio mayor', `${ejemplo(c)} | importe ${c.importe} | VE ${c.valor_estimado}`);
}
for (const c of [...mayor2].sort((a, b) => (b.importe - b.valor_estimado) - (a.importe - a.valor_estimado)).slice(0, 3)) {
  linea('  Ej. exceso mayor', `${ejemplo(c)} | importe ${meur(c.importe)} | VE ${meur(c.valor_estimado)} | lotes ${c.num_lotes ?? '-'}`);
}

console.log('  c) Importes de menos de 10 €');
const menos10 = contratos.filter(c => c.importe != null && c.importe < 10);
linea('  importe < 10 €', fmt(menos10.length));
verRecuento('  … por fuente', menos10, c => c.fuente);
verRecuento('  … por procedimiento', menos10, c => c.procedimiento);
verRecuento('  … con valor_estimado ≥ 1.000 €', menos10, c => (c.valor_estimado || 0) >= 1000);
linea('  … objeto con «precio unitario»/«precios unitarios»', fmt(menos10.filter(c => /precios? unitarios?/.test(normalizarFuerte(c.objeto))).length));
for (const c of [...menos10].sort((a, b) => a.importe - b.importe || a.id.localeCompare(b.id)).slice(0, 3)) {
  linea('  Ej.', `${ejemplo(c)} | importe ${c.importe} | VE ${c.valor_estimado}`);
}
const c7591 = contratos.find(c => c.id === '7591c110408e');
if (c7591) linea('  Ej. 7591c110408e', `${ejemplo(c7591)} | importe ${c7591.importe} | VE ${c7591.valor_estimado}`);

console.log('  d) Sin importe');
const sinImporte = contratos.filter(c => c.importe == null);
linea('  importe vacío', fmt(sinImporte.length));
verRecuento('  … por estado', sinImporte, c => c.estado);
verRecuento('  … por fuente', sinImporte, c => c.fuente);
linea('  … con valor_estimado', fmt(sinImporte.filter(c => c.valor_estimado != null).length));

console.log('  e) Importe con IVA');
const conIva = contratos.filter(c => c.importe != null && c.importe_iva != null);
const ivaMenor = conIva.filter(c => c.importe_iva < c.importe);
const ivaMenor09 = conIva.filter(c => c.importe_iva < c.importe * 0.9);
const ivaMayor = conIva.filter(c => c.importe_iva > c.importe * 1.25);
const ivaIgual = conIva.filter(c => c.importe_iva === c.importe);
linea('  Con importe e importe_iva', fmt(conIva.length));
linea('  importe_iva < importe', fmt(ivaMenor.length));
linea('  importe_iva < 0,9 × importe (criterio de validate.js)', fmt(ivaMenor09.length));
for (const c of ivaMenor) linea('  Ej.', `${ejemplo(c)} | importe ${c.importe} | iva ${c.importe_iva}`);
linea('  importe_iva > 1,25 × importe', fmt(ivaMayor.length));
verRecuento('  … por fuente', ivaMayor, c => c.fuente);
for (const c of [...ivaMayor].sort((a, b) => b.importe_iva / b.importe - a.importe_iva / a.importe).slice(0, 3)) {
  linea('  Ej.', `${ejemplo(c)} | importe ${c.importe} | iva ${c.importe_iva}`);
}
linea('  importe_iva == importe', fmt(ivaIgual.length));
verRecuento('  … por fuente', ivaIgual, c => c.fuente);
verRecuento('  … por tipo', ivaIgual, c => c.tipo);

// ─────────────────────────────────────────────────────────────────────────────
// B5. NIF de persona física y de relleno
// ─────────────────────────────────────────────────────────────────────────────

titulo('B5. NIF de persona física y de relleno');
const DNI = /^\d{8}[A-Z]$/;
const NIE = /^[XYZ]\d{7}[A-Z]$/;
const LETRAS_DNI = 'TRWAGMYFPDXBNJZSQVHLCKE';
const letraValida = nif => {
  const numero = NIE.test(nif) ? 'XYZ'.indexOf(nif[0]) + nif.slice(1, 8) : nif.slice(0, 8);
  return LETRAS_DNI[Number(numero) % 23] === nif.slice(-1);
};
const esRelleno = nif => /^[A-Z0-9]?(0{7,}|9{7,})[A-Z0-9]?$/.test(nif);
const esTachado = nif => (nif.match(/X/g) || []).length >= 2 && !NIE.test(nif);

/** Formas jurídicas de sociedad, sobre el nombre en mayúsculas sin tildes ni puntuación */
const FORMAS = {
  estrecha: /\b(S ?A|S ?L|S ?A ?U|S ?L ?U|S ?L ?L|S ?COOP)\b/,
  ampliada: /\b(S ?A|S ?L|S ?A ?U|S ?L ?U|S ?L ?L|S ?L ?P|S ?R ?L|S ?COOP|SOCIEDAD (ANONIMA|LIMITADA|COOPERATIVA))\b/,
};
const nombreForma = s => (s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

const conNif = contratos.filter(c => c.nif_adjudicatario);
const fisicas = conNif.filter(c => DNI.test(c.nif_adjudicatario) || NIE.test(c.nif_adjudicatario));
linea('Contratos con NIF', fmt(conNif.length));
linea('Persona física (DNI · NIE)', `${fmt(fisicas.length)} (${fmt(fisicas.filter(c => DNI.test(c.nif_adjudicatario)).length)} · ${fmt(fisicas.filter(c => NIE.test(c.nif_adjudicatario)).length)})`);
linea('  … NIF distintos', fmt(new Set(fisicas.map(c => c.nif_adjudicatario)).size));
linea('  … con letra de control válida', fmt(fisicas.filter(c => letraValida(c.nif_adjudicatario)).length));
for (const [nombre, re] of Object.entries(FORMAS)) {
  const soc = fisicas.filter(c => DNI.test(c.nif_adjudicatario) && re.test(nombreForma(c.adjudicatario)));
  linea(`Sociedad con NIF formato DNI (forma ${nombre})`, `${fmt(soc.length)} contratos · ${fmt(new Set(soc.map(c => c.nif_adjudicatario)).size)} NIF`);
}
const socAmpl = fisicas.filter(c => DNI.test(c.nif_adjudicatario) && FORMAS.ampliada.test(nombreForma(c.adjudicatario)));
const socNIE = fisicas.filter(c => NIE.test(c.nif_adjudicatario) && FORMAS.ampliada.test(nombreForma(c.adjudicatario)));
linea('Sociedad con NIF formato NIE (forma ampliada)', fmt(socNIE.length));
for (const c of socAmpl.slice(0, 4)) linea('  Ej.', `${c.id} | ${c.expediente} | ${c.organismo} | NIF ${enmascarar(c.nif_adjudicatario)}`);
const solo = socAmpl.filter(c => !FORMAS.estrecha.test(nombreForma(c.adjudicatario)));
linea('  … solo con la forma ampliada (ids)', solo.map(c => c.id).join(', ') || '—');

const relleno = conNif.filter(c => esRelleno(c.nif_adjudicatario) || esTachado(c.nif_adjudicatario));
linea('NIF de relleno o tachados (contratos)', fmt(relleno.length));
// Los tachados son DNI parciales: también se enmascaran
verRecuento('  … por valor', relleno, c => (esTachado(c.nif_adjudicatario) ? enmascarar(c.nif_adjudicatario) : c.nif_adjudicatario));
for (const nif of ['U00000000', 'A00000000', 'B00000000', 'G00000000']) {
  const l = relleno.filter(c => c.nif_adjudicatario === nif);
  const nombresLotes = new Set(l.flatMap(c => (c.lotes || []).filter(x => x.nif_adjudicatario === nif).map(x => nombreForma(x.adjudicatario))));
  linea(`  … ${nif}: organismos · entity_id · nombres distintos en lotes`,
    `${fmt(new Set(l.map(c => c.organismo)).size)} · ${[...new Set(l.map(c => c.entity_id))].join(',')} · ${fmt(nombresLotes.size)} · ${meur(suma(l, c => c.importe))}`);
}
for (const nif of ['A00000000', 'U00000000']) {
  const l = relleno.filter(c => c.nif_adjudicatario === nif);
  linea(`  … ${nif}: adjudicatarios distintos (tras resolve-entities)`, fmt(new Set(l.map(c => nombreForma(c.adjudicatario))).size));
  for (const c of l.slice(0, 2)) linea('    Ej.', ejemplo(c));
}
linea('Persona física con entity_id = NIF (se publica en la web)', fmt(fisicas.filter(c => c.entity_id === c.nif_adjudicatario).length));
```
