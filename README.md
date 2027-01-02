# ContratosCAM 🏛️

> Transparencia en la contratación pública de la Comunidad de Madrid

**ContratosCAM** es una herramienta de transparencia ciudadana de código abierto que permite buscar, filtrar y explorar todos los contratos públicos adjudicados por la Comunidad de Madrid. Su objetivo es hacer accesible a cualquier ciudadano, periodista o investigador la información sobre cómo se gasta el dinero público de los contribuyentes madrileños.

Los datos provienen de fuentes oficiales (la Plataforma de Contratación del Sector Público y el Diario Oficial de la UE), cubren desde 2017 (con algunos anuncios de TED de 2016) y se actualizan automáticamente cada semana mediante GitHub Actions.

Inspirado en el trabajo de [Jaime Gómez-Obregón](https://github.com/JaimeObregon) con [contratosdecantabria.es](https://contratosdecantabria.es).

---

## 🎯 Objetivo del proyecto

ContratosCAM nace con una misión clara: **hacer que la contratación pública sea auditable por cualquier persona**, sin necesidad de conocimientos técnicos ni de instalar nada.

- **Para ciudadanos** — Saber qué empresas reciben dinero público y por qué concepto.
- **Para periodistas** — Detectar patrones, adjudicatarios recurrentes o contratos inusuales.
- **Para investigadores** — Acceder a datos estructurados y exportables para análisis propios.
- **Para desarrolladores** — Un proyecto open source reproducible que cualquiera puede auditar, replicar o adaptar a otra comunidad autónoma.

El código es completamente abierto. Cualquiera puede revisar cómo se descargan los datos, cómo se procesan y cómo se muestran. La metodología es transparente por diseño.

---

## 🌐 Demo

> 🌐 Disponible en [`https://albus-quinctus.github.io/ContratosCAM`](https://albus-quinctus.github.io/ContratosCAM)

### Capturas

![Portada: buscador, cifras clave y tabla de contratos](docs/capturas/portada.png)

![Ranking de adjudicatarios por importe total](docs/capturas/ranking.png)

![Ficha detallada de un contrato](docs/capturas/ficha.png)

Se regeneran con `npm run capturas`.

---

## ✨ Funcionalidades

- 🔍 **Búsqueda** por objeto del contrato, organismo o adjudicatario
- 📅 **Selector de años** — consulta uno o varios años, o todos; por defecto se cargan los dos más recientes
- 🔎 **Filtros** por tipo de contrato, procedimiento, estado, importe y fecha, entre otros
- 📊 **Estadísticas** y gráficas de distribución de contratos (4 gráficas Chart.js)
- 🏆 **Ranking** de adjudicatarios — empresas ordenadas por importe total, nº de contratos o importe medio, con filtros, gráfica y exportación CSV — y de administraciones
- 🏢 **Fichas** de organismo y de ayuntamiento, con indicadores de contratación para revisar, y ficha de empresa en el ranking
- 📄 **Ficha detallada** de cada contrato con enlace a la fuente oficial original y enlace para **avisar de un error**
- 🧾 **Contratos menores** de los perfiles alojados en PLACSP, desde el 28-12-2026
- 🗂️ **Página «Datos y metodología»** (español e inglés) — descargas anuales y diccionario de columnas, cómo se leen las cifras, glosario, cómo contribuir y marco legal
- 🔔 **Avisos de contratos nuevos** mediante fuentes Atom: generales, por organismo y por empresa
- 🔗 **Búsqueda en la URL** — se puede compartir un enlace a lo que se está viendo
- 💬 **Palabras técnicas explicadas** en la propia web
- 📥 **Exportación** de resultados en CSV (con protección contra CSV injection)
- 📱 **Diseño responsive** — funcional en móvil, tablet y escritorio
- 🔄 **Actualización automática** semanal de los datos
- 🌐 **Acceso público** sin registro ni instalación
- 🇬🇧 **Versión en inglés** en `/en/`

---

## 📂 Estructura del Proyecto

```
contratoscam/
├── .github/workflows/     # GitHub Actions: actualización, carga histórica, deploy, tests y vigilancia de los datos
├── data/
│   ├── raw/               # Datos descargados sin procesar (CSV, XML, Atom)
│   ├── processed/         # Datos limpios en JSON (generados por el pipeline)
│   │   └── contratos/     # Contratos publicados de la CAM, un fichero por año + indice.json
│   ├── trabajo/           # Copia de trabajo pendiente de validar y publicar (no se sube a git)
│   └── db/                # Base de datos SQLite local (para desarrollo)
├── docs/                  # Documentación adicional
│   ├── capturas/          # Capturas de la web para el README (npm run capturas)
│   ├── correcciones.md    # Registro de correcciones de los datos
│   ├── estado-datos.md    # Total y completitud de los datos publicados (npm run completitud)
│   └── fuentes-datos.md   # Guía de fuentes de datos oficiales
├── plans/                 # Arquitectura técnica y hoja de ruta
│   ├── arquitectura.md    # Decisiones técnicas y diagramas
│   ├── PRD.md             # Product Requirements Document
│   ├── roadmap.md         # Fases del proyecto
│   └── …                  # Procesos de trabajo y publicación, difusión e informes
├── scripts/               # Pipeline ETL (descarga → parseo → transformación → publicación → web)
│   ├── download.js        # Descarga los feeds Atom semanales de PLACSP
│   ├── download-historico.js # Descarga los ZIP anuales del histórico de PLACSP
│   ├── download-ted.js    # Descarga los anuncios de TED (UE), solo a mano
│   ├── parse.js           # Convierte CSV/XML a JSON
│   ├── parse-ted.js       # Convierte los anuncios de TED a JSON
│   ├── transform.js       # Limpia, normaliza e integra el lote en lo almacenado
│   ├── resolve-entities.js # Unifica empresas y organismos
│   ├── import-db.js       # Importa a SQLite
│   ├── validate.js        # Valida la copia de trabajo y la compara con lo publicado
│   ├── publicar-datos.js  # Publica la copia validada (exige confirmación)
│   ├── corregir-datos.js  # Aplica las correcciones de scripts/correcciones/
│   ├── build-web.js       # Genera el sitio y los datos que lee la web
│   ├── exportar-ocds.js   # Exporta los contratos a OCDS (solo en local)
│   ├── capturar-web.js    # Genera las capturas de la web con Playwright
│   ├── correcciones/      # Correcciones numeradas de los datos
│   └── lib/               # Utilidades compartidas (almacén, integración de lotes, feeds…)
├── src/web/               # Frontend de la aplicación (HTML + CSS + JS Vanilla)
│   ├── index.html         # Página principal: buscador, filtros, tabla, gráficas
│   ├── ranking.html       # Ranking de adjudicatarios y de administraciones
│   ├── organismo.html     # Ficha de organismo o de ayuntamiento
│   ├── datos.html         # Datos y metodología: descargas, cómo se leen las cifras, glosario, contribuir y marco legal
│   ├── sobre.html         # Redirección a datos.html (conserva el ancla de los enlaces antiguos)
│   ├── 404.html           # Página de error
│   ├── css/styles.css     # Estilos responsive (breakpoints 900/600/400px)
│   ├── img/               # Imagen para compartir en redes (compartir.png)
│   ├── js/
│   │   ├── app.js         # Lógica del buscador principal
│   │   ├── ranking.js     # Lógica del ranking de adjudicatarios
│   │   ├── administraciones.js # Pestaña de administraciones del ranking
│   │   ├── organismo.js   # Ficha de organismo y de ayuntamiento
│   │   ├── datos.js       # Carga del listado por años y detalle bajo demanda
│   │   ├── selector-anios.js # Selector de años
│   │   ├── estado-url.js  # Búsqueda y filtros en la URL
│   │   ├── i18n.js        # Traducciones (español e inglés)
│   │   └── presentacion.js # Formato de importes, fechas y etiquetas
│   └── locales/           # Textos de la web en español e inglés
├── tests/                 # Pruebas de la web (Playwright)
├── .nvmrc                 # Versión de Node.js del proyecto (20)
└── package.json           # Dependencias y scripts npm
```

---

## 🚀 Cómo ejecutar el proyecto localmente

### Requisitos previos

- [Node.js](https://nodejs.org) v20 o superior (ver `.nvmrc`)
- [Git](https://git-scm.com)

### Instalación

```bash
# 1. Clona el repositorio
git clone https://github.com/albus-quinctus/ContratosCAM.git
cd ContratosCAM

# 2. Instala las dependencias
npm install

# 3. Ejecuta el pipeline completo de datos
npm run etl

# 4. Genera y sirve el sitio localmente
npm run preview:web
# Abre http://localhost:3000/ en tu navegador
```

### Scripts disponibles

| Comando | Descripción |
|---------|-------------|
| `npm run download` | Descarga las últimas páginas de los feeds Atom de PLACSP (perfiles de contratante y plataformas agregadas) |
| `npm run download:historico -- --desde=2017 --dry-run` | Lista los ZIP del histórico de PLACSP (perfiles de contratante, plataformas agregadas y, desde 2018, contratos menores) que se descargarían; sin `--dry-run` los descarga, sin descomprimir, en `data/raw/historico/` |
| `npm run parse` | Convierte CSV/XML descargados a JSON; con `-- --historico` incluye el histórico descargado |
| `npm run transform` | Limpia y normaliza los datos |
| `npm run import-db` | Importa a SQLite |
| `npm run validate` | Valida la copia de trabajo y la compara con lo publicado |
| `npm run completitud` | Informe de solo lectura, en Markdown, de la completitud de cada campo y de los adjudicados sin NIF por año; con `-- --dir=RUTA` mide otra carpeta de contratos; su salida se publica en [`docs/estado-datos.md`](docs/estado-datos.md) |
| `npm run publicar` | Muestra los cambios de la copia de trabajo validada; con `-- --confirmar=N` la publica en `data/processed/contratos/` y genera `meta.json` |
| `npm run descartar` | Muestra qué se descartaría; con `-- --confirmar=N` descarta la copia de trabajo sin publicarla |
| `npm run eliminar` | Elimina contratos de forma explícita (pide `--motivo` y `--confirmar=N`) |
| `npm test` | Ejecuta todas las suites de pruebas (`scripts/_qa-*.js`): deduplicación, almacén de contratos, completitud, flujo de publicación y parseo de los feeds |
| `npm run test:web` | Prueba de humo de la web con Playwright: construye el sitio, lo sirve en local y comprueba que cada página (también `/en/`) carga los datos sin errores |
| `npm run lint` | Revisa el JavaScript con ESLint (reglas recomendadas: variables sin usar, globales sin definir, etc.) |
| `npm run tipos` | Comprueba con TypeScript los tipos de los JSDoc: `scripts/lib/` sin errores y el resto sin superar el tope |
| `npm run check` | Comprueba la sintaxis de todo el JavaScript (`node --check`) y los tipos (`npm run tipos`), pasa `npm run lint` y ejecuta `npm test` |
| `npm run etl` | Ejecuta todo el pipeline (download → parse → transform → resolve → import-db → validate) y muestra qué se publicaría |
| `node scripts/medir-pasos.js <script>` | Ejecuta `npm run <script>` y apunta su duración; con `--resumen` muestra la tabla de tiempos (los workflows la publican en su resumen) |
| `npm run capturas` | Regenera con Playwright las capturas de `docs/capturas/` y la imagen para compartir en redes (`src/web/img/compartir.png`); necesita el sitio servido en local (`npm run preview:web`) |
| `npm run serve` | Sirve la raíz del proyecto en `localhost:3000`; la web no tiene datos (los genera `npm run build:web`), usa `npm run preview:web` |
| `npm run dev` | Alias de `serve` (misma limitación: usa `npm run preview:web`) |

---

## 🔄 Pipeline de Datos

```
PLACSP: feeds semanales            PLACSP: ZIP del histórico       TED (UE): fuente histórica
(download.js)                      (download-historico.js)         (download-ted.js, a mano)
              │                               │                              │
              └───────────────────────────────┼──────────────────────────────┘
                                              ▼
                                         data/raw/           ← Datos crudos
                                              │
                                              ▼
                               parse.js / parse-ted.js       ← Convierte a JSON intermedio
                                              │
                                              ▼
                                        transform.js         ← Limpia, normaliza e integra el lote en lo ya almacenado
                                              │
                                              ▼
                                        data/trabajo/        ← Copia de trabajo, repartida por año
                                              │
                                              ▼
                                    resolve-entities.js      ← Unifica empresas y organismos
                                              │
                                              ▼
                                        import-db.js         ← Genera la base SQLite
                                              │
                                              ▼
                                        validate.js          ← Comprueba el esquema y compara con lo publicado
                                              │
                                              ▼
                                     publicar-datos.js       ← Publica solo una copia validada y sin cambios posteriores
                                              │
                                              ▼
                                       data/processed/       ← JSON publicado
                                              │
                                              ▼
                                        build-web.js         ← Genera el sitio y los datos que lee la web
                                              │
                                              ▼
                                       src/web/ + datos      ← Lo que se despliega en GitHub Pages
```

### Cómo se integran los datos

Cada ejecución de `transform` es una **carga**: integra un lote (el feed semanal, un periodo del histórico, otra fuente) en los contratos ya almacenados, sin partir de cero. Las reglas están en `scripts/lib/integrar-lote.js` y se comprueban con `npm test`:

- Un contrato se identifica por su URL de origen y recibe un `id` estable que no cambia en cargas posteriores.
- Integrar nunca elimina contratos ni sustituye un valor por uno vacío, e integrar dos veces el mismo lote no cambia nada.
- Si llegan varias versiones de un contrato, cada campo toma el valor de la versión de mayor rango: primero la fuente (PLACSP antes que TED) y después la fecha de modificación en origen (en UTC). El resultado no depende del orden de las cargas.
- Un estado con fecha de comprobación (`estado_verificado_en`) solo lo sustituye una versión de las fuentes posterior a esa fecha.
- Cada contrato indica en `fuentes` qué fuentes lo han aportado, y `indice.json` guarda el registro de cargas.

Para eliminar contratos hay que usar `npm run eliminar`, que exige motivo y confirmación con el número exacto. `validate` falla si desaparece algún contrato sin autorizar, y los eliminados no se vuelven a incorporar en cargas posteriores.

---

## 🔄 Automatización (GitHub Actions)

El pipeline de datos se ejecuta **automáticamente cada lunes a las 6:00 UTC** mediante GitHub Actions. El workflow:

1. Descarga los datos más recientes de PLACSP (TED-UE ya no se descarga: es una fuente histórica)
2. Parsea, transforma y valida los datos, y publica la copia de trabajo solo si la validación es correcta
3. Compara lo que aporta cada feed con las cargas anteriores y avisa en una issue (`pipeline-aviso`) si uno deja de llegar o cae de golpe
4. Hace commit automático si los datos cambiaron
5. Despliega la web actualizada en GitHub Pages
6. Si algo falla, **crea un issue automático** con el diagnóstico, o comenta en el que siga abierto

### Lanzar el workflow manualmente

Si necesitas actualizar los datos fuera del ciclo semanal:

1. Ve a la pestaña **Actions** del repositorio en GitHub
2. Selecciona el workflow **"Actualizar datos de contratos"** en la barra lateral
3. Haz clic en **"Run workflow"** → selecciona la rama `main` → **"Run workflow"**
4. Espera en torno a una hora (PLACSP descarga despacio). Al terminar, verás un resumen con el número de contratos procesados

### Carga histórica

El workflow **"Carga histórica de contratos"** (`carga-historica.yml`) carga el histórico de PLACSP. Solo se lanza a mano y en dos pasos:

1. **Simulación.** Lánzalo con los años y el feed que quieras, dejando vacíos `run_id` y `confirmar`. Descarga cada año y feed en un job distinto, integra los lotes y valida el resultado. No escribe nada en el repositorio: el resumen muestra los cambios por año, el tamaño de los ficheros y los valores para confirmar.
2. **Confirmación.** Lánzalo desde `main` con el `run_id` de la simulación y `confirmar` igual al número de contratos que indica. No vuelve a descargar: publica la copia validada de esa simulación, hace commit de los datos y despliega la web. Si los datos publicados han cambiado desde la simulación (por ejemplo, por la actualización semanal), se detiene y hay que simular de nuevo.

El feed se elige con la entrada `feed`: `todos` (por defecto), `perfiles`, `agregadas` o `menores`. Los menores solo tienen histórico desde 2018, así que no se crean jobs para los años anteriores. Lanza los dos pasos desde `main`. Si falla algún año, usa **"Re-run failed jobs"** en la misma ejecución: repite solo lo que falló y lo que dependía de ello.

La copia validada se guarda 14 días. Los dos workflows de datos no se ejecutan a la vez.

### Monitorización

- **Job Summary**: Cada ejecución publica un resumen con métricas (contratos totales, si hubo cambios)
- **Issues automáticos**: Cada fallo del pipeline crea un issue con la etiqueta `pipeline-error` o comenta en el abierto
- **Antigüedad de los datos**: `vigia-datos.yml` avisa (etiqueta `datos-antiguos`) si la última carga tiene más de 10 días
- **Huecos en los feeds**: si las páginas semanales no llegan hasta lo ya publicado, la descarga sigue hasta enlazar (como mucho, cuatro veces las previstas) y, si no lo consigue, falla
- **Logs**: Disponibles en la pestaña Actions → seleccionar la ejecución → ver logs de cada step

### Prevención de inactividad

> ⚠️ GitHub desactiva los cron jobs si el repositorio lleva 60 días sin actividad (commits o interacciones). Para evitarlo, el workflow también se puede lanzar manualmente con `workflow_dispatch`.

---

## 🗄️ Arquitectura de Base de Datos

El proyecto sigue una **estrategia de escalado progresivo**:

### Fase actual — JSON estático por años
Los datos procesados se publican como archivos JSON en el repositorio, un fichero por año más `indice.json`, y se sirven directamente desde GitHub Pages. Sin servidor, sin base de datos en la nube, sin coste. La web solo descarga el listado de los años que se seleccionan y pide el detalle de los contratos, en trozos, cuando hace falta.

**Volumen actual:** el total de contratos y la completitud de cada campo están en [`docs/estado-datos.md`](docs/estado-datos.md). La Fase 6 se evaluó con 66.921 contratos y 96,9 MB de JSON (datos publicados a 30-11-2026) y decidió mantener el JSON estático, optimizado: listado por año y detalle bajo demanda ([`plans/decision-fase6.md`](plans/decision-fase6.md)).

### Fase futura — Turso (SQLite en la nube)
Solo si se cumple alguno de los disparadores de la §6 de [`plans/decision-fase6.md`](plans/decision-fase6.md) se migrará a [Turso](https://turso.tech): SQLite gestionado en la nube, sin pausas por inactividad, con tier gratuito de 9 GB y compatible con el esquema ya diseñado.

**Adecuado para:** millones de contratos, búsqueda full-text avanzada, datos históricos completos.

> Ver [`plans/arquitectura.md`](plans/arquitectura.md) para el análisis técnico completo de esta decisión.

---

## 📊 Fuentes de Datos

| Fuente | Qué aporta | Formato |
|--------|------------|---------|
| [PLACSP](https://contrataciondelestado.es) — perfiles del contratante | Licitaciones publicadas directamente en la Plataforma; feed semanal e histórico anual desde 2017 | Atom (CODICE), ZIP anuales |
| [PLACSP](https://contrataciondelestado.es) — plataformas agregadas | Licitaciones de la plataforma propia de la Comunidad de Madrid, que PLACSP agrega | Atom (CODICE), ZIP anuales |
| [PLACSP](https://contrataciondelestado.es) — contratos menores | Contratos menores de los perfiles alojados en PLACSP (sindicación 1143); feed semanal e histórico anual desde 2018 (este último, pendiente de cargar) | Atom (CODICE), ZIP anuales |
| [TED](https://ted.europa.eu) — Diario Oficial de la UE | Fuente histórica (avisos de 2016-2017, sin actualización semanal): contratos que superan los umbrales europeos, con número de ofertas y criterios de adjudicación | API v3, XML |

El Portal de Transparencia y Datos Abiertos de la Comunidad de Madrid se estudiaron como fuente, pero no publican contratos individuales descargables. Ver [`docs/fuentes-datos.md`](docs/fuentes-datos.md).

**Completitud de los datos:** el total, el porcentaje de contratos con valor en cada campo y los adjudicados sin NIF por año están en [`docs/estado-datos.md`](docs/estado-datos.md).

**Contratos menores:** el pipeline incluye los de los perfiles alojados en PLACSP, de todo el territorio de la Comunidad y entidades locales incluidas; los de la administración autonómica que contrata desde su propia plataforma no, porque PLACSP no los publica (ver [`docs/fuentes-datos.md`](docs/fuentes-datos.md)). El histórico, desde 2018, se incorporará con la [carga histórica](#carga-histórica), pendiente de ejecutar.

Los datos son de **dominio público** y su reutilización está amparada por la [Ley 37/2007](https://www.boe.es/buscar/act.php?id=BOE-A-2007-19814) sobre reutilización de la información del sector público y la [Ley 19/2013](https://www.boe.es/buscar/act.php?id=BOE-A-2013-12887) de transparencia.

---

## 🛠️ Tecnologías

- **ETL / Scripts:** Node.js 20+, `fast-xml-parser` v5, `sql.js`
- **Calidad:** ESLint, comprobación de tipos con TypeScript sobre JSDoc, tests propios del pipeline y prueba de humo de la web con Playwright
- **Base de datos local:** SQLite (via `sql.js` — WebAssembly, sin compilación nativa)
- **Base de datos en la nube (futura):** [Turso](https://turso.tech) (aplazada, ver [`plans/decision-fase6.md`](plans/decision-fase6.md))
- **Frontend:** HTML5, CSS3, JavaScript Vanilla (sin frameworks)
- **Gráficas:** Chart.js 4.4, servido desde el propio sitio (`src/web/js/vendor/`) y cargado cuando la gráfica entra en pantalla
- **Seguridad:** escape XSS, validación de URLs, protección CSV injection
- **Deploy:** GitHub Pages (solo frontend + datos procesados)
- **CI/CD:** GitHub Actions (actualización semanal automática + validación)

### ¿Por qué JavaScript Vanilla y no React/Vue?

El frontend no usa ningún framework de forma deliberada:
- El frontend no necesita compilación ni transpilación: `npm run build:web` copia los ficheros tal cual y genera los datos que lee la web.
- El estado de la aplicación es simple: una lista de contratos, filtros activos y página actual.
- El código es más fácil de auditar y entender para cualquier persona que quiera replicarlo.
- Reduce la barrera de entrada para contribuidores.

---

## 🗺️ Hoja de Ruta

Ver [`plans/roadmap.md`](plans/roadmap.md) para el plan completo de desarrollo.

- [x] Fase 0 — Preparación, estructura e infraestructura segura
- [x] Fase 1 — Pipeline ETL funcional con datos reales (1.393 contratos CAM)
- [x] Fase 2 — Base de datos SQLite local
- [x] Fase 3 — Web pública en GitHub Pages (MVP) con buscador, filtros, gráficas y diseño responsive
- [x] Fase 4 — Visualizaciones, estadísticas y **página de ranking de adjudicatarios**
- [x] Fase 5 — Automatización y actualización semanal (cron + notificación de errores + verificación de salud)
- [x] Fase 5b — Datos históricos de PLACSP desde 2017 (web por años)
- [x] Fase 5c — Integración TED-UE (contratos europeos enriquecidos)
- [x] Fase 5d — Estado del contrato y actualización incremental
- [x] Fase 5e — Ampliación de cobertura, cerrada (la búsqueda avanzada en CSV no se puede automatizar; el enriquecimiento de NIF se ha retirado)
- [x] Fase 6 — JSON estático optimizado (Turso aplazado)
- [ ] Fase 7 — Pulido, dominio propio y difusión (en curso)

---

## 🤝 Cómo contribuir

Este proyecto es open source y acepta contribuciones. Algunas formas de ayudar:

- **Verificar URLs de descarga** — Las fuentes oficiales cambian con frecuencia.
- **Mejorar el parseo** — Los formatos CSV/XML de las fuentes públicas son inconsistentes.
- **Reportar errores en los datos** — Si encuentras un contrato mal procesado, abre un issue.
- **Adaptar el proyecto** — ¿Quieres hacer lo mismo para otra comunidad autónoma? El código está diseñado para ser reutilizable.

Cada cambio va en su propia rama `tarea/<tema>` creada desde `develop`, con el pull request contra `develop`. El proceso completo (commits, tareas en paralelo y ficheros con un único dueño por ronda) está en [`plans/proceso-trabajo.md`](plans/proceso-trabajo.md).

---

## 📖 Documentación

- [`plans/arquitectura.md`](plans/arquitectura.md) — Arquitectura técnica y decisiones de diseño
- [`plans/roadmap.md`](plans/roadmap.md) — Hoja de ruta detallada por fases
- [`plans/proceso-trabajo.md`](plans/proceso-trabajo.md) — Ramas, commits y tareas en paralelo
- [`docs/fuentes-datos.md`](docs/fuentes-datos.md) — Guía de fuentes de datos oficiales
- [`docs/estado-datos.md`](docs/estado-datos.md) — Cifras actuales de los datos (total y completitud)

---

## ⚖️ Licencia

Este proyecto está bajo la licencia **MIT**. Los datos utilizados son públicos y de libre reutilización conforme a la legislación española vigente.

---

## 👤 Autor

Proyecto personal de portfolio desarrollado como estudiante de DAM.

- GitHub: [Albus Quinctus](https://github.com/albus-quinctus)

---

## 🙏 Créditos

- [Jaime Gómez-Obregón](https://github.com/JaimeObregon) por la inspiración y el trabajo original en [contratosdecantabria.es](https://contratosdecantabria.es)
- Comunidad de Madrid por publicar los datos en abierto
- Ministerio de Hacienda por mantener la Plataforma de Contratación del Sector Público
