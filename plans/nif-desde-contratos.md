# Plan: Completar el NIF desde otros contratos del mismo adjudicatario

> **Estado:** propuesta, sin implementar. Este documento mide el problema,
> propone reglas y un diseño, y deja preguntas abiertas. **La decisión la toma
> el responsable del proyecto**; no se ha tocado código ni datos.
>
> **Fecha de las medidas:** 13 de diciembre de 2026, con un script de solo
> lectura (ver [Anexo](#anexo-script-de-medida)) sobre tres conjuntos de datos:
> los publicados en `main` a 30-11-2026 (commit `949df84`, el de las cifras
> 3.410 / 1.566 ya citadas en otros planes), los publicados en `main` a
> 07-12-2026 (`origin/main`, `7f53b6a`, los más recientes) y los de `develop`
> (último cambio de datos en `017cb6b`, carga del 02-11-2026).

Corresponde a la tarea pendiente del [roadmap](roadmap.md) (Fase 5e, ampliación
de cobertura): *"Completar el NIF desde otros contratos del mismo adjudicatario (sin
red)"*. Antecedentes: [Bloque G y "Alternativa sin red a evaluar"](mejora-cobertura-y-estados.md#bloque-g--enriquecimiento-de-nifs-reevaluado)
en `mejora-cobertura-y-estados.md`, la propuesta de `nif_fuente` en
[`mejora-calidad-datos.md`](mejora-calidad-datos.md) (secciones 5 y 8; ese
campo no existe en el código) y el [diseño de UTE](diseno-utes.md).

---

## 1. Contexto

- `nif_adjudicatario` solo llega de PLACSP: `scripts/parse.js`
  (`extraerAdjudicacion`, `cbc:ID` con `schemeName` NIF). TED no trae NIF
  (`scripts/transform.js`, `nif_adjudicatario: null`). `normalizarNIF`
  (`transform.js`) solo quita signos y exige 8–10 caracteres, y `validate.js`
  solo comprueba `NIF_REGEX = /^[A-Z0-9]{8,10}$/`: **nadie comprueba hoy el
  dígito o la letra de control**, ni distingue persona física de jurídica.
- `scripts/enrich-nif.js` (red: PLACSP + OpenCorporates) dio 0 aciertos en
  142 consultas, no tiene `--dry-run` y escribe el NIF sin marcar su origen.
- **La agrupación ya existe en `entity_id`.** `resolve-entities.js` construye
  el registro (`construirRegistro`) con todos los nombres vistos para cada NIF
  y, en `aplicarResolucion`, `EntityResolver.resolverEmpresa` busca por
  `claveEmpresa(adjudicatario)` cuando el contrato no trae NIF: si el nombre
  coincide con uno que tiene NIF, el contrato recibe `entity_id = ese NIF` (y
  su `adjudicatario` pasa al nombre canónico). El ranking agrupa por
  `entity_id` y muestra el NIF de la entidad
  (`src/web/js/ranking.js`, `construirRanking`).
- Lo que **no** tiene el NIF es el propio contrato: la ficha del explorador
  muestra "—" (`src/web/js/app.js`, modal), la búsqueda por NIF del explorador
  no encuentra esos contratos (busca en `c.nif_adjudicatario`), el CSV y la
  base SQLite (`import-db.js`) lo exportan vacío y `npm run completitud` lo
  cuenta como "sin NIF".

Por tanto, el valor real de la propuesta es **completar el campo del
contrato** (ficha, búsqueda, exportaciones, métrica de completitud), no
mejorar el ranking, que ya agrupa estos contratos (ver 2.4).

---

## 2. Cifras medidas

"Adjudicado" se define igual que `npm run completitud`
(`calcularAdjudicadosSinNif` de `scripts/lib/completitud.js`: tiene
`adjudicatario`); el script comprueba que sus totales coinciden con los de esa
función. "Cubrible" = contrato adjudicado sin NIF cuyo
`claveEmpresa(adjudicatario)` aparece en otros contratos con **exactamente un**
NIF; "ambiguo" = con más de un NIF; "sin coincidencia" = con ninguno.

### 2.1 Resumen

| Medida | main 30-11 (`949df84`) | **main 07-12 (`7f53b6a`)** | develop (datos 02-11) |
|---|---:|---:|---:|
| Contratos | 66.921 | **67.100** | 65.671 |
| Adjudicados | 58.088 | **58.257** | 56.894 |
| Adjudicados sin NIF | 3.410 (5,9 %) | **3.415 (5,9 %)** | 3.298 (5,8 %) |
| … de ellos con `es_ute` | 698 | **698** | 677 |
| Cubribles (nombre con un único NIF) | 1.566 (45,9 %) | **1.571 (46,0 %)** | 1.510 (45,8 %) |
| Ambiguos (nombre con >1 NIF) | 25 | **25** | 25 |
| Sin coincidencia | 1.819 | **1.819** | 1.763 |

Las cifras de `949df84` reproducen exactamente las ya citadas (3.410 de
58.088; 1.566 / 25 / 1.819; 11.010 nombres y 108 homónimos; 168 UTE
cubribles). Las de `main` a 07-12 son algo mayores porque incluyen la carga
semanal del 07-12-2026 (+179 contratos, +169 adjudicados, +5 sin NIF). Las de
`develop` son menores porque sus datos son de la carga del 02-11-2026. **En
adelante se usan las de `main` a 07-12**; las otras dos columnas se dan en la
tabla resumen de la sección 2.6.

### 2.2 Homónimos

| Medida | main 07-12 |
|---|---:|
| Nombres normalizados (`claveEmpresa`) con NIF | 11.020 |
| Nombres con más de un NIF distinto | 109 (1,0 %) |
| Contratos con NIF bajo esos nombres | 2.705 |

Composición de esos 109 nombres por tipo de NIF (exploración aparte, misma
fuente): 81 con dos o más NIF de persona jurídica, 9 con NIF de persona
jurídica y otro extranjero, 9 con **dos NIF de UTE distintos** (el mismo
nombre de UTE se reutiliza para UTE distintas), 7 que mezclan persona física y
jurídica, 1 con NIF de UTE y de empresa y 2 otros. En 26 de los 109 los NIF se
parecen tanto (mismo prefijo o uno contenido en otro) que apuntan a erratas en
origen.

### 2.3 Desglose de los cubribles (main 07-12, 1.571)

| Medida | Contratos | % |
|---|---:|---:|
| UTE por nombre (`detectarUTE(nombre, null)`) | 168 | 10,7 % |
| … con NIF candidato de UTE (`U…`) | 167 | 10,6 % |
| … con NIF candidato que **no** es de UTE (sería el de un miembro) | 1 | 0,1 % |
| UTE solo por el NIF candidato `U…` (el nombre no dice "UTE") | 179 | 11,4 % |
| NIF candidato `U…` en total | 346 | 22,0 % |
| Nombre sin forma jurídica ni palabra de organización | 283 | 18,0 % |
| … y NIF candidato de persona jurídica | 174 | 11,1 % |
| … y NIF candidato de persona física | 108 | 6,9 % |

**Tipo de NIF candidato y control** (comprobación del dígito/letra de control
implementada solo en el script de medida):

| Tipo de NIF | Cubribles | Control válido | Todos los contratos con NIF |
|---|---:|---:|---:|
| Persona jurídica (`A–W` + 7 dígitos + control) | 1.460 | 1.459 | 53.190 |
| DNI (8 dígitos + letra) | 106 | 106 | 1.451 |
| NIE (`X/Y/Z` + 7 dígitos + letra) | 3 | 3 | 55 |
| `K/L/M` | 0 | 0 | 0 |
| Otro (extranjero o no reconocible) | 2 | — | 146 |

**Soporte del NIF candidato** (contratos con ese nombre y ese NIF):

| Soporte | Cubribles |
|---|---:|
| 1 contrato | 356 |
| 2 contratos | 113 |
| 3–4 contratos | 184 |
| 5 o más | 918 |

Los 356 con un solo contrato fuente coinciden con los NIF que aparecen en un
único contrato de todo el conjunto: son los de más riesgo (una errata en ese
único contrato se propagaría).

**Señales de confianza** (algún contrato fuente con el mismo organismo, o con
fecha de adjudicación —o de publicación— a 365 días o menos):

| Señal | Cubribles |
|---|---:|
| Mismo organismo | 782 |
| Fecha cercana (≤ 365 días) | 1.146 |
| Ambas | 537 |
| Ninguna | 180 |

### 2.4 Relación con `entity_id`

| `entity_id` actual de los cubribles | main 30-11 | main 07-12 | develop |
|---|---:|---:|---:|
| Igual al NIF candidato | 1.566 | 1.571 | 1.510 |
| Clave provisional del nombre u otro valor | 0 | 0 | 0 |

**El 100 % de los cubribles ya tiene `entity_id` = NIF candidato**: es el
mismo cruce (`claveEmpresa` → NIF) que hace `resolverEmpresa`. El ranking no
cambiaría. También los 25 ambiguos tienen ya como `entity_id` uno de sus NIF:
`EntityResolver` indexa la clave del nombre y, si un nombre tiene varios NIF,
gana el último indexado, así que **hoy el ranking ya asigna esos 25 contratos a
uno de los NIF sin criterio** (ver sección 9, hallazgos colaterales).

### 2.5 Embudo de reglas de exclusión (main 07-12)

Reglas de la sección 3 aplicadas en orden; cada contrato cuenta en la primera
que le aplica.

| Regla | Excluidos | de ellos con NIF `U…` |
|---|---:|---:|
| Cubribles de partida | 1.571 | 346 |
| R2. UTE por nombre con NIF candidato que no es de UTE | 1 | 0 |
| R3. NIF candidato de persona física (DNI, NIE, K/L/M) | 109 | 0 |
| R4. NIF candidato no reconocible como NIF español | 2 | 0 |
| R5. Dígito/letra de control incorrecto | 1 | 0 |
| R6. Nombre sin forma jurídica ni palabra de organización | 174 | 164 |
| **Aceptados (todas las reglas)** | **1.284** | 182 |
| … con soporte mínimo de 2 contratos (R7 con `MIN_CONTRATOS_FUENTE = 2`) | 1.134 | |
| … sin aplicar R6 | 1.458 | |
| … de los aceptados, con NIF `U…` y mismo organismo que un contrato fuente | 156 | |

R6 casi solo excluye **UTE con NIF propio y nombre comercial** (164 de 174) y
un puñado de empresas con nombre de marca: una vez excluidos los NIF de
persona física por R3, el criterio por nombre apenas aporta protección y sí
quita casos legítimos. Ver pregunta P3.

Efecto sobre la métrica de completitud (main 07-12, 58.257 adjudicados):

| Escenario | Adjudicados sin NIF | % sin NIF |
|---|---:|---:|
| Hoy | 3.415 | 5,9 % |
| Reglas R1–R7 con soporte 1 (propuesta por defecto) | 2.131 | 3,7 % |
| Ídem con soporte mínimo 2 | 2.281 | 3,9 % |
| Sin R6 | 1.957 | 3,4 % |

### 2.6 Tabla comparativa de las tres fuentes de datos

| Medida | main 30-11 | main 07-12 | develop |
|---|---:|---:|---:|
| Nombres con NIF / con >1 NIF | 11.010 / 108 | 11.020 / 109 | 10.901 / 105 |
| Cubribles UTE por nombre (con NIF U / no U) | 168 (167 / 1) | 168 (167 / 1) | 166 (165 / 1) |
| Cubribles con NIF candidato U | 346 | 346 | 339 |
| Cubribles sin forma reconocible | 282 | 283 | 262 |
| Cubribles con NIF de persona física (DNI+NIE) | 108 | 109 | 94 |
| Cubribles con control inválido / no reconocible | 1 / 2 | 1 / 2 | 1 / 1 |
| Cubribles con soporte de 1 contrato | 355 | 356 | 348 |
| Cubribles con mismo organismo / fecha cercana / ninguna | 780 / 1.142 / 180 | 782 / 1.146 / 180 | 744 / 1.107 / 172 |
| Aceptados (R1–R7, soporte 1) | 1.280 | 1.284 | 1.244 |
| Aceptados con soporte 2 | 1.130 | 1.134 | 1.091 |
| Aceptados sin R6 | 1.454 | 1.458 | 1.413 |
| Sin coincidencia: UTE por nombre / sin forma | 515 / 476 | 515 / 476 | 496 / 456 |

Dato aparte: solo 3–4 contratos sin NIF tienen un lote (`lotes[]`) del mismo
adjudicatario que sí trae NIF; no merece una regla propia.

---

## 3. Reglas de inclusión y exclusión

Se rellena `nif_adjudicatario` **solo** si el contrato es adjudicado, no tiene
NIF declarado y pasa todas estas reglas. Las reglas son una lista de objetos
`{ id, descripcion, aplica(candidato) }` recorrida en orden (como
`LIMPIEZAS_NOMBRE_UTE` o `REGLAS_CATEGORIA` en `entity-resolver.js`), sin
`if/else` encadenados; la primera que aplica da el motivo de exclusión, que se
cuenta en el informe.

| Id | Regla | Motivo |
|---|---|---|
| R1 | El nombre normalizado (`claveEmpresa`) tiene **exactamente un** NIF entre los contratos con NIF **declarado** | Homónimos: con más de un NIF no hay forma de elegir. Los NIF inferidos no cuentan como fuente (no hay encadenamiento). |
| R2 | Si el nombre es de UTE (`detectarUTE(nombre, null).esUte`), el NIF candidato tiene que ser de UTE (`U…`) | El NIF de una UTE no es el de sus miembros ([diseño de UTE](diseno-utes.md)). |
| R3 | El NIF candidato no puede ser de persona física (DNI, NIE `X/Y/Z`, `K/L/M`) | Protección de datos (sección 4). |
| R4 | El NIF candidato tiene que ser un NIF español reconocible | Los extranjeros no se pueden validar. |
| R5 | El dígito o letra de control del NIF candidato tiene que ser correcto | Evita propagar erratas de origen. |
| R6 | El nombre tiene forma jurídica o palabra de organización (lista configurable) | Señal de persona física por el nombre; con R3 apenas aporta (ver 2.5 y P3). |
| R7 | El par (nombre, NIF) aparece en al menos `MIN_CONTRATOS_FUENTE` contratos | Riesgo de errata en un único contrato fuente (P4). |

Configuración (constantes con nombre, en un único sitio):

- `TIPOS_NIF`: array de `{ tipo, personaFisica, patron, controlValido }`
  (persona jurídica, DNI, NIE, K/L/M), con el cálculo del control: letra del
  DNI (`TRWAGMYFPDXBNJZSQVHLCKE`, resto de 23; en el NIE, `X/Y/Z` → `0/1/2`; en
  K/L/M, sobre los 7 dígitos) y control de persona jurídica (suma de pares y
  dobles de impares, `JABCDEFGHI` si es letra). El tipo de UTE se deriva de
  `detectarUTE`, que es la fuente única del patrón `U…` (hoy `PATRON_NIF_UTE`
  no se exporta; se propone exportar una función `esNifDeUte(nif)` en
  `entity-resolver.js` en vez de duplicar la expresión regular).
- `FORMAS_JURIDICAS` (S.L., S.L.U., S.L.L., S.L.P., S.L.N.E., S.A., S.A.U.,
  S.A.L., S. Coop., S.C., S.C.P., C.B., S.A.T., A.I.E., UTE, y extranjeras:
  Ltd, Limited, LLC, Inc, PLC, GmbH, AG, KG, B.V., N.V., S.R.L., S.p.A., SAS,
  SARL, SPRL, Lda, AB, Oy…) y `PALABRAS_ORGANIZACION` (Fundación, Asociación,
  Federación, Cooperativa, Mutua, Sociedad, Universidad, Ayuntamiento,
  Consorcio, Colegio, Instituto, Hospital, Grupo, Servicios…). El nombre se
  trocea en palabras sin tildes y se unen las letras sueltas ("S. L. U." →
  `slu`). **No** se usa `claveEmpresa` para esto porque pega la forma al
  nombre cuando no hay espacio: `claveEmpresa("HARTFORD,S.L.")` →
  `"hartfordsl"`.
- `MIN_CONTRATOS_FUENTE` (propuesta: 1; ver P4).

---

## 4. Protección de datos

- El NIF de un empresario individual es su DNI o NIE: **dato personal** (RGPD,
  art. 4.1). PLACSP lo publica con base en la normativa de contratación y
  transparencia, y el proyecto lo reutiliza tal cual (hoy hay 1.451 contratos
  con NIF de forma DNI y 55 con NIE en `main`).
- Deducir ese NIF y asociarlo nosotros a contratos donde el órgano de
  contratación **no** lo publicó es un tratamiento nuevo, con un riesgo de
  error (homónimos: dos personas con el mismo nombre) que en personas físicas
  es mucho mayor que en sociedades, y choca con el [PRD](PRD.md) (sección 14,
  "Fuera de alcance": *almacenamiento de datos personales* y *modificación o
  interpretación editorial de los datos*).
- Además no hace falta: el ranking ya agrupa por `entity_id`
  (minimización de datos, RGPD art. 5.1.c).
- **Regla propuesta, conservadora: no inferir nunca un NIF con forma de DNI,
  NIE o K/L/M (R3).** Con ella se excluyen 109 contratos (main 07-12). R6
  queda como defensa adicional configurable.
- Observación (fuera del alcance de esta tarea, pero relacionada): para esos
  mismos 109 contratos, `entity_id` **ya contiene el DNI/NIE deducido por
  nombre**, y `entity_id` se publica en los JSON de la web. Es decir, la
  asociación que R3 prohíbe ya ocurre hoy de forma implícita. Ver P2.

No es asesoramiento jurídico: si el responsable quiere ir más allá de la regla
conservadora, conviene consultarlo antes.

---

## 5. Marcado del origen y reversibilidad

### 5.1 Opción recomendada: `nif_adjudicatario` + `origen_campos`

El NIF inferido se escribe en `nif_adjudicatario` y se anota en
`origen_campos` (`CAMPO_ORIGEN` de `scripts/lib/integrar-lote.js`), con el
formato existente `{ fuente, fecha_actualizacion }` más el contrato fuente:

```json
"nif_adjudicatario": "B12345674",
"origen_campos": {
  "nif_adjudicatario": {
    "fuente": "inferido_otros_contratos",
    "fecha_actualizacion": "<fecha_actualizacion del contrato fuente>",
    "desde": "<id del contrato fuente>"
  }
}
```

- `desde`: entre los contratos fuente, el de `fecha_actualizacion` más
  reciente y, a igualdad, el de menor `id` (determinista: dos ejecuciones dan
  lo mismo).
- Nueva constante en `scripts/lib/fuentes.js`, **separada de `FUENTE`** para
  que no pase a ser una `fuente` válida de contrato (`FUENTES_VALIDAS` se
  deriva de `FUENTE` y no cambia):
  `export const ORIGEN_INFERIDO = Object.freeze({ OTROS_CONTRATOS: 'inferido_otros_contratos' });`
  y en `PRIORIDAD_FUENTE` `[ORIGEN_INFERIDO.OTROS_CONTRATOS]: 0` (por debajo de
  TED = 1 y PLACSP = 2).

**Por qué hace falta la prioridad.** `fusionarContrato` llama a `prioridadDe`
con la fuente anotada en `origen_campos`, y `prioridadDe` lanza un error con
una fuente desconocida (lo comprueba `_qa-almacen.js`). Con prioridad 0:

| Caso en la carga semanal (`transform.js` → `integrarLote`) | Resultado |
|---|---|
| Llega una versión PLACSP sin NIF | Se conserva el inferido, con su anotación (nunca se sustituye por vacío). |
| Llega una versión PLACSP con NIF | Gana el declarado (prioridad 2 > 0) y desaparece la anotación. |
| Llega una versión TED | TED no trae NIF: se conserva el inferido. |

Sin la anotación, el NIF inferido pasaría por declarado por PLACSP en la
siguiente fusión ("blanqueo"): por eso la anotación es obligatoria y
`validate.js` debe comprobarla (sección 6).

**Reversibilidad.** Todos los inferidos se localizan por
`origen_campos.nif_adjudicatario.fuente === ORIGEN_INFERIDO.OTROS_CONTRATOS`.
Quitarlos = poner `nif_adjudicatario` a `null` y borrar esa entrada (y
`origen_campos` si queda vacío). Cada ejecución **empieza quitando todos los
inferidos y los recalcula** solo desde NIF declarados: así, si un nombre pasa
a tener dos NIF (aparece un homónimo) o PLACSP publica el NIF real, la
inferencia anterior se corrige sola, y no hay encadenamiento de inferencias.

Consecuencias que hay que cubrir (si no, el marcado se pierde fuera del JSON):

- `import-db.js` no copia `origen_campos`: añadir una columna `nif_origen`
  (`NULL` = declarado). La base se reconstruye desde cero en cada ETL, así que
  no hace falta migración.
- Web: en la ficha del contrato, junto al NIF, el texto "deducido de otros
  contratos del mismo adjudicatario" (clave i18n nueva). La búsqueda por NIF
  funcionará sin cambios.
- `completitud.js`: contar aparte "con NIF inferido", para que la métrica no
  oculte que no es un NIF declarado.
- `es_ute`: `marcarUTE` usa el NIF, así que un NIF `U…` inferido marcará como
  UTE contratos cuyo nombre no lo dice (15 con las reglas por defecto; hasta
  179 sin R6). Es correcto, pero cambia el filtro de UTE de la web.

### 5.2 Alternativa: campo derivado aparte

`nif_inferido` (+ `nif_inferido_desde`) como campo derivado, añadido a
`CAMPOS_DERIVADOS` de `integrar-lote.js`, sin tocar `nif_adjudicatario` ni
las prioridades. Es más fácil de revertir (borrar el campo) y nunca se mezcla
con el dato oficial, pero obliga a que la ficha, la búsqueda, el CSV, SQLite y
la completitud lean dos campos. Ver P1.

### 5.3 Alternativa sin tocar datos

Mostrar en la ficha el NIF de la entidad (`entity_id`) cuando el contrato no
lo trae. No toca el pipeline, pero hereda el problema de los ambiguos
(`entity_id` elegido sin criterio) y el de personas físicas (sección 4), y no
llega a CSV ni SQLite. No se recomienda.

---

## 6. Diseño propuesto (opción 5.1)

Cambios mínimos, reutilizando lo existente (`claveEmpresa`, `detectarUTE`,
`leerContratos`/`guardarContratos`, `opcion`/`leerConfirmacion`,
`esVacio`, `CAMPO_ORIGEN`, `CAMPO_ADJUDICACION`).

| Archivo | Cambio |
|---|---|
| `scripts/lib/nif.js` (nuevo) | `TIPOS_NIF`, `tipoDeNif(nif)`, `controlValido(nif)`. Puras; reutilizables más adelante por `validate.js` (no se cambia `NIF_REGEX` en esta tarea). |
| `scripts/lib/inferir-nif.js` (nuevo) | Puras, sin E/S: `quitarNifInferidos(contratos)`, `indiceNifPorNombre(contratos)` (solo NIF declarados), `REGLAS_EXCLUSION` (R2–R7 como array), `inferirNif(contratos, opciones)` → `{ contratos, resumen }` con añadidos, quitados, cambiados y excluidos por regla. Idempotente. |
| `scripts/lib/entity-resolver.js` | Exportar `esNifDeUte(nif)` (envuelve `PATRON_NIF_UTE`) para no duplicar el patrón. |
| `scripts/lib/fuentes.js` | `ORIGEN_INFERIDO` y su prioridad 0 (5.1). |
| `scripts/lib/almacen-contratos.js` | `TIPO_CARGA.INFERENCIA_NIF = 'inferencia_nif'` para el registro de cargas. |
| `scripts/inferir-nif.js` (nuevo, `npm run inferir:nif`) | CLI. Por defecto **simula** (equivale a `--dry-run`): imprime el informe (las tablas de la sección 2, que sustituyen al script de medida) y el número N de contratos cuyo `nif_adjudicatario` cambiaría. Solo escribe con `--confirmar=N` exacto (`leerConfirmacion`), en la copia de trabajo (`guardarContratos` con la entrada de carga). `--quitar` quita todos los inferidos con la misma confirmación. Se publica con `npm run validate && npm run publicar`, como `eliminar-contratos.js`. |
| `scripts/validate.js` | Error si `origen_campos.*.fuente` no es una fuente o un origen conocido; para los NIF inferidos, error si falta `desde`, si el contrato `desde` no existe, si su NIF no coincide o si ese NIF es a su vez inferido. |
| `scripts/lib/completitud.js` + `completitud.js` | Contar "con NIF inferido" aparte. |
| `scripts/import-db.js` | Columna `nif_origen`. |
| `src/web/js/app.js` + i18n | Marca en la ficha. |

**Lugar en el pipeline.** Después de `resolve` (que canoniza `adjudicatario`:
las medidas están hechas sobre datos ya resueltos) y antes de `import-db` y
`validate`. `resolve-entities.js` vuelve a ejecutar `marcarUTE` en cada carga,
así que `es_ute` queda coherente con el NIF inferido a partir de la siguiente
ejecución; si se quiere coherente en la misma, `inferir-nif.js` llama también
a `marcarUTE` sobre los contratos que cambie. Primera fase: ejecución manual.
Integrarlo en el flujo semanal de GitHub Actions es una decisión aparte (P5).

**Interacción con `entities.json`.** `construirRegistro` agrupa nombres por
NIF usando todos los contratos con NIF, incluidos los inferidos. No añade
información nueva (esos nombres ya casaban por clave), pero el registro es
acumulativo: quitar los inferidos no quita esos alias. Es inocuo; se anota
para que nadie lo tome por un efecto inesperado.

---

## 7. Tests (`scripts/_qa-inferir-nif.js`, con `scripts/lib/qa.js`)

Los descubre `npm test` (`ejecutar-tests.js`, prefijo `_qa-`).

- `tipoDeNif` y `controlValido`: CIF válido/erróneo (dígito y letra), DNI,
  NIE `X/Y/Z`, `K/L/M`, `U…`, extranjero.
- Nombre con un único NIF declarado → se infiere, con `origen_campos`
  completo y `desde` determinista.
- Nombre con dos NIF → no se infiere (R1).
- UTE por nombre con NIF de empresa → no (R2); con NIF `U…` → sí.
- NIF candidato DNI / NIE → no (R3); extranjero → no (R4); control erróneo
  → no (R5); nombre sin forma → según configuración (R6); soporte por debajo
  del mínimo → no (R7).
- Contrato con NIF declarado: no se toca nunca.
- Un NIF inferido no sirve de fuente para otro (sin encadenamiento).
- Idempotencia: dos ejecuciones seguidas → la segunda no cambia nada.
- Autocorrección: si aparece un contrato con el mismo nombre y otro NIF, la
  inferencia anterior se quita.
- `quitarNifInferidos` quita todos los inferidos y solo ellos.
- En `_qa-almacen.js`: una versión PLACSP sin NIF conserva el inferido y su
  anotación; una versión PLACSP con NIF lo sustituye y borra la anotación;
  `prioridadDe(ORIGEN_INFERIDO.OTROS_CONTRATOS)` es la menor.
- En `_qa-completitud.js`: el recuento de inferidos.
- CLI: sin `--confirmar` no escribe; con un N distinto, error y no escribe.

---

## 8. Riesgos

| Riesgo | Medida / mitigación |
|---|---|
| Homónimos (dos empresas con el mismo nombre normalizado) | R1 descarta los 109 nombres ya ambiguos. Queda el riesgo de un homónimo que aún no ha aparecido con NIF: lo corrige la recomputación en cuanto aparece. |
| Errata en el NIF del contrato fuente | R5 (control) y R7 (soporte). 356 cubribles dependen de un único contrato fuente. |
| Personas físicas | R3 (y R6 opcional). |
| UTE con nombre reutilizado | 9 nombres de UTE ya tienen dos NIF `U…` distintos. R1 los descarta; para el resto, 156 de 182 UTE aceptadas comparten organismo con el contrato fuente (posible regla extra, P3). |
| Blanqueo del NIF inferido como declarado | Anotación obligatoria en `origen_campos` + comprobación en `validate.js`. |
| Pérdida del marcado fuera del JSON | Columna `nif_origen` en SQLite y marca en la web. |
| Expectativa de mejora del ranking | No la hay: el 100 % de los cubribles ya tiene `entity_id` = NIF. |

---

## 9. Hallazgos colaterales (no se tocan en esta tarea)

- **Ambiguos en `entity_id`.** `EntityResolver` indexa `claveEmpresa` → NIF y,
  con varios NIF para un nombre, se queda el último: los 25 contratos ambiguos
  (y los de esos 109 nombres sin NIF) quedan agrupados en el ranking bajo un
  NIF elegido sin criterio.
- **`entity_id` con DNI deducido**: 109 contratos sin NIF declarado ya tienen
  como `entity_id` un DNI/NIE deducido por nombre, y se publica (sección 4).
- **`claveEmpresa` y la coma pegada**: `"HARTFORD,S.L."` y `"HARTFORD, S.L."`
  dan claves distintas (`hartfordsl` / `hartford sl`), lo que deja sin casar
  algunos nombres.
- **`enrich-nif.js`** escribe NIF sin anotar su origen ni pedir confirmación;
  si se reactivase, debería usar el mismo mecanismo de 5.1 con su propio
  origen.

---

## 10. Preguntas pendientes para el responsable

1. **¿Merece la pena?** El ranking ya agrupa estos contratos; lo que se gana es
   el NIF en la ficha, la búsqueda por NIF, el CSV/SQLite y la métrica (de
   5,9 % a 3,7 % sin NIF). Si sí: ¿opción 5.1 (`nif_adjudicatario` +
   `origen_campos`, recomendada) o 5.2 (campo `nif_inferido` aparte)? ¿Es
   compatible con "no modificación editorial de los datos" del PRD si se marca
   en la web?
2. **Personas físicas.** ¿Se confirma la regla conservadora (no inferir nunca
   DNI/NIE/K-L-M)? ¿Se abre una tarea aparte para el `entity_id` que ya
   contiene DNI deducidos (109 contratos) y, en general, para el tratamiento
   de los 1.506 NIF de persona física que se republican desde PLACSP?
3. **R6 y UTE.** ¿Se mantiene la regla de nombre sin forma (1.284 aceptados)
   o se aplica solo cuando el NIF no es de persona jurídica (1.458)? Para UTE,
   ¿se exige además el mismo organismo que el contrato fuente?
4. **Soporte mínimo.** ¿Basta un contrato fuente con control válido
   (`MIN_CONTRATOS_FUENTE = 1`, 1.284) o se exigen dos (1.134)?
5. **Ejecución.** ¿Solo manual con `--confirmar=N`, o, tras una primera
   revisión, como paso del flujo semanal (después de `resolve`) para que la
   recomputación corrija homónimos nuevos? En ese caso, ¿la confirmación en CI
   se toma del propio informe, como hace `publicar` con el total validado?

---

## Anexo: script de medida

El script de medida es de **solo lectura** y no está en el repo:
`/tmp/claude-0/s/308563623836/scratchpad/nif/medir-nif.mjs` (scratchpad de la
sesión, puede borrarse). Importa, sin copiarlas, `claveEmpresa` y
`detectarUTE` (`entity-resolver.js`), `calcularAdjudicadosSinNif`,
`CAMPO_ADJUDICACION` y los formateadores (`completitud.js`), `esVacio`
(`integrar-lote.js`), `leerContratosDe`/`leerIndice` (`almacen-contratos.js`)
y `opcion` (`argumentos.js`). Lee los datos con `git show` o de una carpeta y
solo escribe en la salida estándar.

```bash
# Datos publicados en main (los más recientes)
node medir-nif.mjs --ref=origin/main
# Datos de main a 30-11-2026 (cifras 3.410 / 1.566)
node medir-nif.mjs --ref=949df84
# Datos de develop (carpeta del worktree)
node medir-nif.mjs --dir=data/processed/contratos
# --repo=RUTA si el repo no está en la ruta por defecto
```

Contiene, solo para medir, `TIPOS_NIF` con el cálculo del control,
`FORMAS_JURIDICAS`, `PALABRAS_ORGANIZACION`, los tramos de soporte, la ventana
de fecha (365 días) y el embudo de reglas R2–R6 como array. Tiene además
`--muestras=N`, que imprime nombres excluidos por R6 para afinar las listas
(solo para la terminal: pueden ser nombres de personas, no se copian aquí).

**Propuesta:** no añadirlo al repo tal cual. Su informe debería ser el modo
simulación de `scripts/inferir-nif.js` (sección 6), que reutilizaría
`lib/nif.js` y `lib/inferir-nif.js`; así la medida y la ejecución comparten la
misma lógica en vez de duplicarla.
