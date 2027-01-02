# Fuentes de Datos — ContratosCAM

## Introducción

ContratosCAM es una herramienta de transparencia ciudadana. Su valor depende directamente de la calidad y completitud de los datos que procesa. Esta guía documenta las fuentes de datos oficiales utilizadas, cómo acceder a ellas, en qué formato están y qué problemas de calidad presentan.

**Principio fundamental:** Cada contrato que aparece en la web incluye siempre un enlace a su fuente oficial original. Los datos nunca se modifican de forma que induzcan a error; solo se normalizan para facilitar la búsqueda y comparación.

---

## Fuente Principal: Plataforma de Contratación del Sector Público (PLACSP)

**URL:** https://contrataciondelestado.es
**Mantenida por:** Ministerio de Hacienda

Esta es la fuente más completa y estructurada. Contiene contratos de **todas las administraciones públicas españolas**, incluyendo la Comunidad de Madrid. Es la fuente de referencia para licitaciones y adjudicaciones.

### Cómo descargar datos manualmente

1. Ve a https://contrataciondelestado.es/wps/portal/plataforma
2. Sección **"Datos Estadísticos"** → **"Descargas"**
3. Filtra por **Comunidad Autónoma: Madrid**
4. Descarga en formato **CSV** o **XML (CODICE)**

### Feed Atom (usado por el pipeline)

PLACSP publica feeds Atom con las licitaciones más recientes. El pipeline de ContratosCAM usa el feed completo de perfiles de contratante:

```
https://contrataciondelestado.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom
```

> ⚠️ **Nota:** Este feed contiene licitaciones de toda España. El script `transform.js` debe filtrar por los organismos de la Comunidad de Madrid.

### Formato de los datos (CSV)

| Campo | Descripción | Ejemplo |
|-------|-------------|---------|
| `NumExpediente` | Número de expediente | `CM/2024/001234` |
| `Objeto` | Descripción del contrato | `Suministro de material de oficina` |
| `TipoContrato` | Tipo según LCSP | `Suministros` |
| `Procedimiento` | Procedimiento de adjudicación | `Abierto simplificado` |
| `OrganoContratacion` | Organismo que contrata | `Consejería de Educación` |
| `ImporteAdjudicacion` | Importe sin IVA (€) | `45000.00` |
| `ImporteConIVA` | Importe con IVA (€) | `54450.00` |
| `Adjudicatario` | Empresa o persona adjudicataria | `Empresa S.L.` |
| `NIF` | NIF del adjudicatario | `B12345678` |
| `FechaPublicacion` | Fecha de publicación | `2024-03-15` |
| `FechaAdjudicacion` | Fecha de adjudicación | `2024-04-20` |
| `URLPublicacion` | Enlace al anuncio oficial | `https://...` |

### Formato de los datos (Atom/XML CODICE)

El feed Atom usa el estándar CODICE (Common Data Interface for Contracting Entities), basado en UBL. Los campos relevantes son:

| Campo XML | Campo normalizado | Notas |
|-----------|------------------|-------|
| `entry/id` | `id_entrada` | Identificador de la entrada en el feed; con él casan sus bajas |
| `cbc:ContractFolderID` | `expediente` | Número de expediente |
| `cac:ProcurementProject/cbc:Name` | `objeto` | Descripción del contrato |
| `cac:ProcurementProject/cbc:TypeCode` | `tipo` | Código de tipo de contrato (SyndicationContractCode) |
| `cac:ProcurementProject/cbc:SubTypeCode` | `subtipo` | Código de subtipo |
| `cbc:ProcedureCode` | `procedimiento` | Código de procedimiento |
| `cac:PartyName/cbc:Name` | `organismo` | Nombre del órgano de contratación |
| `cbc:TaxExclusiveAmount` | `importe` | Importe sin IVA |
| `cbc:TotalAmount` | `importe_iva` | Importe con IVA |
| `cbc-place-ext:ContractFolderStatusCode` | `estado_xml` | Estado del feed traducido (`ADJ` → `adjudicado`); si el código no se reconoce, se guarda tal cual |
| `cac:RequiredCommodityClassification/cbc:ItemClassificationCode` | `cpv` | Código CPV de la categoría de compra |
| `cbc:DurationMeasure` | `duracion_valor` | Duración tal como la publica la fuente |
| `cbc:DurationMeasure/@unitCode` | `duracion_unidad` | Unidad de la duración según CODICE PeriodUnitCode-1.04: `DAY`, `MON` o `ANN`; `MON` si no viene. Una unidad desconocida se conserva y `parse.js` avisa |
| (calculado) | `duracion_meses` | Meses redondeados, con 30 días por mes y 12 meses por año (`scripts/lib/duracion.js`); `null` si dan 0 o la unidad es desconocida |
| `cbc:EstimatedOverallContractAmount` | `valor_estimado` | Valor estimado total |
| `cac:TenderResult/cbc:ReceivedTenderQuantity` | `num_ofertas` | Ofertas recibidas; con varios lotes, el máximo de los lotes. 0 = desierto |
| `cac:TenderResult/cac:Contract/cbc:IssueDate` | `fecha_formalizacion` | Fecha de formalización; con varios lotes, la más antigua |

### Estado del contrato (`estado`)

El campo `estado` es un valor **derivado** calculado por `scripts/transform.js` a partir del código XML y los datos disponibles. No se toma directamente del feed; se infiere con la función `derivarEstado()`:

| Código XML (`cbc-place-ext:ContractFolderStatusCode`) | Datos adicionales | Estado derivado |
|--------------------------|-------------------|-----------------|
| `ANUL` | — | `anulado` |
| `RES` | — | `resuelto` |
| cualquiera | `fecha_formalizacion` presente | `formalizado` |
| cualquiera | `adjudicatario` + `fecha_adjudicacion` | `adjudicado` |
| `ADJ` | — | `adjudicado` |
| `PRE` | — | `pre_adjudicado` |
| `EV` | — | `en_evaluacion` |
| `PUB` o vacío | publicado hace >6 meses | `posiblemente_resuelto` |
| `PUB` o vacío | publicado hace ≤6 meses | `en_licitacion` |

El campo `estado_xml` guarda el estado del feed traducido a texto (`PUB` → `publicado`, `ADJ` → `adjudicado`…, según `ESTADOS_XML` de `scripts/lib/estados.js`); solo conserva el código original si no está en esa tabla.

El estado sale del feed de sindicación. PLACSP publica una entrada nueva en cada cambio, así que el ETL semanal recoge los cambios de estado. La comprobación en la ficha web se retiró porque PLACSP la rechaza. El campo `estado_verificado_en` se mantiene en los datos, pero hoy no lo rellena ningún proceso.

### Bajas del feed (`at:deleted-entry`)

Además de entradas, el feed (y los ZIP del histórico) trae bajas: `<at:deleted-entry ref="…" when="…"><at:comment type="…"/></at:deleted-entry>`, según el apartado 3.1.2 de la [especificación de sindicación](https://contrataciondelestado.es/datosabiertos/especificacion-sindicacion.pdf). `ref` es el `<id>` de la entrada (identifica la licitación, no una versión), así que una baja no trae ni organismo ni expediente.

| Motivo (`type`) | Significado | Qué hace el pipeline |
|-----------------|-------------|----------------------|
| `ANULADA` | El expediente se ha anulado | Anota la baja y, si es más reciente que la versión guardada, el contrato pasa a `anulado` (`estado_codigo` `ANUL`) |
| `CERRADA` | El expediente se ha cerrado o archivado | Solo anota la baja |

`parse.js` guarda todas las bajas, de cualquier administración, en `data/raw/parsed-bajas.json`, y la integración (`scripts/lib/integrar-lote.js`) las casa por `id_entrada` y anota la más reciente en `baja_en_origen` (`{ motivo, fecha }`). Una entrada posterior a la baja gana después, como cualquier versión más nueva. Una baja sin contrato en el almacén se ignora. Los contratos ya guardados no tienen `id_entrada` hasta que vuelven a llegar en el feed o se recarga el histórico, y hasta entonces sus bajas no casan. `baja_en_origen` no se muestra en la web.

### Contratos menores (sindicación 1143)

PLACSP publica tres conjuntos de datos de licitaciones ([datos abiertos de PLACSP](https://contrataciondelsectorpublico.gob.es/wps/portal/plataforma/datos_abiertos/datos_abiertos), consultado el 23-12-2026):

| Sindicación | Contenido | ¿Lo carga el pipeline? |
|-------------|-----------|------------------------|
| 643 | Perfiles de contratante alojados en PLACSP, **sin contratos menores** | Sí (`FUENTE.PLACSP`) |
| 1044 | Plataformas agregadas (como la de la Comunidad de Madrid), **sin contratos menores** | Sí (`FUENTE.PLACSP_AGREGADAS`) |
| 1143 | **Contratos menores** de los perfiles alojados en PLACSP | Sí (`FUENTE.PLACSP_MENORES`) |

El feed de menores se descarga cada semana como los otros dos (30 páginas como máximo, unos 135 MB si cada una ocupa 4,5 MB) y el histórico, en ZIP, **desde 2018**: el de 2017 no está publicado. Sus contratos aparecen en el almacén cuando se ejecute el pipeline con estos ficheros; el histórico se carga con el workflow "Carga histórica de contratos" (`carga-historica.yml`, `feed` = `menores` o `todos`). Antes de la corrección de procedimientos según CODICE 2.13 (#73), 33 contratos salían con procedimiento `menor` sin serlo: llevaban el código 8, que es concurso de proyectos. En los otros dos feeds hoy no hay ninguno.

**Los menores de la propia Comunidad de Madrid siguen sin estar:** PLACSP **no publica en ningún feed los menores de las plataformas agregadas**. Los de la administración autonómica que contrata desde su propia plataforma (consejerías, SERMAS y entes de la CAM, que llegan por la 1044) no se pueden cargar desde PLACSP con la 1143.

**Medición previa a la incorporación (23-12-2026).** Se descargó **una sola página** del feed, sin seguir la paginación:

```
https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1143/contratosMenoresPerfilesContratantes.atom
```

| Medida | Valor |
|--------|-------|
| Tamaño de la página | 4,5 MB |
| Entradas (toda España) | 460, más 1 borrada |
| Periodo que cubren | 22-12-2026 14:05 a 23-12-2026 02:17 (unas 12 horas) |
| Código de procedimiento | `6` en las 460 |
| Estado (`ContractFolderStatusCode`) | `RES` en las 460 |
| Entradas que pasan `esDeCAM()` (`scripts/lib/filtro-cam.js`) | 21 (4,6 %) |
| Organismos de esas 21 | 7 ayuntamientos y 1 mancomunidad (jerarquía `ENTIDADES LOCALES > Comunidad de Madrid`); ninguna de la administración autonómica ni del Ayuntamiento de Madrid |
| Importe sin IVA de esas 21 | 120.867 € en total; el mayor, 20.510 € |
| Ya en el almacén | Ninguna (2 coinciden solo en el número de expediente, con otro organismo) |

Una sola página de medio día no permite estimar el volumen anual con fiabilidad. A ese ritmo serían decenas de menores al día del territorio de la Comunidad, del orden de miles al año, todos de entidades locales.

**Alcance:** los menores de todo el territorio de la Comunidad, entidades locales incluidas (el filtro es el mismo que en los otros feeds). **Histórico:** falta medir cuánto ocupan los ZIP. Se carga con el workflow "Carga histórica de contratos", que baja cada año en un job distinto, con cuatro a la vez como máximo, para no repetir el bloqueo de IP por descarga masiva.

---

## Fuente Secundaria: Portal de Contratos Públicos de la CAM

**URL:** https://contratos-publicos.comunidad.madrid
**Mantenida por:** Comunidad de Madrid (Dirección General de Patrimonio y Contratación)

Portal informativo de la Comunidad de Madrid sobre contratación pública. Incluye:
- Perfil de contratante
- Publicidad de las contrataciones
- Sistema Licit@ (licitación electrónica)
- Contratación centralizada

### Estado actual (verificado julio 2026)

⚠️ **Este portal NO ofrece datos descargables** (CSV, JSON, XML) de contratos individuales. Es un portal informativo construido con Drupal que enlaza a PLACSP para la publicación de licitaciones.

Los contratos de la CAM se publican **a través de PLACSP**, que es la fuente que usa nuestro pipeline. De los contratos menores solo se cargan los de los perfiles alojados en PLACSP, no los de la administración autonómica: ver [Contratos menores](#contratos-menores-sindicación-1143).

### Contacto

- Email: contratospublicos@madrid.org
- Subdirección General de Coordinación de la Contratación Pública

---

## Fuente Terciaria: Datos Abiertos CAM

**URL:** https://datos.comunidad.madrid
**Mantenida por:** Comunidad de Madrid
**API CKAN:** https://datos.comunidad.madrid/catalogo/api/3/action/package_search

### Estado actual (verificado julio 2026)

⚠️ **Este portal NO tiene contratos individuales.** Los datasets disponibles sobre contratación son exclusivamente **datos estadísticos agregados**:

| Dataset | Contenido | Útil para nosotros |
|---------|-----------|-------------------|
| Contratos administrativos por tipo de contrato | Importes totales por año y tipo | ❌ No (agregado) |
| Contratos administrativos por formas de adjudicación | Importes totales por año y forma | ❌ No (agregado) |
| Contratos administrativos por procedimientos de adjudicación | Importes totales por año y procedimiento | ❌ No (agregado) |

### Cómo se verificó

```bash
# API CKAN funcional
curl -s -L "https://datos.comunidad.madrid/catalogo/api/3/action/package_search?q=contratacion&rows=20"

# Resultado: solo 3 datasets, todos con datos agregados por año (no contratos individuales)
```

### Formato de URL de descarga (para referencia futura)

```
https://datos.comunidad.madrid/dataset/{UUID_DATASET}/resource/{UUID_RECURSO}/download/{NOMBRE_ARCHIVO}.csv
```

> 💡 **Nota:** Si en el futuro la CAM publica un dataset de contratos individuales en este portal, se puede integrar fácilmente al pipeline añadiendo una fuente CSV en `scripts/download.js`.

---

## Fuente Secundaria: Registro de Contratos del Sector Público (PLACE)

**URL:** https://www.hacienda.gob.es/es-ES/Areas%20Tematicas/Patrimonio%20del%20Estado/Contratacion/Paginas/Registro-de-Contratos.aspx
**Mantenida por:** Ministerio de Hacienda — Intervención General de la Administración del Estado (IGAE)

El Registro de Contratos del Sector Público publica ficheros XML anuales con todos los contratos formalizados por las administraciones públicas españolas. A diferencia del feed Atom de PLACSP (que muestra licitaciones en curso), estos ficheros contienen **contratos ya formalizados** — es decir, el dato definitivo de lo que se adjudicó y pagó.

### ¿Qué aporta respecto a PLACSP?

| Aspecto | PLACSP (feed Atom) | PLACE (Registro) |
|---------|-------------------|-----------------|
| Tipo de dato | Licitaciones en curso y recientes | Contratos formalizados |
| Cobertura temporal | Últimas semanas (feed rolling) | 2008–presente |
| Formato | Atom/XML CODICE | XML CODICE |
| Actualización | Diaria | Anual (ficheros por año) |
| Filtrado | Requiere filtrar por CAM | Requiere filtrar por CAM |

### Formato de los datos

Los ficheros XML usan el mismo estándar **CODICE** que el feed Atom de PLACSP. Esto significa que el parser existente (`scripts/parse.js`) puede reutilizarse con mínimas adaptaciones.

**Campos adicionales disponibles en PLACE:**
- Fecha de formalización del contrato
- Importe de adjudicación definitivo (vs. presupuesto de licitación)
- Duración del contrato
- Modificaciones contractuales

### Cómo descargar datos

```bash
# Los ficheros se publican como XML anuales en la web de Hacienda
# URL patrón (verificar anualmente):
https://www.hacienda.gob.es/.../contratos_2024.xml
https://www.hacienda.gob.es/.../contratos_2023.xml
# etc.
```

> ⚠️ **Nota:** Las URLs exactas deben verificarse en la web de Hacienda. Los ficheros son estáticos y no cambian una vez publicados.

### Estado actual (verificado agosto 2026)

❌ **No accesible.** Todas las URLs conocidas de los ficheros XML anuales del Registro de Contratos devuelven **404**. Se investigaron las siguientes fuentes sin éxito:

- `https://www.hacienda.gob.es/...` — URLs de descarga directa: 404
- `https://datos.gob.es/es/catalogo/e00125901-registro-de-contratos-del-sector-publico` — Dataset registrado pero sin distribuciones (items vacío)
- `https://transparencia.gob.es/transparencia/transparencia_Home/index/MasSobreTransparencia/Contratacion.html` — Solo datos estadísticos agregados, no contratos individuales
- `https://www.igae.pap.hacienda.gob.es/sitios/igae/es-ES/Contabilidad/ContabilidadPublica/CPE/Paginas/rcsp.aspx` — Página informativa sin descarga de datos

> 🔜 **Fase 5e (Bloque C)** — Pendiente de re-verificar periódicamente. Si en el futuro se publican los ficheros XML, el parser existente (`scripts/parse.js`) puede reutilizarse con mínimas adaptaciones al ser el mismo formato CODICE.

---

## Fuente Terciaria: TED — Tenders Electronic Daily (UE)

**URL:** https://ted.europa.eu
**API:** https://ted.europa.eu/api/v3.0/notices/search
**Documentación:** https://docs.ted.europa.eu
**Mantenida por:** Oficina de Publicaciones de la Unión Europea

> **Fuente histórica.** Desde diciembre de 2026 TED no se descarga en la actualización semanal. Se conservan los 619 contratos ya cargados, con avisos de 2016 y 2017, que se corrigen aparte. Ver [Situación actual](#situación-actual-de-ted-diciembre-de-2026).

Los contratos que superan los **umbrales europeos** se publican obligatoriamente en el Diario Oficial de la UE a través de TED. Para la Comunidad de Madrid, esto incluye:
- Contratos de servicios > ~221.000€
- Contratos de obras > ~5.538.000€
- Contratos de suministros > ~221.000€

### ¿Qué aporta respecto a PLACSP?

TED no sustituye a PLACSP sino que lo **enriquece** con datos adicionales:

| Campo TED | Descripción | Disponible en PLACSP |
|-----------|-------------|---------------------|
| `num_ofertas` | Número de ofertas recibidas | Sí (`cbc:ReceivedTenderQuantity` por lote) |
| `criterios_adjudicacion` | Criterios y ponderaciones | ❌ No (solo código de procedimiento) |
| `subcontratacion` | Porcentaje subcontratado | ❌ No |
| `ofertas_rechazadas` | Número de ofertas excluidas | ❌ No |
| `pais_adjudicatario` | País de la empresa ganadora | ❌ No |

### API REST v3

La API de TED es pública, gratuita y no requiere autenticación para búsquedas básicas.

```bash
# Buscar contratos de la Comunidad de Madrid (NUTS ES3)
curl -s "https://ted.europa.eu/api/v3.0/notices/search?q=buyer-country%3DESP%20AND%20buyer-nuts-code%3DES3&fields=BT-01-notice,BT-21-Procedure,BT-142-LotResult,BT-27-Procedure&limit=100&page=1"
```

**Parámetros clave:**
- `buyer-country=ESP` — País del comprador: España
- `buyer-nuts-code=ES3` — Código NUTS: Comunidad de Madrid
- `fields` — Campos a devolver (Business Terms del eForms standard)
- `limit` / `page` — Paginación

**Formato de respuesta:** JSON nativo (no XML). Cada notice contiene los Business Terms (BT) del estándar eForms.

### Campos relevantes del estándar eForms

| Business Term | Campo | Descripción |
|--------------|-------|-------------|
| BT-01 | Procedure Legal Basis | Base legal del procedimiento |
| BT-21 | Procedure Title | Título/objeto del contrato |
| BT-27 | Estimated Value | Valor estimado |
| BT-142 | Winner | Adjudicatario |
| BT-144 | Not Awarded Reason | Motivo de no adjudicación |
| BT-156 | Group Leader | Empresa líder en UTE |
| BT-171 | Tender Rank | Posición de la oferta |
| BT-709 | Subcontracting Value | Valor subcontratado |
| BT-712 | Buyer Review Complaints | Recursos presentados |

### Límites de la API

- **Rate limit:** No documentado explícitamente, pero se recomienda max 1 req/segundo
- **Paginación:** Máximo 100 resultados por página
- **Sin autenticación** para búsquedas (se requiere API key solo para notificaciones push)

### Anuncios antiguos: paquetes mensuales

La búsqueda de la API solo alcanza los anuncios de los **últimos diez años**, aproximadamente (comprobado en diciembre de 2026). Los anteriores se obtienen de los [paquetes mensuales oficiales](https://docs.ted.europa.eu/ODS/latest/reuse/download-xml.html):

```
https://ted.europa.eu/packages/monthly/AAAA-M
```

- Cada paquete es un `tar.gz` (`application/gzip`, unos 150 MB) con todos los anuncios de ese mes, de toda la UE, en carpetas por día: `20160721_139/251100_2016.xml`.
- El mes admite las dos formas, `2016-7` y `2016-07`.
- El mes del paquete es el de la fecha de publicación del anuncio.
- Las rutas `/packages/notice/monthly/…` y `/en/notice/…/xml` responden 202 sin contenido: no sirven.

`scripts/descargar-paquetes-ted.js` los usa para recuperar los anuncios de contratos ya almacenados (no descubre anuncios nuevos) y completar los contratos de TED almacenados sin `procedimiento` o sin `tipo`:

```bash
npm run descargar-paquetes-ted                  # simulación: contratos, meses y URL
npm run descargar-paquetes-ted -- --descargar   # deja los XML buscados en data/raw/ted/
npm run parse:ted && npm run transform          # los integra, rellenando solo lo que falta
```

`transform.js` exige `data/raw/parsed-licitaciones.json`: si no existe, hay que crearlo con `[]` antes. Con `--todos` se recuperan los anuncios de todos los contratos de TED, y con `--paquetes=CARPETA` se usan los `AAAA-M.tar.gz` ya descargados.

### Situación actual de TED (diciembre de 2026)

📦 **Fuente histórica.** La base conserva 619 contratos de TED (617 publicados en 2016 y 2 en 2017). `transform` no los borra aunque el lote no traiga TED: integrar solo añade o fusiona. La actualización semanal ya no descarga TED, por estos motivos:

- `scripts/download-ted.js` pide `buyer-country=ESP AND buyer-city=Madrid` sin orden y se queda en 20 páginas de 100. La API devuelve primero lo más antiguo, así que cada semana se volvían a bajar los mismos 2.000 avisos de 2016 y, al avanzar la ventana de diez años, irían entrando avisos de 2017 sin haberlo decidido.
- Los avisos en formato eForms (desde 2023) no se leen.
- En las adjudicaciones de Madrid publicadas en TED en 2025, el 77 % son de la Administración General del Estado y de empresas estatales, y solo en torno al 16 % de la Comunidad. Lo de la Comunidad ya entra por PLACSP, con NIF.

Los scripts `download:ted`, `parse:ted`, `etl:ted` y `descargar-paquetes-ted` se mantienen para uso manual. Para volver a leer anuncios antiguos se usan los [paquetes mensuales](#anuncios-antiguos-paquetes-mensuales), no la API.

**Resultados de la integración (agosto 2026):**
- ~139.735 notices disponibles para Madrid (filtro: `buyer-country=ESP AND buyer-city=Madrid`)
- 599 contratos TED integrados en el dataset (20,2% del total)
- 81% de contratos TED con `criterios_adjudicacion` extraídos
- 61 contratos con `num_ofertas` enriquecido
- Deduplicación multi-fuente funcional: PLACSP como base, TED enriquece campos exclusivos sin sobreescribir

**Campos enriquecidos disponibles en el dataset:**
- `num_ofertas` — número de ofertas recibidas
- `ted_publication_number` — referencia al anuncio en TED (con enlace directo)
- `criterios_adjudicacion` — array con criterios y ponderaciones (precio vs. calidad)
- `ted_referencia_anuncio_anterior` — referencia en el DOUE del anuncio anterior al que remite el aviso (`REF_NOTICE/NO_DOC_OJS`). No es el expediente: sin expediente en el formulario, se usa el número de publicación

`parse-ted.js` descarta los anuncios de compradores del Estado, aunque se ejecuten en Madrid (lista en `scripts/lib/filtro-cam.js`).

---

## Fuente de Verificación: BOCAM

**URL:** https://www.bocm.es
**Mantenida por:** Comunidad de Madrid

El Boletín Oficial de la Comunidad de Madrid publica los contratos como anuncios oficiales. Útil para:
- Verificar datos de contratos específicos
- Obtener información adicional no disponible en CSV
- Consultar contratos históricos anteriores a la digitalización de las otras fuentes

No se usa como fuente primaria del pipeline por la dificultad de parsear PDFs, pero es la referencia legal definitiva.

---

## Estrategia de Descarga del Pipeline

```
Prioridad 1: PLACSP (feed Atom) ✅ ACTIVO
└── Licitaciones recientes de todos los organismos CAM
└── Actualización: diaria (el feed se actualiza continuamente)
└── Automatizado en scripts/download.js, con tres feeds (scripts/lib/feeds-placsp.js):
    └── Perfiles de contratante (sindicación 643): 50 páginas por semana
    └── Plataformas agregadas sin menores (sindicación 1044): 30 páginas por semana (~2 semanas)
    └── Contratos menores (sindicación 1143): 30 páginas por semana (ver "Contratos menores")
└── Modo completo: 500 páginas por feed
└── Acumulación incremental: transform.js combina con histórico existente

Prioridad 2: TED-UE 📦 HISTÓRICA (fuera de la actualización semanal)
└── Contratos sobre umbrales europeos con datos enriquecidos, avisos de 2016-2017
└── Actualización: ninguna; los scripts download-ted.js y parse-ted.js quedan para uso manual
└── Contratos integrados: ver docs/estado-datos.md (campo ted_publication_number)

Prioridad 3: PLACE — Registro de Contratos (XML anuales) ❌ NO ACCESIBLE
└── Contratos formalizados históricos (2008–presente)
└── Actualización: anual (ficheros estáticos)
└── Estado: todas las URLs conocidas devuelven 404 (verificado agosto 2026)
└── Pendiente de re-verificar en Fase 5e (Bloque C)

DESCARTADAS:
❌ Portal Transparencia CAM — No tiene datos descargables
❌ Datos Abiertos CAM — Solo datos estadísticos agregados
❌ BOCAM — Requiere scraping de PDFs (futura consideración)

Deduplicación:
└── Clave: expediente + organismo (normalizado)
└── Prioridad de datos: PLACSP base + TED enriquece campos exclusivos
└── TED no sobreescribe campos de PLACSP; solo añade criterios, ted_publication_number y num_ofertas si PLACSP no lo trae
└── Acumulación incremental: cada ejecución semanal añade contratos nuevos sin perder histórico
```

---

## Problemas Conocidos de Calidad de Datos

Estos son los problemas más frecuentes que el script `scripts/transform.js` debe resolver:

| Problema | Frecuencia | Solución implementada |
|----------|-----------|----------------------|
| Importes como texto con comas (`45.000,00 €`) | Alta | Eliminar `.`, reemplazar `,` por `.`, parsear a float |
| Fechas en formato `DD/MM/YYYY` | Alta | Convertir a `YYYY-MM-DD` (ISO 8601) |
| Nombres de organismos inconsistentes | Media | Tabla de equivalencias + normalización de mayúsculas |
| NIF con guiones o espacios (`B-12.345.678`) | Media | Eliminar caracteres no alfanuméricos |
| Campos vacíos como string vacío (`""`) | Alta | Convertir a `null` |
| Duplicados entre fuentes | Baja-Media | Deduplicar por `expediente` + `organismo` |
| Codificación ISO-8859-1 en algunos CSV | Media | Detectar y convertir a UTF-8 al leer |
| Campos con saltos de línea dentro de comillas | Baja | Usar `relax_column_count: true` en csv-parse |
| Importes negativos (correcciones) | Baja | Registrar como `null` con nota en logs |
| Estado obsoleto (feed captura estado al descargar) | Alta | `derivarEstado()` infiere estado con lógica combinada; el ETL semanal recoge la entrada nueva que PLACSP publica en el feed en cada cambio |
| NIF del adjudicatario ausente (~6 % de los adjudicados, dic-2026) | Baja | El NIF viene del feed (`scripts/lib/nif-adjudicatario.js` lo lee también del esquema `OTROS`). La búsqueda en la ficha web de PLACSP y en OpenCorporates se retiró: PLACSP rechaza las fichas y no encontró ninguno en 142 consultas |
| `cpv` y `duracion_meses` ausentes en contratos antiguos | Media | Extraídos del XML CODICE cuando disponibles; null si no |
| Duración guardada antes de leer la unidad (dic-2026) | Media | Los contratos ya guardados no tienen `duracion_valor` ni `duracion_unidad`, y sus `duracion_meses` pueden ser años leídos como meses hasta la recarga del histórico. La corrección `005` (`npm run corregir`) deja en `null` los 0 meses guardados, que eran plazos de menos de 15 días |

---

## Consideraciones Legales

### Marco legal de reutilización

- **Ley 37/2007** de reutilización de la información del sector público
- **Real Decreto 1495/2011** que desarrolla la ley anterior
- **Ley 19/2013** de transparencia, acceso a la información pública y buen gobierno
- **Reglamento (UE) 2019/1024** sobre datos abiertos y reutilización de la información del sector público

### Lo que puedes hacer con estos datos

- ✅ Descargar y almacenar los datos
- ✅ Procesar, transformar y normalizar los datos
- ✅ Publicar los datos procesados con atribución a la fuente
- ✅ Crear aplicaciones basadas en los datos
- ✅ Uso comercial (con atribución)
- ✅ Análisis periodístico e investigación

### Lo que debes hacer siempre

- ✅ Citar la fuente original en cada contrato (enlace al anuncio oficial)
- ✅ No modificar los datos de forma que induzcan a error
- ✅ Respetar el `robots.txt` si se hace scraping web (no aplica a descargas de datos abiertos)
- ✅ Añadir delays entre peticiones para no sobrecargar los servidores públicos
- ✅ Indicar claramente la fecha de última actualización de los datos

---

## Cómo Verificar que las URLs Siguen Siendo Válidas

Las URLs de descarga de datos públicos cambian con frecuencia. Para verificarlas:

```bash
# Verificar que una URL devuelve datos (no un error 404)
curl -I "https://datos.comunidad.madrid/catalogo/dataset/.../download/contratos.csv"

# Descargar manualmente y verificar el contenido
curl -L "https://..." -o test.csv
head -5 test.csv
```

Si una URL deja de funcionar:
1. Busca el dataset en el portal correspondiente
2. Localiza la nueva URL de descarga directa
3. Actualiza `scripts/download.js` con la nueva URL
4. Abre un issue en el repositorio documentando el cambio
