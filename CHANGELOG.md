# Changelog

Síntesis del trabajo terminado en ProjectHub. El formato se inspira en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/), pero agrupa por fase y tarea. No hay versiones hasta la primera publicación.

## Cómo agregar una entrada

1. Terminá la tarea y releé este archivo justo antes de editarlo.
2. Buscá el comentario `insertar` de tu fase, al final de su sección, y poné tu entrada justo encima, con una línea en blanco antes y otra después. Conservá el comentario.
3. Hacé una edición puntual. No reescribas el archivo ni cambies entradas ajenas.
4. Releé el archivo: tu entrada tiene que estar y no puede faltar ninguna otra.

Si tu fase todavía no tiene sección, creala encima del comentario `nuevas fases`, con su propio comentario `insertar`. Si tu tarea recibe correcciones después de la revisión, actualizá su entrada en lugar de agregar otra.

Plantilla:

```markdown
#### TNN — Título de la tarea

AAAA-MM-DD · Modelo que la implementó

- Qué se agregó o cambió.
- Decisión relevante y su motivo.
- Limitación conocida: qué falta o qué no se verificó.
```

Escribí de 2 a 6 puntos, en español. Contá resultados, no pasos ni listas de archivos, y no presentes como hecho algo pendiente.

## Sin publicar

### Diseño

#### Diseño inicial

2026-12-29 · Opus 5.6

- Definidos los módulos y sus dependencias, el modelo de datos, las reglas de negocio, la matriz de permisos y los procesos de invitación y baja.
- Arquitectura de monolito modular, para que las operaciones que cruzan módulos se resuelvan en una sola transacción.
- Aislamiento entre organizaciones con base y esquema compartidos, claves foráneas compuestas y filtro por organización.
- Decididos también el borrado según la entidad, TypeORM como ORM y el control de acceso global, para que un endpoint nuevo nazca protegido.
- Plan de implementación en seis fases, con las tareas de la fase 0 especificadas.
- Limitación conocida: Row-Level Security queda para una etapa posterior; hasta entonces, el aislamiento de lectura depende de la aplicación.

<!-- insertar: Diseño -->

### Fase 0: Base

#### T05 — README y changelog

2026-12-29 y 2026-12-30 · Opus 5.6

- README con el problema técnico, la arquitectura, el modelo de datos resumido, las decisiones, la hoja de ruta y el índice de la documentación.
- Changelog con un punto de inserción por fase, para que varios agentes agreguen entradas sin pisarse.
- La segunda entrega suma la puesta en marcha, los comandos con sus requisitos, el uso de la imagen Docker y los problemas frecuentes. Los comandos son los mismos en Windows y Linux, y se probaron en una copia limpia.
- El README separa lo hecho de lo planificado: la base técnica está, y las funciones de negocio, sus tablas y sus migraciones siguen pendientes.
- Limitación conocida: los comandos de Docker Compose se probaron solo en Windows. La construcción de la imagen también se verificó en Linux, en el CI.

#### T01 — Esqueleto de la aplicación

2026-12-30 · Gemini Carbon; saneamiento de logs, Opus 5.6; cierre, Sonnet 5.6; ajustes de 5xx y DATABASE_URL, Gemini Neon

- API base en NestJS 12 (ESM) y TypeScript 6.0 estricto con validación de entorno al arranque sin exponer valores (recortando espacios en los extremos de `DATABASE_URL`), filtro global de errores uniforme (mensajes fijos en respuesta y texto de log para toda excepción HTTP 5xx preservando `statusCode`, `code` y `requestId`, además de 404 de rutas inexistentes sin query string ni desbordes ante ciclos en causas de error), validación global de DTOs, `GET /health/live`, Swagger fuera de producción y cierre ordenado.
- Logging HTTP JSON montado antes del lector de cuerpo y de Swagger para que todo request —incluidos 400 por JSON inválido, 413 por tamaño y `/docs`— emita una única línea con `x-request-id`, sin query string en la URL ni en `referer` y sin fragmentos del cuerpo, ocultando cabeceras sensibles.
- Los errores de base de datos (`QueryFailedError`, `EntityNotFoundError` y `DatabaseError` de `pg`), reconocidos por clase, definen su propia forma segura con `toJSON`: mensaje fijo con el código SQLSTATE, marcos del stack y nombres del esquema, sin consulta, parámetros ni valores. Así quedan cubiertos en cualquier clave, anidados y en el contexto de loggers hijos. Sin SQLSTATE, solo conservan el mensaje los textos fijos de timeout y conexión de `pg` y `pg-pool`. Los demás errores conservan sus datos como argumento, en `err` o en el primer nivel del objeto (no a cualquier profundidad), con causas y errores internos hasta 10 niveles. Una llamada de log no falla por un campo que no se puede serializar, y en ese caso conserva el error saneado. La excepción es un getter que lanza en la raíz de un objeto pasado al `Logger` de Nest: ahí la llamada sí falla.
- Una promesa rechazada sin manejar, una excepción no capturada o un fallo de `bootstrap` quedan como una línea `fatal` saneada y terminan el proceso con código 1.
- Configuradas las herramientas de calidad y pruebas de la fase 0 (ESLint con chequeo de tipos estricto, Prettier en LF y Vitest con SWC separando unitarios e integración, con precarga de `@nestjs/platform-express` en los tests de configuración para que la primera carga no cuente en su tiempo) junto con las dependencias y scripts acordados, incluido `migration:run:prod` sobre JavaScript compilado.
- Limitación conocida: no se pueden sanear un texto ya armado (`error.message` o `error.stack` pasados como string) ni una copia del error (`{ ...error }`), por lo que hay que registrar siempre el objeto de error. `util.inspect.custom` cubre `console.log` y la consola de arranque de Nest, pero Node lo ignora al imprimir un error no capturado (de ahí los manejadores de `main.ts`, que no cubren lo que ocurra antes de instalarlos) y `console.dir` también. Tampoco cubre los caminos donde Nest pasa `error.stack` como texto: si un hook de cierre falla con un error de base de datos, el mensaje original queda en `context` de la línea de log, y `@nestjs/typeorm` lo haría al reintentar la conexión con un error que `connectDataSource` no reemplace.

#### T04 — Imagen Docker y CI

2026-12-30 · Gemini Neon

- Empaquetado multietapa de la API con Node 24 (`node:24-slim`), dependencias de producción aisladas, `NODE_ENV=production`, ejecución bajo el usuario sin privilegios `node` (UID 1000) y healthcheck nativo sobre `/health/live` usando `fetch` de Node 24, sin instalar `curl` ni `wget`.
- Se incorporó `tini` como `ENTRYPOINT` en forma exec para garantizar el reenvío de `SIGTERM` al proceso Node y un cierre ordenado coherente con los shutdown hooks de NestJS (que reenvían la señal al propio PID).
- Workflow de CI para `push` a `main` y pull requests con permisos de solo lectura (`contents: read`), cancelación de ejecuciones previas por rama, caché de npm y cuatro trabajos en paralelo (calidad, tests unitarios, tests de integración y build de imagen sin publicación) con acciones oficiales fijadas a su versión mayor verificada (`actions/checkout@v7`, `actions/setup-node@v7`, `docker/setup-buildx-action@v4` y `docker/build-push-action@v7`).
- Tras las revisiones, el usuario `node` no puede modificar `dist`, `node_modules` ni `package.json`, `.dockerignore` excluye `.env` y sus variantes en cualquier carpeta, y el trabajo de calidad del CI ejecuta también `test:boundaries`.
- El contenedor se verificó con PostgreSQL una vez terminada T02, y los cuatro trabajos del workflow pasaron en GitHub Actions el 2026-12-30.
- Limitación conocida: el CI construye la imagen, pero no arranca el contenedor.

#### T03 — Límites entre módulos

2026-12-30 · Gemini Neon; segunda pasada de ajustes, Sonnet 5.6

- `npm run lint:boundaries` falla, explicando cómo corregirlo, ante ciclos, imports de archivos internos de otro módulo, dependencias fuera del mapa de `modulos.md`, módulos no declarados y archivos puente en `src/`; los imports de solo tipos también cuentan.
- Solo `app.module.ts` y `main.ts` componen módulos, y ni `src/modules/` ni `src/common/` importan el resto de `src/`. Un módulo no puede reexportar a otro, y `domain/` no importa NestJS, TypeORM, `pg`, `src/common/database`, `http/`, `persistence/` ni el `index.ts` de su módulo.
- `npm run test:boundaries` comprueba un caso por regla, el mensaje que muestra `lint:boundaries` y los 56 pares de módulos contra una tabla propia copiada de `modulos.md`, de modo que quitar una regla o cambiar una flecha lo hace fallar.
- Limitación conocida: la reexportación no se detecta si el mismo archivo además importa ese módulo (`dependency-cruiser` une ambas dependencias) o si exporta un nombre importado sin `from`. Tampoco se cubren puentes por `test/` o `tools/` ni imports dinámicos con ruta calculada.

#### T02 — Base de datos

2026-12-30 · Opus 5.6

- Conexión a PostgreSQL 18 con TypeORM, con la misma configuración para la aplicación y la CLI: sin sincronización ni migraciones automáticas, columnas en `snake_case` y sin instalar extensiones al conectar: los UUID salen de `gen_random_uuid()`, incluida en PostgreSQL. `docker-compose.yml` levanta la base de desarrollo en el puerto 5433, accesible solo desde la propia máquina.
- Las migraciones corren desde TypeScript en desarrollo y desde `dist` en producción, también dentro de la imagen Docker.
- Un caso de uso abre la transacción con `TransactionRunner` y pasa el `EntityManager` a los servicios de otros módulos; si uno falla, se revierte todo. También se rechaza si el caso de uso captura un error de PostgreSQL y sigue, porque la transacción ya estaba abortada; para continuar hace falta un savepoint.
- Toda consulta de la aplicación vence a los 25 segundos en PostgreSQL, que la cancela de verdad y conserva la conexión. Si PostgreSQL no contesta, vence a los 30 en el cliente, que destruye la conexión para que un corte silencioso no agote el pool: la API vuelve a funcionar sin reiniciarla cuando las conexiones muertas vencen. Una transacción inactiva durante 30 segundos se corta y libera sus bloqueos. Las migraciones no tienen estos límites. `GET /health/ready` responde 503 si la base no contesta en un segundo, y ese vencimiento y las conexiones ociosas perdidas quedan en el log; `/health/live` no depende de la base.
- Sin una base utilizable, el arranque termina con código 1 en 10 segundos como máximo desde que intenta conectar, y con un mensaje propio, que no incluye el error original para no exponer credenciales. No reintenta: reiniciarla queda a cargo de la plataforma.
- Los tests de integración usan un PostgreSQL 18 propio por ejecución, con las migraciones aplicadas y vaciado antes de cada test. Uno de ellos rechaza columnas migradas con fecha sin zona horaria.
- Limitación conocida: la CLI de migraciones muestra las consultas, sus parámetros y los errores de PostgreSQL sin sanear, por lo que una migración no debe contener datos sensibles.
- Para el despliegue: algunos poolers, como PgBouncer, pueden rechazar los límites que se envían al conectar (`statement_timeout` e `idle_in_transaction_session_timeout`), y un proceso largo necesita ampliarlos.

#### T06 — Refactorización de la fase 0

2026-12-30 · Opus 5.6; correcciones, Gemini Carbon

- El filtro global de errores arma la respuesta en un solo lugar, en vez de repetirla en cinco ramas, y la validación del entorno usa una función por tipo de variable. La refactorización no cambió respuestas, códigos ni mensajes: se compararon el código anterior y el nuevo con miles de entradas. Las correcciones posteriores sí cambian un caso, el del JSON mal formado que se describe abajo.
- El manejo de errores fatales perdió el proceso inyectable y el registro de instalaciones, que solo usaban los tests. Ahora los tests simulan el `process` real, y se quitó el caso que comprobaba una doble instalación que no ocurre: `main.ts` instala los manejadores una sola vez.
- Los `index.ts` de `src/common` exportan solo lo que se usa fuera de su carpeta.
- Los tests comparten la captura de logs y el arranque de la aplicación, y los de logging quedaron separados por tema. La configuración de Vitest para integración extiende la de unitarios.
- Solo se trata como cuerpo JSON mal formado el propio error del lector de JSON o una excepción HTTP 400 que lo lleve en su cadena de causas (que sigue respondiendo 400 y saneándose entera porque la envoltura de Nest cita el cuerpo); cualquier otra excepción con esa causa conserva su estado, se registra si es 5xx y en el log mantiene su tipo, mensaje y stack reemplazando únicamente la causa de JSON sin fragmentos del cuerpo.
- Quitada una exportación interna sin uso en el formateo de errores de validación, y sumados los tests del recorte de espacios en `PORT` y de la eliminación del fragmento (`#...`) sin query string en la URL y en `referer`.

<!-- insertar: Fase 0 -->

### Fase 1: Identidad

#### T07 — Base de identidad

2026-12-30 · Gemini Carbon

- Instaladas las dependencias de la fase 1 (`@nestjs/throttler`, `nodemailer`, `cookie` y `testcontainers` en desarrollo, sin `@types/nodemailer` porque `nodemailer` 11 incluye sus propios tipos ESM) y fijado `engines.node` en `>=24.7.0` por `crypto.argon2`.
- Configuración ampliada con `APP_URL` (origen `http`/`https` normalizado con `URL.origin`, exigiendo `https` en producción salvo `localhost`), `SMTP_URL`, `MAIL_FROM` y `TRUST_PROXY_HOPS` (aplicado a `trust proxy` de Express), sin exponer valores inválidos en los errores. La CLI de migraciones valida únicamente `DATABASE_URL`, para poder ejecutar `migration:run:prod` en producción sin configurar correo ni origen web.
- Migración inicial de identidad (`users`, `sessions` y `password_reset_tokens`) con restricciones `CHECK` y claves foráneas `ON DELETE RESTRICT` con nombre explícito, unicidad de `lower(email)` e índices por `user_id`, sincronizada sin diferencias con las entidades registradas por `IdentityModule` (relaciones de un solo sentido hacia `User`, sin `cascade` ni `eager`, y `select: false` en `passwordHash` y `tokenHash`).
- Limitación conocida: las tablas, dependencias y variables quedan preparadas, pero el envío de correo, el registro, las sesiones, el control de acceso, la recuperación de contraseña y la edición de perfil corresponden a T08–T11.

#### T08 — Correo

2026-12-30 · Gemini Neon; correcciones, Opus 5.6

- `MailModule` exporta `Mailer` para enviar correos de texto plano por SMTP con Nodemailer usando `SMTP_URL` y `MAIL_FROM`, con límites fijos de 5 segundos por etapa y uno total de 8 que cierra la conexión aunque el servidor siga respondiendo, y bloqueando inyección de cabeceras o destinatarios adicionales mediante saltos de línea o múltiples direcciones.
- Las opciones de Nodemailer se construyen en código extrayendo únicamente autoridad y credenciales de `SMTP_URL`, de modo que sus parámetros de consulta no pueden activar el logger/debug propio de Nodemailer ni modificar los límites de tiempo; los fallos se reemplazan por `MailDeliveryError` con mensaje fijo, el `code` original y sin `cause`, evitando filtrar destinatario, asunto, cuerpo o credenciales en los logs. Con `smtp:` y credenciales se exige `STARTTLS`, para que nunca viajen sin cifrar.
- `BackgroundModule` exporta `BackgroundTasks` para ejecutar trabajo en segundo plano sin bloquear al invocador, registrando fallos síncronos y asíncronos con el nombre de la tarea y el objeto de error sin promesas sin manejar, y esperando las tareas pendientes al apagar, incluidas las que agregan las peticiones en curso mientras se cierra el servidor HTTP, hasta 10 segundos en total y antes de que se cierre la base de datos. Esto depende de que `BackgroundModule` no sea global ni lo use un módulo global.
- `docker-compose.yml` suma Mailpit (`axllent/mailpit:v1.35.1`) en `127.0.0.1:1025` y `127.0.0.1:8025` con healthcheck nativo (`/mailpit readyz`) y sin volumen; los tests de integración levantan Mailpit en paralelo con PostgreSQL vía Testcontainers (deteniendo el otro si uno falla), publican `smtpUrl` y `mailpitUrl` e incorporan utilidades para buscar y esperar correos en Mailpit con límite de tiempo.
- Limitación conocida: `MailModule` y `BackgroundModule` todavía no se conectan a `AppModule` (corresponde a T10), y los comandos de Docker Compose se verificaron solo en Windows.

#### T09 — Registro, sesión y control de acceso

2026-12-30 · Empezada por Gemini Carbon; revisada, terminada y corregida por Opus 5.6

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout` y `GET /me`. La sesión es un token aleatorio en una cookie `HttpOnly`, del que la base guarda el SHA-256; se resuelve y se renueva con una sola consulta, y deja de servir al cerrarla o al desactivar la cuenta.
- Contraseñas con Argon2id fuera de la transacción. Un inicio de sesión que se cruza con un cambio de contraseña no deja una sesión abierta, y un inicio fallido responde igual y calcula un hash sea cual sea el motivo. La política (de 15 a 128 caracteres, sin contraseñas comunes, repeticiones ni datos personales) está en `domain/`. Una contraseña enorme no se normaliza, porque hacerlo bloqueaba el proceso hasta 1,5 segundos.
- El email solo admite ASCII visible, para que dos cuentas no se vean iguales ni la base y Node lo pasen a minúsculas de forma distinta. Los textos mal formados responden `400`, y el nombre y el apellido necesitan al menos una letra o un número visible de cualquier alfabeto.
- Toda ruta nueva exige sesión, y toda escritura, un origen de confianza. Un test recorre las rutas registradas en Express y falla si aparece una pública, o una que solo pide sesión, fuera de la lista esperada. Distingue por la protección aplicada, no solo por la respuesta.
- `@RateLimit()` declara límites por IP, por usuario o por email en cada ruta, y responde `429` con `Retry-After`. Se aplica antes de validar el cuerpo y de calcular Argon2, así que también cuentan los intentos inválidos.
- Limitación conocida: los límites se guardan en memoria, por lo que se reinician con la aplicación y no se comparten entre instancias. El límite por email permite que un tercero bloquee durante 15 minutos el inicio de sesión de una cuenta. Un request que ya leyó su sesión cuando otro la revoca termina con normalidad; el siguiente recibe `401`.

#### T10 — Recuperar y cambiar contraseña

2026-12-30 · Opus 5.6; correcciones, Sonnet 5.6

- `POST /auth/forgot-password`, `POST /auth/reset-password` y `POST /me/change-password`, con límites por IP, por email y por usuario. El pedido de recuperación responde antes de buscar la cuenta y hace todo en segundo plano, para que ni la respuesta ni su demora revelen si existe.
- El enlace dura 30 minutos, sirve una sola vez y lleva el token en el fragmento; la base guarda su SHA-256. Pedir otro invalida los anteriores, y un token inválido responde igual sea cual sea el motivo.
- Recuperar la contraseña cierra todas las sesiones; cambiarla, todas menos la actual. Ambas bloquean primero al usuario, así que un inicio de sesión con la contraseña anterior que se cruza no deja una sesión activa. Argon2 corre fuera de la transacción.
- Cada cambio se avisa por correo después de guardarlo, y se mantiene si el correo falla. Los correos no usan el nombre de la persona: cualquiera puede registrar un email ajeno y elegiría parte del texto.
- `Mailer.send` falla siempre con `MailDeliveryError`, también con un destinatario mal formado.
- Limitación conocida: no hay reintentos, así que si falla el envío del enlace la persona tiene que pedirlo de nuevo, y el error solo queda en el log. Un tercero puede agotar los 3 pedidos por hora de un email ajeno. La pantalla `/reset-password` corresponde al frontend.
- Correcciones: el registro y el envío de correo usan una sola regla de dirección válida, así que ya no se puede registrar un email al que no se podría escribir, como `"ana"@example.com`. Un cuerpo con más de 20 niveles anidados responde `400` en vez de `500`, una respuesta de validación lleva como máximo 50 detalles, y los tests comprueban que un fallo en la última escritura revierte la recuperación y el cambio de contraseña.
- Limitación conocida: el trabajo en segundo plano de `forgot-password` no tiene tope (lo acotan los límites por IP y por email; si hiciera falta más, corresponde una cola) y demora cerca de 1 ms al pedido siguiente si la cuenta está activa. El registro ya revela si un email tiene cuenta; se vuelve a mirar cuando se verifiquen los emails.

#### T11 — Perfil

2026-12-30 · Sonnet 5.6

- `PATCH /me` cambia `firstName`, `lastName` o ambos, con las reglas del registro, y responde el perfil. `null`, un cuerpo sin campos o cualquier otro campo, incluido `email`, responden `400`.
- Se escriben solo las columnas enviadas y en una sola sentencia, para que dos cambios simultáneos de campos distintos se conserven y una cuenta que dejó de estar activa no se modifique (`401`).
- Limitación conocida: el email todavía no se puede cambiar.

#### T12 — Refactorización de la fase 1

2026-12-30 · Opus 5.6

- `MAIL_FROM` se valida al arrancar con la misma regla que usa el envío: una dirección como `ñandú@dominio`, que antes pasaba la configuración y fallaba después con un error suelto, ahora impide arrancar con el mensaje de siempre. El test de `PATCH /me` comprueba que `updated_at` avance.
- Las reglas de una dirección de email, cuál es válida y cómo se normaliza, están juntas en `src/common/email`, sin dependencias de otras carpetas, para que las usen la configuración, el correo, los límites por email y los DTO.
- La configuración resuelve en un solo lugar las variables obligatorias en producción, y el correo ya no vuelve a validar lo que ella validó. Se comparó con el código anterior con más de un millón de configuraciones generadas: solo cambia el rechazo de `MAIL_FROM`.
- Los métodos que bloquean al usuario dicen en el nombre si devuelven el hash de la contraseña o lo comprueban, el largo de la contraseña se define una sola vez, y se quitaron exportaciones sin uso.
- Los tests de integración comparten la preparación del entorno y las ayudas que estaban repetidas. El caso de `SMTP_URL` inválida del correo se quitó junto con esa validación; sus entradas las cubre la configuración.
- Limitación conocida: `password.int-spec.ts` sigue siendo largo. Trata un solo tema, y dividirlo obligaba a compartir entre archivos el estado de cada test.

<!-- insertar: Fase 1 -->

<!-- nuevas fases -->
