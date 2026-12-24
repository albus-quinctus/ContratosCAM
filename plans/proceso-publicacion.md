# Proceso de publicación

Cómo se lleva el trabajo integrado en `develop` a `main`, que es lo que ve la
web y donde se ejecuta el ETL semanal, y cómo vuelven después los datos de
`main` a `develop`. Complementa [`proceso-trabajo.md`](proceso-trabajo.md).

---

## 1. Cuándo

- **Cada dos semanas**, aunque `develop` traiga pocos cambios, para que
  producción no se quede con código antiguo.
- Además, cuando `develop` tenga una corrección urgente de datos.
- El PR se prepara después del ETL del lunes (6:00 UTC, `update-data.yml`) y
  se fusiona antes del siguiente. Si entra un ETL con el PR abierto, los
  números del PR dejan de valer y hay que repetir los pasos 2 a 4.

## 2. Preparar la rama

```bash
git fetch origin main develop
git checkout -b tarea/publicacion-AAAA-MM-DD origin/main
git merge --no-ff origin/develop
```

- **Datos: manda `main`.** Lo publicado por el ETL es más reciente que la
  copia de `develop`. Si hay conflictos en `data/processed`, se resuelven
  quedándose con los de `main`:

  ```bash
  git checkout origin/main -- data/processed
  ```

- El merge no debe traer conflictos fuera de `data/processed`. Si los trae,
  alguien ha hecho commit directamente en `main`: se para y se aclara antes de
  seguir.

## 3. Aplicar a los datos de `main` las correcciones de `develop`

Si `develop` trae un script de corrección de datos (por ejemplo,
`scripts/corregir-procedimientos.js`) que ya se aplicó a la copia de
`develop`, hay que volver a aplicarlo sobre los datos de `main`:

1. Ejecutarlo sin `--confirmar` y anotar el número de contratos a modificar.
2. Confirmarlo con `--confirmar=N` solo después de que Paulo vea ese número.
3. `npm run validate` y `npm run publicar` (primero sin `--confirmar`, para
   ver la tabla de cambios por año, y luego con `--confirmar=N`).
4. Un commit propio para los datos, con N en el mensaje.

## 4. Comprobar

- `npm run check` en verde.
- `npm run validate` sin errores de integridad. Los avisos de "más del 50 %
  modificado" son normales si se ha aplicado una corrección.
- La tabla de cambios por año de `npm run publicar` (o del dry-run de la
  corrección), pegada en el PR.
- Revisión de [`informe-riesgos.md`](informe-riesgos.md): que ningún riesgo
  abierto impida publicar lo que entra.

## 5. Pull request contra `main`

- Se abre con la plantilla de publicación, añadiendo
  `?template=publicacion.md` a la URL de creación del PR
  ([`.github/PULL_REQUEST_TEMPLATE/publicacion.md`](../.github/PULL_REQUEST_TEMPLATE/publicacion.md)).
- Se fusiona con un commit de merge (nunca *squash*), para que `develop`
  siga siendo antecesor de `main`.
- Solo se fusiona con la confirmación de Paulo.

## 6. Traer los datos de vuelta a `develop`

Justo después de fusionar, para que los informes y las tareas de datos midan
lo publicado:

```bash
git fetch origin main
git checkout -b tarea/datos-main-AAAA-MM-DD origin/main
git push -u origin tarea/datos-main-AAAA-MM-DD
```

y PR de esa rama contra `develop`, que debe entrar sin conflictos. Las tareas
que reescriben `data/processed` esperan a que esté fusionado.

## 7. Cómo se comprueba

Tras fusionar los dos PR:

```bash
git rev-list --left-right --count origin/main...origin/develop
```

debe dar `0 0`. A partir de ahí, cada ETL semanal suma un commit en `main`
hasta la siguiente publicación.
