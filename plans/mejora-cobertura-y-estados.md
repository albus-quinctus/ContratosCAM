# Plan: Mejora de Cobertura, Calidad y Estado de Contratos — ContratosCAM

**Fecha:** Agosto 2026 (actualizado diciembre 2026)  
**Estado:** Cerrado (2-1-2027); ver la tabla siguiente  
**Contexto:** 66.921 contratos (~92 MB, un fichero por año) tras la carga histórica; fuentes PLACSP + TED; datos publicados a 30-11-2026

> **Estado a 2-1-2027.** El resto del documento describe lo que se planificó y lo que se encontró en su momento.
>
> | Bloque | Estado | PR |
> |---|---|---|
> | A: descarga histórica | Resuelto con la carga histórica de los ZIP anuales de PLACSP | — |
> | B: PLACSP búsqueda avanzada CSV | Inviable: el WAF de PLACSP no deja automatizarlo | — |
> | C: PLACE histórico | Investigado; no hay fuente accesible | — |
> | D: estado derivado | Hecho (Fase 5d, agosto de 2026); estados unificados después en una constante compartida | [#51](https://github.com/albus-quinctus/ContratosCAM/pull/51) |
> | E: filtro de estado | Hecho (Fase 5d, agosto de 2026); estados unificados después en una constante compartida | [#51](https://github.com/albus-quinctus/ContratosCAM/pull/51) |
> | F: `update-estados.js` | Retirado: PLACSP bloquea las fichas | [#146](https://github.com/albus-quinctus/ContratosCAM/pull/146) |
> | G: enriquecimiento de NIF | `enrich-nif.js` retirado; la alternativa sin red, descartada el 25-12-2026 | [#149](https://github.com/albus-quinctus/ContratosCAM/pull/149) |
> | H: documentación | Hecho en lo que cabe | — |

---

## Diagnóstico de partida

| Problema | Impacto | Estado actual |
|---|---|---|
| Solo ~2.900 contratos (feed rolling, no histórico) | 🔴 Muy alto | `download:full` implementado pero sin ejecutar |
| `fecha_formalizacion` al 0% | 🔴 Alto | PLACE en 404; la extracción desde PLACSP ya existe (valor tras la próxima ETL) |
| `estado` existe en el XML pero no se muestra en el frontend | 🟡 Alto | Mapeado en `transform.js` pero sin filtro UI |
| `nif_adjudicatario` al 81,7 % (5,9 % de los adjudicados sin NIF: 3.410 de 58.088) | 🟡 Bajo | `enrich-nif.js` probado sin resultados; ver Bloque G |
| PLACSP CSV avanzado sin investigar | 🟡 Medio | Puede tener campos extra o más cobertura |
| PLACE histórico (2008–presente) en 404 | 🔴 Alto | URLs caducadas, alternativas sin explorar |

---

## Arquitectura del pipeline ampliado

```
PLACSP Feed Atom (modo full)  ──→  download.js --full
PLACSP CSV avanzado (nuevo)   ──→  download-placsp-csv.js (nuevo)
PLACE histórico (por invest.) ──→  download-place.js (nuevo, si accesible)
TED-UE API                    ──→  download-ted.js

         ↓ parse
parse.js / parse-place.js / parse-ted.js

         ↓ transform
transform.js  →  deduplicar + merge  →  contratos-normalizados.json

         ↓ enrich
enrich-nif.js  →  update-estados.js (nuevo)

         ↓ import
import-db.js  →  contratos.db  →  Web
```

---

## Bloque A — Descarga histórica completa

**Estado (2-1-2027):** resuelto con la carga histórica (Fase 5b), no con `download:full`.

**Impacto:** Pasar de ~2.900 a potencialmente 15.000–30.000 contratos de la CAM.  
**Esfuerzo:** Cero código nuevo — solo ejecutar el script ya implementado.

### Tareas

1. Ejecutar `npm run download:full` (30–60 min, ~1–2 GB de descarga)
2. Ejecutar `npm run parse && npm run transform && npm run validate`
3. Verificar el recuento final y el tamaño del JSON resultante
4. Si el JSON supera 20 MB → evaluar activar migración a Turso (Fase 6 del roadmap)

---

## Bloque B — Investigar PLACSP búsqueda avanzada CSV

**Estado (2-1-2027):** inviable por el WAF de PLACSP. La investigación manual no se ha hecho.

La interfaz web de PLACSP permite exportar resultados de búsqueda en CSV. Este CSV puede tener campos adicionales respecto al feed Atom, especialmente `fecha_formalizacion` y datos de adjudicación más completos.

### Resultado de la investigación automatizada (agosto 2026)

❌ **No se puede automatizar directamente.** La web de PLACSP tiene un WAF (Web Application Firewall) que bloquea peticiones programáticas:

- Todas las URLs del dominio `contrataciondelestado.es` devuelven "Request Rejected" (243 bytes)
- Esto incluye el portal web, la búsqueda avanzada y los endpoints de sindicación
- El bloqueo se activa tras descargas masivas (rate limiting temporal) o por falta de cookies de sesión del portal WebSphere
- El feed Atom funciona normalmente cuando no hay rate limiting activo

**Diagnóstico del bloqueo actual (agosto 2026):**

| Causa | Tipo | Duración estimada |
|-------|------|-------------------|
| Rate limiting por descarga masiva de 314 páginas (~4,6 GB) | Temporal | 1–24 horas |
| WAF del portal web / búsqueda avanzada / CSV | Permanente | Siempre requiere navegador |

> 🔁 **Reintentar en ~24h:** El feed Atom y los endpoints de sindicación deberían volver a funcionar. Verificar con:
> ```bash
> node -e "fetch('https://contrataciondelestado.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom').then(r => console.log(r.status, r.headers.get('content-type')))"
> ```
> Si devuelve `200 application/atom+xml` → el bloqueo temporal se levantó. En ese momento se puede reintentar la investigación del CSV avanzado.

**Conclusión técnica:** La exportación CSV de PLACSP requiere interacción manual con un navegador (sesión WebSphere + posible CAPTCHA). No es automatizable de forma fiable.

### Investigación manual pendiente

Para completar este bloque, se necesita acceso manual al portal:

1. **Abrir en navegador:** `https://contrataciondelestado.es/wps/portal/plataforma`
2. **Navegar a:** Búsqueda avanzada de licitaciones
3. **Filtrar por:**
   - Ámbito: Comunidad Autónoma
   - Comunidad: Madrid
   - Estado: Todos (o filtrar por "Formalizado" para obtener `fecha_formalizacion`)
4. **Exportar CSV** (botón de descarga en la tabla de resultados)
5. **Verificar campos disponibles** — comparar con el esquema actual

### Campos de interés a buscar en el CSV

- `fecha_formalizacion` — la más valiosa (actualmente al 0%)
- `importe_definitivo` — puede diferir del presupuesto de licitación
- `duracion_real` — duración ejecutada vs. prevista
- `modificaciones` — si hubo modificados contractuales
- `NIF completo` — puede mejorar el 81,7 % actual

### Si el CSV tiene campos nuevos útiles

1. Implementar `scripts/download-placsp-csv.js` con descarga automatizada (si se encuentra un endpoint sin WAF)
2. Actualizar `parse.js` o crear `parse-placsp-csv.js` para procesar el nuevo formato
3. Integrar en `transform.js` como fuente adicional con deduplicación

### Alternativa descubierta: scraping de fichas individuales

El script `scripts/update-estados.js` ya accede a fichas individuales de PLACSP con éxito. Se podría extender este enfoque para extraer `fecha_formalizacion` de cada ficha HTML, similar a como se extrae el estado. Esto evitaría depender del CSV.

---

## Bloque C — Investigar PLACE histórico (fuentes alternativas)

**Estado (2-1-2027):** investigado, sin fuente accesible.

El Registro de Contratos PLACE tiene las URLs directas en 404. Se investigaron tres alternativas.

### Resultado de la investigación (agosto 2026)

❌ **Ninguna fuente alternativa tiene datos descargables del Registro de Contratos.**

### C1 — datos.gob.es

```
https://datos.gob.es/es/catalogo/e00125901-registro-de-contratos-del-sector-publico
```

**Resultado:** ❌ La ficha del catálogo devuelve **404** (ya no existe). El dataset fue eliminado del catálogo de datos.gob.es.

### C2 — Portal de Transparencia del Gobierno

```
https://transparencia.gob.es/transparencia/transparencia_Home/index/PublicidadActiva/Contratos.html
```

**Resultado:** ❌ La página existe (200) pero es un **portal informativo** construido con Adobe Experience Manager. No contiene:
- Ningún enlace a archivos de datos (.csv, .xml, .json, .xlsx)
- Ninguna mención a "Registro de Contratos", "PLACE", "fichero", "descarga", "XML", "CSV" o "CODICE"
- Solo tiene links a registros de actividades de tratamiento (RGPD) y contenido decorativo

La URL original (`/MasSobreTransparencia/Contratacion.html`) devuelve 404 — la sección fue reorganizada.

### C3 — IGAE directamente

```
https://www.igae.pap.hacienda.gob.es/sitios/igae/es-ES/Contabilidad/ContabilidadPublica/CPE/Paginas/rcsp.aspx
```

**Resultado:** ❌ Devuelve **404**. Se probaron también:
- `/Paginas/default.aspx` → 404
- `/BasesDatos/Paginas/default.aspx` → 404
- `/Paginas/igae.aspx` → 404

El sitio web de la IGAE parece haber sido reorganizado completamente. No se encontró ninguna ruta alternativa con datos de contratación.

### Conclusión

El Registro de Contratos del Sector Público (PLACE) **no está accesible por ninguna vía conocida** a fecha de agosto 2026. Las tres fuentes investigadas (datos.gob.es, transparencia.gob.es, IGAE) no ofrecen datos descargables de contratos individuales.

**Implicación para el proyecto:** El feed Atom de PLACSP sigue siendo la **única fuente programática** de contratos individuales de la CAM. La descarga histórica completa (314 páginas, 5.877 contratos) representa el máximo alcanzable por esta vía.

### Si en el futuro se publican los datos

1. Implementar `scripts/download-place.js` con descarga de XMLs anuales
2. El formato CODICE es el mismo que PLACSP → `parse.js` existente es reutilizable con mínimas adaptaciones
3. Actualizar `docs/fuentes-datos.md` con el resultado

---

## Bloque D — Campo `estado` normalizado y completo

**Estado (2-1-2027):** hecho (Fase 5d, agosto de 2026; estados unificados en [#51](https://github.com/albus-quinctus/ContratosCAM/pull/51)). Los estados están en `scripts/lib/estados.js`.

### Situación actual

El campo `estado` ya existe en el modelo de datos y está mapeado en `scripts/transform.js`:

```javascript
const ESTADOS = {
  'PUB': 'publicado',
  'EV': 'en_evaluacion',
  'ADJ': 'adjudicado',
  'RES': 'resuelto',
  'ANUL': 'anulado',
  'PRE': 'pre_adjudicacion',
};
```

**Problema:** El estado del feed Atom es el estado en el momento de la descarga, no el estado actual. Un contrato descargado como `publicado` puede estar ya `adjudicado` semanas después.

### Solución: Estado derivado inteligente

Añadir en `transform.js` una función `derivarEstado()` que infiere el estado más probable a partir de los datos disponibles:

```
Si tiene adjudicatario Y fecha_adjudicacion  → "adjudicado"
Si tiene adjudicatario Y fecha_formalizacion → "formalizado"
Si estado_xml == "ANUL"                      → "anulado"
Si estado_xml == "RES"                       → "resuelto"
Si estado_xml == "EV"                        → "en_evaluacion"
Si estado_xml == "PUB" Y fecha > 6 meses    → "posiblemente_resuelto"
Si estado_xml == "PUB"                       → "en_licitacion"
```

### Esquema de estados propuesto

| Valor | Descripción | Fuente |
|---|---|---|
| `en_licitacion` | Publicado, plazo abierto | Derivado de XML |
| `en_evaluacion` | Plazo cerrado, evaluando ofertas | XML directo |
| `pre_adjudicado` | Propuesta de adjudicación publicada | XML directo |
| `adjudicado` | Adjudicado, pendiente de formalizar | XML + datos adjudicatario |
| `formalizado` | Contrato firmado y en ejecución | PLACE (cuando esté disponible) |
| `resuelto` | Contrato ejecutado y cerrado | XML directo |
| `anulado` | Licitación anulada o desierta | XML directo |
| `posiblemente_resuelto` | Sin actualización en >6 meses | Derivado por antigüedad |

### Archivos a modificar

- `scripts/transform.js` — añadir `derivarEstado()`, campos `estado_xml` y `estado_verificado_en`
- `scripts/validate.js` — validar los nuevos valores de estado

### Tareas

1. Añadir función `derivarEstado(crudo)` en `scripts/transform.js`
2. Añadir campo `estado_xml` (el código original del feed) para trazabilidad
3. Añadir campo `estado` (el derivado, más fiable) al objeto normalizado
4. Añadir campo `estado_verificado_en` (fecha de la última verificación del estado)
5. Actualizar `scripts/validate.js` para validar los nuevos valores de estado

---

## Bloque E — Filtro de estado en el frontend

**Estado (2-1-2027):** hecho (Fase 5d, agosto de 2026; estados unificados en [#51](https://github.com/albus-quinctus/ContratosCAM/pull/51)).

### Tareas

1. Añadir selector de estado en `src/web/index.html` (junto a los filtros existentes)
2. Actualizar `src/web/js/app.js` para filtrar por estado
3. Añadir badge de color por estado en la tabla de contratos:
   - 🟢 Verde: `formalizado`, `resuelto`
   - 🟡 Amarillo: `en_licitacion`, `en_evaluacion`, `pre_adjudicado`
   - 🔵 Azul: `adjudicado`
   - 🔴 Rojo: `anulado`
   - ⚫ Gris: `posiblemente_resuelto`
4. Mostrar el estado en el modal de detalle del contrato
5. Añadir estadística de distribución por estado en la sección de gráficas

---

## Bloque F — Script de actualización de estados obsoletos

**Estado (2-1-2027):** retirado, porque PLACSP bloquea las fichas ([#146](https://github.com/albus-quinctus/ContratosCAM/pull/146)).

Para los contratos que llevan más de 30 días sin actualización de estado, se puede consultar la ficha web de PLACSP para obtener el estado actual.

### Nuevo script: `scripts/update-estados.js`

**Criterio de selección de contratos a actualizar:**
```
estado == "en_licitacion" O estado == "en_evaluacion"
Y fecha_publicacion < hace 30 días
Y estado_verificado_en < hace 7 días (o null)
```

**Algoritmo:**
```
1. Fetch de url_origen (ficha PLACSP)
2. Extraer el estado actual del HTML
3. Actualizar estado + estado_verificado_en
4. Delay: 2s entre peticiones
5. Guardar contratos actualizados
```

### Tareas

1. Implementar `scripts/update-estados.js`
2. Añadir `"update:estados": "node scripts/update-estados.js"` al `package.json`
3. Integrar en el pipeline CI/CD como paso opcional (`continue-on-error: true`)

---

## Bloque G — Enriquecimiento de NIFs (reevaluado)

**Estado (2-1-2027):** `enrich-nif.js` retirado ([#149](https://github.com/albus-quinctus/ContratosCAM/pull/149)) y la alternativa sin red descartada el 25-12-2026 ([`nif-desde-contratos.md`](nif-desde-contratos.md)).

**Reevaluado (diciembre 2026).** `scripts/enrich-nif.js` está implementado y la prueba inicial ya se hizo, sin resultados: `data/processed/nif-cache.json` contiene 142 consultas y las 142 son `no_encontrado` (0 % de éxito, por debajo del umbral del 30 % que fija la tarea 3). Por eso no se ejecuta sin límite ni se programa en el workflow.

Además, el problema es mucho menor de lo que se estimó: con los datos publicados a 30-11-2026 solo falta el NIF del 5,9 % de los contratos adjudicados (3.410 de 58.088, medido con `npm run completitud`). De esos 3.410, unos 700 son UTE (698 con `es_ute`), que son un caso aparte: el NIF de una UTE no es el de sus miembros.

### Tareas

1. [x] Prueba inicial de `npm run enrich:nif`: la caché registra 142 consultas, ninguna con resultado
2. [x] Verificar resultados: tasa de éxito 0 %, por debajo del 30 %
3. [ ] ~~Ejecutar `npm run enrich:nif` sin límite~~ — descartado mientras la tasa de éxito no supere el 30 %
4. [ ] ~~Programar ejecución semanal en el workflow de GitHub Actions~~ — descartado por lo mismo

### Alternativa sin red a evaluar

Completar el NIF a partir de otros contratos del mismo adjudicatario, buscando por nombre normalizado (`claveEmpresa` de `scripts/lib/entity-resolver.js`). Medición de solo lectura sobre los datos publicados a 30-11-2026:

- De los 3.410 contratos adjudicados sin NIF, 1.566 (45,9 %) tienen un adjudicatario cuyo nombre normalizado aparece en otros contratos con un único NIF; 25 coinciden con más de un NIF distinto (ambiguos) y 1.819 no coinciden con ninguno.
- Entre los 698 contratos de UTE sin NIF, solo 168 se cubrirían.

Riesgos a decidir antes de implementarlo: homónimos (108 de los 11.010 nombres con NIF ya tienen más de un NIF distinto, y habría que descartarlos), personas físicas (en torno a 1.150 de los contratos sin NIF tienen un adjudicatario sin forma societaria reconocible; un mismo nombre puede ser personas distintas) y UTE (el NIF de una UTE no es el de sus miembros). Habría que marcar el origen del NIF completado para distinguirlo del declarado en PLACSP.

---

## Bloque H — Documentación

**Estado (2-1-2027):** hecho en lo que cabe.

### Tareas

1. Actualizar `plans/roadmap.md` con las nuevas fases (Fase 5d: estados, Fase 5e: PLACSP CSV)
2. Actualizar `docs/fuentes-datos.md` con los resultados de la investigación de PLACE
3. Actualizar `plans/mejora-calidad-datos.md` marcando las tareas completadas

---

## Orden de implementación recomendado

| Orden | Bloque | Razón |
|---|---|---|
| 1º | **A** — `download:full` | Cero código, máximo impacto en cobertura |
| 2º | **D** — campo `estado` | Mejora la calidad sin dependencias externas |
| 3º | **E** — filtro UI estado | Depende de D, alta visibilidad para usuarios |
| 4º | **G** — `enrich-nif` | Reevaluado: prueba sin resultados; pendiente de decidir la alternativa sin red |
| 5º | **B** — PLACSP CSV | Requiere investigación manual primero |
| 6º | **F** — `update-estados.js` | Nuevo script, depende de D |
| 7º | **C** — PLACE histórico | Investigación, resultado incierto |
| 8º | **H** — Documentación | Al final, cuando los cambios estén estables |

---

## Impacto esperado

| Bloque | Contratos afectados | Mejora |
|---|---|---|
| A: Descarga histórica | Todos (x10 estimado) | Cobertura temporal 2018–presente |
| B: PLACSP CSV | Todos | +`fecha_formalizacion` si disponible |
| C: PLACE histórico | Potencialmente miles | Cobertura 2008–2018 |
| D: Estado derivado | Todos | Campo `estado` fiable y trazable |
| E: Filtro UI estado | — | Usabilidad para periodistas y ciudadanos |
| F: Update estados | ~30% (en licitacion >30 días) | Estados actualizados semanalmente |
| G: Enrich NIFs (reevaluado) | 3.410 contratos adjudicados sin NIF (5,9 %) | `nif_adjudicatario` hasta +5,9 puntos sobre adjudicados; sin ejecutar mientras la prueba dé 0 % |
