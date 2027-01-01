# T20 — Base de equipos, proyectos y tareas

Implementa: Gemini Carbon · Depende de: fase 2 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/database/erd.md`, `docs/architecture/modulos.md` y los ADR 0001, 0003 y 0006.

## Objetivo

Crear las tablas de la fase, los tres módulos vacíos y las piezas de `organizations` y `activity` que van a usar. Sin rutas nuevas.

## Archivos permitidos

`src/common/database/**`, `src/modules/**`, `src/app.module.ts` y `test/**`. Sin dependencias nuevas.

## Requisitos

### Tablas

1. Una migración nueva, posterior a las existentes y con `down`, crea `teams`, `team_memberships`, `projects`, `project_memberships`, `project_teams`, `tasks`, `task_assignments` y `task_comments` según el ERD, con todos sus índices, nombres explícitos y `ON DELETE RESTRICT`. No modifica migraciones anteriores.
2. Agrega a `activity_logs` la columna `project_id`, su FK compuesta y su índice, sin perder filas.
3. `teams`, `projects`, `tasks` y `task_comments` llevan `created_at`, `updated_at` y el trigger `set_updated_at()`. Las tablas de unión llevan solo las fechas que indica el ERD.
4. `start_date` y `due_date` son `DATE` y en TypeScript son texto `YYYY-MM-DD`, nunca `Date`: el driver lo arma con la zona horaria del servidor y puede correr el día.
5. Entidades en `persistence/` de `teams`, `projects` y `tasks`, según la tabla de módulos. FK a otro módulo con `@ForeignKey` por nombre. Los índices y restricciones que TypeORM no puede describir se declaran como los existentes.

### Módulos

6. `TeamsModule`, `ProjectsModule` y `TasksModule`, con su `index.ts`, registrados en `app.module`. Contienen solo las entidades.

### `organizations`

7. `OrganizationAccessService.lock()` recibe el modo, exclusivo o compartido, obligatorio y explícito en cada llamada. Las llamadas actuales siguen en exclusivo. La decisión de acceso sigue en un solo lugar. Se actualiza su comentario según el ADR-0006.
8. `index.ts` exporta ese servicio y uno nuevo de solo lectura sobre miembros:
   - dada una organización y una lista de usuarios, devuelve los que tienen membresía ACTIVE, con su rol; acepta un `manager`;
   - dada una lista de usuarios, devuelve `userId`, `firstName`, `lastName` y `email`, en una sola consulta y también de quienes ya no son miembros, para mostrar autores.

   Reutiliza lo que ya usa el listado de miembros. No duplica consultas.
9. `archived_at` de organizaciones y `accepted_at` de invitaciones pasan a usar `clock_timestamp()`, como `joined_at` y la actividad.

### `activity`

10. `record()` acepta `projectId` opcional, y `GET …/activity` lo devuelve en cada elemento (`null` si no corresponde), también en Swagger.

## Tests

- Cada restricción nueva rechaza lo que debe. Sin falta: cruces entre organizaciones en cada FK compuesta; una asignación a quien no participa del proyecto, y otra con el `project_id` de un proyecto distinto al de la tarea; borrar una `project_membership` con asignaciones; dos equipos no archivados con el mismo nombre y otras mayúsculas (y que sí se permita si uno está archivado); `completed_at` sin `DONE` y al revés; `due_date` anterior a `start_date`.
- El trigger, en las cuatro tablas.
- La migración se aplica sobre una base con organizaciones y actividad, se revierte y se vuelve a aplicar sin perder datos anteriores.
- Bloqueo: dos compartidos conviven; un exclusivo espera a un compartido y al revés; quien pierde la membresía o el rol, o cuya organización se archiva, mientras espera el compartido, recibe el error que corresponde. Usá `test/support/wait-for-lock.ts`, no esperas por tiempo.
- Los servicios nuevos no devuelven miembros REVOKED ni de otra organización donde no deben.

## Criterios de aceptación

1. Con las migraciones aplicadas, `migration:generate` informa que no hay cambios. Borrá cualquier archivo que genere la prueba.
2. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
3. Ningún test existente se debilita.

Para probar migraciones usá una base temporal propia. No apliques nada en la de `docker-compose.yml`.

## Fuera de alcance

Rutas, casos de uso de equipos, proyectos y tareas, y README.
