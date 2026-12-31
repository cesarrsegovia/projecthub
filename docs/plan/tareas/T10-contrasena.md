# T10 — Recuperar y cambiar contraseña

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T08 y T09 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, el ADR-0005 y las especificaciones T08 y T09.

## Archivos permitidos

`src/modules/identity/**`, `src/app.module.ts`, `test/**` y, solo para el requisito 11, `src/common/mail/mailer.service.ts` y su test. Si necesitás cambiar algo más de `src/common/`, detenete e informalo.

## Rutas

| Ruta | Acceso | Respuesta | Límite |
|---|---|---|---|
| `POST /auth/forgot-password` | Pública | `202`, siempre igual | 10 por hora por IP y 3 por hora por email |
| `POST /auth/reset-password` | Pública | `204`, sin iniciar sesión | 10 cada 15 minutos por IP |
| `POST /me/change-password` | Con sesión | `204` | 5 cada 15 minutos por usuario |

## Requisitos

1. `forgot-password` responde apenas valida el DTO. Buscar la cuenta, crear el token y enviar el correo van en `BackgroundTasks`, para que ni la respuesta ni la demora revelen si existe. Solo se envía a cuentas ACTIVE. Ni `BackgroundModule` ni el módulo que use `BackgroundTasks` pueden ser globales: si lo fueran, la base podría cerrarse antes de que terminen las tareas.
2. Token de 32 bytes aleatorios en base64url, guardado como SHA-256, de un solo uso y con 30 minutos de vida. Pedir otro invalida los anteriores. Al pedirlo se borran los vencidos de ese usuario.
3. El enlace es `APP_URL/reset-password#token=...`. Va en el fragmento para que no llegue a logs ni a `Referer`.
4. `reset-password` recibe `token` y `password`. Token inexistente, vencido, usado o de una cuenta no ACTIVE: `400 INVALID_RESET_TOKEN`, sin distinguir el motivo. Una contraseña que no cumple la política no consume el token.
5. En una transacción que bloquea primero al usuario: consume el token, guarda el hash, invalida los demás tokens y revoca todas las sesiones. Dos usos simultáneos: uno `204` y otro `400`.
6. `change-password` recibe `currentPassword` y `newPassword`. Actual incorrecta: `400 INVALID_CURRENT_PASSWORD`. Nueva igual a la actual o contraria a la política: `400 VALIDATION_ERROR`, con el detalle en `newPassword`. Guarda el hash, invalida los tokens de recuperación y revoca las demás sesiones; la actual sigue. En la transacción bloquea al usuario y comprueba que el hash no haya cambiado desde que se verificó y que la sesión siga vigente.
7. Argon2 corre fuera de las transacciones.
8. Ambos cambios envían un aviso por correo después de confirmar la transacción. Si el correo falla, el cambio se mantiene.
9. Correos en español, de texto plano, sin la contraseña. El de recuperación dice cuánto dura el enlace y qué hacer si la persona no lo pidió.
10. Tokens, contraseñas y emails no aparecen en los logs. Las rutas nuevas entran en la lista esperada del test de rutas y en Swagger.
11. `Mailer.send` lanza siempre `MailDeliveryError`: hoy un destinatario con un surrogate suelto da `URIError`, porque la validación está fuera del `try`.
12. Los emails y las contraseñas recibidos usan las mismas reglas que el registro, incluidas las de [T09-correcciones](T09-correcciones.md): largo acotado antes de normalizar, email solo ASCII y texto bien formado.

## Tests

De integración, leyendo los correos desde Mailpit: recorrido completo, cada motivo de token inválido, usos simultáneos, sesiones revocadas, respuesta idéntica para cuentas existentes e inexistentes, base caída durante el trabajo en segundo plano, y correo caído después de un cambio. También un inicio de sesión con la contraseña anterior que se cruza con la recuperación: no debe quedar una sesión activa.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.

## Fuera de alcance

Editar perfil, cambiar el email, plantillas HTML y README.
