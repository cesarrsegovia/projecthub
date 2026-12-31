# T08 — Correo

Implementa: Gemini Neon · Depende de: T07 · En paralelo con: T09

Leé antes `docs/plan/reglas-comunes.md`.

## Objetivo

Enviar correos de texto por SMTP y ejecutar trabajo en segundo plano sin perderlo al apagar la API.

## Archivos permitidos

`src/common/mail/**`, `src/common/background/**`, `docker-compose.yml`, `test/support/global-setup.ts`, `test/support/mailpit.ts` y `test/mail.int-spec.ts`. No toques `package.json` ni `app.module.ts`: T10 conecta los módulos.

## Requisitos

1. `MailModule` exporta `Mailer`, con `send({ to, subject, text }): Promise<void>`. Usa Nodemailer con `SMTP_URL` y `MAIL_FROM`, y límites de 5 segundos para conectar, saludar y enviar. Solo texto plano.
2. `BackgroundModule` exporta `BackgroundTasks`, con `run(name, task): void`:
   - arranca la tarea sin que quien llama espere;
   - un fallo, síncrono o no, queda en el log con el nombre de la tarea y nunca llega al proceso como promesa sin manejar;
   - al apagar, espera las tareas pendientes hasta 10 segundos en `beforeApplicationShutdown`, antes de que se cierre la base. Si no terminan, lo registra y sigue.
3. Los errores de Nodemailer pueden incluir la dirección del destinatario. `Mailer` lanza un error propio con mensaje fijo y el `code` original, sin `cause`. Ni el destinatario, ni el asunto, ni el cuerpo, ni las credenciales aparecen en los logs.
4. El asunto o el destinatario con saltos de línea no permiten agregar cabeceras ni destinatarios.
5. `docker-compose.yml` suma Mailpit con versión fija, puertos `127.0.0.1:1025` (SMTP) y `127.0.0.1:8025` (web), healthcheck y sin volumen. No cambies el servicio `postgres` ni su volumen.
6. Los tests de integración levantan Mailpit con Testcontainers, a la vez que PostgreSQL, y publican `smtpUrl` y `mailpitUrl` como hoy `databaseUrl`. Si uno falla al arrancar, se detiene el otro. `test/support/mailpit.ts` ofrece buscar los correos de un destinatario y esperar a que llegue uno, con límite de tiempo.

7. Las opciones de Nodemailer las fija el código. Los parámetros de `SMTP_URL` no pueden activar su log propio (`?logger=true&debug=true`) ni cambiar los límites de tiempo.

## Tests

- Un correo real llega a Mailpit con remitente, asunto, tildes y texto correctos.
- Con el servidor SMTP caído o mudo, `send` falla dentro del límite y el log no contiene datos del correo.
- `BackgroundTasks`: fallo síncrono y asíncrono, espera al apagar y límite de espera.

## Criterios de aceptación

1. `docker compose config` es válido, y Mailpit queda sano al levantar solo ese servicio. Detenelo y eliminá su contenedor al terminar.
2. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries` pasan. T09 corre a la vez: si algo ajeno falla, informalo sin tocarlo. No ejecutes `build`.

## Fuera de alcance

Plantillas HTML, reintentos, colas y el texto de los correos de identidad.
