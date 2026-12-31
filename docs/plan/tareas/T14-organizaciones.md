# T14 — Organizaciones y control de acceso

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T13 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md`, `docs/architecture/modulos.md` y los ADR 0001, 0002 y 0004.

## Archivos permitidos

`src/common/access/**`, `src/common/pagination/**`, `src/modules/organizations/**`, `src/app.module.ts` y `test/**`.

## Requisitos

### Control de acceso

1. `OrganizationGuard` vive en `organizations`, se registra global en `app.module` después del guard de sesión y actúa en toda ruta con `:organizationId`. Evalúa en este orden:

| Condición | Respuesta |
|---|---|
| ID mal formado, organización inexistente o sin membresía ACTIVE | `404 ORGANIZATION_NOT_FOUND`, con el mismo cuerpo en los tres casos |
| El rol no está entre los requeridos | `403 INSUFFICIENT_ROLE` |
| Organización archivada y método de escritura | `409 ORGANIZATION_ARCHIVED` |

2. En `common/access`: el tipo de los roles, el contexto (organización y rol) con su decorador de parámetro, un decorador para los roles requeridos y otro para permitir una escritura con la organización archivada, que usa solo restaurar. Sin decorador de rol alcanza con ser miembro.
3. Un solo `SELECT` resuelve organización y membresía.
4. Hay un servicio que los casos de uso de escritura llaman al abrir la transacción: bloquea la organización (`FOR UPDATE`), relee la membresía de quien actúa y aplica las mismas tres comprobaciones. La lógica de decisión se escribe una sola vez y la comparten el guard y este servicio.

### Rutas

| Ruta | Quién | Resultado |
|---|---|---|
| `POST /organizations` | Con sesión | `201`. Quien la crea queda como Owner, en la misma transacción. Límite: 10 por hora por usuario |
| `GET /organizations` | Con sesión | Mis organizaciones con membresía ACTIVE, también las archivadas. Paginada |
| `GET /organizations/:organizationId` | Miembro | `200` |
| `PATCH /organizations/:organizationId` | Owner, Admin | Cambia `name`. El `slug` no cambia |
| `POST /organizations/:organizationId/archive` | Owner | `200` |
| `POST /organizations/:organizationId/restore` | Owner | `200`; si no está archivada, `409 ORGANIZATION_NOT_ARCHIVED` |

5. Todas devuelven `id`, `name`, `slug`, `role` (el propio), `archivedAt` y `createdAt`.
6. `name` usa la regla de nombre visible de `common`, de 1 a 100 caracteres.
7. `slug`: el nombre en minúsculas, sin acentos, con guiones en lugar de lo que no sea letra ASCII o número, sin guiones en los extremos y hasta 50 caracteres. Si queda vacío, `org`. Si está ocupado, se agrega un guion y 6 caracteres aleatorios. Dos altas simultáneas con el mismo nombre funcionan: se resuelve con `ON CONFLICT`, no consultando antes. La generación va en `domain/`.
8. Se registran `organization.created`, `organization.updated`, `organization.archived` y `organization.restored`, en la misma transacción que el cambio. Guardar el mismo nombre responde `200` y no registra nada.

### Paginación

9. `common/pagination` ofrece los parámetros `limit` (1 a 100; 50 por defecto) y `cursor`, y la respuesta `{ items, nextCursor }`, con `nextCursor: null` en la última página. Lo usarán todos los listados.
10. Se ordena por fecha e `id`, para que el orden sea total. El cursor es opaco para el cliente (base64url) y conserva los microsegundos de PostgreSQL: `Date` de JavaScript los pierde y saltearía filas. Un cursor inválido es `400 VALIDATION_ERROR`, nunca `500`. El cursor no da acceso a nada: el filtro por organización o usuario se aplica siempre.

## Tests

- **Aislamiento, automático:** recorre todas las rutas registradas con `:organizationId` y las llama con un usuario de otra organización, con un miembro REVOKED y con un ID inexistente. Siempre `404` y el mismo cuerpo, incluso con un cuerpo de request inválido.
- **Roles, automático:** una tabla esperada indica, para cada ruta con `:organizationId`, qué roles entran. El test falla si una ruta no está en la tabla o si algún rol obtiene algo distinto. Prueba los cuatro roles.
- La lista de rutas que solo piden sesión suma crear y listar organizaciones.
- Un decorador de rol en una ruta sin `:organizationId` hace fallar un test o el arranque: nunca se ignora en silencio.
- Orden `404`, `403`, `409`.
- Quien pierde el rol o la membresía entre el guard y la transacción no guarda el cambio.
- Paginación: más de una página, filas con la misma fecha y filas que difieren solo en microsegundos, sin repetir ni saltear.
- `slug`: acentos, solo símbolos, otro alfabeto, nombre largo, repetido y altas simultáneas.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger.

## Fuera de alcance

Miembros, invitaciones, consulta de actividad y README.
