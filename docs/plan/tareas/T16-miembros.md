# T16 — Miembros y roles

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T14 · En paralelo: con T15

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/reglas-de-negocio.md` y la especificación T14.

## Archivos permitidos

`src/modules/organizations/**`, `src/modules/identity/**` (solo lo del punto 1), `test/members.int-spec.ts`, `test/support/**` y, solo para agregar tus filas con un cuerpo válido, la tabla de roles por ruta que creó T14. T15 trabaja a la vez en `src/modules/activity/**`: usá ediciones puntuales en la tabla.

## Requisitos

1. `identity` exporta un servicio de solo lectura que devuelve `id`, `email`, `firstName` y `lastName` de una lista de usuarios, en una sola consulta. `organizations` no consulta `users`.
2. `GET /organizations/:organizationId/members`, para cualquier miembro: membresías ACTIVE con `userId`, `firstName`, `lastName`, `email`, `role` y `joinedAt`. Paginada, de la más antigua a la más nueva.
3. `PATCH /organizations/:organizationId/members/:userId` recibe `role` y responde `200` con el miembro. La pueden usar Owner y Admin, con estas reglas:

| Quien actúa | Puede |
|---|---|
| Owner | Pasar a cualquiera a cualquier rol, incluido el suyo |
| Admin | Mover entre Project Manager y Member a quien ya tiene uno de esos roles |

4. Se evalúa en este orden: miembro inexistente, revocado o ID mal formado, `404 MEMBER_NOT_FOUND`; rol actual o de destino no permitido, `403 INSUFFICIENT_ROLE`; último Owner activo que deja de serlo, `409 LAST_OWNER`.
5. Usa el servicio de T14 que bloquea la organización, y cuenta los Owners después del bloqueo.
6. La regla "quién puede gestionar qué rol" es una función pura en `domain/`: T17 la reutiliza para invitar.
7. Registra `member.role_changed` con `from` y `to`. Si el rol ya era ese, responde `200` y no registra nada.

## Tests

- Unitarios de la función de roles, con todas las combinaciones.
- Dos Owners que se quitan el rol a la vez, a sí mismos y uno al otro: siempre queda al menos uno.
- Un Admin degradado mientras su cambio espera el bloqueo no guarda nada.
- El Owner degradado pierde sus permisos en el request siguiente.
- Un usuario que es miembro solo de otra organización da `404 MEMBER_NOT_FOUND`.
- El listado no hace una consulta por miembro.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger. Si algo falla por trabajo de T15 a medio hacer, no lo toques: informalo.

## Fuera de alcance

Dar de baja a un miembro y salir de la organización (fase 4).
