# Product Requirements Document (PRD) — ContratosCAM

## 1. Resumen Ejecutivo

**ContratosCAM** es una herramienta cívica de transparencia pública que descarga, procesa y visualiza los datos de contratación pública de la Comunidad de Madrid. Permite a cualquier ciudadano, periodista o investigador buscar, filtrar y analizar contratos públicos sin necesidad de registro, instalación ni conocimientos técnicos.

| Campo | Valor |
|-------|-------|
| **Producto** | ContratosCAM |
| **Tipo** | Aplicación web estática de datos abiertos |
| **Autor** | Albus Quinctus |
| **Licencia** | MIT |
| **URL objetivo** | `https://albus-quinctus.github.io/ContratosCAM` |
| **Estado actual** | Fases 0–6 completadas (la 5e, cerrada; en la 6, Turso aplazado); en curso, 7 (pulido y difusión). Ver [`roadmap.md`](roadmap.md) |

---

## 2. Problema

### Contexto

La Comunidad de Madrid publica datos de contratación pública en múltiples portales (PLACSP, Portal de Transparencia, Datos Abiertos), pero:

- Los datos están **dispersos** en distintas plataformas con formatos diferentes (CSV, XML, Atom).
- Las interfaces oficiales son **complejas y poco intuitivas** para un ciudadano medio.
- No existe una **vista unificada** que permita buscar por adjudicatario, organismo o importe de forma sencilla.
- Los datos crudos requieren **conocimientos técnicos** para ser procesados y analizados.
- No hay **visualizaciones** que permitan detectar patrones o anomalías a simple vista.

### Impacto

- Los ciudadanos no pueden verificar fácilmente cómo se gasta su dinero.
- Los periodistas de datos deben invertir horas en limpiar y unificar datos antes de poder investigar.
- La opacidad favorece la falta de rendición de cuentas.

---

## 3. Solución Propuesta

Una **web pública, gratuita y sin registro** que:

1. **Descarga automáticamente** los datos de las fuentes oficiales cada semana.
2. **Limpia y normaliza** los datos en un formato unificado y consultable.
3. **Presenta** los contratos en una interfaz accesible con búsqueda, filtros y gráficas.
4. **Enlaza** siempre a la fuente oficial original para verificación.
5. **Permite exportar** los resultados filtrados en CSV para análisis propio.

---

## 4. Usuarios Objetivo

### 4.1 Ciudadano interesado
- **Perfil:** Persona sin conocimientos técnicos que quiere saber cómo se gasta el dinero público.
- **Necesidad:** Buscar contratos por palabra clave, ver importes y adjudicatarios.
- **Frecuencia de uso:** Esporádica (cuando sale una noticia, cuando quiere verificar algo).

### 4.2 Periodista de datos
- **Perfil:** Profesional que investiga contratación pública para publicar reportajes.
- **Necesidad:** Filtrar por adjudicatario, detectar patrones, exportar datos para cruzar con otras fuentes.
- **Frecuencia de uso:** Semanal o mensual, con sesiones intensivas.

### 4.3 Investigador / académico
- **Perfil:** Persona que estudia transparencia, gobernanza o economía pública.
- **Necesidad:** Acceso a datos estructurados, series temporales, estadísticas agregadas.
- **Frecuencia de uso:** Puntual pero con consultas complejas.

### 4.4 Desarrollador / activista cívico
- **Perfil:** Persona técnica que quiere replicar el proyecto para otra comunidad autónoma o contribuir.
- **Necesidad:** Código auditable, documentación clara, pipeline reproducible.
- **Frecuencia de uso:** Puntual (clonar, estudiar, adaptar).

---

## 5. Requisitos Funcionales

### 5.1 Pipeline de Datos (Backend offline)

| ID | Requisito | Prioridad |
|----|-----------|-----------|
| F-01 | Descargar datos de PLACSP (feed Atom filtrado por CAM) | Alta |
| F-02 | ~~Descargar datos del Portal de Transparencia CAM (CSV contratos menores)~~ — No disponible | ~~Alta~~ N/A |
| F-03 | ~~Descargar datos de Datos Abiertos CAM (CSV/JSON)~~ — Solo datos agregados | ~~Media~~ N/A |
| F-04 | Parsear CSV a JSON intermedio | Alta |
| F-05 | Parsear XML/Atom a JSON intermedio | Alta |
| F-06 | Normalizar campos al esquema unificado | Alta |
| F-07 | Limpiar importes (texto con comas → float) | Alta |
| F-08 | Normalizar fechas a ISO 8601 | Alta |
| F-09 | Normalizar nombres de organismos | Media |
| F-10 | Identificar cada contrato por su URL de origen y marcar las publicaciones repetidas | Alta |
| F-11 | Validar schema e integridad del JSON generado | Alta |
| F-12 | Generar los JSON por año y los datos de la web para el frontend | Alta |
| F-13 | Importar datos a SQLite local para desarrollo | Media |
| F-14 | Ejecutar pipeline automáticamente cada semana (GitHub Actions) | Alta |
| F-15 | ~~Descargar ficheros XML anuales del Registro de Contratos PLACE (histórico 2008–presente)~~ — No accesible; el histórico sale de los ZIP anuales de PLACSP | ~~Alta~~ N/A |
| F-16 | ~~Parsear XML CODICE de PLACE y filtrar por CAM~~ — Se aplica a los ZIP de PLACSP | ~~Alta~~ N/A |
| F-17 | Descargar datos de TED-UE vía API REST (contratos sobre umbrales europeos); hoy es una fuente histórica ([#94](https://github.com/albus-quinctus/ContratosCAM/pull/94)) | Media |
| F-18 | Parsear JSON de TED y mapear al esquema normalizado | Media |
| F-19 | Enriquecer contratos con datos TED: num_ofertas, criterios_adjudicacion | Media |

### 5.2 Frontend (Aplicación web)

| ID | Requisito | Prioridad |
|----|-----------|-----------|
| F-20 | Cargar datos desde JSON estático (la API con Turso está aplazada) | Alta |
| F-21 | Búsqueda por texto libre (objeto, organismo, adjudicatario) | Alta |
| F-22 | Filtro por tipo de contrato (obras, servicios, suministros, etc.) | Alta |
| F-23 | Filtro por procedimiento (abierto, negociado, menor, etc.) | Alta |
| F-24 | Filtro por rango de importe (mínimo - máximo) | Alta |
| F-25 | Filtro por rango de fechas | Alta |
| F-26 | Tabla de resultados paginada (50 por página) | Alta |
| F-27 | Ficha detallada de cada contrato (modal) | Alta |
| F-28 | Enlace a la fuente oficial original en cada ficha | Alta |
| F-29 | Exportar resultados filtrados a CSV | Media |
| F-30 | Gráfica: contratos por tipo (donut) | Media |
| F-31 | Gráfica: top 10 organismos por nº de contratos (barras) | Media |
| F-32 | Gráfica: evolución mensual de contratos (línea) | Media |
| F-33 | Gráfica: distribución por procedimiento (donut) | Media |
| F-34 | Contador de resultados y resumen de filtros activos | Alta |
| F-35 | Diseño responsive (funcional en móvil y escritorio) | Alta |

### 5.3 Automatización y Deploy

| ID | Requisito | Prioridad |
|----|-----------|-----------|
| F-40 | Deploy automático a GitHub Pages tras cada actualización de datos | Alta |
| F-41 | Cron job semanal en GitHub Actions | Alta |
| F-42 | Validación automática antes de publicar (CI gate) | Alta |
| F-43 | Desplegar solo el sitio que genera `build-web.js` en `_site/`: `src/web/`, `data/processed/` (salvo `nif-cache.json`) y los datos generados para la web (`data/web/`, `data/descargas/`, `data/feeds/`); no scripts internos | Alta |

---

## 6. Requisitos No Funcionales

| ID | Requisito | Criterio de aceptación |
|----|-----------|------------------------|
| NF-01 | **Accesibilidad** | Funciona sin registro, sin cookies, sin instalación |
| NF-02 | **Rendimiento** | Carga inicial < 3s en conexión 4G con datos < 20 MB. Con 4G y CPU 6× se cumple: 1,3 s (§9.y de [`decision-fase6.md`](decision-fase6.md)) |
| NF-03 | **Seguridad** | XSS prevenido (escape de datos), sin scripts de CDN externos, sin datos de usuario |
| NF-04 | **Auditabilidad** | Código fuente público, sin minificación, sin transpilación |
| NF-05 | **Reproducibilidad** | Cualquiera con Node.js 20 puede ejecutar el pipeline y obtener los mismos datos |
| NF-06 | **Coste** | $0/mes — solo servicios gratuitos (GitHub Pages, GitHub Actions) |
| NF-07 | **Disponibilidad** | 99.9% (garantizada por CDN de GitHub Pages) |
| NF-08 | **Legalidad** | Cumple Ley 37/2007 y Ley 19/2013; respeta robots.txt |
| NF-09 | **Mantenibilidad** | Sin frameworks, sin build step, código legible por cualquier desarrollador junior |
| NF-10 | **Escalabilidad** | JSON estático optimizado (decisión de la Fase 6, ver `plans/decision-fase6.md`). La decisión se tomó con 66.921 contratos y 96,9 MB, un fichero por año (datos publicados a 30-11-2026); el total actual está en [`docs/estado-datos.md`](../docs/estado-datos.md). Turso solo se reconsidera si se cumple un disparador: listado de la visita por defecto > 10 MB gzip, parseo de la visita por defecto en móvil de gama media > 1 s, listado de todos los años > 25 MB gzip, o necesidad funcional (búsqueda con relevancia o variantes en todos los años, o API para terceros) pedida por usuarios reales |
| NF-11 | **Privacidad** | Los NIF de persona física (DNI, NIE) se publican enmascarados como recomienda la AEPD (`***4567**`) y cada persona física se agrupa por un identificador propio que no sale de su DNI. La web no se genera si queda alguno sin enmascarar (`scripts/lib/enmascarar-nif.js`, `scripts/lib/privacidad.js`) |

---

## 7. Modelo de Datos

### Esquema principal: `contrato`

```json
{
  "id": 1,
  "expediente": "2024/001234",
  "objeto": "Servicio de limpieza de edificios administrativos",
  "tipo": "servicios",
  "procedimiento": "abierto",
  "organismo": "Consejería de Sanidad",
  "importe": 125000.00,
  "importe_iva": 151250.00,
  "adjudicatario": "Limpiezas Madrid S.L.",
  "nif_adjudicatario": "B12345678",
  "fecha_publicacion": "2024-03-15",
  "fecha_adjudicacion": "2024-04-20",
  "fecha_formalizacion": "2024-05-01",
  "url_origen": "https://contrataciondelestado.es/...",
  "fuente": "placsp",
  "num_ofertas": 5,
  "criterios_adjudicacion": "precio: 60%, calidad: 40%"
}
```

> **Nota:** Los campos `num_ofertas` y `criterios_adjudicacion` son opcionales. `num_ofertas` viene de PLACSP ([#52](https://github.com/albus-quinctus/ContratosCAM/pull/52)) y de TED-UE (Fase 5c); `criterios_adjudicacion`, de TED-UE. El esquema completo está en `scripts/lib/esquema-contrato.js`.

### Valores permitidos

| Campo | Valores |
|-------|---------|
| `tipo` | `obras`, `servicios`, `suministros`, `administrativo_especial`, `privado`, `gestion_servicios_publicos`, `concesion_servicios`, `concesion_obras`, `colaboracion_publico_privada`, `patrimonial` (`scripts/lib/tipos.js`); sin valor (`null`) si la fuente no dice el tipo, p. ej. el código 999 |
| `procedimiento` | `abierto`, `restringido`, `negociado`, `negociado_sin_publicidad`, `negociado_con_publicidad`, `dialogo_competitivo`, `menor`, `basado_acuerdo_marco`, `concurso_proyectos`, `abierto_simplificado`, `asociacion_innovacion`, `derivado_asociacion_innovacion`, `sistema_dinamico`, `licitacion_con_negociacion`, `abierto_simplificado_abreviado`, `normas_internas`, `otros` (`scripts/lib/procedimientos.js`) |
| `fuente` | `placsp`, `placsp_agregadas`, `placsp_menores`, `ted_ue`, `place_historico`, `cam_transparencia`, `cam_datos_abiertos` (`scripts/lib/fuentes.js`) |

---

## 8. Arquitectura del Sistema

El detalle y las decisiones técnicas están en [`arquitectura.md`](arquitectura.md).

```
┌─────────────────────────────────────────────────────────────────────┐
│                        GITHUB ACTIONS (Cron semanal)                 │
│                                                                     │
│  download.js ──▶ parse.js ──▶ transform.js ──▶ resolve-entities.js  │
│       │                            │                   │            │
│       ▼                            └─────────┬─────────┘            │
│   data/raw/                                  ▼                      │
│                                        data/trabajo/                │
│                                              │                      │
│                                              ▼                      │
│                     import-db.js ──▶ validate.js (CI gate)          │
│                                              │                      │
│                                              ▼                      │
│                    publicar-datos.js ──▶ data/processed/            │
│                                              │                      │
│                                              ▼                      │
│                        build-web.js ──▶ Deploy Pages                │
└─────────────────────────────────────────────────────────────────────┘
                                               │
                                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        GITHUB PAGES (CDN global)                     │
│                                                                     │
│  ├── index.html, ranking.html, organismo.html, datos.html           │
│  ├── css/ y js/                  ← Lógica (búsqueda, filtros, ...)  │
│  ├── data/processed/contratos/   ← Un JSON por año + indice.json    │
│  └── data/web/                   ← Listados, detalle en trozos y    │
│                                    resúmenes precalculados          │
└─────────────────────────────────────────────────────────────────────┘
                                               │
                                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        NAVEGADOR DEL USUARIO                        │
│                                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │ Buscador │  │ Filtros  │  │ Gráficas │  │ Exportar CSV      │  │
│  └──────────┘  └──────────┘  └──────────┘  └───────────────────┘  │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │              Tabla de resultados paginada                      │  │
│  │  Expediente | Objeto | Organismo | Importe | Fecha | Acción   │  │
│  │  ─────────────────────────────────────────────────────────── │   │
│  │  2024/001   | Limpi..| Sanidad   | 125.000€| 15/03 | [Ver]   │  │
│  │  2024/002   | Obras..| Educación | 890.000€| 20/03 | [Ver]   │  │
│  │  ...                                                          │  │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │              Modal: Ficha detallada del contrato               │  │
│  │  + Enlace a fuente oficial original                           │  │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 9. Flujo de Usuario Principal

```
┌─────────────────┐
│ Usuario accede  │
│ a la web        │
└────────┬────────┘
         │
         ▼
┌─────────────────┐     ┌──────────────────────────────┐
│ Se cargan los   │────▶│ JSON descargado desde GitHub  │
│ datos (fetch)   │     │ Pages (CDN, cache del browser)│
└────────┬────────┘     └──────────────────────────────┘
         │
         ▼
┌─────────────────┐
│ Ve la tabla con │
│ todos los       │
│ contratos       │
└────────┬────────┘
         │
         ├──────────────────────────────────────┐
         │                                      │
         ▼                                      ▼
┌─────────────────┐                   ┌─────────────────┐
│ Busca por texto │                   │ Aplica filtros  │
│ (debounce 300ms)│                   │ (tipo, importe, │
└────────┬────────┘                   │  fecha, proc.)  │
         │                            └────────┬────────┘
         │                                     │
         └──────────────┬──────────────────────┘
                        │
                        ▼
              ┌─────────────────┐
              │ Tabla filtrada  │
              │ y paginada      │
              └────────┬────────┘
                       │
         ┌─────────────┼─────────────┐
         │             │             │
         ▼             ▼             ▼
┌──────────────┐ ┌──────────┐ ┌──────────────┐
│ Click en     │ │ Navega   │ │ Exporta a    │
│ contrato     │ │ páginas  │ │ CSV          │
│ → Modal      │ └──────────┘ └──────────────┘
│ detallado    │
│ + enlace     │
│   oficial    │
└──────────────┘
```

---

## 10. Fuentes de Datos

| Fuente | Tipo de datos | Formato | Frecuencia actualización | Estado |
|--------|--------------|---------|--------------------------|--------|
| **PLACSP** (feed Atom, perfiles del contratante) | Licitaciones recientes de los perfiles alojados en PLACSP | Atom/XML (CODICE) | Diaria | ✅ Activo |
| **PLACSP** (plataformas agregadas, sindicación 1044) | Licitaciones de la plataforma propia de la Comunidad de Madrid | Atom/XML (CODICE) | Diaria | ✅ Activo |
| **PLACSP** (contratos menores, sindicación 1143) | Contratos menores de los perfiles alojados en PLACSP | Atom/XML (CODICE) | Diaria | ✅ Activo (histórico pendiente de cargar) |
| **PLACSP** (ZIP anuales) | Histórico desde 2017 | ZIP de Atom (CODICE) | Anual | ✅ Activo (Fase 5b) |
| ~~PLACE (Registro de Contratos)~~ | ~~Contratos formalizados históricos~~ | ~~XML~~ | — | ❌ No accesible (URL con 404, agosto 2026) |
| **TED-UE** (API v3 y paquetes mensuales) | Contratos sobre umbrales europeos con datos enriquecidos | XML (búsqueda en JSON) | Sin actualización | ✅ Fuente histórica (Fase 5c) |
| ~~Portal Transparencia CAM~~ | ~~Contratos menores~~ | ~~CSV~~ | — | ❌ No disponible |
| ~~Datos Abiertos CAM~~ | ~~Datasets complementarios~~ | ~~CSV/JSON~~ | — | ❌ Solo agregados |

### Cobertura esperada

- **Cobertura actual:** ver [`docs/estado-datos.md`](../docs/estado-datos.md).
- **Contratos menores:** se incluyen desde el 28-12-2026 los de los perfiles alojados en PLACSP, de todo el territorio de la Comunidad y entidades locales incluidas; el histórico se incorporará con la recarga. Los de la administración autonómica que contrata desde su propia plataforma no, porque PLACSP no los publica.

---

## 11. Métricas de Éxito

### Técnicas
- [x] Pipeline ETL ejecuta sin errores con datos reales
- [x] JSON generado pasa validación de schema al 100% (0 errores; `npm run validate` solo avisa de que 2025.json y 2026.json superan 20 MB)
- [x] Informe de completitud reproducible (`npm run completitud`), publicado en [`docs/estado-datos.md`](../docs/estado-datos.md)
- [x] Web carga en < 3 segundos (NF-02) — con 4G y CPU 6× la tabla tarda 1,3 s (escenario E de la §9.y de [`plans/decision-fase6.md`](decision-fase6.md), 25-12-2026); el 13-12-2026 tardaba 5,8 s (§9.x) y, sin ralentizar, 0,6 s. No se ha medido en un móvil real
- [x] 0 vulnerabilidades en `npm audit`
- [x] Actualización semanal automática con verificación de salud y notificación de errores

### De producto
- [x] Un usuario puede encontrar un contrato específico en < 30 segundos
- [x] Un periodista puede filtrar todos los contratos de una empresa en < 1 minuto
- [x] Los datos son verificables: cada contrato enlaza a su fuente oficial
- [x] El proyecto es reproducible: `git clone` + `npm install` + `npm run etl` funciona
- [x] Un periodista puede ver el ranking de empresas adjudicatarias ordenado por importe total

### De impacto (largo plazo)
- [ ] Al menos 1 periodista o medio usa los datos para una investigación
- [ ] El proyecto se replica para otra comunidad autónoma
- [ ] Contribuciones externas al repositorio

---

## 12. Riesgos y Mitigaciones

| Riesgo | Probabilidad | Impacto | Mitigación |
|--------|-------------|---------|------------|
| Las URLs de descarga cambian sin aviso | Alta | Alto | Monitorizar en CI; alertar si falla la descarga |
| Los formatos CSV/XML cambian su estructura | Media | Alto | Validación de schema; tests de regresión |
| El volumen de datos supera lo manejable con JSON | Media | Medio | Listado por año y detalle bajo demanda (Fase 6); migración a Turso aplazada |
| GitHub Pages tiene límite de 1 GB | Baja | Medio | Monitorizar tamaño; comprimir JSON si necesario |
| Datos de mala calidad (campos vacíos, duplicados) | Alta | Medio | Pipeline de limpieza robusto; reportes de completitud |
| Cambios legales en reutilización de datos | Muy baja | Alto | Seguir legislación vigente; consultar si hay dudas |

---

## 13. Fases de Entrega

| Fase | Entregable | Criterio de completitud |
|------|-----------|------------------------|
| **0** ✅ | Infraestructura y documentación | Repo público, 0 vulnerabilidades, estructura completa |
| **1** ✅ | Pipeline ETL funcional | `contratos-normalizados.json` con 1.393 contratos reales y limpios |
| **2** ✅ | SQLite local | BD consultable con 1.799 contratos, 6 índices + tabla de búsqueda de texto |
| **3** ✅ | Web pública (MVP) | URL accesible con datos reales, búsqueda, filtros y diseño responsive |
| **4** ✅ | Visualizaciones + Ranking | 4 gráficas + página ranking adjudicatarios con Chart.js, filtros y exportación CSV |
| **5** ✅ | Automatización | Cron semanal + verificación de salud + notificación de errores por issue automático |
| **5b** ✅ | Histórico de PLACSP | Contratos desde 2017 en ficheros por año (ZIP anuales; el Registro PLACE no es accesible) |
| **5c** ✅ | TED-UE | Contratos grandes enriquecidos con datos europeos |
| **5d** ✅ | Estado del contrato y actualización incremental | Mostrar el ciclo de vida real de cada contrato |
| **5e** ✅ | Ampliación de cobertura (cerrada) | Investigar fuentes adicionales para aumentar el dataset |
| **6** ✅ | JSON estático optimizado (Turso aplazado) | Listado por año y detalle bajo demanda; Turso solo si se cumple un disparador |
| **7** (en curso) | Pulido y difusión | Dominio propio, artículo publicado, contacto con medios |

---

## 14. Fuera de Alcance (No se hará)

- ❌ Registro de usuarios o cuentas
- ❌ Almacenamiento de datos personales de quien usa la web (los NIF de personas físicas que publican las fuentes se enmascaran, NF-11)
- ❌ Modificación o interpretación editorial de los datos
- ❌ Alertas personalizadas por email
- ❌ API pública REST (los datos son accesibles directamente como JSON)
- ❌ App móvil nativa (la web es responsive)
- ❌ Cobertura de otras comunidades autónomas (el código es reutilizable, pero el scope es CAM)

---

## 15. Dependencias Externas

| Dependencia | Riesgo | Alternativa |
|-------------|--------|-------------|
| GitHub Pages | Bajo (servicio estable y gratuito) | Netlify, Cloudflare Pages |
| GitHub Actions | Bajo (2.000 min/mes gratis) | GitLab CI, cron local |
| PLACSP (fuente de datos — feed Atom) | Medio (puede cambiar URLs) | ZIP anuales de PLACSP (PLACE no es accesible) |
| ~~PLACE (Registro de Contratos — XML anuales)~~ | No accesible | PLACSP |
| TED-UE (API v3) | Bajo (API pública de la UE, estable) | Paquetes mensuales de TED (`scripts/descargar-paquetes-ted.js`) |
| Chart.js CDN (jsdelivr) | Resuelto: se sirve desde el propio sitio | Servir localmente |

---

## 16. Glosario

| Término | Definición |
|---------|-----------|
| **PLACSP** | Plataforma de Contratación del Sector Público — portal nacional de licitaciones |
| **PLACE** | Registro de Contratos del Sector Público — ficheros XML históricos publicados por el Ministerio de Hacienda |
| **TED** | Tenders Electronic Daily — diario oficial de licitaciones de la Unión Europea |
| **NUTS** | Nomenclatura de Unidades Territoriales Estadísticas — ES3 = Comunidad de Madrid |
| **CAM** | Comunidad Autónoma de Madrid |
| **ETL** | Extract, Transform, Load — proceso de obtención y limpieza de datos |
| **SRI** | Subresource Integrity — verificación de integridad de recursos externos |
| **FTS5** | Full-Text Search 5 — módulo de búsqueda de texto completo de SQLite |
| **Contrato menor** | Contrato < 15.000€ (servicios) o < 40.000€ (obras) que no requiere licitación pública |
| **CODICE** | Componentes y Documentos Interoperables de Comercio Electrónico — estándar XML de PLACSP |
| **Turso** | Servicio de SQLite gestionado en la nube, sin pausas por inactividad |
| **Umbral europeo** | Importe a partir del cual un contrato debe publicarse en TED (~221.000€ servicios, ~5,5M€ obras) |
