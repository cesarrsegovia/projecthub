# T17 — Correcciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T17 · En paralelo: no

## Archivos permitidos

`src/common/access/**`, `src/modules/organizations/**`, `test/**` y `CHANGELOG.md`.

## Requisitos

1. **Correo después del `COMMIT`.** Tests de crear y de reenviar en los que la transacción falla después de registrar la actividad: no sale ningún correo y nada cambia; al reenviar, el hash anterior sigue vigente. Mover el envío adentro de la transacción los hace fallar.
2. **Rol leído después del bloqueo.** Un Owner pasa a Admin mientras su pedido espera: crear, reenviar y revocar una invitación de Admin dan `403 INSUFFICIENT_ROLE`, sin cambios ni correo. Usar el rol anterior al bloqueo los hace fallar.
3. **Reenviar y revocar a la vez.** Cada caso fuerza su orden, esperando a que el primer pedido quede en cola, y exige el resultado exacto.
4. `renew()` y `revoke()` tienen un test directo con la organización equivocada: la fila no cambia.
5. `MANAGE_INVITATIONS_ROLES` pasa a un archivo neutral de invitaciones.
6. **Límite nuevo:** reenviar una misma invitación, 5 veces por hora, además de las 30 por hora por usuario. Protege la casilla de quien la recibe, y no se elude cambiando mayúsculas en el ID ni de usuario.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
