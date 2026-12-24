# Difusión

Cuándo y cómo se da a conocer ContratosCAM a periodistas de datos y a
comunidades de datos abiertos, y cómo se mide su impacto (las métricas
[«De impacto»](PRD.md#de-impacto-largo-plazo) del PRD). El artículo, el
dominio y los contactos los decide y los hace Paulo.

---

## 1. Cuándo: la puerta de calidad

No se contacta con nadie hasta que se cumplan todas estas condiciones, que se
marcan en la Fase 7 de [`roadmap.md`](roadmap.md):

| Condición | Cómo se comprueba |
|-----------|-------------------|
| Procedimientos según la lista CODICE 2.13 publicados | La corrección `001-procedimientos-placsp` consta en el registro de cargas de `main` (ver [`docs/correcciones.md`](../docs/correcciones.md)) y `npm run check` pasa `_qa-procedimientos.js` |
| DNI y NIE enmascarados | `npm run build:web` termina sin ningún NIF sin enmascarar y `npm run check` pasa `_qa-privacidad.js` |
| Publicación `develop` → `main` hecha al menos una vez | Según [`proceso-publicacion.md`](proceso-publicacion.md), con su comprobación final (apartado 7) |
| Limitaciones visibles en "Sobre" | La sección de alcance dice que no están los contratos menores |
| Cifras desde una fuente única | Los documentos remiten a [`docs/estado-datos.md`](../docs/estado-datos.md) para las cifras (propuesta 12 del plan de mejora) |
| Canal y registro de correcciones | La plantilla "Error en los datos" aparece al abrir un issue en GitHub, lo que exige que esté en `main`, y cada fichero de `scripts/correcciones/` tiene su entrada en [`docs/correcciones.md`](../docs/correcciones.md) |

Después, antes de cada envío:

- Se revisa [`informe-riesgos.md`](informe-riesgos.md): ningún riesgo abierto
  afecta a lo que se enseña.
- Las cifras que se citen salen de [`docs/estado-datos.md`](../docs/estado-datos.md)
  en esa fecha.

Si una condición deja de cumplirse, la difusión se para hasta arreglarlo.

---

## 2. Qué se difunde, en este orden

1. **Artículo** (Paulo): qué es, de dónde salen los datos, qué no incluye
   (enlazando "Sobre" y [`docs/estado-datos.md`](../docs/estado-datos.md)),
   cómo avisar de un error y el registro de correcciones. Sin indicadores ni
   conclusiones sobre organismos o empresas: los indicadores se publican
   después de la primera difusión, con revisión editorial de Paulo.
2. **Lista corta de periodistas de datos**: medios con equipo de datos o que
   hayan publicado sobre contratación pública en Madrid. Envío individual, con
   la metodología:
   - la página "Sobre",
   - [`docs/fuentes-datos.md`](../docs/fuentes-datos.md),
   - [`docs/estado-datos.md`](../docs/estado-datos.md),
   - [`docs/correcciones.md`](../docs/correcciones.md),
   - la plantilla de errores.

   Nada de envíos masivos. La lista con nombres y direcciones la guarda Paulo
   fuera del repositorio.
3. **Comunidades de datos abiertos y periodismo de datos**: después del
   artículo y enlazándolo.

---

## 3. Registro de contactos

El repositorio es público: aquí no se anota ningún dato personal (ni nombres,
correos, teléfonos ni perfiles). El nombre del medio o de la comunidad se
anota solo si es una organización y no identifica a una persona; si no, solo
el tipo.

| Columna | Valores |
|---------|---------|
| Canal | correo, red social, foro o comunidad, evento |
| Destinatario | medio nacional, regional, local, especializado, comunidad, universidad u otro |
| Resultado | sin respuesta, respuesta, uso publicado, descartado |

El enlace público se anota solo cuando el uso es público.

| Nº | Fecha | Canal | Destinatario | Medio o comunidad | Qué se envió | Resultado | Enlace público |
|----|-------|-------|--------------|-------------------|--------------|-----------|----------------|

---

## 4. Métricas de impacto

| Métrica de [`PRD.md`](PRD.md#de-impacto-largo-plazo) | Cómo se mide |
|------------------------------------------------------|--------------|
| Al menos 1 periodista o medio usa los datos para una investigación | Filas del registro con "uso publicado" y su enlace |
| El proyecto se replica para otra comunidad autónoma | Repositorios públicos que lo declaran, anotados con su enlace |
| Contribuciones externas al repositorio | Issues y PR de personas ajenas, incluidos los avisos hechos con la plantilla |

### Revisiones

| Fecha | Usos publicados | Réplicas | Contribuciones externas | Notas |
|-------|-----------------|----------|-------------------------|-------|
