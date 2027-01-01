# T28 — Baja de un miembro y salir de la organización

Implementa: Opus 5.6 · Depende de: fase 3 · En paralelo: con T30

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/procesos.md`, `docs/domain/reglas-de-negocio.md` (RN-02, RN-13 y RN-14), `docs/architecture/modulos.md` y los ADR-0002 y ADR-0006.

## Archivos permitidos

- `src/modules/offboarding/**` (nuevo) y `test/offboarding.int-spec.ts`, con su soporte en `test/support/offboarding.ts`.
- En `activity`, `organizations`, `teams`, `projects` y `tasks`: solo lo que piden los puntos 3 a 6, con sus tests.
- Con ediciones puntuales: `src/app.module.ts` y las tablas de rutas de `test/support/`.

T30 trabaja a la vez en `src/modules/dashboard/**` y agrega una consulta de lectura en `projects` (`projects.repository.ts` y `project-access.service.ts`): no toques esos dos archivos. `index.ts`, los módulos de Nest y `app.module.ts` se editan con cambios puntuales.

## Requisitos

1. Rutas, las dos en `offboarding`:

| Ruta | Quién | Resultado |
|---|---|---|
| `DELETE /organizations/:organizationId/members/:userId` | Owner y Admin, según el rol de la persona (matriz de permisos) | `204` |
| `POST /organizations/:organizationId/leave` | Cualquier miembro, sobre sí mismo. Sin cuerpo | `204` |

2. La baja exige que la organización no esté archivada. **Salir se permite también si está archivada.** En los dos casos, el último Owner activo recibe `409 LAST_OWNER`, esté archivada o no. Un Owner puede usar la ruta de baja sobre sí mismo si queda otro; un Admin no, porque no puede dar de baja a un Admin: usa `leave`.
3. Errores de la baja, en este orden: los de la organización (`404`, `403`, `409` archivada), `404 MEMBER_NOT_FOUND` (inexistente, de otra organización, ya dado de baja o ID mal formado, siempre la misma respuesta), `403` si el rol del actor no alcanza para el de la persona y `409 LAST_OWNER`. Reutilizá las excepciones y `canManageRole()` que ya existen; la regla del último Owner hoy está dentro de `change-member-role.use-case.ts` y tiene que quedar escrita una sola vez.
4. Todo en una transacción, que empieza con `OrganizationAccessService.lock()` en modo exclusivo. Como toda escritura en la organización toma al menos ese bloqueo compartido, no hace falta bloquear proyectos, equipos ni tareas. Orden:
   1. `tasks` borra todas las asignaciones de la persona en la organización, también las de tareas borradas y proyectos archivados.
   2. `projects` borra sus participaciones, también en proyectos archivados.
   3. `teams` borra sus integraciones, también en equipos archivados.
   4. `organizations` revoca las invitaciones pendientes que respaldaba (RN-13, `BackedInvitationsService`, todos los roles) y pasa la membresía a `REVOKED`, con `revoked_at`.
   5. Se registra la actividad.
5. Cada módulo expone en su `index.ts` un servicio para su parte, que recibe el `manager` y borra con una sola sentencia, sin una consulta por proyecto o equipo. `offboarding` no contiene SQL. No uses `ParticipantWithdrawalRegistry`: es para las salidas que inicia `projects`.
   La orquestación del punto 4 va en un servicio propio de `offboarding`, que **recibe la organización ya bloqueada y las comprobaciones hechas**: T29 lo llamará una vez por organización al eliminar una cuenta.
6. Actividad: `member.removed` o `member.left`, con la persona como recurso y su `role` en `metadata`. Además, los mismos hechos que ya existen para cada salida, con `reason: "member_offboarded"`: `project.member_removed` y `project.member_tasks_unassigned` en cada proyecto afectado (con su `projectId`), y el que usa `teams` al quitar a un integrante. Si son muchos no puede haber un `INSERT` por hecho: agregá a `ActivityService` un registro de varios hechos en una sentencia, con las mismas validaciones que `record()`. Para las invitaciones, `invitation.revoked` con `reason: "inviter_offboarded"`.
7. Las tareas y comentarios creados por la persona no cambian y siguen mostrando su nombre.
8. Quien vuelve con una invitación reactiva su membresía sin equipos, proyectos ni asignaciones. Ya funciona así: cubrilo con un test.

## Tests

- Toda la matriz de baja: cada rol sobre cada rol, y el orden de los errores.
- Salir con cada rol; salir de una archivada; último Owner en una activa y en una archivada.
- Después de la baja, la persona recibe `404` en la organización con la sesión que ya tenía; sus otras organizaciones, equipos, proyectos y asignaciones siguen igual.
- **Todo o nada:** si falla cualquiera de los pasos, no cambió nada. Probalo al menos con un fallo en el último.
- Concurrencia, con espera real de bloqueos (`test/support/wait-for-lock.ts`) y en los dos órdenes: dos Owners que salen a la vez (queda uno); baja mientras asignan una tarea a la persona; baja mientras la agregan a un proyecto o a un equipo; baja mientras ella escribe un comentario o invita. Nunca queda un dato de quien ya no es miembro, ni un `500`.
- La cantidad de consultas no crece con la cantidad de proyectos y equipos de la persona.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger con sus errores. No hay migraciones ni dependencias nuevas. Si algo falla por trabajo de T30 a medio hacer, no lo toques: informalo.

`test:integration` es lento: partilo con `--shard` y corré las partes a la vez, sin omitir ninguna y sin sobrecargar la máquina, que es compartida con T30.

## Fuera de alcance

Eliminar la cuenta (T29), el resumen (T30), reasignar las tareas de quien se va, avisos por correo y README.
