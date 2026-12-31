# T15 — Consulta de actividad

Implementa: Sonnet 5.6 (Gemini sin cuota) · Depende de: T14 · En paralelo: con T16

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, el ADR 0004 y la especificación T14.

## Archivos permitidos

`src/modules/activity/**`, `test/activity.int-spec.ts` y, solo para agregar tu fila, la tabla de roles por ruta que creó T14. T16 trabaja a la vez en `src/modules/organizations/**` y agrega la suya en esa tabla: usá ediciones puntuales.

## Requisitos

1. `GET /organizations/:organizationId/activity`, solo Owner y Admin. También con la organización archivada.
2. Paginada con `paginate()` de `common/pagination`, de lo más nuevo a lo más viejo.
3. Cada elemento lleva `id`, `action`, `resourceType`, `resourceId`, `actorUserId` (o `null`), `metadata` (o `null`) y `createdAt`. No incluye nombres: `activity` no depende de `identity`.
4. La consulta filtra por `organization_id` y usa el índice `(organization_id, created_at DESC)`.

## Tests

- Solo aparecen hechos de esa organización, también al usar un cursor obtenido en otra.
- Orden y paginación, con hechos de la misma fecha y con actividad nueva entre una página y la siguiente.
- PM y Member reciben `403`.
- Crear, renombrar, archivar y restaurar una organización por la API deja los cuatro hechos con su autor.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. La ruta figura en Swagger. Si algo falla por trabajo de T16 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Filtros por acción, fecha o autor, y actividad por proyecto.
