# T30 — Resumen y "mis tareas"

Implementa: Opus 5.6 · Depende de: fase 3 · En paralelo: con T28

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md` (RN-11, RN-12 y RN-14), `docs/architecture/modulos.md`, `docs/database/erd.md` (índices) y el ADR-0003.

## Archivos permitidos

- `src/modules/dashboard/**` (nuevo), `test/dashboard.int-spec.ts`, `test/my-tasks.int-spec.ts` y su soporte en `test/support/dashboard.ts`.
- `src/modules/projects/`: `persistence/projects.repository.ts`, `application/project-access.service.ts`, sus tipos y sus tests, solo para el punto 2.
- `src/common/pagination/**`, solo si el orden del punto 5 no se puede expresar con lo que hay, y con sus tests.
- Con ediciones puntuales: `index.ts` de `projects` y de `tasks`, `src/app.module.ts` y las tablas de rutas de `test/support/`.

T28 trabaja a la vez en `offboarding` y en otros archivos de `organizations`, `teams`, `projects`, `tasks` y `activity`: no los toques.

## Requisitos

1. Rutas, de solo lectura, para cualquier miembro activo. Funcionan también con la organización archivada, como toda lectura.

| Ruta, bajo `/organizations/:organizationId` | Devuelve |
|---|---|
| `GET /dashboard` | `today`; `projects`: `total`, `planned`, `active`, `completed`; `tasks`: `pending`, `overdue`, `completed` |
| `GET /dashboard/projects` | Página de proyectos: `id`, `name`, `status`, `dueDate` y `tasks` con los mismos tres números. Del más antiguo al más nuevo |
| `GET /my-tasks` | Página de tareas: `id`, `title`, `status`, `priority`, `dueDate`, `overdue` y `project` (`id`, `name`) |

2. **Solo cuentan los proyectos no archivados que la persona puede ver** (RN-11 y RN-12), y de ellos las tareas no borradas. La regla de visibilidad sigue escrita una sola vez, en `projects`: el listado paginado usa `ProjectAccessService.list()`; para los totales, `ProjectAccessService` ofrece además todos los visibles (`id` y `status`), con la misma condición SQL que `listVisible()`, sin copiarla. `dashboard` no decide accesos.
3. `dashboard` puede leer tablas ajenas con SQL propio en su `persistence/`, siempre filtrando por organización. Si necesita valores de `tasks` (estados o prioridades), `tasks` los exporta en su `index.ts`.
4. Definiciones: `pending` es toda tarea que no está en `DONE`, incluidas las vencidas; `completed`, las que están en `DONE`; `overdue`, las pendientes con `dueDate` anterior a hoy. La que vence hoy no está vencida.
5. `my-tasks` lista las tareas **no terminadas** asignadas a quien consulta, en proyectos no archivados de esa organización. Orden: `dueDate` ascendente, sin fecha al final; después, la más antigua; después, `id`. Con el cursor del proyecto: recorrer las páginas no repite ni omite tareas, tampoco entre fechas iguales ni en el paso a las que no tienen fecha.
6. "Hoy" depende del huso. Las tres rutas aceptan `timeZone`, opcional, `UTC` si falta:
   - Un nombre IANA (`America/Argentina/Buenos_Aires`). Un nombre desconocido, vacío o repetido da el `400` de validación habitual.
   - **Se rechazan los desplazamientos** (`+03:00`, `-3`): PostgreSQL y JavaScript les dan el signo contrario en algunos formatos.
   - El instante sale del reloj de la base, y la fecha se calcula en Node con `Intl`, para depender de una sola tabla de husos. Esa fecha entra a las consultas como parámetro y es la misma en todo el pedido. Ningún `timeZone` aceptado puede terminar en `500`.
   - `overdue` nunca se calcula con la hora de Node.
7. Cada ruta hace una cantidad fija de consultas, sin importar cuántos proyectos o tareas haya.

## Tests

- Visibilidad: Owner, Admin, participante, lector por equipo, lector de un proyecto público y quien no ve un proyecto privado. Los números de cada uno, y que nadie deduzca por ellos que existe un proyecto que no ve.
- Aislamiento: nada de otra organización, tampoco con la misma persona en las dos.
- Proyectos archivados, tareas borradas, equipos archivados y organizaciones sin proyectos (todo en cero, `200`).
- Vencidas: ayer, hoy, mañana, sin fecha y terminada con fecha pasada; un mismo instante con dos husos que dan fechas distintas. Sin depender de la hora a la que corre el test.
- `my-tasks`: orden, paginación completa, tareas de otros, persona desasignada o quitada del proyecto.
- Los totales coinciden con la suma de `dashboard/projects`.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. No hay migraciones ni dependencias nuevas. Medí las tres rutas con 200 proyectos y 20.000 tareas en una base temporal, en una medición de un minuto como mucho, e informá tiempos y planes: si un índice ayudaría, proponelo, no lo agregues. Si algo falla por trabajo de T28 a medio hacer, no lo toques: informalo.

`test:integration` es lento: partilo con `--shard` y corré las partes a la vez, sin omitir ninguna y sin sobrecargar la máquina, que es compartida con T28.

## Fuera de alcance

Gráficos, historia o tendencias, caché, filtros de "mis tareas", tareas de varias organizaciones juntas y README.
