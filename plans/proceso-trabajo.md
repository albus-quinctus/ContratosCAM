# Proceso de trabajo

Cómo se organizan las tareas, las ramas y los cambios en paralelo de
ContratosCAM. Complementa las normas de [`CLAUDE.md`](../CLAUDE.md), que
siguen mandando en todo lo que no se detalla aquí.

---

## 1. Ramas y pull requests

- Cada tarea va en su propia rama `tarea/<tema>`, creada desde `develop`
  actualizado. `<tema>` describe el cambio en pocas palabras y con guiones
  (por ejemplo, `tarea/procedimientos-codice`).
- El pull request va contra `develop`. Nunca se hace commit directamente sobre
  `develop` ni sobre `main`.
- `main` solo recibe publicaciones desde `develop`, que siguen su propio
  proceso. El ETL semanal se ejecuta sobre `main`.
- El nombre de la rama acaba en el mensaje del merge ("Merge pull request #N
  from …/tarea/<tema>"). Por eso, igual que los commits y los PR, no puede
  hacer referencia a la IA.

## 2. Commits

- Antes de escribir código, se presenta el plan (ficheros y enfoque) y se
  espera la aprobación.
- Solo se hace commit y push con la frase acordada: **"Confirmo, commit y
  push"**.
- Los mensajes van en español, describen el cambio funcional y no hacen
  ninguna referencia a la IA.

## 3. Tareas en paralelo

Las tareas se agrupan en rondas. Dentro de una ronda, varias tareas avanzan a
la vez sin compartir ficheros, y la ronda siguiente empieza cuando la anterior
está fusionada en `develop`.

**Ficheros calientes.** Son los que tocan muchas tareas. En cada ronda, cada
uno tiene un único dueño, que es la única tarea que lo modifica:

| Fichero | Por qué es caliente |
|---|---|
| `scripts/lib/procedimientos.js` | Tabla de procedimientos que amplían varias tareas |
| `scripts/transform.js` | Cada campo nuevo pasa por la misma función de transformación |
| `scripts/_qa-parse.js` | Tests del parseo de cada campo nuevo |
| `scripts/validate.js` | Reglas de validación de cada campo nuevo |
| `scripts/build-web.js` y `scripts/lib/datos-web.js` | Generación de los datos y páginas de la web |
| `src/web/js/app.js` y `src/web/js/ranking.js` | Lógica de la web |
| `src/web/locales/*.json` | Textos de la web; sus claves deben coincidir con `PROCEDIMIENTOS_VALIDOS` |
| `src/web/*.html` | Páginas de la web |
| `plans/roadmap.md` y `README.md` | Estado del proyecto |
| `.github/workflows/*.yml` | Producción: cualquier cambio necesita plan aprobado |

**Si una tarea necesita cambiar un fichero que tiene otro dueño en la ronda,**
no lo toca: describe el cambio como texto en su PR (o se lo pasa al dueño) y lo
aplica el dueño.

**Al empezar cada ronda** se actualiza la tabla de la §4 con las tareas, sus
ficheros y el dueño de cada fichero caliente.

## 4. Ronda actual

Ronda 1 del plan de mejora del 23-12-2026, con base en `develop` (`f12354a`):

| Tarea | Ficheros | Dueño de |
|---|---|---|
| Procedimientos según CODICE 2.13 | `scripts/lib/procedimientos.js`, `scripts/transform.js`, `scripts/lib/traducir-codigo.js`, `scripts/corregir-procedimientos.js`, `scripts/lib/almacen-contratos.js`, `scripts/_qa-procedimientos.js`, `scripts/_qa-parse.js`, fixture de CODICE, `src/web/locales/*.json`, `src/web/sobre.html` | `procedimientos.js`, `transform.js`, `_qa-parse.js`, locales y `sobre.html` |
| Medición de contratos menores | `docs/fuentes-datos.md` | (el aviso de "Sobre" lo aplica la tarea de procedimientos) |
| Estado de la Fase 6 en roadmap y PRD | `plans/roadmap.md`, `plans/PRD.md` | `roadmap.md` |
| Proceso de trabajo | `plans/proceso-trabajo.md`, `README.md` | `README.md` |
| Acciones de los workflows fijadas por SHA | `.github/workflows/*.yml` | Workflows |

## 5. Cómo se comprueba

- Los PR de una misma ronda no tienen conflictos entre sí.
- Ningún mensaje de merge nombra a la IA:
  `git log --merges -i --grep claude --oneline` no devuelve nada a partir de
  la adopción de este proceso.
