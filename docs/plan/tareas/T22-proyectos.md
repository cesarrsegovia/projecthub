# T22 — Proyectos y política de acceso

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T20 · En paralelo: con T21

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md`, `docs/architecture/modulos.md`, los ADR 0001, 0002 y 0006 y la especificación T14.

## Archivos permitidos

`src/modules/projects/**`, `test/projects.int-spec.ts`, `test/project-access.int-spec.ts`, `test/support/projects.ts`, `test/support/project-route-access.ts` y, solo para agregar tus filas con ediciones puntuales, `test/support/organization-route-roles.ts`. T21 trabaja a la vez en `src/modules/teams/**` y agrega filas en esa misma tabla.

## Política de acceso

1. Una función pura en `domain/` recibe el rol en la organización, el rol en el proyecto (o ninguno), si lo lee por un equipo y la visibilidad, y devuelve el nivel de acceso o ninguno: control total (Owner y Admin), Lead, Contributor, Viewer o Lector. Otra dice qué acciones permite cada nivel, según la matriz de proyecto. Cada acción de la matriz tiene nombre propio, también las que van a usar T23 a T26.
2. `ProjectAccessService` es el único lugar que decide, y lo exporta `index.ts` porque lo usará `tasks`:
   - `check(...)`, para leer: resuelve el proyecto y el acceso en una sola consulta;
   - `lock(...)`, para escribir: bloquea la organización compartida con el servicio de T20, después el proyecto en el modo pedido, relee en otra sentencia y decide.

   Los dos reciben la acción y devuelven el proyecto con el nivel de acceso.
3. Orden: sin lectura, proyecto inexistente, de otra organización o ID mal formado, `404 PROJECT_NOT_FOUND`, con el mismo cuerpo; sin permiso para la acción, `403 INSUFFICIENT_PROJECT_ROLE`; archivado y escritura distinta de restaurar, `409 PROJECT_ARCHIVED`.
4. La lectura por equipo (RN-12) la consulta `teams`, dueño de sus tablas, y llega en T23. Dejá el lugar previsto en la función pura, con tests, y pasale siempre "no" desde el servicio. No consultes tablas de `teams`.

## Rutas

Todas bajo `/organizations/:organizationId/projects`.

| Ruta | Quién | Resultado |
|---|---|---|
| `POST /` | Owner, Admin, Project Manager | `201`. Quien lo crea queda como Lead, en la misma transacción. Límite: 60 por hora por usuario |
| `GET /` | Miembro | Solo los que puede ver. Paginada, del más antiguo al más nuevo. Sin los archivados, salvo `?archived=true`, que devuelve solo los archivados |
| `GET /:projectId` | Quien puede verlo | `200`, también si está archivado |
| `PATCH /:projectId` | Según la matriz | Cambia `name`, `description`, `status`, `startDate`, `dueDate` y `visibility` |
| `POST /:projectId/archive` | Según la matriz | `200` |
| `POST /:projectId/restore` | Owner, Admin | `200`; si no está archivado, `409 PROJECT_NOT_ARCHIVED` |

5. Un proyecto devuelve `id`, `name`, `description`, `visibility`, `status`, `startDate`, `dueDate`, `archivedAt`, `createdAt`, `updatedAt` y `access`, el nivel propio.
6. `name`: regla de nombre visible, de 1 a 100 caracteres; puede repetirse. `description`: opcional, hasta 5000 caracteres, admite saltos de línea. Al crear, `visibility` es `PRIVATE` y `status` es `PLANNED` si no se envían.
7. Fechas `YYYY-MM-DD` que existan en el calendario, o `null`. Entran y salen iguales con cualquier zona horaria del servidor. Vencimiento anterior al inicio, contando el valor guardado si se envía uno solo: `400 VALIDATION_ERROR`.
8. Cambiar `visibility` requiere control total. Si un Lead la envía con otro valor, `403` y no se guarda nada, tampoco los demás campos.
9. Solo se guardan los campos enviados. Una operación que no cambia nada responde bien y no registra actividad.
10. Se registran `project.created`, `project.updated`, `project.visibility_changed` (con `from` y `to`), `project.archived` y `project.restored`, con `projectId` y en la misma transacción. `project.updated` guarda qué campos cambiaron, no su contenido.

## Tests

- Unitarios de la política, con todas las combinaciones y cada celda de la matriz de proyecto.
- **Aislamiento, automático:** recorre todas las rutas registradas con `:projectId` y las llama con un miembro que no puede ver un proyecto privado, y con un proyecto de otra organización de la misma persona. Siempre `404 PROJECT_NOT_FOUND` y el mismo cuerpo que con un ID inexistente, incluso con un cuerpo de request inválido.
- **Acceso, automático:** una tabla escrita a mano (`project-route-access.ts`) indica, para cada ruta con `:projectId`, qué niveles entran. El test falla si falta una ruta o si algún nivel obtiene algo distinto. T23 a T26 solo van a agregar filas.
- Igual para archivado: toda ruta de escritura salvo restaurar da `409`.
- El listado no revela, ni en la cantidad ni en la paginación, proyectos que la persona no ve.
- Quien pierde el acceso, o cuyo proyecto se archiva, mientras espera el bloqueo, no guarda nada.
- Fechas con el proceso en una zona horaria distinta de UTC.

El punto del cuerpo inválido exige que el acceso se evalúe antes que la validación. Resolvelo con un guard del módulo para las rutas con `:projectId`, que comparta la decisión con el servicio, como hace `OrganizationGuard`. Una ruta con `:projectId` que no declara su acción hace fallar el arranque o un test: nunca se ignora en silencio. Como `tasks` también tendrá esas rutas, `index.ts` exporta el guard y su decorador.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T21 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Participantes, equipos asociados y actividad del proyecto (T23), tareas y README. En los tests, los participantes se insertan directo en la base desde `test/support/projects.ts`.
