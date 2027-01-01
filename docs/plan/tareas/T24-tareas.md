# T24 — Tareas y Kanban

Implementa: Opus 5.6 · Depende de: T22 · En paralelo: con T23

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md`, `docs/architecture/modulos.md`, los ADR 0002 y 0006 y la especificación T22.

## Archivos permitidos

`src/modules/tasks/**`, `src/common/pagination/**`, sus tests, `test/tasks.int-spec.ts` y `test/support/tasks.ts`. En `.dependency-cruiser.mjs` y `tools/boundaries/verify.mjs`, solo agregar `organizations` a las dependencias de `tasks`. Con ediciones puntuales, para agregar tus filas: `test/support/organization-route-roles.ts` y `test/support/project-route-access.ts`. T23 trabaja a la vez en `src/modules/projects/**`: usá lo que exporta su `index.ts`, sin tocarlo. Las filas de rutas de escritura llevan `insertIds`, que ya existe.

## Rutas

Todas bajo `/organizations/:organizationId/projects/:projectId/tasks`. Quién puede usar cada una lo dice la matriz de proyecto.

| Ruta | Resultado |
|---|---|
| `POST /` | `201`. Límite: 300 por hora por usuario |
| `GET /` | Paginada. Filtros opcionales `status` y `priority` |
| `GET /board` | Las cuatro columnas, en orden, cada una con `status`, `total`, las primeras 20 tareas y `nextCursor` |
| `GET /:taskId` | `200` |
| `PATCH /:taskId` | Cambia `title`, `description`, `status`, `priority` y `dueDate` |
| `DELETE /:taskId` | `204`. Borrado lógico |

## Requisitos

1. Una tarea devuelve `id`, `projectId`, `title`, `description`, `status`, `priority`, `dueDate`, `completedAt`, `createdBy` (`userId`, `firstName`, `lastName`), `createdAt` y `updatedAt`. En los listados y el tablero no va `description`. Los nombres salen de `OrganizationMembersService.findProfiles()`, de `organizations`, una sola vez por respuesta; se muestran aunque la persona ya no sea miembro.
2. `title`: `DisplayNameField` con `maxLength: 200`. `description`: opcional, hasta 10000 caracteres, admite saltos de línea. Al crear, `status` es `TODO` y `priority` es `MEDIUM` si no se envían. `dueDate` usa `IsCalendarDate`, de `common/validation`; no se compara con las del proyecto.
3. **Orden** del listado y del tablero: prioridad de `URGENT` a `LOW`, después la más antigua primero y después `id`. `common/pagination` se amplía para ese orden sin cambiar los listados que ya existen: el cursor sigue siendo opaco, exacto y seguro ante valores inválidos (`400`, nunca `500`).
4. El `nextCursor` de una columna del tablero sirve en `GET /?status=…` y continúa justo donde terminó, sin repetir ni saltear. El tablero sale de una cantidad fija de consultas, que no depende de cuántas tareas haya.
5. Se pasa de cualquier estado a cualquier otro. Al entrar en `DONE`, `completed_at` toma la hora de la base; al salir, se borra; si ya estaba en `DONE`, no cambia.
6. Solo se guardan los campos enviados. Lo que no cambia nada responde bien y no registra actividad.
7. Tarea inexistente, borrada, de otro proyecto o con ID mal formado: `404 TASK_NOT_FOUND`, con el mismo cuerpo y después de los errores de acceso al proyecto.
8. Bloqueos según el ADR-0006: organización y proyecto compartidos, tarea exclusiva. `created_at` y `updated_at` los pone la base: no se escriben.
9. Se registran `task.created`, `task.updated` (qué campos cambiaron, no su contenido), `task.status_changed` (con `from` y `to`) y `task.deleted`, con `projectId`, en la misma transacción. Un `PATCH` que cambia el estado y otros campos registra los dos hechos.

## Tests

- Cada celda de tareas de la matriz, con todos los niveles.
- Paginación por prioridad: más de una página, misma prioridad y fecha, diferencias de microsegundos, y continuar desde el tablero.
- `completed_at` en todas las transiciones.
- Dos personas cambian campos distintos de la misma tarea a la vez: quedan los dos cambios.
- Dos personas cambian tareas distintas del mismo proyecto sin esperarse.
- Editar mientras otra persona borra: nunca queda editada una tarea borrada.
- Escrituras que esperan mientras el proyecto se archiva o la persona pierde su rol no guardan nada.
- Una tarea de un proyecto privado no se alcanza desde la ruta de otro proyecto que la persona sí ve.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T23 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Asignaciones (T25), comentarios (T26), vencidas y "mis tareas" (fase 4) y README.
