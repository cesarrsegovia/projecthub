# T13 — Base de organizaciones

Implementa: Gemini Carbon · Depende de: fase 1 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/database/erd.md`, `docs/architecture/modulos.md` y los ADR 0001, 0003 y 0004.

## Objetivo

Crear las tablas de la fase, el registro de actividad y las piezas compartidas, y cerrar los pendientes de `identity`. Sin rutas nuevas.

## Archivos permitidos

`src/common/**`, `src/modules/identity/**`, `src/modules/organizations/**`, `src/modules/activity/**`, `src/app.module.ts`, `src/app.setup.ts` y `test/**`. Sin dependencias nuevas.

## Requisitos

### Tablas

1. Una migración con `down` crea `organizations`, `organization_memberships`, `invitations` y `activity_logs` según el ERD, con nombres explícitos en restricciones, FK e índices, y `ON DELETE RESTRICT`. `activity_logs` va sin `project_id`, ni su FK ni su índice.
2. La misma migración crea la función `set_updated_at()` y un trigger `BEFORE UPDATE` en `users`, `organizations`, `organization_memberships` e `invitations`. El `down` los quita, también de `users`. Se eliminan las asignaciones manuales de `updated_at` en `identity`.
3. Entidades en `persistence/` de cada módulo: `activity_logs` es de `activity`; las otras tres, de `organizations`. Las FK a tablas de otro módulo, también las compuestas, se declaran con `@ForeignKey` y el nombre de la entidad como texto. `token_hash` lleva `select: false`.
4. Los índices que TypeORM no puede describir se declaran como el de `users`, para que no intente borrarlos.

### Registro de actividad

5. `ActivityModule` exporta un servicio que registra un hecho con el `manager` recibido: participa en la transacción de quien lo llama. Recibe `organizationId`, `actorUserId` (o `null` si es el sistema), `action`, `resourceType`, `resourceId` y `metadata` opcional, con valores simples. No tiene métodos para modificar ni borrar.
6. `action` tiene la forma `recurso.hecho`, por ejemplo `organization.created`. Cada módulo define las suyas: `activity` no las conoce.

### Piezas compartidas

7. Pasan de `identity` a `src/common/`, sin cambiar su comportamiento y con sus tests: generación y hash de tokens secretos; decoradores de texto bien formado, longitud en caracteres y email; y la regla del nombre visible, generalizada para que la use también el nombre de una organización.

### Pendientes de `identity`

8. `Cache-Control: no-store` pasa a ser global, en `configureApp`, y cubre también errores, `404` y rechazos de guards. Se quita de `IdentityModule`.
9. La lista de columnas del perfil queda en un solo lugar para los dos repositorios que la usan, con alias de tabla donde haga falta.
10. La respuesta `429` deja de decir `ThrottlerException`: el mensaje es `Too many requests`. Su `code` no cambia.
11. En `change-password`, los mensajes de la política nombran `newPassword`, no `password`. En registro y recuperación no cambian.

## Tests

- Cada restricción nueva rechaza lo que debe, incluidos: una invitación o actividad cuyo autor es miembro solo de otra organización, dos invitaciones pendientes al mismo email con otras mayúsculas, y `slug` con caracteres no admitidos.
- El trigger actualiza `updated_at` en las cuatro tablas, aunque el `UPDATE` no lo mencione.
- La migración se aplica sobre una base con usuarios, se revierte y se vuelve a aplicar sin perderlos.
- Un hecho registrado desaparece si la transacción se revierte.
- `no-store` en una ruta pública, una protegida, un `404`, un `403` y un `401`.

## Criterios de aceptación

1. Con las migraciones aplicadas, `migration:generate` informa que no hay cambios. Borrá cualquier archivo que genere la prueba.
2. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
3. Ningún test existente se debilita. Solo cambian los que comprobaban lo que piden los puntos 8, 10 y 11, y los que movés.

Para probar migraciones usá una base temporal propia. No apliques nada en la de `docker-compose.yml`.

## Fuera de alcance

Rutas, guard de organización, casos de uso, paginación y README.
