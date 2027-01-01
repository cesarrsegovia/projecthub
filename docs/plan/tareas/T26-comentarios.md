# T26 — Comentarios

Implementa: Sonnet 5.6 · Depende de: T24 · En paralelo: con T25

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/architecture/modulos.md`, los ADR 0002 y 0006 y las especificaciones T22 y T24.

## Archivos permitidos

En `src/modules/tasks/**`, solo archivos nuevos de comentarios y los cambios puntuales que necesita el módulo; `test/task-comments.int-spec.ts` y `test/support/task-comments.ts`. Con ediciones puntuales, para agregar tus filas: las tablas de rutas de `test/support/`. T25 trabaja a la vez en el resto de `tasks`.

## Ya construido

- `TaskAccessService.lock()` con `comment.*` bloquea organización, proyecto y tarea (todos compartidos), y responde los errores de cada uno. Se llama una sola vez y primero; después se bloquea el comentario. `find()` da el mismo `404` para leer.
- Si el comentario es ajeno, `ProjectAccessService.assertAllowed(project, 'comment.delete_any')` decide si se puede borrar.
- `PeopleService.find()` da los nombres por ID, con una sola consulta, también de quienes se fueron. T25 puede estar ampliando ese archivo: usalo sin tocarlo.

## Rutas

Todas bajo `/organizations/:organizationId/projects/:projectId/tasks/:taskId/comments`.

| Ruta | Quién | Resultado |
|---|---|---|
| `POST /` | Según la matriz | `201`. Límite: 300 por hora por usuario |
| `GET /` | Quien puede ver el proyecto | Paginada, del más antiguo al más nuevo |
| `PATCH /:commentId` | El autor, si su nivel lo permite | `200` |
| `DELETE /:commentId` | El autor, o Owner, Admin y Lead | `204`. Borrado lógico |

## Requisitos

1. Un comentario devuelve `id`, `taskId`, `author` (`userId`, `firstName`, `lastName`), `content`, `isEdited`, `createdAt` y `updatedAt`. `isEdited` sale de comparar las dos fechas en la base.
2. `content`: de 1 a 5000 caracteres, con saltos de línea; no puede ser solo espacios.
3. Errores, después de los del proyecto: `404 TASK_NOT_FOUND`, `404 COMMENT_NOT_FOUND` (inexistente, borrado, de otra tarea o ID mal formado) y `403 INSUFFICIENT_PROJECT_ROLE` si es ajeno y no alcanza el nivel.
4. Nadie edita un comentario ajeno, tampoco un Owner. Quien pasó a Viewer no edita ni borra los propios.
5. Bloqueos según el ADR-0006: organización, proyecto y tarea compartidos, comentario exclusivo. Una tarea borrada no admite comentarios ni los muestra.
6. Guardar el mismo contenido responde bien, no lo marca como editado y no registra nada.
7. Se registran `comment.created`, `comment.updated` y `comment.deleted`, con el comentario como recurso, `projectId` y el `taskId` en `metadata`. Nunca el contenido.
8. El autor se muestra aunque ya no participe o haya dejado la organización.

## Tests

- Cada celda de comentarios de la matriz, propios y ajenos.
- Todos los errores y su orden.
- Comentar mientras se borra la tarea: nunca queda un comentario nuevo en una tarea ya borrada.
- Editar mientras otra persona borra el comentario; perder el rol o archivarse el proyecto mientras se espera.
- Dos personas comentan la misma tarea a la vez sin esperarse.
- El listado no hace una consulta por comentario.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T25 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Menciones, respuestas, adjuntos, avisos y README.
