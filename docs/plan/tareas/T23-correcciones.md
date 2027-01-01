# T23 — Correcciones de la revisión

Implementa: el mismo agente de T23 · Los archivos permitidos son los de [T23](T23-participantes.md)

1. `project.member_added` guarda también `role` en `metadata`, con el rol con el que entró la persona. Incluye un test.
2. En `test/project-teams.int-spec.ts`, el test que dice comprobar que se usa la conexión de la transacción solo mira `findActiveTeamIds`. Debe fallar también si `hasAny` de `project-teams.repository.ts` ignora la conexión que recibe. Comprobalo rompiéndolo en una copia fuera del repositorio.
3. El comentario de `activity-logs.repository.ts` que afirma que el orden por fecha es el orden de los cambios ya no es cierto: con el ADR-0006 el bloqueo de la organización suele ser compartido, y dos transacciones simultáneas pueden confirmarse en otro orden. Corregilo sin cambiar la consulta.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `lint:boundaries` y los tests de integración de proyectos, equipos y actividad pasan. Se actualiza la entrada de T23 en `CHANGELOG.md`.
