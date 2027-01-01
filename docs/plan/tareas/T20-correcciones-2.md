# T20 — Correcciones, segunda ronda

Implementa: Opus 5.6 · Depende de: correcciones de T21 y T22

**Problema:** `created_at` ya usa la hora real, pero `updated_at` conserva la de inicio de la transacción. Un registro recién creado puede mostrar `updatedAt` anterior a `createdAt`.

**Decisión:** en las tablas de la fase, las dos fechas las pone la base con `statement_timestamp()`. Los bloqueos se piden antes, en otras sentencias, así que esa hora es posterior a la espera. Y es la misma para las dos columnas: `createdAt` igual a `updatedAt` significa "nunca se modificó".

## Archivos permitidos

La migración de T20 (todavía no se publicó), los repositorios de `teams` y `projects`, y sus tests. No se tocan migraciones ya publicadas.

## Requisitos

1. En `teams`, `projects`, `tasks` y `task_comments`, el valor por defecto de `created_at` y `updated_at` es `statement_timestamp()`. Las entidades lo reflejan.
2. Los `INSERT` de equipos y proyectos dejan de escribir `created_at`.
3. La misma migración reemplaza `set_updated_at()` para que use `statement_timestamp()`. El `down` restaura la versión anterior.
4. Un comentario en la migración explica por qué no es `now()` ni `clock_timestamp()`.

## Tests

- En las cuatro tablas, al crear, las dos fechas son iguales; al modificar en otra sentencia de la misma transacción, `updated_at` avanza.
- Siguen pasando los de altas que esperan un bloqueo.
- El `down` deja la función como estaba.

## Criterios de aceptación

Los de T20, con `migration:generate` sin cambios y la integración completa.
