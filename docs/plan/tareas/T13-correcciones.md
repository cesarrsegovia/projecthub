# T13 — Correcciones

Implementa: Gemini Neon · Depende de: T13 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md` y la especificación T13.

## Archivos permitidos

La migración de T13, `src/common/access/rate-limit.guard.ts`, `src/modules/activity/**`, `src/modules/identity/domain/password-policy*`, `src/modules/identity/persistence/users.repository.ts`, `src/common/validation/**`, `test/**` y tu entrada de `CHANGELOG.md`.

## Requisitos

1. `set_updated_at()` asigna `now()` siempre, aunque el `UPDATE` traiga otro valor. Los tests que necesitan una fecha pasada la preparan sin depender de una excepción en el trigger, por ejemplo deshabilitándolo dentro de una transacción de preparación. Lo que esos tests comprueban no cambia. Un test verifica que un valor explícito se ignora. La migración se edita en lugar de crear otra: todavía no se subió.
2. Se quita la redefinición de `errorMessage` en `RateLimitGuard`: la opción del módulo alcanza.
3. `updateActiveNames` exige por tipo o por contrato documentado al menos un nombre, y se quita la rama que ningún llamador alcanza.
4. Vuelve el caso `ProjectHub-García-9` al test de `change-password`, además de los agregados.
5. Se quitan los tests que fijan la lista exacta de exportaciones de `organizations` y de métodos de `ActivityService`: van a crecer. Se conserva que los módulos no exporten entidades.
6. Se quita la validación de `metadata` en ejecución, con sus tests: el tipo ya la garantiza. El tipo lleva un comentario: no admite datos personales, porque la actividad no se borra ni se anonimiza (ADR-0002). La validación de `action` queda.
7. Se quitan las constantes `*_VIOLATION` que solo usan los tests y la opción `maxLength` de `DisplayNameField`.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan, y `migration:generate` sigue sin encontrar cambios.
