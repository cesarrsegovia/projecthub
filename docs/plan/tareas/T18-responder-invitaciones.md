# T18 — Responder invitaciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T17 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/procesos.md`, los ADR 0002 y 0004 y la especificación T17.

## Archivos permitidos

`src/modules/organizations/**`, `src/modules/identity/**` (solo si falta exponer un dato en el servicio de lectura) y `test/**`.

## Requisitos

| Ruta | Acceso | Resultado |
|---|---|---|
| `POST /invitations/preview` | Pública | `organizationName`, `inviterName`, `role`, `email` y `expiresAt`; `200` |
| `POST /invitations/accept` | Con sesión | La organización, con el formato de T14; `200` |
| `POST /invitations/reject` | Con sesión | `204` |

1. Las tres reciben `token` en el cuerpo, nunca en la URL. `preview` es `POST` por ese motivo y no modifica nada.
2. Token mal formado, inexistente, vencido, reemplazado o ya usado: `404 INVITATION_NOT_FOUND`, con el mismo cuerpo.
3. Aceptar y rechazar exigen que el email de la sesión sea el invitado, sin distinguir mayúsculas: si no, `403 INVITATION_EMAIL_MISMATCH`, sin revelar cuál es.
4. Con la organización archivada, las tres responden `409 ORGANIZATION_ARCHIVED`. Si se restaura, la invitación vuelve a servir mientras no venza.
5. Aceptar y rechazar, cada uno en una transacción, bloquean primero la organización, con el bloqueo sin membresía de T14, y después la invitación, y vuelven a comprobar todo. Aceptar crea la membresía o, si estaba REVOKED, la reactiva con el rol invitado y un `joined_at` nuevo. La invitación pasa a ACCEPTED. Si ya es miembro activo, `409 ALREADY_MEMBER`, sin cambiarle el rol.
6. Registra `member.joined`, con autor, `role` e `invitationId`; e `invitation.rejected` con autor `null`, porque quien rechaza no es miembro.
7. Límites por IP: 30 cada 15 minutos en cada ruta.
8. `preview` entra en la lista esperada de rutas públicas; las otras dos, en la de solo sesión.

## Tests

- Recorrido completo por la API y Mailpit: invitar, ver, registrarse con ese email, aceptar y aparecer en `GET /organizations`.
- La misma invitación aceptada dos veces a la vez crea una sola membresía y un solo hecho.
- Rechazar a la vez que se reenvía no produce un interbloqueo.
- Aceptar a la vez que se revoca, se reenvía o se archiva: nunca queda una invitación REVOKED con membresía creada por ella.
- Quien tiene el enlace pero otra cuenta no puede aceptar ni rechazar.
- Quien registra un email ajeno sin tener el enlace no ve ni acepta nada.
- Reactivación de un miembro REVOKED.
- El token no aparece en logs ni en respuestas de error.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger.
