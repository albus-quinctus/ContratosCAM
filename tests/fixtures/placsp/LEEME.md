# Fixtures reales de PLACSP

Entradas reales de los feeds de sindicación de la Plataforma de Contratación
del Sector Público, que usa el test dorado (`scripts/_qa-dorado.js`).

| Fichero          | Contenido                                                        |
| ---------------- | ---------------------------------------------------------------- |
| `perfiles.atom`  | Recorte del feed de perfiles de contratante (sindicación 643)    |
| `agregadas.atom` | Recorte del feed de plataformas agregadas (sindicación 1044)     |
| `menores.atom`   | Recorte del feed de contratos menores (sindicación 1143)         |
| `seleccion.json` | Entradas elegidas, por id Atom, con el caso que cubre cada una   |
| `esperado.json`  | Resultado del pipeline sobre estas fixtures y las de TED         |

## Origen y licencia

Descargadas el 2026-12-24 de `https://contrataciondelsectorpublico.gob.es/sindicacion/`:
las tres primeras páginas del feed 643 y las dos primeras del 1044. La URL de
cada feed está en el comentario de su fixture. La de menores es una sola página
del feed 1143, descargada el 2026-12-25. La cabecera de cada fixture y sus bajas
salen de la primera página de cada feed descargada el 2027-01-02.

Es información del sector público, reutilizable en las condiciones de la
Ley 37/2007, de reutilización de la información del sector público. Fuente:
Plataforma de Contratación del Sector Público.

## Criterios de selección

- Cada entrada cubre un caso: varios lotes, UTE, contrato basado en un acuerdo
  marco, desierto, con ofertas, formalizado, publicado sin resultados, contrato
  menor, las tres fuentes y entradas de fuera de la Comunidad de Madrid.
- Dos bajas de entradas (`at:deleted-entry`), una `CERRADA` en agregadas y una
  `ANULADA` en menores; el feed de perfiles no traía ninguna. No son de ninguna
  de las entradas elegidas.
- Todas las entradas traen anuncios publicados (`ValidNoticeInfo`).
- Ninguna tiene como adjudicatario a una persona física.

## Anonimización

El repositorio es público. `scripts/recortar-fixtures.js` copia cada entrada
como texto y:

- quita `cac:Contact`, `cac:LegalDocumentReference`,
  `cac:TechnicalDocumentReference`, `cac:AdditionalDocumentReference` y
  `cac-place-ext:GeneralDocument`;
- deja en `cac:WinningParty` solo `cac:PartyIdentification` y `cac:PartyName`;
- sustituye cualquier DNI o NIE por el espécimen `99999999R`;
- quita de la cabecera el enlace a la página siguiente y los avisos de borrado,
  salvo las bajas elegidas en `seleccion.json` (clave `bajas`), que solo traen
  el id de la entrada, la fecha y el motivo.

`parse.js` no lee nada de lo que se quita. Los nombres de personas, teléfonos o
correos escritos dentro de un texto libre no se detectan solos: hay que revisar
a mano cada entrada que se añada. El test admite el buzón de soporte de la
plataforma, que no es de ninguna persona.

## Cómo regenerar las fixtures

Los feeds cambian continuamente: para recortar otras páginas hay que volver a
elegir las entradas. Las descargas se guardan fuera del repositorio.

1. Descargar las páginas (la siguiente está en `link rel="next"`).
2. Ver qué casos cumple cada entrada:

   ```
   node scripts/recortar-fixtures.js --perfiles=<p1>,<p2> --agregadas=<p1> --menores=<p1> --candidatos
   ```

3. Actualizar `seleccion.json`.
4. Simular y, con el número de entradas que indique, escribir:

   ```
   node scripts/recortar-fixtures.js --perfiles=<p1>,<p2> --agregadas=<p1> --menores=<p1>
   node scripts/recortar-fixtures.js --perfiles=<p1>,<p2> --agregadas=<p1> --menores=<p1> --confirmar=N
   ```

5. Regenerar `esperado.json` y revisarlo contra el XML.

## Cuando cambia el pipeline

La tarea que cambie `parse.js`, `parse-ted.js` o `transform.js` debe regenerar `esperado.json`
y revisar el diff:

```
node scripts/_qa-dorado.js --actualizar
```

El estado de los anuncios publicados y la fecha de las cargas dependen del día
en que se ejecuta: se guardan con una marca y no se comparan.

`esperado.json` recoge lo que hace hoy el pipeline, no necesariamente lo
correcto.

## Lo que no cubren

- TED: sus anuncios reales tienen sus propias fixtures, en
  [`../ted/avisos/`](../ted/avisos/LEEME.md).
- Adjudicatarios personas físicas, excluidos a propósito.
