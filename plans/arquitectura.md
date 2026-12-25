# Arquitectura Técnica — ContratosCAM

## Visión General

**ContratosCAM** es una herramienta cívica de transparencia pública que descarga, procesa y visualiza los datos de contratación pública de la Comunidad de Madrid. Su objetivo es hacer accesible a cualquier ciudadano, periodista o investigador la información sobre cómo se gasta el dinero público, sin necesidad de registro ni instalación.

El proyecto es completamente open source. La metodología de obtención y procesamiento de datos es auditable por cualquier persona.

Inspirado en [contratosdecantabria.es](https://contratosdecantabria.es) de Jaime Gómez-Obregón.

---

## Principios de Diseño

1. **Transparencia total** — El código que procesa los datos es público y auditable. Cualquiera puede verificar que los datos no han sido manipulados.
2. **Acceso sin fricción** — La web funciona sin registro, sin instalación, sin cookies de seguimiento.
3. **Reproducibilidad** — Cualquier persona con Node.js puede ejecutar el pipeline completo y obtener los mismos resultados.
4. **Escalado progresivo** — Empezar simple (JSON estático) y añadir complejidad solo cuando el volumen de datos lo justifique.
5. **Coste cero** — El proyecto debe poder mantenerse sin financiación, usando únicamente servicios gratuitos.

---

## Diagrama de Arquitectura del Sistema

```mermaid
graph TD
    A1["PLACSP\nFeed Atom CODICE\n✅ Activo"] -->|XML paginado| B["Pipeline ETL\nscripts/"]
    A2["PLACSP histórico\nZIP anuales CODICE\n✅ Activo"] -->|ZIP por año| B
    A3["TED-UE\nAPI v3 y paquetes mensuales\n✅ Activo"] -->|XML de anuncios| B

    B -->|Datos crudos| C["data/raw/\nArchivos originales con fecha"]
    C -->|Parseo y limpieza| D["data/processed/\nJSON normalizado"]

    D -->|Fase actual| E["GitHub Pages\nJSON estático servido como CDN"]
    D -->|Fase futura| F["Turso\nSQLite en la nube\nsin pausas por inactividad"]

    E -->|fetch JSON| G["Frontend Web\nsrc/web/\nHTML + CSS + JS Vanilla"]
    F -->|API libsql| G

    G --> H1["Buscador de contratos"]
    G --> H2["Filtros por organismo\nimporte y fecha"]
    G --> H3["Fichas de contrato\ncon enlace a fuente oficial"]
    G --> H4["Estadísticas y gráficas - 4 Chart.js"]
    G --> H5["Exportar resultados CSV"]
    G --> H6["Ranking de adjudicatarios\ncon filtros, gráfica y modal"]

    I["GitHub Actions\nCron Job semanal"] -->|Actualización periódica| B
    I -->|Deploy automático| E

    B -->|Deduplicación cruzada\nexpediente + organismo| D
```

---

## Stack Tecnológico

| Capa | Tecnología | Justificación |
|------|-----------|---------------|
| **Scraping / ETL** | Node.js 20+ (ESM) + `csv-parse` + `fast-xml-parser` v5 | Sin dependencias nativas, funciona en GitHub Actions |
| **Validación** | `scripts/validate.js` (schema checking) | Garantiza integridad de datos antes de publicar |
| **Base de datos local** | SQLite via `sql.js` (WebAssembly) | Sin compilación nativa, portátil, un solo archivo |
| **Base de datos en la nube (futura)** | Turso | SQLite gestionado, sin pausas, tier gratuito generoso |
| **Frontend** | HTML + CSS + JS Vanilla | Sin build step, auditable, deploy directo en GitHub Pages |
| **Gráficas** | Chart.js 4.4, servido desde el propio sitio (`src/web/js/vendor/`) y cargado al verse | Ligero, sin dependencias de build ni CDN externo |
| **Deploy** | GitHub Pages (solo `src/web/` + `data/processed/`) | Gratuito, CDN global, sin exponer código del pipeline |
| **CI/CD** | GitHub Actions | Gratuito, actualización semanal automática + validación |

### ¿Por qué no React, Vue o Next.js?

El frontend no usa ningún framework de forma deliberada:

- **GitHub Pages sirve archivos estáticos** — No hay servidor Node.js, no hay paso de compilación. `index.html` se abre directamente.
- **El estado es simple** — Un objeto con `datos[]`, `filtros` activos y `paginaActual`. No justifica un framework reactivo.
- **Auditabilidad** — Cualquier persona puede leer el código fuente en el navegador sin sourcemaps ni transpilación.
- **Barrera de entrada baja** — Un contribuidor que sepa HTML y JS básico puede entender y modificar el frontend.

### ¿Por qué Turso y no Supabase?

| Criterio | Turso | Supabase |
|---|---|---|
| **Pausas por inactividad** | ❌ No existen | ⚠️ Pausa tras 7 días sin actividad |
| **Compatibilidad** | SQLite (mismo esquema que el proyecto) | PostgreSQL (requiere migración) |
| **Tier gratuito** | 9 GB, 500M filas, 1 GB transferencia/mes | 500 MB, 2 GB transferencia/mes |
| **Clave API en frontend** | Token de solo lectura seguro | `anon key` requiere configurar RLS |
| **Adecuado para datos públicos** | ✅ | ✅ con configuración adicional |

Para una herramienta cívica con tráfico esporádico, las pausas de Supabase son inaceptables: un periodista que accede tras días de inactividad encontraría la web lenta o caída.

---

## Estrategia de Escalado Progresivo

### Fase 1 — JSON estático (implementación actual)

```
GitHub Actions → scripts ETL → data/processed/contratos/AAAA.json → GitHub Pages → Frontend
```

**Cuándo es suficiente:** mientras no se cumpla ninguno de los disparadores de la §6 de `plans/decision-fase6.md`: listado de la visita por defecto > 10 MB gzip, parseo de la visita por defecto en móvil de gama media > 1 s, listado de todos los años > 25 MB gzip, o necesidad funcional (búsqueda con relevancia o variantes en todos los años, o API para terceros) pedida por usuarios reales. Decisión de la Fase 6: con 66.921 contratos (datos publicados a 30-11-2026; total actual en [`docs/estado-datos.md`](../docs/estado-datos.md)) se mantiene, optimizado (listado por año y detalle bajo demanda).

**Ventajas:**
- Cero dependencias externas
- Disponibilidad 100% (CDN de GitHub)
- Sin claves API ni configuración de servicios externos
- El JSON es auditable directamente en el repositorio

**Limitaciones:**
- No es viable para datos históricos completos (varios años)
- La búsqueda full-text es limitada (filtrado en memoria en el cliente)
- GitHub Pages tiene límite de 1 GB por repositorio

### Fase 2 — Turso (cuando el volumen lo justifique)

```
GitHub Actions → scripts ETL → Turso (SQLite cloud) → API libsql → Frontend
```

**Cuándo migrar:** solo si se cumple alguno de los disparadores de la Fase 1 (§6 de `plans/decision-fase6.md`), preferiblemente en la variante híbrida (JSON optimizado + Turso solo para búsqueda de texto completo en todos los años).

**Cambios necesarios:**
- Añadir `@libsql/client` como dependencia
- Modificar `scripts/import-db.js` para insertar en Turso además de SQLite local
- Modificar `cargarDatos()` en `src/web/js/app.js` para usar el cliente libsql
- Configurar el token de solo lectura como variable de entorno en GitHub Actions y como constante en el frontend

**Lo que NO cambia:** el esquema de datos, el pipeline ETL, el frontend (salvo la función de carga), el deploy en GitHub Pages.

---

## Estructura de Directorios

```
contratoscam/
├── .github/
│   └── workflows/
│       └── update-data.yml       # GitHub Action: ETL semanal + validación + deploy Pages
├── data/
│   ├── raw/                      # Datos descargados sin procesar (gitignored)
│   │   └── .gitkeep
│   ├── processed/                # JSON normalizado (commiteado al repo)
│   │   ├── .gitkeep
│   │   └── contratos/              # Un fichero por año + indice.json (total en docs/estado-datos.md)
│   └── db/
│       └── contratos.db          # SQLite local para desarrollo (gitignored)
├── docs/
│   ├── estado-datos.md           # Total y completitud de los datos publicados
│   ├── fuentes-datos.md          # Guía de fuentes de datos oficiales
│   └── capturas/                 # Screenshots para el README
├── plans/
│   ├── arquitectura.md           # Este archivo
│   ├── PRD.md                    # Product Requirements Document
│   └── roadmap.md                # Hoja de ruta por fases
├── scripts/
│   ├── download.js               # Descarga datos (con timeout y validación)
│   ├── parse.js                  # Parsea CSV/XML/Atom a JSON intermedio
│   ├── transform.js              # Limpia, normaliza y deduplica
│   ├── import-db.js              # Importa a SQLite (ESM nativo)
│   ├── validate.js               # Valida schema e integridad del JSON
│   ├── correcciones/             # Correcciones numeradas de los datos (`npm run corregir`)
│   └── lib/                      # Utilidades compartidas: almacén, esquema del contrato, tablas de códigos…
├── src/
│   └── web/
│       ├── index.html            # Página principal (buscador, filtros, tabla, gráficas)
│       ├── ranking.html          # Página de ranking de adjudicatarios
│       ├── css/
│       │   └── styles.css        # Estilos con variables CSS, responsive (900/600/400px)
│       └── js/
│           ├── app.js            # Lógica del buscador principal
│           ├── ranking.js        # Lógica del ranking de adjudicatarios
│           └── comun.js, datos.js, filtros.js, i18n.js, presentacion.js  # Utilidades, carga por años, filtros, idiomas y formato
├── .gitignore
├── .nvmrc                        # Versión de Node.js (20)
├── package.json
└── README.md
```

---

## Flujo de Datos (ETL)

```mermaid
sequenceDiagram
    participant GH as GitHub Actions (cron)
    participant DL as download.js
    participant API as Fuentes Oficiales
    participant R as data/raw/
    participant P as parse.js
    participant T as transform.js
    participant IDB as import-db.js
    participant DB as SQLite local
    participant JSON as data/processed/
    participant W as Frontend (navegador)

    GH->>DL: npm run download
    DL->>API: GET CSV/XML/Atom
    API-->>DL: Archivo de datos
    DL->>R: Guarda con fecha (YYYY-MM-DD)

    GH->>P: npm run parse
    P->>R: Lee archivos crudos
    P-->>T: JSON intermedio por fuente

    GH->>T: npm run transform
    T->>T: Normaliza campos, deduplica, limpia
    T-->>IDB: JSON normalizado unificado

    GH->>IDB: npm run import-db
    IDB->>DB: INSERT contratos (desarrollo)
    IDB->>JSON: Escribe contratos-normalizados.json

    GH->>GH: git commit data/processed/
    GH->>GH: Deploy a GitHub Pages

    W->>JSON: fetch contratos-normalizados.json
    JSON-->>W: Array de contratos
    W->>W: Filtra, pagina y muestra
```

---

## Modelo de Datos

### Esquema normalizado (JSON y SQLite)

```sql
CREATE TABLE contratos (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    expediente              TEXT,
    objeto                  TEXT NOT NULL,
    tipo                    TEXT,           -- obras | servicios | suministros | administrativo_especial | privado | otros
    procedimiento           TEXT,           -- abierto | abierto_simplificado | negociado | negociado_sin_publicidad | restringido | menor
    organismo               TEXT NOT NULL,
    importe                 REAL,           -- Sin IVA, en euros
    importe_iva             REAL,           -- Con IVA, en euros
    adjudicatario           TEXT,
    nif_adjudicatario       TEXT,
    fecha_publicacion       TEXT,           -- ISO 8601: YYYY-MM-DD
    fecha_adjudicacion      TEXT,
    fecha_formalizacion     TEXT,
    url_origen              TEXT,           -- Enlace al anuncio oficial
    fuente                  TEXT,           -- placsp | place_historico | ted_ue
    -- Campos enriquecidos (TED-UE, Fase 5c)
    num_ofertas             INTEGER,        -- Número de ofertas recibidas
    criterios_adjudicacion  TEXT,           -- Criterios y ponderaciones (texto libre)
    created_at              TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Índices para búsqueda rápida
CREATE INDEX idx_organismo ON contratos(organismo);
CREATE INDEX idx_tipo ON contratos(tipo);
CREATE INDEX idx_fecha ON contratos(fecha_publicacion);
CREATE INDEX idx_importe ON contratos(importe);
CREATE INDEX idx_adjudicatario ON contratos(adjudicatario);
CREATE INDEX idx_fuente ON contratos(fuente);

-- Búsqueda full-text (SQLite FTS5)
CREATE VIRTUAL TABLE contratos_fts USING fts5(
    objeto, organismo, adjudicatario,
    content='contratos', content_rowid='id'
);
```

### Tabla de organismos (normalización futura)

```sql
CREATE TABLE organismos (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT NOT NULL UNIQUE,
    nombre_normalizado TEXT,    -- Nombre canónico para deduplicación
    tipo    TEXT,               -- consejeria | organismo_autonomo | empresa_publica | ayuntamiento
    web     TEXT
);
```

---

## Consideraciones Técnicas

### Calidad de datos

Los datos de fuentes públicas tienen problemas conocidos que el pipeline debe resolver:

| Problema | Solución en transform.js |
|----------|--------------------------|
| Importes como texto con comas (`45.000,00`) | Reemplazar `.` y `,`, parsear a float |
| Fechas en `DD/MM/YYYY` | Convertir a `YYYY-MM-DD` (ISO 8601) |
| Nombres de organismos inconsistentes | Tabla de equivalencias + normalización |
| NIF con guiones o espacios | Eliminar caracteres no alfanuméricos |
| Campos vacíos como string vacío | Convertir a `null` |
| Duplicados entre fuentes | Deduplicar por `expediente` + `organismo` |
| Mismo contrato en PLACSP, PLACE y TED | Merge inteligente: PLACE > PLACSP para datos base; TED enriquece con campos exclusivos |

### Estrategia de deduplicación multi-fuente

```mermaid
flowchart TD
    A[Contratos PLACSP] --> D[Merge por expediente + organismo]
    B[Contratos PLACE] --> D
    C[Contratos TED] --> D

    D --> E{Existe duplicado?}
    E -->|No| F[Insertar como nuevo]
    E -->|Sí| G{Qué fuentes coinciden?}

    G -->|PLACE + PLACSP| H[Priorizar PLACE - dato formalizado definitivo]
    G -->|TED + PLACSP| I[Mantener PLACSP + enriquecer con campos TED]
    G -->|PLACE + TED| J[Mantener PLACE + enriquecer con campos TED]
    G -->|Las tres| K[PLACE base + campos TED exclusivos]
```

### Seguridad del frontend

- **XSS:** Todos los valores de datos se escapan con `esc()` antes de insertarse en el DOM.
- **CSV injection:** Los valores exportados se prefijan con `'` si empiezan por `=`, `+`, `-`, `@`.
- **URL injection:** Las URLs de origen se validan con `sanitizarUrl()` para permitir solo `http://` y `https://`.
- **Supply-chain:** Chart.js e i18next se sirven desde el propio sitio (`src/web/js/vendor/`), copiados del paquete oficial de npm: no se carga código de CDN externos.
- **Meta headers:** `X-Content-Type-Options: nosniff` y `referrer: no-referrer` configurados.
- **Deploy aislado:** GitHub Pages solo recibe `src/web/` + `data/processed/`, nunca scripts del pipeline ni configuración interna.
- **Sin datos de usuario:** La aplicación no recoge ningún dato personal. No hay formularios de registro, no hay cookies de seguimiento.

### Validación de datos (pipeline)

- **Schema checking:** `scripts/validate.js` verifica campos requeridos, tipos de datos, formatos de fecha y URLs seguras.
- **Completitud:** Reporta porcentaje de campos rellenados para detectar degradación de fuentes.
- **Tamaño:** Advierte si el JSON supera 20 MB (umbral para migrar a Turso).
- **Integración CI:** Se ejecuta automáticamente en GitHub Actions antes del deploy.

### Rendimiento

- **Paginación:** 50 resultados por página para no saturar el DOM.
- **Debounce:** La búsqueda por texto espera 300ms antes de filtrar.
- **Índices SQLite:** Sobre `organismo`, `tipo`, `fecha_publicacion`, `importe` y `adjudicatario`.
- **JSON pre-procesado:** El frontend carga un único JSON ya normalizado, sin consultas adicionales.

### Legalidad y ética

- Los datos son **públicos** y de libre reutilización (Ley 37/2007, Ley 19/2013).
- Cada contrato incluye siempre el **enlace a la fuente oficial original**.
- Se respeta el `robots.txt` de los portales fuente.
- Se añaden delays entre peticiones para no sobrecargar los servidores públicos.
- Los datos no se modifican de forma que induzcan a error; solo se normalizan para facilitar la búsqueda.
