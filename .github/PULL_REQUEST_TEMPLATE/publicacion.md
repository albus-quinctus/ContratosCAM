## Publicación `develop` → `main`

<!-- Sigue plans/proceso-publicacion.md. Fecha y commits: main (…) y develop (…). -->

## Qué entra

<!-- Los PR de develop que llegan a producción, en una línea cada uno. -->

## Datos

<!-- Correcciones aplicadas a los datos de main, con su N de --confirmar, y la
     tabla de cambios por año de npm run publicar. "Sin cambios de datos" si no hay. -->

## Checklist

- [ ] Rama `tarea/publicacion-AAAA-MM-DD` creada desde `main`, con `develop` fusionado
- [ ] Conflictos de `data/processed` resueltos con los datos de `main`; ninguno fuera de ahí
- [ ] Correcciones de datos de `develop` aplicadas a los datos de `main` con `--dry-run` y el número confirmado
- [ ] `npm run check` en verde
- [ ] `npm run validate` sin errores de integridad
- [ ] Tabla de cambios de `npm run publicar` pegada arriba
- [ ] `plans/informe-riesgos.md` revisado: ningún riesgo abierto impide publicar
- [ ] Sin ETL semanal entre la preparación y la fusión
- [ ] Fusión con commit de merge, no *squash*

## Después de fusionar

- [ ] PR `tarea/datos-main-AAAA-MM-DD` → `develop` abierto y fusionado
- [ ] `git rev-list --left-right --count origin/main...origin/develop` da `0 0`
