# Decisión Fase 6: Turso o JSON estático optimizado

> **Estado:** decidido: opción (b), JSON estático optimizado. El responsable del
> proyecto aprobó la recomendación de la §5. La decisión está registrada en el
> roadmap, `arquitectura.md` y el `PRD.md` (fase 6.0 de §7); las fases 6.1 a 6.4 y
> la parte de 6.5 que pedían las medidas están hechas ([#63](https://github.com/albus-quinctus/ContratosCAM/pull/63) y [#93](https://github.com/albus-quinctus/ContratosCAM/pull/93)). Turso queda aplazado (§6).
>
> **Fecha de las medidas:** 5 de diciembre de 2026, sobre los datos publicados en
> `main` (último cambio en `data/processed/contratos/`: 30-11-2026).

Corresponde a la tarea pendiente de la Fase 6 del [roadmap](roadmap.md):
*"Decidir si se migra a Turso o se mantiene el JSON estático por años"*.

---

## 1. Contexto

Los planes fijan cuándo pasar del JSON estático a Turso:

| Documento | Umbral | Situación hoy |
|---|---|---|
| [`PRD.md`](PRD.md) NF-10 | 50.000 contratos con JSON estático; Turso si supera 20 MB | 66.921 contratos; 2024, 2025 y 2026 superan 20 MB cada uno |
| [`arquitectura.md`](arquitectura.md) (Fase 1) | Suficiente hasta ~50.000 contratos (~25 MB de JSON comprimido) | 14,55 MB gzip **en total**; 8,15 MB gzip por visita |
| [`arquitectura.md`](arquitectura.md) (Fase 2) | Migrar cuando el JSON supere ~20 MB o haya varios años | Hay datos de 2016 a 2026 |
| [`roadmap.md`](roadmap.md) Fase 6 | Igual que arquitectura | Umbral superado: 2025 y 2026 pesan más de 20 MB cada uno |

Los umbrales **brutos** (número de contratos y MB sin comprimir) están superados.
El umbral **comprimido** (~25 MB) no. Pero el umbral que importa es lo que
descarga y procesa el navegador en cada visita, y eso depende de cómo se
reparten los ficheros, no solo del volumen total. Ninguno de los planes medía
eso.

La pregunta es si hace falta una base de datos en la nube o basta con publicar
mejor los mismos datos estáticos.

---

## 2. Situación actual (medida)

### 2.1 Volumen por año

Ficheros publicados en `data/processed/contratos/` (con indentación de 2
espacios). Medido con Node 22 (`zlib` gzip, nivel por defecto 6).

| Año | Contratos | Bruto | gzip |
|---|---:|---:|---:|
| 2026 | 20.345 | 30,14 MB | 4,62 MB |
| 2025 | 15.865 | 23,00 MB | 3,52 MB |
| 2024 | 14.488 | 20,71 MB | 3,12 MB |
| 2023 | 9.233 | 13,13 MB | 1,91 MB |
| 2022 | 3.162 | 4,52 MB | 0,66 MB |
| 2021 | 1.034 | 1,53 MB | 0,23 MB |
| 2020 | 833 | 1,20 MB | 0,17 MB |
| 2019 | 859 | 1,26 MB | 0,17 MB |
| 2018 | 432 | 0,63 MB | 0,08 MB |
| 2017 | 52 | 0,07 MB | 0,01 MB |
| 2016 | 617 | 0,69 MB | 0,06 MB |
| 0003 | 1 | 0,002 MB | 0,001 MB |
| **Total** | **66.921** | **96,89 MB** | **14,55 MB** |

Con brotli (suma por fichero) el total publicado sería ~7,9 MB. No se usa como
referencia porque GitHub Pages documenta la compresión gzip, no brotli (según
documentación; no medido sobre el sitio).

> El fichero `0003.json` contiene un contrato con `fecha_publicacion`
> `0003-03-30`: es un error de fecha que aparece en la web como un "año 0003".
> Queda fuera de esta decisión; se apunta para tratarlo aparte.

### 2.2 Qué descarga hoy una visita

`src/web/js/datos.js` carga `indice.json` y `meta.json` y, por defecto, los
**dos años más recientes** (`ANIOS_POR_DEFECTO = 2`). El resto se pide al marcar
años en el selector (`Promise.all`, caché por fichero). La web no usa sql.js:
sql.js solo está en `scripts/import-db.js`, y no incluye FTS5.

| Escenario | Bruto | gzip | `JSON.parse` (Node, contenedor) |
|---|---:|---:|---:|
| Visita por defecto (2025 + 2026) | 53,14 MB | 8,15 MB | 100–136 ms |
| Botón "Todos" (todos los años) | 96,89 MB | 14,55 MB | 184–281 ms |

- El parseo está medido en el portátil del contenedor. **En móvil no se ha
  medido**: hay que contar con que tarde varias veces más. Por eso uno de los
  primeros pasos (§7) es medirlo.
- Tiempo de descarga **calculado, no medido**: 8,15 MB son ~6,5 s a 10 Mbit/s
  reales y ~16 s a 4 Mbit/s.
- `build-web.js` también publica `entities.json` (1.880.353 B; 353.670 B en
  gzip), `nif-cache.json` (24.880 B) y `meta.json` (146 B). La web **no usa**
  `entities.json` ni `nif-cache.json` (no aparecen en `src/web/`): no cuentan
  en la visita, solo ocupan sitio publicado.

### 2.3 Qué campos usa la web

Cada contrato tiene entre 31 y 35 campos. Revisando `app.js`, `ranking.js` y
`presentacion.js`:

| Uso | Campos |
|---|---|
| Tabla, búsqueda, filtros, ordenación, estadísticas, gráficas y ranking | `expediente`, `objeto`, `tipo`, `procedimiento`, `estado`, `organismo`, `categoria_organismo`, `importe`, `adjudicatario`, `nif_adjudicatario`, `fecha_publicacion`, `es_ute`, `miembros_ute`, `entity_id`, y para la etiqueta TED `ted_publication_number` / `fuente` |
| Solo ficha de detalle (modal de `app.js`) | `importe_iva`, `estado_xml`, `fecha_adjudicacion`, `fecha_formalizacion`, `num_ofertas`, `ted_publication_number`, `criterios_adjudicacion`, `url_origen` |
| Modal del ranking (enlace "↗" de cada contrato) | `url_origen` |
| Exportación CSV | además de los de la tabla: `importe_iva`, `fecha_adjudicacion`, `url_origen` |
| **No se usan** | `id` (no aparece `c.id` en la web), `subtipo`, `estado_verificado_en`, `valor_estimado`, `cpv`, `cpv_descripcion`, `duracion_meses`, `num_lotes`, `lotes`, `fuentes`, `fecha_actualizacion`, `origen_campos` |

Los campos que más pesan son `objeto` (~11,6 MB del total minificado),
`url_origen` (~8,7 MB) y `lotes` (~6,5 MB, que la web no usa). `objeto` no se
puede quitar del listado porque la búsqueda y la tabla lo usan.

---

## 3. Opciones

### 3.1 Opción (a): Turso

Es lo que proponen el roadmap y `arquitectura.md`:

- Base de datos SQLite en la nube (Turso), con `@libsql/client` en el
  navegador y un **token de solo lectura** publicado en el frontend.
- `scripts/import-db.js` insertaría en Turso (con un token de escritura como
  secreto de GitHub Actions).
- Paginación en el servidor y búsqueda de texto completo con FTS5.

Lo que el plan no recoge y hay que tener en cuenta:

- **La web calcula todo en el cliente sobre el conjunto filtrado.** Las
  estadísticas, las 4 gráficas, el ranking por entidad (`construirRanking`),
  el modal del ranking y la exportación CSV recorren todos los contratos
  filtrados, no solo la página visible. Con paginación en el servidor, cada una
  pasa a ser una consulta SQL de agregación por cada cambio de filtro. Eso
  supone reescribir buena parte de `app.js` (919 líneas) y `ranking.js` (1.036
  líneas), no solo `cargarDatos()`. La otra salida, descargar todo desde
  Turso, no ganaría nada frente al JSON.
- **`import-db.js` reconstruye la base desde cero en cada ETL.** Contra Turso
  eso supone borrar y volver a insertar ~67.000 filas en cada ejecución, que
  cuenta contra la cuota de escrituras, o bien escribir una carga incremental.
  Con una carga incremental entrarían las normas de migraciones de
  `CLAUDE.md`, y el script pasaría a escribir en producción (lo que exige
  `--dry-run` y confirmación con números).
- **Las cifras del tier gratuito son del plan, no verificadas.**
  `arquitectura.md` dice "9 GB, 500M filas, 1 GB transferencia/mes" y "sin
  pausas por inactividad". **Hay que comprobarlas en la web del proveedor
  antes de decidir**, incluido qué cuentan exactamente las "500M filas" (filas
  leídas, escritas o almacenadas).
- Para dar una idea (cálculo, no medida): si las 500M fueran *filas leídas al
  mes*, una consulta que recorra los 66.921 contratos (agregaciones del ranking
  sin índice adecuado) permitiría ~7.500 recorridos al mes, unos 250 al día. Con
  varias agregaciones por visita, el margen serían decenas o pocos cientos de
  visitas diarias.

### 3.2 Opción (b): JSON estático optimizado

Se mantiene GitHub Pages y el pipeline actual. Solo cambia **qué se publica
para la web**: en vez de los ficheros completos por año, `build-web.js` genera a
partir de ellos dos ficheros derivados.

**Diseño propuesto:**

```
_site/data/web/
├── indice.json             ← años, total por año, tamaño de trozo
├── listado/2026.json       ← campos mínimos para tabla/filtros/búsqueda/ranking
├── listado/2025.json
├── …
└── detalle/2026-000.json   ← campos solo de ficha, trozos de N contratos
    detalle/2026-001.json
    …
```

- **Listado por año:** `id`, `expediente`, `objeto`, `tipo`, `procedimiento`,
  `estado`, `organismo`, `categoria_organismo`, `importe`, `adjudicatario`,
  `nif_adjudicatario`, `fecha_publicacion`, `es_ute`, `miembros_ute`,
  `entity_id` y un indicador `ted` (`ted_publication_number` o
  `fuente === ted_ue`). Minificado y sin claves vacías (`null`, `false`, `[]`).
- **Detalle en trozos:** `importe_iva`, `estado_xml`, `fecha_adjudicacion`,
  `fecha_formalizacion`, `url_origen`, `fuente`, `num_ofertas`,
  `ted_publication_number`, `criterios_adjudicacion`, en un objeto indexado por
  `id`. El trozo *k* de un año contiene los contratos de las posiciones
  `[k·N, (k+1)·N)` del listado de ese año. Al cargar, la web sabe el año y la
  posición de cada fila. Al abrir la ficha se pide el trozo (una sola vez, con
  caché como hoy) y se comprueba que el `id` existe en él. Si no existe (por
  ejemplo, alguien con la página abierta durante un despliegue), se muestra el
  error de carga en lugar de datos equivocados.
- Las listas de campos van en **una única configuración compartida**
  (`CAMPOS_LISTADO`, `CAMPOS_DETALLE`), sin literales repetidos.
- **Los ficheros completos por año no cambian.** Siguen siendo la fuente única
  en el repositorio (ETL, `publicar`, `validate`, `import-db`), y se puede
  decidir aparte si se siguen publicando como datos abiertos descargables.

**Tamaños medidos** (Node 22, en memoria, sin escribir ficheros; gzip nivel 6):

| Formato | Visita por defecto (2025+2026) bruto / gzip | Todos los años bruto / gzip | `JSON.parse` 2025+2026 |
|---|---:|---:|---:|
| Publicado hoy (indentado, todos los campos) | 53,14 / **8,15 MB** | 96,89 / 14,55 MB | 100–136 ms |
| Minificado, todos los campos | 44,03 / 7,69 MB | 80,41 / 13,74 MB | — |
| Minificado, solo los 23 campos usados | 32,78 / 5,56 MB | 60,32 / 9,90 MB | 61–64 ms |
| Ídem, sin claves vacías | 26,77 / 5,33 MB | 49,52 / 9,52 MB | — |
| **Listado propuesto** | 19,73 / **4,38 MB** | 36,33 / **7,85 MB** | **33–37 ms** |
| Listado + `url_origen` | 24,52 / 5,36 MB | 45,06 / 9,53 MB | — |
| Listado en tuplas (`{campos, filas}`, sin claves repetidas) | 14,46 / 4,04 MB | 26,54 / 7,24 MB | 21–23 ms |
| Detalle completo (si se cargara entero) | 8,38 / 1,35 MB | 15,67 / 2,39 MB | — |

Como referencia, el listado propuesto de 2025+2026 en brotli (calidad 11) son
2,28 MB, solo aplicable si el servidor lo sirviera en brotli.

Trozos de detalle (todos los años, gzip):

| N contratos por trozo | Nº de ficheros | Media | Mediana | Máximo |
|---:|---:|---:|---:|---:|
| 250 | 274 | 9,4 KB | 9,9 KB | 10,4 KB |
| **500** | **140** | **17,8 KB** | **19,1 KB** | **19,9 KB** |
| 1.000 | 74 | 33,0 KB | 37,4 KB | 38,8 KB |
| 2.000 | 41 | 58,9 KB | 73,4 KB | 76,7 KB |

**Resultado:** con el listado propuesto, la visita por defecto baja de
8,15 MB a 4,38 MB gzip (−46 %), de 53 MB a 20 MB que parsear (−63 %), y el
parseo medido de ~100–136 ms a ~33–37 ms. Abrir una ficha cuesta ~18–20 KB la
primera vez por trozo (con N = 500). Cargar **todos** los años (7,85 MB gzip)
pesaría menos que la visita por defecto actual.

**Puntos a decidir dentro de (b):**

- **`url_origen` en el listado o bajo demanda.** Llevarlo en el listado cuesta
  +0,98 MB gzip por visita (la parte `idEvl` de las URLs de PLACSP es aleatoria
  y apenas se comprime). Si va bajo demanda, el modal del ranking pide los
  trozos de sus 20 contratos (pocas peticiones de ~19 KB, con caché) y la
  exportación CSV carga el detalle de los años marcados antes de exportar
  (1,35 MB gzip para 2025+2026). Se propone **bajo demanda**.
- **Formato de tuplas.** Ahorra otros 0,34 MB gzip y ~12 ms de parseo, pero
  obliga a reconstruir objetos en `datos.js`. Se propone dejarlo para una fase
  posterior y solo si las medidas en móvil lo justifican.
- **Búsqueda en todos los años.** El rendimiento se ha medido: filtrar los
  66.921 contratos con dos términos, igual que `aplicarFiltros()`, tarda
  49–63 ms en el contenedor (sin precalcular el texto de búsqueda).

### 3.3 Opción (c): híbrido

Hay dos variantes razonables:

- **(c1) JSON optimizado + Turso solo para búsqueda de texto completo en todos
  los años.** La web funciona entera con (b). Una consulta FTS5 a Turso
  devuelve `id` y año de los resultados, y si Turso no responde se vuelve a la
  búsqueda local. La disponibilidad principal sigue en Pages.
- **(c2) Turso como fuente principal con JSON de respaldo.** Hay que mantener
  dos implementaciones completas de carga, filtrado y agregación. No se
  recomienda.

(c1) es el camino natural **si en el futuro** se demuestra que hace falta
búsqueda con relevancia, prefijos o variantes morfológicas en todos los años.
Arrastra los mismos costes de cuenta, token, dependencia y sincronización de
dos almacenes que (a), aunque con menos superficie.

---

## 4. Comparativa por criterios

| Criterio | (a) Turso | (b) JSON optimizado | (c1) Híbrido |
|---|---|---|---|
| **Transferencia por visita** | Pocos KB por página de resultados, pero cada agregación (estadísticas, gráficas, ranking) es otra consulta | 4,38 MB gzip por defecto (medido); +18–20 KB por trozo de ficha | Como (b); + KB por búsqueda FTS |
| **Tiempo de carga y parseo** | Primera página rápida; latencia de red en **cada** interacción (no medida, depende de la región) | Parseo 33–37 ms en el contenedor (medido); en móvil, varias veces más (a medir); después todo es local e instantáneo | Como (b) |
| **Búsqueda** | FTS5 en todos los años (según el plan; a verificar en el proveedor); filtros y agregaciones en SQL | Subcadenas con AND, como hoy, en los años cargados; todos los años = 7,85 MB gzip | FTS5 en todos los años + filtros locales |
| **Coste y tier gratuito** | Gratis dentro de las cuotas (cifras del plan, **a verificar**); riesgo de agotar filas leídas o escritas (§3.1) | $0; GitHub Pages: 1 GB de sitio publicado; hoy ~100 MB de datos, con (b) se añaden ~52 MB de derivados (o menos, si no se publican los completos) | Cuotas de Turso solo para búsquedas |
| **Dependencias y cuentas** | `@libsql/client` (empaquetado para el navegador sin paso de build: tamaño no medido) + cuenta externa + 2 tokens | Ninguna nueva | Igual que (a) |
| **Seguridad** | Token de solo lectura público: cualquiera puede lanzar consultas costosas y gastar la cuota; rotarlo exige redesplegar. Choca con la norma de `CLAUDE.md` de no hardcodear tokens (necesita una excepción explícita) | Nada que proteger: ficheros públicos de solo lectura | Igual que (a), con menos superficie |
| **Pipeline y mantenimiento** | Cambian `import-db.js`, `update-data.yml`, `carga-historica.yml` (secreto de escritura) y `deploy-web.yml` (inyectar token); escritura en producción con `--dry-run` | Solo cambia `build-web.js` (genera derivados); ETL y workflows sin cambios | Suma lo de (a) y lo de (b) |
| **Disponibilidad y proveedor** | Depende de Pages **y** de Turso; condiciones del tier gratuito pueden cambiar | Solo Pages (NF-07). Coherente con la decisión de servir i18next desde el propio sitio "para no depender de un CDN externo" | Núcleo en Pages; búsqueda avanzada degradable |
| **Escalado progresivo** (`arquitectura.md`) | Salta de fase con el umbral bruto superado, pero el comprimido (~25 MB) no | Agota la Fase 1 antes de pasar a la 2, como pide la estrategia | Paso intermedio natural hacia la Fase 2 |
| **Reversibilidad** | Baja: el frontend se rehace en torno a SQL y paginación; volver atrás es otra reescritura (los datos sí se exportan fácil) | Alta: los derivados se generan en el build; revertir un commit devuelve al estado actual sin tocar datos | Media: la parte de Turso es aislable |
| **NF del PRD** | Tensión con NF-06 (si se superan cuotas), NF-07 y NF-09 | Cumple NF-05 a NF-09 | Tensión menor con NF-07 |

---

## 5. Recomendación

**Recomendación: opción (b), JSON estático optimizado, en fases pequeñas.
Turso se mantiene documentado como opción futura en su variante híbrida (c1),
con disparadores medibles.**

Motivos:

1. **El problema real es de reparto, no de volumen.** Con los datos actuales,
   separar listado y detalle reduce la visita por defecto un 46 % en gzip y un
   63 % en bytes a parsear (medido). Cargar todos los años pasaría a pesar menos
   que la visita por defecto de hoy.
2. **Turso no ahorra trabajo, lo cambia de sitio.** La web agrega en el cliente
   (estadísticas, gráficas, ranking, CSV), y pasar a paginación en el servidor
   obliga a reescribir esas partes como consultas SQL. Además añade cuenta,
   tokens, dependencia, escrituras remotas en el ETL y una segunda fuente de
   caídas.
3. **Coherencia con los planes y las normas.** `arquitectura.md` pide escalado
   progresivo y aún no se ha alcanzado el umbral comprimido de la Fase 1.
   `CLAUDE.md` pide no añadir dependencias sin necesidad, no hardcodear tokens y
   cambios mínimos y reversibles. (b) cumple todo eso. (a) necesita
   excepciones.
4. **Reversible y sin riesgo de datos.** Los ficheros completos por año siguen
   siendo la fuente única. Los derivados se regeneran en cada build.

Esta recomendación **no es una decisión**. Si el responsable prefiere Turso, por
ejemplo para ofrecer una API pública o búsqueda FTS ya, lo que falta antes de
empezar es verificar en la web del proveedor las cuotas reales y el modelo de
cobro por filas (§8).

*Nota (2-1-2027): la decisión se tomó después: opción (b), la recomendada.*

---

## 6. Cuándo reconsiderar Turso (disparadores)

Se propone sustituir los umbrales actuales (contratos y MB brutos) por medidas
de lo que paga el usuario:

| Disparador | Valor propuesto | Hoy (medido) |
|---|---|---|
| Listado de la visita por defecto | > 10 MB gzip | 4,38 MB (con (b)) |
| Parseo de la visita por defecto en móvil de gama media | > 1 s | A medir (§7, fase 6.1) |
| Listado de todos los años | > 25 MB gzip (umbral comprimido de `arquitectura.md`) | 7,85 MB (con (b)) |
| Necesidad funcional | Búsqueda con relevancia o variantes en todos los años, o API para terceros, pedida por usuarios reales | No consta |

Al ritmo de 2026 (20.345 contratos, ~2,5 MB gzip de listado), la visita por
defecto (2 años) se mantiene estable en torno a 4,5–5 MB, y todos los años
crecen ~2,5 MB al año. El margen hasta 25 MB gzip es de varios años (cálculo
lineal, no medido).

---

## 7. Pasos a seguir (si se elige (b))

Cada fase en su propia rama desde `develop`, con plan previo, verificación en la
app real y medidas antes y después. Ninguna fase cambia el ETL ni los ficheros
completos por año.

**Estado (2-1-2027):** pasos 6.0 a 6.4 hechos, y 6.5 en parte. Las medidas están en la [§9](#9-medidas-en-navegador-fase-61-línea-base) (6.1), la [§9.x](#9x-después-de-6264) (6.2 a 6.4, [#63](https://github.com/albus-quinctus/ContratosCAM/pull/63)) y la [§9.y](#9y-resumen-precalculado-y-chartjs-propio-w5) (6.5, [#93](https://github.com/albus-quinctus/ContratosCAM/pull/93)). De 6.5 se hizo el resumen precalculado y Chart.js propio; no el formato de tuplas, el texto de búsqueda precalculado ni dejar de publicar `entities.json`.

| Fase | Qué | Archivos | Verificación |
|---|---|---|---|
| **6.0** ✅ | Registrar la decisión: marcar la tarea del roadmap, actualizar umbrales en `arquitectura.md` y NF-10 del `PRD.md`, y la cifra de volumen (66.921 contratos / 96,9 MB) | `plans/roadmap.md`, `plans/arquitectura.md`, `plans/PRD.md` | Revisión |
| **6.1** ✅ | Medir la línea base en navegador: transferencia, parseo y tiempo hasta pintar la tabla, con perfil móvil (DevTools con CPU 4×/6× y red 4G) | Ninguno (solo medir) | Tabla de medidas en este documento |
| **6.2** ✅ | `build-web.js` genera `listado/` y `detalle/` (N = 500) a partir de los ficheros por año, con las listas de campos en una configuración compartida. La web aún no los usa | `scripts/build-web.js` (+ módulo de configuración de campos), tests | Tests: todos los `id` están en listado y detalle; los trozos cuadran con las posiciones; los tamaños coinciden con las medidas |
| **6.3** ✅ | `datos.js` carga el listado en lugar de los ficheros completos; el modal de `app.js` pide el trozo de detalle al abrir (estado "cargando" y error de carga si falla) | `src/web/js/datos.js`, `src/web/js/app.js`, `tests/humo-web.spec.js` | App real: tabla, filtros, búsqueda, gráficas y ficha; repetir medidas de 6.1 |
| **6.4** ✅ | Modal del ranking y exportación CSV con detalle bajo demanda | `src/web/js/ranking.js`, `src/web/js/app.js`, tests | App real: enlaces "↗" del ranking y CSV con todas sus columnas |
| **6.5** (opcional) ✅ en parte | Según las medidas de 6.3: formato de tuplas, precalcular el texto de búsqueda al cargar, dejar de publicar `entities.json` / `nif-cache.json` si no se ofrecen como descarga | Según el caso | Medidas antes y después |

---

## 8. A verificar antes de decidir

- **Cuotas del tier gratuito de Turso** (almacenamiento, filas leídas y escritas,
  transferencia, pausas o límites por inactividad) en la web del proveedor. Las
  cifras de este documento son las de `arquitectura.md`, no verificadas.
- **Soporte de FTS5** en Turso y su efecto en la cuota de filas leídas.
- **Tamaño del cliente `@libsql/client` para navegador** y cómo se serviría sin
  paso de build (vendorizado, como i18next).
- **Compresión que aplica GitHub Pages** (gzip según documentación; brotli no
  documentado) y su caché: comprobar las cabeceras reales al hacer la fase 6.1.
- **Parseo en móvil**: no medido.

---

## 9. Medidas en navegador (Fase 6.1, línea base)

Medido el 13-12-2026, antes de cualquier cambio.

- **Datos:** los de `data/processed/contratos/` de la rama `develop`, con
  65.671 contratos en 11 años (2016-2026), según su `indice.json`. No son los de
  `main` (66.921 contratos), que se midieron en §2.
- **Entorno:** Chromium 158 headless (Playwright) en el contenedor de desarrollo
  (4 núcleos), con un servidor local `serve` que comprime con gzip.

| Escenario | Transf. total (MB) | Transf. datos, comprimida (MB) | Datos descomprimidos (MB) | Peticiones de datos | Parseo JSON (ms) | Hasta pintar la tabla (ms) | Heap JS (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|
| A. Sin ralentizar | 7,66 | 7,56 | 49,44 | 4 | 82 (81–82) | 706 (685–727) | 36,1 |
| B. CPU 4× | 7,66 | 7,56 | 49,44 | 4 | 373 (351–378) | 2.723 (2.446–2.787) | 36,1 |
| C. CPU 6× | 7,67 | 7,56 | 49,44 | 4 | 571 (524–592) | 3.947 (3.938–3.994) | 36,1 |
| D. 4G + CPU 4× | 7,66 | 7,56 | 49,44 | 4 | 347 (334–351) | 7.416 (7.387–7.520) | 36,2 |
| E. 4G + CPU 6× | 7,66 | 7,56 | 49,44 | 4 | 538 (487–552) | 8.008 (7.822–8.035) | 36,2 |
| F. Botón "Todos" (adicional, sin ralentizar) | +6,02 | +6,02 | +41,21 | +9 | 63 | 688 (hasta actualizar `#stat-total`) | 36,1 (antes del clic) |
| Ranking (`/ranking.html`, sin ralentizar) | 7,66 | 7,56 | 49,44 | 4 | 82 (82–84) | 705 (660–717) | 39,3 |

Medianas de 3 repeticiones (mín–máx entre paréntesis). Las 4 peticiones de datos
son `indice.json`, `meta.json` y los dos años por defecto (2025 y 2026). Las
cifras de parseo y de pintado de los escenarios con ralentización de CPU son
medidas del navegador con la CPU emulada, no de un móvil real.

> **Cabeceras de GitHub Pages: no comprobadas;** el contenedor no tiene acceso a
> albus-quinctus.github.io (bloqueado por la red de la sesión). Pendiente de
> comprobar con `curl -sI -H 'Accept-Encoding: gzip, br' <url de un JSON de datos>`.
> El servidor local devuelve `Content-Encoding: gzip` con `Accept-Encoding: gzip`
> y `br` con `gzip, br` (en una petición `HEAD` no devuelve `Content-Encoding`).

**Método**
- Transferencia: suma de `encodedDataLength` (CDP `Network.loadingFinished`) de
  todas las respuestas; "datos" son las de la ruta `/data/`. Descomprimidos:
  suma de `Network.dataReceived`.
- Parseo JSON: la web usa `res.json()`. En la medida se sustituye
  `Response.prototype.json` por `text()` + `JSON.parse` (mismo resultado) y se
  suma solo el tiempo de `JSON.parse`; la lectura del cuerpo (red) queda fuera.
- Pintar la tabla: `performance.now()` desde el inicio de la navegación hasta que
  `#tabla-body tr` es visible y `#stat-total` contiene un dígito.
- Heap JS: `Runtime.getHeapUsage` tras forzar un GC al final de la carga (memoria
  retenida, no el pico).
- Navegador forzado a `Accept-Encoding: gzip` (lo que documenta GitHub Pages),
  caché desactivada y un contexto nuevo en cada repetición.
- CDN de Chart.js (`cdn.jsdelivr.net`) bloqueado en todas las medidas: las
  gráficas no se cargan, para que no meta ruido.
- Red 4G: latencia 100 ms, bajada 10 Mbit/s, subida 3 Mbit/s. CPU: `Emulation.setCPUThrottlingRate`
  con 4 o 6.

### 9.x Después de 6.2–6.4

Medido el 13-12-2026 con el mismo método, el mismo entorno y los mismos datos
(65.671 contratos), sobre el sitio generado con los datos web optimizados: la
tabla, los filtros y el ranking leen un listado reducido por año, y el resto de
campos se pide en trozos de 500 contratos (`data/web/`) solo al abrir una
ficha o exportar el CSV. Las 4 peticiones de datos son `indice.json` (el nuevo,
de `data/web/`), `meta.json` y los listados de 2025 y 2026.

| Escenario | Transf. total (MB) | Transf. datos, comprimida (MB) | Datos descomprimidos (MB) | Peticiones de datos | Parseo JSON (ms) | Hasta pintar la tabla (ms) | Heap JS (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|
| A. Sin ralentizar | 4,17 | 4,07 | 18,31 | 4 | 39 (37–41) | 570 (562–675) | 19,3 |
| B. CPU 4× | 4,17 | 4,07 | 18,31 | 4 | 161 (160–165) | 2.093 (1.992–2.244) | 19,2 |
| C. CPU 6× | 4,17 | 4,07 | 18,31 | 4 | 261 (227–283) | 3.525 (2.975–3.643) | 19,2 |
| D. 4G + CPU 4× | 4,17 | 4,07 | 18,31 | 4 | 183 (158–184) | 5.219 (4.866–5.234) | 18,6 |
| E. 4G + CPU 6× | 4,17 | 4,07 | 18,31 | 4 | 246 (242–267) | 5.799 (5.746–5.842) | 18,6 |
| F. Botón "Todos" (adicional, sin ralentizar) | n/d | +3,28 | +15,69 | +9 | 42 | 435 (hasta actualizar `#stat-total`) | 19,2 (antes del clic) |
| Ranking (`/ranking.html`, sin ralentizar) | 4,17 | 4,07 | 18,31 | 4 | 42 (41–43) | 668 (648–680) | 22,6 |

Medianas de 3 repeticiones (mín–máx entre paréntesis).

**Antes / Después** (medianas, escenarios A, C y E):

| Escenario | Medida | Antes | Después | Cambio |
|---|---|---:|---:|---:|
| A. Sin ralentizar | Datos comprimidos (MB) | 7,56 | 4,07 | −46 % |
| | Datos descomprimidos (MB) | 49,44 | 18,31 | −63 % |
| | Parseo JSON (ms) | 82 | 39 | −52 % |
| | Hasta pintar la tabla (ms) | 706 | 570 | −19 % |
| | Heap JS (MB) | 36,1 | 19,3 | −47 % |
| C. CPU 6× | Datos comprimidos (MB) | 7,56 | 4,07 | −46 % |
| | Datos descomprimidos (MB) | 49,44 | 18,31 | −63 % |
| | Parseo JSON (ms) | 571 | 261 | −54 % |
| | Hasta pintar la tabla (ms) | 3.947 | 3.525 | −11 % |
| | Heap JS (MB) | 36,1 | 19,2 | −47 % |
| E. 4G + CPU 6× | Datos comprimidos (MB) | 7,56 | 4,07 | −46 % |
| | Datos descomprimidos (MB) | 49,44 | 18,31 | −63 % |
| | Parseo JSON (ms) | 538 | 246 | −54 % |
| | Hasta pintar la tabla (ms) | 8.008 | 5.799 | −28 % |
| | Heap JS (MB) | 36,2 | 18,6 | −49 % |

Botón "Todos": de +6,02 MB comprimidos, +41,21 MB descomprimidos y 63 ms de
parseo a +3,28 MB, +15,69 MB y 42 ms.

**Coste de lo que ahora se pide bajo demanda** (sin ralentizar, 3 repeticiones,
red local; en el "antes" ya estaba todo cargado y no costaba descarga):

| Acción | Trozos de detalle | Descarga comprimida (KB) | Tiempo (ms) |
|---|---:|---:|---:|
| Abrir una ficha | 1 | 19,3 | 59 |
| Exportar el CSV por defecto (2025 + 2026, 35.221 contratos) | 71 | 1.356,8 | 372 |
| Exportar el CSV con todos los años (65.671 contratos) | 137 | 2.427,2 | 640 |

En la línea base, el CSV por defecto se preparaba en unos 230 ms y el de todos
los años en unos 340 ms, sin descargas adicionales. El modal de una empresa del
ranking pide los trozos de sus 20 contratos de mayor importe: según cómo se
reparten, de 1 a 20 trozos (15 en la empresa de mayor importe).

### 9.y Resumen precalculado y Chart.js propio (W5)

Medido el 25-12-2026 con los datos de `develop` (67.605 contratos; años por
defecto 2025 y 2026, 36.749 contratos). Antes: `develop` en 2a7bc3a. Después: la
portada se pinta con `data/web/resumen.json` (18 KB, 6 KB con gzip) y los
listados llegan detrás; Chart.js se sirve desde `js/vendor/` y se pide cuando
las gráficas se ven.

Mismo entorno y misma red que la §9 (4G: 100 ms, 10/3 Mbit/s), CDN bloqueado en
el "antes", navegador forzado a gzip, caché desactivada, ventana de móvil
(412 × 915). Medianas de 3 repeticiones (mín–máx). "Pintar" es cuando
`#stat-total` tiene un dígito y la tabla tiene filas; "Completo", cuando han
llegado los listados y se puede buscar y filtrar.

| Escenario | Pintar antes (ms) | Pintar después (ms) | Transferido hasta pintar (KB), antes → después | Completo antes (ms) | Completo después (ms) |
|---|---:|---:|---:|---:|---:|
| A. Sin ralentizar | 1.019 (975–1.129) | 170 (170–194) | 4.703 → 86 | 1.023 | 1.103 |
| C. CPU 6× | 5.676 (5.470–5.691) | 1.131 (1.051–2.210) | 4.703 → 86 | 5.697 | 5.959 |
| E. 4G + CPU 6× | 8.040 (7.808–8.472) | 1.311 (1.237–1.352) | 4.703 → 86 | 8.061 | 8.795 |

En el escenario E la tabla y las cifras pasan de 8,0 s a 1,3 s, por debajo de
los 3 s de NF-02. La búsqueda y los filtros siguen esperando a los listados,
unos 0,7 s más que antes porque se piden después del resumen; mientras tanto
están desactivados y la tabla avisa de que se carga el resto.

---

## Anexo: método de medida

- Datos: `data/processed/contratos/*.json` de la rama `main`, 66.921 contratos.
- Herramienta: Node 22.23 en el contenedor de desarrollo (4 núcleos). Todos los
  formatos se generaron **en memoria**, sin escribir ficheros en el repositorio.
- gzip: `zlib.gzipSync` con nivel por defecto (6), sumado por fichero. Brotli:
  `zlib.brotliCompressSync` con calidad 11. Las cifras de gzip pueden variar unas
  décimas según el compresor (otra medición de la visita por defecto dio
  8,25 MB).
- Parseo: `JSON.parse` de las cadenas de 2025 y 2026, 5 repeticiones (mínimo y
  máximo). La cifra de "todos los años" (184–281 ms) es de una medición previa
  en el mismo entorno.
- Búsqueda: el filtro de `aplicarFiltros()` (texto de búsqueda concatenado y en
  minúsculas, dos términos con AND) sobre los 66.921 contratos, 7 repeticiones.
