# Anuncios reales de TED

Anuncios de la Comunidad de Madrid publicados en TED (Tenders Electronic Daily,
el suplemento de contratación del Diario Oficial de la Unión Europea), que usa
el test dorado (`scripts/_qa-dorado.js`).

| Fichero          | Contenido                                                      |
| ---------------- | -------------------------------------------------------------- |
| `ted-*.xml`      | Un anuncio por fichero, con el nombre que espera `parse-ted.js` |
| `seleccion.json` | Anuncios elegidos, por número de publicación, con su caso      |

El resultado esperado está en
[`../../placsp/esperado.json`](../../placsp/LEEME.md).

## Origen y licencia

Extraídos del paquete mensual oficial de agosto de 2016,
`https://ted.europa.eu/packages/monthly/2016-8`.

Es información del sector público, reutilizable. Fuente: TED, © Unión Europea.

## Criterios de selección

- Una adjudicación con los formularios de 2014 (`F03_2014`), con una empresa
  como adjudicataria.
- Una licitación (`F02_2014`).
- Una adjudicación en el formato antiguo (R2.0.8). `parse-ted.js` no lee en él
  el objeto, el adjudicatario, el importe ni el número de ofertas: es un fallo
  conocido, que `esperado.json` deja registrado.

## Anonimización

El repositorio es público. `scripts/recortar-fixtures.js`:

- quita `E_MAIL`, `E_MAILS`, `PHONE`, `FAX`, `CONTACT_POINT` y `ATTENTION`;
- sustituye cualquier DNI o NIE por el espécimen `99999999R`.

`parse-ted.js` no lee nada de lo que se quita. Los nombres de personas,
teléfonos o correos escritos dentro de un texto libre no se detectan solos: hay
que revisar a mano cada anuncio que se añada.

## Cómo regenerar las fixtures

El paquete mensual ocupa unos 150 MB y se guarda fuera del repositorio.

1. Descargar el paquete del mes.
2. Actualizar `seleccion.json`.
3. Simular y, con el número de anuncios que indique, escribir:

   ```
   node scripts/recortar-fixtures.js --ted-paquete=<carpeta>/2016-8.tar.gz
   node scripts/recortar-fixtures.js --ted-paquete=<carpeta>/2016-8.tar.gz --confirmar=N
   ```

4. Regenerar `esperado.json` y revisarlo contra el XML:

   ```
   node scripts/_qa-dorado.js --actualizar
   ```
