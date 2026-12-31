# T17 — Emitir invitaciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T15 y T16 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/domain/permisos.md`, `docs/domain/procesos.md`, el ADR 0004 y las especificaciones T14 y T16.

## Archivos permitidos

`src/modules/organizations/**`, `src/modules/identity/**` (solo lo del punto 3 y los ajustes previos), `src/modules/activity/**` (solo los ajustes previos) y `test/**`.

## Ajustes previos, de la revisión de T15 y T16

- `LIST_ACTIVITY_ROLES` se quita: el caso de uso no la aplica. Los roles van directo en el decorador de la ruta.
- `identity` no exporta `UserProfile` si nadie lo importa.
- `MemberProfilesService` ofrece un método para un solo miembro, y `ChangeMemberRoleUseCase` deja de usar `as Member`.
- Los valores de `metadata` no admiten `null`: nadie lo usa y Swagger no lo describe bien. `metadata` completa sí puede faltar.

## Requisitos

Las cuatro rutas son para Owner y Admin.

| Ruta | Resultado |
|---|---|
| `POST /organizations/:organizationId/invitations` | Recibe `email` y `role`; `201` |
| `GET /organizations/:organizationId/invitations` | Las PENDING, también las vencidas. Paginada, de la más nueva a la más vieja |
| `POST /organizations/:organizationId/invitations/:invitationId/resend` | Token nuevo y 7 días más; el enlace anterior deja de servir; `200` |
| `DELETE /organizations/:organizationId/invitations/:invitationId` | Pasa a REVOKED; `204` |

1. Devuelven `id`, `email`, `role`, `invitedByUserId`, `expiresAt`, `expired` y `createdAt`. Nunca el token ni el enlace.
2. `role` OWNER es `400`. Un Admin solo invita, reenvía y revoca invitaciones de Project Manager o Member; si no, `403 INSUFFICIENT_ROLE`. Se usa la función de T16.
3. Si el email es de un miembro activo, `409 ALREADY_MEMBER`. `UserDirectoryService` de `identity` suma la búsqueda de un usuario activo por email. Si hay otra PENDING para ese email, vencida o no, `409 INVITATION_ALREADY_PENDING`: se resuelve con el índice único, no consultando antes.
4. Una invitación inexistente, de otra organización o con ID mal formado es `404 INVITATION_NOT_FOUND`. Una que no está PENDING, `409 INVITATION_NOT_PENDING`. Orden: `404`, `403`, `409`.
5. Token de 256 bits; la base guarda solo su hash. Vence a los 7 días según el reloj de la base.
6. El correo sale en segundo plano después del `COMMIT`, con el enlace `APP_URL/invitations#token=...`, y si falla no deshace la invitación: se puede reenviar. No incluye el nombre de la organización ni el de quien invita, porque los elige el usuario y servirían para mandar mensajes propios a terceros. Dice que esos datos se ven al abrir el enlace, que vence a los 7 días y que se puede ignorar.
7. Límites: crear, 30 por hora por usuario y 5 por hora por email; reenviar, 30 por hora por usuario y 5 por hora por invitación.
8. Registra `invitation.created`, `invitation.resent` e `invitation.revoked`, con el rol y sin el email.
9. Toda escritura usa el servicio de T14 que bloquea la organización.

## Tests

- Reenviar o revocar desde una organización la invitación de otra, siendo Owner de las dos, da `404` y no la cambia.
- Dos invitaciones simultáneas al mismo email: una `201` y otra `409`.
- Reenviar cambia el hash y la fecha; revocar y reenviar a la vez no deja una revocada con token vigente.
- Ni las respuestas, ni los logs, ni la actividad contienen el token; la actividad tampoco el email.
- El correo llega a Mailpit con el enlace, y un servidor SMTP caído no rompe la creación.
- Tras revocar se puede invitar de nuevo al mismo email.
- El email de un miembro REVOKED se puede invitar.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Las rutas figuran en Swagger.

## Fuera de alcance

Ver, aceptar y rechazar (T18).
