# T18 — Correcciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T18 · En paralelo: no

## Archivos permitidos

`src/common/access/**`, `src/modules/organizations/**`, `test/**` y `CHANGELOG.md`.

## Requisitos

1. **RN-13, invitaciones de quien pierde permisos.** Cambiar el rol de un miembro revoca, en la misma transacción, las invitaciones PENDING de esa organización que él respalda y que con el rol nuevo no podría emitir, según `canManageRole`. También las vencidas, porque se podrían reenviar. Cada una registra `invitation.revoked`, con quien cambió el rol como autor y `reason: 'inviter_role_changed'` en `metadata`, además del rol. Queda en una operación reutilizable: la baja de un miembro la usará en la fase 4 para revocar todas.
2. **Reenviar respalda.** Quien reenvía pasa a ser `invited_by_user_id`, y es el nombre que muestra `preview`.
3. `resource` en una ruta sin parámetros y `@RateLimit({})` lanzan un error en lugar de limitar mal o no limitar.
4. Tests directos con la organización equivocada para `lockReceived()`, `accept()` y `reject()`, y uno para el orden de `joined_at` con dos transacciones, como el de la actividad.
5. El test del orden de bloqueos usa `waitForLock()`.
6. La rama imposible de `AcceptInvitationUseCase` lanza un `Error`, no un `404`.

## Tests del punto 1

- Owner pasa a Admin: se revocan sus invitaciones de Admin y siguen las de Member. Admin pasa a Member: se revocan todas.
- No se tocan las de otra persona, las de otra organización, ni las que otro reenvió después.
- Un ascenso, o un cambio rechazado, no revoca nada.
- Aceptar mientras cambian el rol de quien invita, en los dos órdenes forzados: o entra antes del cambio, o recibe `404`.
- Si falla el registro de actividad, no cambia ni el rol ni las invitaciones.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.

## Aceptado sin cambios

El cupo de reenvío lo puede gastar un Admin sin permiso sobre esa invitación, y se reinicia al revocar y volver a invitar.
