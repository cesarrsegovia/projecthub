# T25 — Asignaciones

Implementa: Opus 5.6 · Depende de: T23 y T24 · En paralelo: con T26

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md` (RN-14), `docs/architecture/modulos.md`, el ADR-0006 y las especificaciones T23 y T24.

## Archivos permitidos

`src/modules/tasks/**`, `src/modules/projects/**` (solo el servicio del punto 1), `test/task-assignments.int-spec.ts` y `test/support/tasks.ts`. Con ediciones puntuales, para agregar tus filas: las tablas de rutas de `test/support/`. T26 trabaja a la vez en `tasks`, solo en archivos de comentarios: el módulo se edita con cambios puntuales.

## Ya construido

- `TaskAccessService.lock()` con `task.assign` bloquea organización, proyecto y tarea (exclusiva), y responde los errores de cada uno. Se llama una sola vez y primero.
- `PeopleService.find()` da los nombres por ID. Creadores y asignados van en una misma llamada: hay que ampliar los dos lugares que juntan IDs, `people.service.ts` y `get-board.use-case.ts`.
- `ParticipantWithdrawalRegistry`, de `projects`, es el punto de extensión. Llama al registrado con la organización ya bloqueada (compartida) y el proyecto en exclusiva: no se vuelven a bloquear. También lo llama al quitar a un Viewer, que no tendrá nada para borrar.

## Requisitos

1. `projects` exporta la consulta "qué personas de esta lista pueden tener tareas en este proyecto": participantes Lead o Contributor que son miembros activos de la organización. Acepta un `manager`. `tasks` no consulta tablas ajenas.
2. Rutas, bajo `/organizations/:organizationId/projects/:projectId/tasks/:taskId/assignees`, según la fila "Asignar o desasignar" de la matriz:

| Ruta | Resultado |
|---|---|
| `PUT /:userId` | `200`, también si ya estaba asignada. Devuelve `userId`, `firstName`, `lastName` y `assignedAt` |
| `DELETE /:userId` | `204` |

3. La tarea suma `assignees` (`userId`, `firstName`, `lastName`) en todas sus respuestas, también el listado y el tablero, sin una consulta por tarea y en orden de asignación. El listado acepta el filtro `assigneeId`.
4. Errores, después de los del proyecto y de la tarea: `409 ASSIGNEE_NOT_ELIGIBLE` si la persona no es Lead ni Contributor del proyecto, o no existe, con la misma respuesta en todos los casos; `404 ASSIGNMENT_NOT_FOUND` al quitar a quien no está asignado. Como mucho, 20 personas por tarea: `409 TOO_MANY_ASSIGNEES`.
5. Bloqueos según el ADR-0006: organización y proyecto compartidos, tarea exclusiva. El rol en el proyecto se relee después del bloqueo.
6. **RN-14:** `tasks` se registra en el punto de extensión de `projects`. Cuando alguien sale del proyecto o pasa a Viewer, se borran todas sus asignaciones de ese proyecto, también las de tareas borradas, que si no harían fallar la FK.
7. Se registran `task.assigned` y `task.unassigned`, con la tarea como recurso, `projectId` y el `userId` en `metadata`. Las de RN-14 dejan un solo hecho, `project.member_tasks_unassigned`, con la cantidad, y ninguno si no había.

## Tests

- Cada nivel de la matriz; todos los errores y su orden.
- Asignar a alguien mientras lo quitan del proyecto, en los dos órdenes: nunca queda una asignación de quien no participa, ni un `500`.
- Las asignaciones de otros proyectos no se tocan. Si falla el borrado, la persona sigue en el proyecto.
- Dos asignaciones simultáneas no superan el máximo.
- El listado y el tablero hacen una cantidad fija de consultas.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T26 a medio hacer, no lo toques: informalo.

## Fuera de alcance

"Mis tareas" entre proyectos (fase 4), avisos por correo y README.
