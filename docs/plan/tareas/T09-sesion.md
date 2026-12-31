# T09 — Registro, sesión y control de acceso

Implementa: Gemini Carbon · Depende de: T07 · En paralelo con: T08

Leé antes `docs/plan/reglas-comunes.md`, `docs/architecture/modulos.md` y los ADR 0004 y 0005.

## Objetivo

Registrarse, iniciar y cerrar sesión, consultar el perfil propio y que toda ruta nueva nazca protegida.

## Archivos permitidos

`src/modules/identity/**`, `src/common/access/**`, `src/common/errors/**`, `src/common/health/health.controller.ts`, `src/app.module.ts`, `src/app.setup.ts`, `test/**` salvo los archivos de T08 (`test/support/global-setup.ts`, `test/support/mailpit.ts`, `test/mail.int-spec.ts`). No toques `package.json`.

## Rutas

| Ruta | Acceso | Respuesta |
|---|---|---|
| `POST /auth/register` | Pública | `201` con el perfil, e inicia sesión |
| `POST /auth/login` | Pública | `200` con el perfil |
| `POST /auth/logout` | Con sesión | `204`, revoca la sesión y borra la cookie |
| `GET /me` | Con sesión | `200` con el perfil |

Perfil: `id`, `email`, `firstName`, `lastName`. Las cuatro responden `Cache-Control: no-store` y están documentadas en Swagger.

## Requisitos

### Contraseñas

1. `PasswordHasher` usa `crypto.argon2` asíncrono de Node, con `argon2id`, memoria 19456, 2 pasadas, paralelismo 1, sal aleatoria de 16 bytes y salida de 32. Se guarda en formato PHC (`$argon2id$v=19$m=...`). Verifica con los parámetros guardados y `timingSafeEqual`; un hash con formato inválido es un error, no una contraseña incorrecta.
2. La contraseña se normaliza a NFC antes de medirla o usarla, y no se recorta. De 15 a 128 caracteres, contados por punto de código. Sin reglas de composición.
3. La política vive en `domain/`, sin NestJS. Además del largo, rechaza sin distinguir mayúsculas:
   - las de una lista local de al menos 100 contraseñas comunes o previsibles de 15 o más caracteres;
   - la repetición de un bloque de hasta 4 caracteres;
   - las que, al quitarles la parte local del email, el nombre, el apellido (de 3 o más caracteres cada uno) y `projecthub`, dejan menos de 8 caracteres.
4. El rechazo responde `400 VALIDATION_ERROR` con el detalle en `password`, igual que un error de DTO, y nunca repite la contraseña.

### Registro e inicio de sesión

5. El email se recorta, se pasa a minúsculas y admite hasta 254 caracteres. Nombre y apellido se recortan y admiten de 1 a 100.
6. Email ya registrado: `409 EMAIL_ALREADY_REGISTERED`, también con dos registros simultáneos: uno gana y el otro recibe `409`, no `500`.
7. Inicio fallido: `401 INVALID_CREDENTIALS`, idéntico si el email no existe, la contraseña es incorrecta o la cuenta no está ACTIVE. En los tres casos se calcula un hash, para que la demora no revele cuál fue.
8. Argon2 corre fuera de la transacción. Al crear la sesión, una transacción bloquea la fila del usuario y comprueba que siga ACTIVE y con el mismo hash; si no, `401`. Evita que un inicio en curso sobreviva a un cambio de contraseña.
9. Iniciar sesión crea siempre una sesión nueva, revoca la que traiga la cookie y borra las sesiones vencidas de ese usuario.

### Sesión

10. Token de 32 bytes aleatorios en base64url; la base guarda su SHA-256. Cookie según el ADR-0005: `Path=/`, `Max-Age` de 30 días, nombre `__Host-projecthub_session` con `Secure` en producción y `projecthub_session` fuera de ella.
11. Es válida si no está revocada, no venció y el usuario está ACTIVE. Se resuelve con una sola consulta y con el reloj de la base.
12. El vencimiento es el menor entre ahora más 7 días y la creación más 30. Se actualiza solo si avanza más de un día, sin revivir una sesión revocada o vencida entretanto.
13. Sin sesión válida: `401 UNAUTHENTICATED`. Cookie ausente, repetida o malformada también es `401`, nunca `500`. Un fallo de la base no es `401`.

### Control de acceso

14. En `common/access`: `@Public()`, `@CurrentUser()`, el tipo del usuario autenticado (`userId`, `sessionId`) y el guard de origen del ADR-0005, que responde `403 UNTRUSTED_ORIGIN` en todo método distinto de `GET`, `HEAD` y `OPTIONS`.
15. En `app.module`, guards globales en este orden: origen y sesión. El de sesión lo exporta `identity`.
16. `/health/live` y `/health/ready` son públicas y no consultan sesiones. `/docs` sigue como está.
17. Un test recorre las rutas registradas en la aplicación real y falla si una pública, o una que solo pide sesión, no está en la lista esperada de cada grupo. Demostrá que falla al agregar una ruta no prevista.

### Límites

18. `@nestjs/throttler` en memoria, solo en las rutas indicadas. Al superarlo, `429 TOO_MANY_REQUESTS` con `Retry-After`.

| Ruta | Por IP | Por email normalizado |
|---|---|---|
| `POST /auth/login` | 20 por minuto | 10 cada 15 minutos |
| `POST /auth/register` | 10 por hora | No |

19. El límite se aplica antes de calcular Argon2. Un `email` que no es texto no rompe el límite por email.
20. Dejá preparado el mecanismo para que T10 declare límites por email o por usuario en sus rutas.

### Logs

21. Contraseñas, tokens, cookies y emails no aparecen en los logs, tampoco `Set-Cookie`.

## Tests

De integración, contra la aplicación real, para cada requisito con comportamiento observable. En especial: registros simultáneos, cambio de hash durante un inicio de sesión, vencimiento por inactividad y absoluto (modificando las fechas en la base), usuario desactivado con sesión abierta, combinaciones de `Origin` y `Sec-Fetch-Site`, y búsqueda de los secretos en los logs. Los tests existentes que usan rutas propias se adaptan marcándolas públicas o enviando `Origin`, sin debilitar lo que comprueban.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. T08 corre a la vez: si algo suyo falla, informalo sin tocarlo.

## Fuera de alcance

Recuperar y cambiar contraseña, editar perfil, verificar el email, CORS, guard de organización y README.
