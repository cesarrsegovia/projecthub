# T21 — Equipos

Implementa: Sonnet 5.6 (Gemini sin cuota) · Depende de: T20 · En paralelo: con T22

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md`, `docs/architecture/modulos.md`, los ADR 0002 y 0006 y las especificaciones T14 y T16.

## Archivos permitidos

`src/modules/teams/**`, `test/teams.int-spec.ts`, `test/support/teams.ts` y, solo para agregar tus filas con ediciones puntuales, `test/support/organization-route-roles.ts`. T22 trabaja a la vez en `src/modules/projects/**` y agrega filas en esa misma tabla.

## Rutas

Todas bajo `/organizations/:organizationId/teams`.

| Ruta | Quién | Resultado |
|---|---|---|
| `POST /` | Owner, Admin | `201`. Límite: 60 por hora por usuario |
| `GET /` | Miembro | Paginada, del más antiguo al más nuevo. Sin los archivados, salvo `?archived=true`, que devuelve solo los archivados |
| `GET /:teamId` | Miembro | `200`, también si está archivado |
| `PATCH /:teamId` | Owner, Admin | Cambia `name` y `description` |
| `POST /:teamId/archive` y `/restore` | Owner, Admin | `200` |
| `GET /:teamId/members` | Miembro | Paginada: `userId`, `firstName`, `lastName`, `email`, `isLead`, `joinedAt` |
| `PUT /:teamId/members/:userId` | Owner, Admin | Agrega a la persona o cambia su `isLead` (`false` si no se envía). `200` con el integrante |
| `DELETE /:teamId/members/:userId` | Owner, Admin | `204` |

## Requisitos

1. Un equipo devuelve `id`, `name`, `description`, `archivedAt`, `createdAt` y `updatedAt`. `name` usa la regla de nombre visible, de 1 a 100 caracteres. `description` es texto opcional de hasta 2000 caracteres; admite saltos de línea y `null` la borra.
2. Errores, en este orden y siempre después de los de la organización:

| Condición | Respuesta |
|---|---|
| Equipo inexistente, de otra organización o ID mal formado | `404 TEAM_NOT_FOUND` |
| Equipo archivado y escritura distinta de restaurar | `409 TEAM_ARCHIVED` |
| Restaurar uno que no está archivado | `409 TEAM_NOT_ARCHIVED` |
| La persona no es miembro activo de la organización, al agregarla | `404 MEMBER_NOT_FOUND` |
| La persona no integra el equipo, al quitarla | `404 TEAM_MEMBER_NOT_FOUND` |
| Nombre usado por otro equipo no archivado, al crear, renombrar o restaurar | `409 TEAM_NAME_TAKEN` |

3. El nombre repetido lo decide el índice único, no una consulta previa: dos altas simultáneas dan un `201` y un `409`, nunca un `500`.
4. Bloqueos según el ADR-0006: organización compartida, equipo exclusivo.
5. Solo se guardan los campos enviados. Una operación que no cambia nada responde bien y no registra actividad.
6. Se registran `team.created`, `team.updated`, `team.archived`, `team.restored`, `team.member_added`, `team.member_updated` y `team.member_removed`, en la misma transacción. `team.updated` guarda qué campos cambiaron, no su contenido. Las de integrantes llevan el equipo como recurso y `userId` en `metadata`.
7. `isLead` es informativo y no da permisos. Puede haber varios.
8. Se conservan las filas de quien deja la organización hasta la fase 4, pero los listados muestran solo miembros activos.

## Tests

- Cada fila de equipos de la matriz de permisos, con los cuatro roles.
- Todos los errores de la tabla y su orden.
- Altas simultáneas con el mismo nombre; la misma persona agregada dos veces a la vez.
- Un cambio que espera mientras el equipo se archiva recibe `409` y no guarda nada.
- Dos equipos distintos se modifican a la vez sin esperarse.
- Un equipo de otra organización de la misma persona da `404` por la ruta de esta.
- Los listados no hacen una consulta por elemento.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T22 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Asociar equipos a proyectos (T23) y README.
