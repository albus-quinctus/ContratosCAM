# Simulación local del ETL — ContratosCAM

## Para qué sirve

Para ver qué haría la próxima carga, o una corrección pendiente, antes de tocar los datos. `scripts/simular-etl.js` ejecuta el ETL sobre una muestra de ficheros Atom en una copia del proyecto y compara el resultado con lo publicado. No usa la red y no escribe nada en `data/`.

## Cómo se ejecuta

```
npm run simular
npm run simular -- --entrada=<carpeta> --informe=<ruta>.json
```

| Opción | Efecto | Por defecto |
|--------|--------|-------------|
| `--entrada=RUTA` | Fichero `.atom` o carpeta con ficheros `.atom` (no se miran sus subcarpetas) | Las fixtures de `tests/fixtures/placsp/` |
| `--desde-cero` | Parte de un almacén vacío | Parte de una copia de `data/processed/` |
| `--ejemplos=N` | Ejemplos que se muestran de cada campo que cambia | 3 |
| `--informe=RUTA.json` | Guarda además el resultado en JSON. No puede estar dentro de `data/` | No se guarda |
| `--detalle` | Muestra la salida completa de cada paso | Solo la del paso que detiene la simulación |
| `--conservar` | No borra la carpeta temporal | Se borra |

Los ficheros de entrada tienen que llamarse como los guarda la descarga semanal (`placsp-licitaciones-*.atom` o `placsp-agregadas-*.atom`) o como las fixtures (`perfiles.atom` o `agregadas.atom`). Los ZIP del histórico no se admiten.

> ⚠️ **Nota:** con `--conservar`, la carpeta temporal guarda la muestra sin procesar, que puede llevar datos personales. Bórrala cuando termines.

## Qué hace

1. Copia a una carpeta temporal los scripts, `data/processed/` y la muestra.
2. Ejecuta allí, en orden, `parse.js`, `transform.js`, `resolve-entities.js`, `corregir-datos.js` (confirmando las correcciones pendientes) y `validate.js`.
3. Compara los contratos resultantes con los de `data/processed/` del proyecto.

Si falla un paso, se detiene y muestra su salida. Si falla `validate.js`, muestra la comparación igualmente. En los dos casos termina con código 1.

## Qué compara

| Grupo | Significado |
|-------|-------------|
| Añadidos | Contratos de la muestra que no están publicados |
| Desaparecidos | Contratos de la muestra publicados que ya no están en el resultado |
| Cambiados | Contratos de la muestra con algún campo distinto, con el recuento por campo y ejemplos |
| Sin cambios | Contratos de la muestra idénticos a los publicados |
| Descartados | Contratos de la muestra que no están ni publicados ni en el resultado (p. ej. eliminados antes) |
| Resto | Contratos ajenos a la muestra que cambian, y en qué campos (solo en modo normal) |

La sección de validación muestra el código de salida de `validate.js` y las líneas que marca con ❌ o ⚠️.

## Cómo leer el resultado

- **Modo normal:** es lo que haría la próxima carga. Integrar no pisa una versión ya guardada (ver `scripts/lib/integrar-lote.js`), así que un cambio en `parse.js` o `transform.js` puede no verse en los contratos ya publicados. En «Resto» aparece lo que cambian las correcciones pendientes y los demás pasos en todo el almacén.
- **Con `--desde-cero`:** es lo que produce hoy el pipeline con la muestra, comparado con lo publicado. Sirve para ver el efecto de un cambio en el código.

## Límites

- No ejecuta la descarga, `download-ted.js`, `update-estados.js`, `enrich-nif.js` ni `import-db.js`.
- No entran TED ni los ZIP del histórico.
- En modo normal copia `data/processed/` entero (unos 100 MB) a la carpeta temporal.
- Parte de `data/processed/`, no de `data/trabajo/`: los cambios sin publicar no se tienen en cuenta.
- El estado de los anuncios publicados depende del día en que se ejecuta.
- Un contrato sin `url_origen` se identifica por su expediente y organismo, y puede contarse como descartado.
- Si se interrumpe con Ctrl+C, la carpeta temporal (`contratoscam-simulacion-*`, en la carpeta temporal del sistema) puede quedar sin borrar.
