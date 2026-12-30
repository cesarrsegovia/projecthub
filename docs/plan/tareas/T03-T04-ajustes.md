# T03 y T04 — Ajustes tras las revisiones

Implementa: Gemini Neon · Origen: revisiones de Neon y Sonnet 5.6 · En paralelo con T01 y T02

Rigen `docs/plan/reglas-comunes.md`.

## Archivos permitidos

`.dependency-cruiser.mjs`, `tools/boundaries/**`, `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml` y, en `package.json`, solo la sección `scripts` para los puntos 5 y 6.

## Límites entre módulos

1. **Importante.** Un archivo suelto en `src/modules/` puede importar el interior de cualquier módulo. Dentro de `src/modules/` solo valen las carpetas de los módulos declarados en el mapa: todo lo que esté fuera de ellas falla si importa algo o si alguien lo importa. Esto cubre también un módulo no declarado que solo se conecta a `app.module.ts`.
2. **Importante.** Un archivo de la raíz de `src/` puede servir de puente entre módulos. Ni `src/modules/` ni `src/common/` pueden importar archivos de `src/` que estén fuera de esas dos carpetas. Además, solo `src/app.module.ts` y `src/main.ts` pueden importar el `index.ts` de un módulo.
3. **Importante.** `verify.mjs` no detecta que se borren ocho de las reglas. Cada regla necesita un caso que falle si se la quita, incluidas las del mapa de cada módulo y las nuevas. Que el script compruebe que ninguna regla de la configuración quedó sin caso.
4. `domain/` no puede importar `src/common/database`.
5. `lint:boundaries` debe mostrar el mensaje que explica cómo corregir cada violación.
6. Nuevo script `test:boundaries`, que ejecuta `verify.mjs`, y un paso en el trabajo de calidad del CI que lo use.

No hace falta cubrir diferencias de mayúsculas en Windows (las detecta `typecheck`) ni imports dinámicos con ruta calculada.

## Imagen Docker

7. El usuario de ejecución no debe poder modificar `dist`, `node_modules` ni `package.json`.
8. `.dockerignore` excluye `.env` y sus variantes en cualquier carpeta.
9. Quitar la limpieza de caché de npm en la etapa que se descarta.

`tini` se conserva, y la cancelación de ejecuciones en `main` queda como está.

## Criterios de aceptación

1. `lint:boundaries` y `test:boundaries` pasan sobre el código actual.
2. Los casos de los puntos 1, 2 y 4 fallan con la regla esperada.
3. Al quitar cualquier regla de a una, `test:boundaries` falla.
4. La imagen se construye, `/health/live` responde, el healthcheck queda en `healthy` y escribir en `/app/dist/main.js` desde el contenedor falla.
5. El workflow es YAML válido y usa solo scripts existentes.
