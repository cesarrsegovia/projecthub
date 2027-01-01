# T27 — Correcciones de la revisión

Implementa: el mismo agente de T27 · Los archivos permitidos son los de [T27](T27-cierre-fase-3.md)

1. **Cuerpo `chunked` vacío.** Responde `415` si el tipo no es JSON, porque `Transfer-Encoding` anuncia un cuerpo y saber que está vacío obligaría a leerlo. Se acepta así: un test lo fija y `CHANGELOG.md` lo menciona como excepción a "un pedido sin cuerpo no cambia".
2. En `CHANGELOG.md`, aclarar que los formularios (`application/x-www-form-urlencoded`) no se ignoraban: funcionaban, y ahora responden `415`. Corregir también cualquier cantidad de tests: se agregaron 30 casos, no 31.
3. Un comentario en `ProjectLockMode` explica por qué repite `LockMode`: `domain/` no puede importar `common/database`.
4. `teams.types.ts`: falta la línea en blanco después del import.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `lint:boundaries` y `test/media-type.int-spec.ts` pasan.
