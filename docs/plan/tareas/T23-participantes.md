# T23 — Participantes, equipos asociados y actividad del proyecto

Implementa: Opus 5.6 · Depende de: T21 y T22 · En paralelo: con T24

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md`, `docs/architecture/modulos.md`, el ADR-0006 y las especificaciones T21 y T22.

## Archivos permitidos

`src/modules/projects/**`, `src/modules/teams/**` (solo el servicio del punto 1), `src/modules/activity/**` (solo el del punto 9), sus tests y `test/support/projects.ts`. Con ediciones puntuales, para agregar tus filas: `test/support/organization-route-roles.ts` y `test/support/project-route-access.ts`. T24 trabaja a la vez en `src/modules/tasks/**` y usa la política de proyectos: no cambies lo que exporta, solo agregá. Las filas de rutas de escritura llevan `insertIds`, que ya existe.

## Lectura por equipo (RN-12)

1. `teams` exporta un servicio de solo lectura que devuelve los equipos no archivados que integra una persona en una organización. `projects` no consulta tablas de `teams`.
2. La política de T22 usa ese dato de verdad, en `check`, en `lock` y en el listado de proyectos. Se pide solo cuando puede cambiar el resultado: no para Owner, Admin, participantes ni proyectos públicos.
3. Archivar el equipo, quitar a la persona o desasociar el equipo corta la lectura en el request siguiente.

## Rutas

Todas bajo `/organizations/:organizationId/projects/:projectId`.

| Ruta | Quién | Resultado |
|---|---|---|
| `GET /members` | Quien puede verlo | Paginada: `userId`, `firstName`, `lastName`, `email`, `role`, `joinedAt`. Solo miembros activos de la organización |
| `PUT /members/:userId` | Según la matriz | Agrega a la persona o cambia su rol. `200` con el participante |
| `DELETE /members/:userId` | Según la matriz | `204` |
| `GET /teams` | Quien puede verlo | Paginada: `id`, `name`, `archivedAt`, `assignedAt` |
| `PUT /teams/:teamId` | Según la matriz | Asocia. `200`, también si ya estaba asociado |
| `DELETE /teams/:teamId` | Según la matriz | `204`, también si el equipo está archivado |
| `GET /activity` | Quien puede verlo | Paginada, de la más nueva a la más antigua. Mismo formato que la de la organización |

## Requisitos

4. Un Lead gestiona Contributors y Viewers. Nombrar un Lead, o cambiar o quitar a quien ya lo es, incluido uno mismo, requiere control total: si no, `403 INSUFFICIENT_PROJECT_ROLE`.
5. Errores propios, después de los de acceso: `404 MEMBER_NOT_FOUND` al agregar a quien no es miembro activo de la organización; `404 PROJECT_MEMBER_NOT_FOUND` al quitar a quien no participa; `404 TEAM_NOT_FOUND`; `409 TEAM_ARCHIVED` al asociar un equipo archivado; `404 PROJECT_TEAM_NOT_FOUND` al desasociar uno que no lo está.
6. Bloqueos según el ADR-0006: organización compartida, proyecto exclusivo y, al asociar, equipo compartido.
7. **Punto de extensión (RN-14).** `projects` publica un registro donde otro módulo anota, al arrancar, qué hacer cuando una persona deja de poder tener tareas. Se llama dentro de la transacción, con el `manager`, la organización, el proyecto, la persona y quién actúa, **antes** de borrar la fila o de pasar a Viewer a un Lead o Contributor. Si falla, se revierte todo. `projects` no menciona tareas: lo usa T25.
8. Se registran `project.member_added` (con `role`), `project.member_role_changed` (con `from` y `to`), `project.member_removed`, `project.team_added` y `project.team_removed`, con el proyecto como recurso, `projectId` y el `userId` o `teamId` en `metadata`. Lo que no cambia nada no registra nada.
9. La consulta de actividad la hace `activity`, que recibe la organización y el proyecto; `projects` decide el acceso.

## Tests

- Cada celda de la matriz de participantes, equipos, visibilidad y actividad.
- RN-12 completa, incluido que esa lectura nunca permite escribir y que el listado de proyectos coincide con lo que se puede abrir uno por uno.
- Un Lead no puede tocar a otro Lead ni salir por esta vía.
- Dos cambios simultáneos sobre la misma persona; un cambio que espera mientras el proyecto se archiva.
- Archivar un equipo y asociarlo a la vez no deja asociado un equipo que ya estaba archivado.
- El punto de extensión: se llama solo cuando corresponde y una falla revierte todo.
- La actividad de un proyecto no muestra la de otro ni la de la organización.
- Los listados no hacen una consulta por elemento.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T24 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Tareas, asignaciones, salir de la organización y README.
