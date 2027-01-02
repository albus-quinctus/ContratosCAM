# Registro de correcciones de los datos — ContratosCAM

## Qué se registra

Los cambios que el proyecto hace sobre contratos ya publicados cuando descubre que los leía, traducía o limpiaba mal. Los errores que vienen de la propia fuente solo puede corregirlos el organismo que los publicó.

Las cifras son las de los datos publicados en `main` y salen del registro de cargas (`cargas` en `data/processed/contratos/indice.json`), que anota de cada corrección la fecha, el motivo, los contratos modificados y el recuento de cada cambio. Las cifras generales de los datos están en [`estado-datos.md`](estado-datos.md).

Para avisar de un error, abre un issue con la plantilla [«Error en los datos»](https://github.com/albus-quinctus/ContratosCAM/issues/new?template=error-en-datos.md).

## Cómo se aplica una corrección

1. Se escribe en `scripts/correcciones/` un fichero `NNN-nombre.js`. Su nombre sin la extensión es el id de la corrección, y se aplican en el orden del número.
2. `npm run corregir` la simula sin escribir nada: muestra cuántos contratos cambia y con qué cambios. Con `--solo=ID` se limita a una.
3. `npm run corregir -- --confirmar=N`, donde N es el número exacto de contratos que se van a modificar, la aplica sobre la copia de trabajo y la anota en el registro de cargas. Cada corrección se aplica una sola vez.
4. Se publica con `npm run validate` y `npm run publicar`: primero sin `--confirmar`, para ver los cambios por año, y después con `--confirmar=N`, donde N es aquí el total de contratos de la copia de trabajo.
5. En `main` se sigue el paso 3 de [`plans/proceso-publicacion.md`](../plans/proceso-publicacion.md) y se añade aquí su entrada, con las cifras de `main`.

## Correcciones numeradas

| Id | Qué corrige | Aplicada en `main` | Contratos modificados |
|----|-------------|--------------------|-----------------------|
| `001-procedimientos-placsp` | Procedimientos de PLACSP | 24-12-2026 10:09 UTC | 65.645 |
| `002-procedimientos-ted` | Procedimientos de TED | 24-12-2026 16:54 UTC | 614 |
| `003-estado-xml-pre-adjudicado` | Estado del XML con el código PRE | 24-12-2026 16:54 UTC | 168 |
| `004-tipos-contrato` | Tipos de contrato | 24-12-2026 16:54 UTC | 66.842 |
| `010-nif-persona-fuente` | DNI con un cero de más o tapados en parte con X por la fuente | 25-12-2026 16:16 UTC | 6 |

Un contrato puede cambiar en varias. Las tres de las 16:54 modificaron 66.847 contratos distintos (commit `4609367`).

### 001-procedimientos-placsp

Procedimientos de PLACSP según la lista CODICE 2.13, y se rellena `procedimiento_codigo`. Se aplicó con el script anterior al sistema numerado, así que su entrada del registro no lleva el id: se reconoce por su motivo.

De los 65.645 contratos, 25.648 cambian de procedimiento y el resto solo gana el código.

| Código | Antes | Después | Contratos |
|--------|-------|---------|-----------|
| 9 | Negociado sin publicidad | Abierto simplificado | 17.528 |
| 3 | Negociado | Negociado sin publicidad | 7.741 |
| 100 | Abierto simplificado sumario | Normas internas | 323 |
| 8 | Menor | Concurso de proyectos | 33 |
| 4 | Diálogo competitivo | Negociado con publicidad | 21 |
| 5 | Asociación para la innovación | Diálogo competitivo | 2 |

### 002-procedimientos-ted

Los procedimientos de TED que no se podían deducir de la etiqueta guardada quedaron vacíos:

| Antes | Después | Contratos |
|-------|---------|-----------|
| Abierto | Vacío | 515 |
| Negociado sin publicidad | Vacío | 72 |
| Negociado | Vacío | 27 |

Muchos se recuperaron después leyendo los anuncios de TED (ver [Otras correcciones](#otras-correcciones)).

### 003-estado-xml-pre-adjudicado

En 168 contratos, el valor de `estado_xml` para el código PRE pasa de `pre_adjudicacion` a `pre_adjudicado`.

### 004-tipos-contrato

Tipos de contrato según las listas oficiales (ContractCode de CODICE y NC_CONTRACT_NATURE de TED), y se rellena `tipo_codigo` cuando se puede deducir. De los 66.842 contratos, 1.670 cambian de tipo y el resto solo gana el código.

| Código | Antes | Después | Contratos |
|--------|-------|---------|-----------|
| 50 | Otros | Patrimonial | 1.292 |
| TED 3/4 | Servicios | Vacío | 368 |
| 21 | Concesión de obras | Gestión de servicios públicos | 6 |
| 31 | Concesión de servicios | Concesión de obras | 3 |
| 40 | Patrimonial | Colaboración público-privada | 1 |

### 010-nif-persona-fuente

Algunos anuncios publican el DNI de una persona física con un cero delante o tapando solo algunas cifras con X, y con esas formas no se enmascaraba. El DNI con el cero pasa a enmascararse como los demás; el tapado por la fuente deja de constar como NIF. Si modifica contratos hay que ejecutar después `npm run resolve`, que también limpia `data/processed/entities.json`.

Aplicada el 25-12-2026 sobre los datos de `develop`, iguales a los de `main`: 6 contratos (1 de 2024, 3 de 2025 y 2 de 2026), ninguno en los lotes. Después, `npm run resolve` quitó 6 claves de `data/processed/entities.json`.

## Pendientes de aplicar

Las cifras son las de la simulación sobre los datos publicados en `develop`.

### 011-cpv-cero-inicial

El parser XML convertía los códigos en números, así que los CPV de las divisiones 03 y 09 se guardaron con 7 cifras y con la descripción de otra división (o sin ella). Se completan a 8 cifras y la descripción pasa a ser la de su división: 1.037 contratos. Por la misma causa perdieron los ceros a la izquierda los expedientes numéricos y los identificadores de lote (ninguno de los 33.012 guardados los conserva: «01» quedó como «1»). La corrección no los repone, porque de los datos guardados no se sabe cuántos tenían; cada versión nueva de un contrato que se integre los traerá bien.

### 012-expediente-ted

Los contratos de TED cuyo anuncio no trae expediente se guardaban con la referencia en el DOUE de un anuncio anterior («2016/S 094-169487») como expediente. La referencia pasa a `ted_referencia_anuncio_anterior` y el expediente, a ser el número de publicación: 219 contratos.

### 013-lotes-repetidos

PLACSP publica a veces varias veces la misma adjudicación de un lote (mismo número de lote, empresa e importe; el NIF puede cambiar), y se sumaba cada vez en el importe del contrato. Las repeticiones se quitan de los lotes y del importe: 38 contratos, que pasan de 4.118,2 a 2.908,0 millones de euros (1.210,2 menos). El mayor, el 171/2019/00394 del Ayuntamiento de Madrid, pasa de 1.373,8 a 632,2 millones, que es el total de su [anuncio de adjudicación en TED](https://ted.europa.eu/es/notice/-/detail/314397-2020). `parse.js` ya no las suma.

No se tocan las adjudicaciones repetidas sin número de lote, porque de ellas no se compara el lote: son de la 014.

El 131/2021/06296 del Ayuntamiento de Madrid seguirá con el lote 2 dos veces (440,2 millones de más): es la misma UTE escrita como «UTE Recogida Madrid VAO» y con los nombres de sus socios, sin NIF en ninguna de las dos, así que ni el nombre ni el NIF permiten saber que es la misma.

### 014-lotes-sin-numero

Contratos sin lotes declarados en los que la misma adjudicación (empresa, importe y fecha) está repetida sin número de lote. Sin número pueden ser lotes o pedidos distintos, así que solo se quitan las repeticiones en dos casos:

- No caben juntas en el valor estimado del contrato y una sola sí. `parse.js` aplica ya esta regla.
- Caben, pero el anuncio de TED del contrato publica una sola: 10 contratos, anotados con su anuncio en `scripts/correcciones/014-lotes-sin-numero.json`. Al no estar en `parse.js`, una versión posterior de PLACSP podría volver a traer la repetición.

Cambian 49 contratos, que pasan de 513,8 a 285,8 millones de euros (228,0 menos); en 9 de ellos el importe ya era el de una sola adjudicación y solo se quita el detalle repetido.

Se dejan como están los pedidos de acuerdos marco, con importes distintos o que suman justo el valor estimado, y los repetidos que caben en él sin un anuncio que aclare cuántos son.

### 016-adjudicatario-primer-lote

El adjudicatario, su NIF y la fecha de adjudicación del contrato se tomaban del primer resultado publicado aunque ese lote estuviera sin adjudicar, y el contrato se quedaba sin adjudicatario aunque otro lote tuviera empresa. Pasan a ser los del primer lote con empresa, como hace ya `parse.js`, y se recalcula el estado: 300 contratos (191 de PLACSP y 109 de sus plataformas agregadas). Ninguno cambia de estado (259 siguen en resuelto y 41 en adjudicado) ni de importe, que ya era la suma de los lotes. Después hay que ejecutar `npm run resolve`.

```bash
npm run corregir -- --solo=016-adjudicatario-primer-lote --confirmar=300
npm run resolve
```

### Contratos de compradores del Estado cargados desde TED

El filtro de `scripts/lib/filtro-cam.js` solo evita que se carguen en adelante: los 178 contratos de la Administración del Estado y sus entidades que ya están publicados siguen en los datos. No es una corrección numerada; se retiran con `eliminar-contratos.js` cuando Paulo lo confirme. **Pendiente.** Incluyen el de la UNED; los del Consorcio Madroño, que la nombra, son de las universidades de la Comunidad de Madrid y se quedan. Con un fichero con sus ids, uno por línea:

```bash
node scripts/eliminar-contratos.js --archivo=ids.txt --motivo="Comprador del Estado, no de la Comunidad de Madrid" --confirmar=178
```

## Otras correcciones

Anteriores al sistema numerado o aplicadas de otra forma:

- **Fechas imposibles** (24-12-2026 10:10 UTC): 17 contratos modificados al integrar un lote vacío, que anula las fechas imposibles que impedían validar (commit `6953e93`). En el registro consta como una integración sin contratos recibidos.
- **Limpieza de los textos** (`scripts/corregir-textos.js`, 24-12-2026 13:11 UTC): decodifica las entidades HTML, repara los «&» rotos y el mojibake, quita las etiquetas HTML y unifica saltos de línea y espacios. Cambia 7.473 contratos: 7.155 en el objeto, 248 en el adjudicatario, 70 en el adjudicatario de algún lote y 50 en el expediente (un contrato puede cambiar en varios campos).
- **Enmascarado de DNI y NIE** (24-12-2026): los de las personas físicas se publican enmascarados según las orientaciones de la AEPD. Se aplica en cada generación (`npm run resolve`, con `scripts/lib/enmascarar-nif.js`), por eso no deja entrada en el registro de cargas; la validación falla y la web no se genera si queda alguno sin enmascarar. Afectó a 1.732 contratos, y 967 adjudicatarios pasaron a tener identificador propio (commit `9d43479`).
- **Procedimientos de TED recuperados de su API de búsqueda** (24-12-2026 16:55 UTC): 2 contratos pasan a abierto. Fue una operación puntual, sin script en el repositorio.
- **Anuncios de TED leídos de los paquetes mensuales oficiales** (24-12-2026 17:09 UTC): 619 contratos modificados para recuperar su procedimiento y su tipo. Quedan 72 sin procedimiento, todos con el código «no procede», y ninguno sin tipo (commit `4609367`).
