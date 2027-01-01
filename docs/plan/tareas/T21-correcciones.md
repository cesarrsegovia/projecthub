# T21 — Correcciones

Implementa: Sonnet 5.6 · Depende de: revisión de T21

Valen los archivos permitidos y las reglas de [T21](T21-equipos.md).

1. **Interbloqueo al intercambiar nombres.** Según el [ADR-0006](../../architecture/adr/0006-bloqueos-por-niveles.md), un `PATCH` que trae `name` pide la organización en exclusiva desde el principio; sin `name`, sigue compartida. El modo se decide antes de bloquear y nunca se sube después. Dos renombrados cruzados dan siempre `409`, o un `200` y un `409`, sin interbloqueos.
2. `created_at` se asigna con `clock_timestamp()`, para que un alta que esperó un bloqueo no quede fechada antes de esa espera.
3. `team.updated` guarda en `metadata.fields` una lista, como `project.updated`. Corregir también la entrada del `CHANGELOG`.
4. `put-team-member.use-case.ts`: un `if/else` en lugar de `.bind()`, y una función para un solo integrante en lugar del `as TeamMember`.
5. Tests nuevos: el intercambio de nombres; que un cambio sin `name` no espera a otro equipo; que `joined_at`, `archived_at` y `created_at` son posteriores a la espera; y que agregar a una persona no pide una segunda conexión dentro de la transacción.

## Criterios de aceptación

Los de T21, con la integración completa. Cada test nuevo se comprueba rompiendo en una copia lo que dice cubrir.
