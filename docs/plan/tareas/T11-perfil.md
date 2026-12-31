# T11 — Perfil

Implementa: Sonnet 5.6 (Gemini sin cuota) · Depende de: T10 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md` y la especificación T09.

## Archivos permitidos

`src/modules/identity/**` y `test/**`.

## Requisitos

1. `PATCH /me` recibe `firstName` y `lastName`, ambos opcionales, con las reglas del registro. Responde `200` con el perfil y `Cache-Control: no-store`.
2. `null` en un campo es `400`. Un cuerpo sin ningún campo es `400 VALIDATION_ERROR`.
3. `email` o cualquier otro campo responde `400`: el email no se puede cambiar por ahora.
4. Solo modifica al usuario de la sesión, y solo las columnas enviadas: dos cambios simultáneos de campos distintos se conservan.
5. Si la cuenta dejó de estar ACTIVE entre el guard y la escritura, responde `401 UNAUTHENTICATED` y no la modifica.
6. La ruta entra en la lista esperada del test de rutas y en Swagger.

## Criterios de aceptación

Tests de integración de cada requisito. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
