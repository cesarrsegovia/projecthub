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

### Fase 2: Organizaciones

#### T13 — Base de organizaciones

2026-12-31 · Gemini Carbon

- Migración reversible de las tablas `organizations`, `organization_memberships`, `invitations` y `activity_logs` (sin `project_id`), con todas las restricciones `CHECK`, `UNIQUE`, claves foráneas simples y compuestas `ON DELETE RESTRICT` e índices del ERD, sincronizada sin diferencias con las entidades de `organizations` y `activity` (claves foráneas entre módulos declaradas por nombre con `@ForeignKey` y `select: false` en `tokenHash`).
- La función `set_updated_at()` y sus triggers `BEFORE UPDATE` asignan `now()` a `updated_at` en todo `UPDATE` de `users`, `organizations`, `organization_memberships` e `invitations`, eliminando las asignaciones manuales en `identity`; revertir la migración quita las tablas, la función y los cuatro triggers sin afectar los usuarios existentes.
- `ActivityModule` exporta `ActivityService` para registrar hechos de la forma `recurso.hecho` con autor miembro o `null` (sistema) y metadatos escalares opcionales dentro de la transacción recibida, sin operaciones de edición ni borrado.
- Los tokens secretos, los decoradores de validación (`IsWellFormedString`, `CodePointLength`, `EmailField`) y la regla de nombre visible generalizada (`DisplayNameField`) pasaron a `src/common/` con sus pruebas unitarias.
- Cerrados los pendientes de la fase 1: `Cache-Control: no-store` se fija de manera global en toda respuesta HTTP (incluidos errores, `404`, rechazos de guards y sondas de salud), las columnas de `UserProfile` se definen en un solo mapa tipado compartido por los repositorios de `identity`, la respuesta `429` devuelve el mensaje `Too many requests`, y la política en `change-password` nombra `newPassword`.
- Limitación conocida: las rutas, casos de uso y control de acceso por organización, miembros, invitaciones y consulta paginada de actividad corresponden a T14–T18; `project_id` en `activity_logs` queda para la fase 3.

#### T13 — Correcciones

2026-12-31 · Gemini Neon

- `set_updated_at()` asigna `now()` incondicionalmente en cada `UPDATE`, ignorando cualquier valor explícito de `updated_at`; los tests que preparan fechas pasadas deshabilitan el trigger dentro de una transacción de preparación y comprueban que los valores explícitos se descartan.
- Quitada la validación en ejecución de `metadata` en `activity` junto con sus tests, ya que el tipo `ActivityMetadata` garantiza valores simples y documenta la prohibición de datos personales (ADR-0002); se mantiene la validación de `action`.
- Eliminados la redefinición redundante de `errorMessage` en `RateLimitGuard`, la rama inalcanzable de `updateActiveNames` (con contrato documentado de al menos un nombre), las constantes `*_VIOLATION`, la opción `maxLength` de `DisplayNameField` y los tests que fijaban listas exactas de exportaciones de `organizations` o métodos de `ActivityService` (conservando que no se exporten entidades).
- Reincorporado el caso `ProjectHub-García-9` al test de `change-password` junto con los casos agregados.

#### T14 — Organizaciones y control de acceso

2026-12-31 · Opus 5.6

- Se pueden crear, listar, ver, renombrar, archivar y restaurar organizaciones. Quien crea una queda como Owner, y cada cambio y su registro de actividad se guardan en la misma transacción. Repetir el mismo nombre no registra nada.
- Toda ruta con `:organizationId` exige una membresía activa y responde, en este orden, `404`, `403` o `409`. Las escrituras bloquean la organización y repiten la comprobación dentro de la transacción, con la misma función de decisión, así que quien pierde el rol o la membresía en ese instante no guarda el cambio.
- La aplicación no arranca si un decorador de organización está en una ruta sin `:organizationId`, porque ahí el guard no actúa y la restricción no tendría efecto.
- Los listados comparten una paginación por cursor que ordena por fecha e `id` y conserva los microsegundos de PostgreSQL. Mis organizaciones salen de la más antigua a la más nueva.
- El `slug` sale del nombre y no cambia al renombrar. Si está ocupado lleva un sufijo aleatorio, y la base se recorta para que el total no pase de 50 caracteres.
- Limitación conocida: un ID con codificación de URL inválida, como `%ZZ`, responde `400` en lugar de `404`, porque Express lo rechaza antes de los guards. Es igual para cualquier organización, así que no revela nada.

#### T14 — Correcciones

2026-12-31 · Opus 5.6

- Cada ruta de escritura con `:organizationId` se prueba sola, con un cuerpo válido de la tabla de roles: rechaza la organización archivada, espera su bloqueo, vuelve a comprobar el acceso y acepta los mismos roles en el guard y en el caso de uso. Una ruta nueva sin su fila, o sin el cuerpo que necesita, hace fallar los tests.
- Una sola función de paginación entrega las columnas de posición, la condición, el orden, el límite y los parámetros, en ambas direcciones, para que un listado no pueda combinarlos mal.
- Toda transacción que escribe en una organización la bloquea primero. Hay un bloqueo que no exige membresía, para responder invitaciones, y las transacciones piden `READ COMMITTED` de forma explícita porque la relectura depende de eso.
- La actividad se fecha al registrarse y no al empezar la transacción, así que su orden coincide con el de los cambios.
- Los nombres de personas y organizaciones rechazan caracteres de control, saltos de línea y marcas de dirección del texto; siguen valiendo los emojis compuestos y los alfabetos de derecha a izquierda. El `slug` conserva las ligaduras y las letras de ancho completo.
- Limitación conocida: la regla de nombres no revisa los que ya estaban guardados.

#### T15 — Consulta de actividad

2026-12-31 · Sonnet 5.6

- Owner y Admin pueden consultar la actividad de su organización en `GET /organizations/:organizationId/activity`, también cuando está archivada; Project Manager y Member reciben `403`.
- La lista va de lo más nuevo a lo más viejo con la paginación común por cursor, así que la actividad que entra entre una página y la siguiente no desplaza las filas. El cursor de otra organización solo aporta una posición.
- Cada elemento identifica al autor por su ID, sin nombre, para que `activity` no dependa de `identity`.
- Limitación conocida: no hay filtros por acción, fecha o autor, ni actividad por proyecto. El uso del índice por organización y fecha se comprobó con `EXPLAIN` sobre datos de prueba, no con volúmenes reales.

#### T16 — Miembros y roles

2026-12-31 · Opus 5.6

- Cualquier miembro puede listar los miembros activos de su organización, del más antiguo al más nuevo, con nombre, email, rol y fecha de ingreso. Los datos personales salen de un servicio de solo lectura de `identity`, con una sola consulta por página.
- Un Owner puede dar cualquier rol a cualquiera, incluido él mismo. Un Admin solo mueve entre Project Manager y Member a quien ya tiene uno de esos roles. La regla es una función pura, que también servirá para invitar.
- Siempre queda al menos un Owner activo, aunque dos se quiten el rol a la vez: los Owners se cuentan con la organización bloqueada, y si no quedaría ninguno responde `409 LAST_OWNER`.
- Cada cambio queda en la actividad con el rol anterior y el nuevo. Pedir el rol que ya tiene responde `200` y no registra nada.
- Limitación conocida: dar de baja a un miembro y salir de la organización quedan para la fase 4.
- Dos tests ajustados: el del índice público de `identity` comprueba que no se exporten entidades ni repositorios, y el del hash de tokens ya no falla al azar.

#### T17 — Emitir invitaciones

2026-12-31 · Opus 5.6

- Owner y Admin pueden invitar por email, listar las invitaciones pendientes (también las vencidas), reenviarlas y revocarlas. Un Admin solo gestiona las de Project Manager y Member, con la misma regla que los cambios de rol. Nadie se invita como Owner.
- Hay una sola invitación pendiente por email y organización, aunque se creen dos a la vez: lo decide el índice único. No se puede invitar a un miembro activo, pero sí a uno dado de baja.
- El enlace vence a los 7 días y solo viaja en el correo: la base guarda su hash, y ni las respuestas, ni los logs, ni la actividad lo contienen. Reenviar lo reemplaza y renueva el plazo.
- El correo sale en segundo plano después de guardar, así que una falla del servidor de correo no deshace la invitación. No nombra a la organización ni a quien invita, para que nadie use ProjectHub para mandar textos propios a terceros.
- Ajustes de la revisión de T15 y T16: los valores de `metadata` en la actividad ya no admiten `null`, y se quitaron una constante de roles y una exportación de `identity` que no se usaban.
- Limitación conocida: ver, aceptar y rechazar una invitación quedan para T18, así que el enlace todavía no tiene respuesta en la API. Si el correo falla, solo queda en el log: quien invita no recibe un aviso.

#### T17 — Correcciones

2026-12-31 · Opus 5.6

- Una misma invitación se puede reenviar hasta 5 veces por hora, la reenvíe quien la reenvíe, además del límite de 30 por usuario. Protege la casilla de quien la recibe. La cuenta es por organización e invitación, sin distinguir mayúsculas, para que nadie agote el límite de una invitación ajena desde otra organización.
- Nuevos tests comprueban que no sale ningún correo si la transacción falla al final, que el rol de quien actúa se lee después del bloqueo y que las escrituras de invitaciones no alcanzan a otra organización.
- Los tests de concurrencia envían cada pedido cuando el anterior ya está en cola, así que cada caso prueba siempre el mismo orden y exige un resultado exacto.

#### T18 — Responder invitaciones

2026-12-31 · Opus 5.6

- Con el enlace del correo se puede ver una invitación sin iniciar sesión, y aceptarla o rechazarla con una sesión del email invitado. El token viaja siempre en el cuerpo, y uno vencido, reemplazado, usado o inexistente responde el mismo `404`.
- Aceptar crea la membresía, o reactiva la de quien fue dado de baja, con el rol invitado y una fecha de ingreso nueva. A quien ya es miembro activo no le cambia nada y responde `409`.
- Aceptar y rechazar bloquean la organización y después la invitación, y vuelven a comprobar todo: si mientras esperan se revoca, se reenvía, vence o se archiva la organización, no se guarda nada.
- Al aceptar o rechazar con otra cuenta, la respuesta es `403` y no revela el email invitado ni si la organización está archivada; verla con el enlace sí. Con la organización archivada nadie puede responder; si se restaura, la invitación vuelve a servir mientras no venza.
- Limitación conocida: ver la invitación con el enlace sí muestra el email invitado, y ese email no se verifica al registrarse. Quien consiga el enlace antes de que exista la cuenta puede registrarse con ese email y aceptar.

#### T18 — Correcciones

2026-12-31 · Opus 5.6

- Al cambiar el rol de un miembro se revocan, en la misma transacción, las invitaciones pendientes que respalda y que con el rol nuevo no podría emitir, también las vencidas (RN-13). Cada una queda en la actividad con el motivo. La operación es reutilizable, para la baja de un miembro en la fase 4.
- Quien reenvía una invitación pasa a respaldarla: es el nombre que ve quien la recibe, y de su rol depende que siga en pie.
- Un `@RateLimit()` sin ningún límite falla al cargar la aplicación. Un límite por recurso en una ruta sin parámetros responde `500` en lugar de contar a todos juntos.
- Nuevos tests comprueban que las operaciones de aceptar y rechazar no alcanzan a otra organización, y que la fecha de ingreso sigue el orden en que se guardan las membresías.
- Limitación conocida: las invitaciones que alguien dejó pendientes al perder permisos antes de este cambio no se revocan solas. No se avisa a quien había recibido una invitación revocada: su enlace responde `404`.

#### T19 — Refactorización de cierre de la fase 2

2026-12-31 · Opus 5.6

- Los casos de uso de `organizations` se agrupan por tema: los de invitaciones y los de miembros tienen su carpeta dentro de `application/`, y en la raíz quedan los de la organización y lo que comparten todos. Antes eran 26 archivos en una sola lista, con los de invitaciones intercalados. Los errores propios de invitaciones se separaron de los de acceso.
- `activity` y `common/validation` dejan de exportar tipos, una constante y un decorador que nadie importaba.
- Los tests comparten el recorrido de páginas, la lectura de la actividad y de Swagger, la comprobación de errores y el bloqueo de organizaciones, que estaban copiados en varios archivos. Un listado que no termina ahora falla con un mensaje propio.
- No cambian el comportamiento, los contratos, los mensajes ni la migración, y no se quitó ningún test.

<!-- insertar: Fase 2 -->

### Fase 3: Trabajo

#### T20 — Base de equipos, proyectos y tareas

2026-12-31 · Gemini Carbon; correcciones: Sonnet 5.6 y Opus 5.6

- Migración reversible de `teams`, `team_memberships`, `projects`, `project_memberships`, `project_teams`, `tasks`, `task_assignments` y `task_comments`, más `project_id` con clave foránea compuesta e índice parcial en `activity_logs` sin perder filas existentes, con todas las restricciones `CHECK`, `UNIQUE`, claves foráneas compuestas `ON DELETE RESTRICT`, índices y triggers `set_updated_at()` del ERD, sincronizada sin diferencias con las entidades de `teams`, `projects`, `tasks` y `activity` registradas en `AppModule`.
- En `teams`, `projects`, `tasks` y `task_comments`, la base pone `created_at` y `updated_at` con la hora de la sentencia: es posterior a la espera de los bloqueos, y las dos coinciden mientras el registro no se modifique. El trigger `set_updated_at()` también usa esa hora, así que cambia para las tablas anteriores que lo comparten; revertir la migración lo deja como estaba.
- El parser de `pg` conserva las columnas `DATE` (y `DATE[]`) como texto `YYYY-MM-DD` en vez de construir un `Date` en la zona horaria del servidor, evitando desplazamientos de día al leer `start_date` y `due_date`.
- `OrganizationAccessService.lock()` exige de forma explícita el modo `'exclusive'` (`FOR UPDATE`) o `'shared'` (`FOR SHARE`) según la jerarquía de bloqueos del ADR-0006 y se exporta en el índice público de `organizations` junto con `OrganizationMembersService`, de solo lectura, que consulta membresías `ACTIVE` por organización y perfiles de autores en una sola sentencia reutilizando las consultas existentes; `archived_at` de organizaciones y `accepted_at` de invitaciones pasan a fecharse con `clock_timestamp()`.
- `ActivityService.record()` acepta `projectId` opcional y `GET /organizations/:organizationId/activity` devuelve `projectId` (`null` cuando no aplica) en cada elemento y en Swagger.
- Tras la revisión, `organizations` exporta además los tipos `Membership`, `MemberProfile`, `MemberOrganization` y `OrganizationLockMode` para que otros módulos puedan nombrarlos, y los tests comprueban qué restricción rechaza cada asignación, incluida la de una persona de otra organización; sin cambios de comportamiento.
- Limitación conocida: los casos de uso, rutas HTTP y políticas de permisos de equipos, proyectos y tareas, así como la consulta de actividad por proyecto y el punto de extensión para borrar asignaciones al quitar participantes, corresponden a las tareas siguientes de la fase 3.

#### T21 — Equipos

2026-12-31 · Sonnet 5.6, sobre un comienzo de otro agente

- Se pueden crear, listar, ver, editar, archivar y restaurar equipos, y agregar, marcar como responsable, listar y quitar integrantes. Cada cambio y su registro de actividad se guardan en la misma transacción; lo que no cambia nada no registra nada.
- Los cambios bloquean la organización en modo compartido y el equipo en exclusivo, así que dos equipos se modifican sin esperarse. Un `PATCH` que trae `name` bloquea la organización en exclusivo: sin eso, dos equipos que intercambian sus nombres se interbloquean. El nombre repetido lo decide el índice único, también entre transacciones simultáneas.
- El listado de integrantes muestra solo miembros activos, con un número fijo de consultas: el filtro se aplica antes de paginar para que no queden páginas cortas.
- `team.updated` guarda en `metadata.fields` la lista de campos cambiados, como `project.updated`. `created_at`, `archived_at` y `joined_at` son posteriores a la espera de los bloqueos.
- La fila de quien dejó la organización se conserva y no se muestra, pero Owner y Admin pueden quitarla con `DELETE`.

#### T22 — Proyectos y política de acceso

2026-12-31 · Opus 5.6

- Owner, Admin y Project Manager crean proyectos y quedan como Lead. Se pueden listar, ver, editar, archivar y restaurar según la matriz de permisos. El listado muestra solo los proyectos que la persona puede abrir, y ni la cantidad ni las páginas revelan que hay otros. Un proyecto se fecha cuando se guarda, no cuando empezó a esperar un bloqueo.
- Un solo servicio decide el acceso, para leer y para escribir, y nombra cada acción de la matriz, también las de participantes, tareas y comentarios que llegan después. Al escribir bloquea la organización y después el proyecto, en exclusivo o compartido según la acción, y vuelve a comprobar todo: a quien pierde el acceso, o cuyo proyecto se archiva, mientras espera no se le guarda nada.
- Toda ruta con `:projectId`, de cualquier módulo, declara qué acción hace: si falta, la aplicación no arranca. Un test rechaza también las rutas bajo `/projects/` que usen otro parámetro o un comodín. El acceso se decide antes de validar el cuerpo, así que un proyecto ajeno, privado o inexistente responde siempre el mismo `404`.
- Las fechas son días sin hora que existen en el calendario, y entran y salen iguales con cualquier zona horaria del servidor. El validador está en `common/validation`, donde la regla de nombre visible admite además otro máximo y el carácter nulo tiene su propio mensaje de error.
- `project.updated` guarda en la actividad la lista de los campos cambiados, no su contenido. Para eso `metadata` admite también listas de textos.
- Limitación conocida: la lectura de un proyecto privado por equipo (RN-12) está prevista en la política, pero no se consulta hasta T23.

#### T24 — Tareas y Kanban

2027-01-01 · Opus 5.6

- Se pueden crear, listar, ver, editar y borrar tareas según la matriz de permisos, y ver el tablero con sus cuatro columnas. Una tarea inexistente, borrada o de otro proyecto responde siempre el mismo `404`, después de los errores de acceso al proyecto.
- El listado y el tablero van de la más a la menos urgente y después de la más antigua a la más nueva. La paginación admite ese orden con un cursor propio, que no se mezcla con el de los otros listados. El tablero sale de una sola consulta de tareas, y el cursor de cada columna continúa en el listado.
- Dos personas escriben a la vez en tareas distintas sin esperarse, y en la misma quedan los cambios de las dos. Un solo servicio bloquea la organización, el proyecto y la tarea, y vuelve a comprobar todo; también sirve para asignaciones y comentarios.
- `tasks` pasa a depender de `organizations` para mostrar el nombre de quien creó cada tarea, también si dejó la organización, con una consulta por respuesta.
- Ningún índice cubre el orden por prioridad: el listado y el tablero ordenan las tareas del proyecto en cada pedido. Se midió con 120.000 tareas en la base y todo en memoria (mediana / p95). En un proyecto de 5.000, el listado tarda 5,7 / 8,3 ms y el tablero 7,0 / 10,7 ms; en uno de 20.000, 17,5 / 22,2 ms y 25,4 / 44,2 ms. Se decidió no agregar un índice, porque al tablero casi no lo mejora: igual cuenta cada columna entera.

#### T23 — Participantes, equipos asociados y actividad del proyecto

2027-01-01 · Opus 5.6

- Se pueden listar, agregar, cambiar de rol y quitar participantes, asociar y quitar equipos, y ver la actividad de un proyecto. Un Lead gestiona Contributors y Viewers; nombrar, cambiar o quitar a un Lead, incluido uno mismo, queda para Owner y Admin. La actividad guarda con qué rol entró cada persona y los cambios posteriores; lo que no cambia nada no registra nada.
- Los integrantes de un equipo asociado y no archivado ven un proyecto privado, sin poder escribir (RN-12). Archivar el equipo, quitar a la persona o desasociarlo corta la lectura en el pedido siguiente, y el listado coincide con lo que se puede abrir. Los equipos se consultan solo cuando pueden cambiar el resultado.
- `teams` publica un servicio de solo lectura con los equipos de una persona, los nombres y el bloqueo compartido: `projects` no consulta sus tablas. Un equipo que se archiva mientras se asocia no queda asociado después de archivado.
- `projects` publica un registro donde otro módulo anota qué hacer antes de que un participante salga o pase a Viewer, dentro de la misma transacción (RN-14). Si falla, se revierte todo.
- Ese registro lo usa T25 para borrar las asignaciones. Sin él, la clave foránea impide quitar a quien tenga tareas asignadas.

#### T25 — Asignaciones

2027-01-01 · Opus 5.6

- Owner, Admin, Lead y Contributor asignan y desasignan tareas, con hasta 20 personas en cada una. Solo se asigna a un Lead o Contributor del proyecto que siga activo en la organización; a cualquier otra persona, exista o no, responde el mismo `409`. Repetir una asignación responde bien y no registra nada.
- Las tareas muestran sus asignados, en orden de asignación, en todas las respuestas, y el listado se puede filtrar por uno. Salen de la misma consulta que las tareas, y sus nombres de la misma que los de quienes las crearon: el listado y el tablero hacen las mismas consultas que antes.
- Quien sale del proyecto o pasa a Viewer pierde en la misma transacción todas sus asignaciones de ese proyecto, también las de tareas borradas (RN-14). La actividad guarda un solo hecho con la cantidad, que incluye las de tareas borradas. Con esto queda resuelta la limitación que indica T23.
- Asignar a alguien mientras sale del proyecto, en cualquier orden, no deja una asignación suelta, y dos asignaciones simultáneas no superan el máximo.
- Asignar no cambia `updatedAt` de la tarea.

#### T26 — Comentarios

2027-01-01 · Sonnet 5.6

- Se puede comentar una tarea, listar sus comentarios del más antiguo al más nuevo, editar los propios y borrarlos según la matriz de permisos; el borrado es lógico. Nadie edita un comentario ajeno. El autor se muestra aunque ya no participe, y el listado hace las mismas consultas con cualquier cantidad de comentarios.
- `isEdited` sale de comparar las dos fechas en la base. Guardar el mismo contenido no lo marca ni registra nada. El contenido se guarda tal como llega, sin recortar espacios.
- Dos personas comentan la misma tarea sin esperarse, y una tarea que se está borrando no recibe comentarios nuevos. La actividad guarda la tarea, nunca el contenido.

#### T27 — Refactorización de cierre de la fase 3

2027-01-01 · Opus 5.6

- Un pedido con cuerpo que no es `application/json` responde `415 UNSUPPORTED_MEDIA_TYPE` en toda la API; antes se ignoraba el cuerpo y un `PATCH` respondía `200` sin guardar nada. También si falta `Content-Type` y con tipos `+json`. Los formularios (`application/x-www-form-urlencoded`) no se ignoraban: funcionaban, y ahora también responden `415`. Un pedido sin cuerpo no cambia, con una excepción: si llega con `Transfer-Encoding: chunked` y un tipo que no es JSON responde `415` aunque el cuerpo esté vacío, porque saberlo obligaría a leerlo. Se decide antes que la ruta, el origen, la sesión y los permisos, solo con las cabeceras, así que la respuesta no revela nada.
- `teams`, `projects`, `tasks` y `organizations` comparten lo que cada uno repetía: agregar los datos personales a una membresía, exigir un miembro activo, el modo de los bloqueos, los campos opcionales, de descripción y de fecha, y el recorrido de las rutas que se revisan al arrancar.
- Los comentarios tienen su carpeta en `tasks/application/`, y los módulos dejan de exportar tipos que nadie importaba. Los contratos de Swagger no cambian.
- Un test fija que editar y borrar un comentario bloquean la tarea en modo compartido. Los tests de la fase comparten la lectura de la actividad, el alta de participantes, los bloqueos y el envío de `PUT`.
- Se comprobó con toda la suite de integración que ninguna transacción de la aplicación usa una segunda conexión.
- Limitación conocida: Swagger no muestra el `415` en cada ruta.

<!-- insertar: Fase 3 -->

### Fase 4: Bajas y resumen

#### T30 — Resumen y "mis tareas"

2027-01-01 · Opus 5.6

- Cualquier miembro activo ve el resumen de la organización (proyectos por estado y tareas pendientes, vencidas y completadas), el mismo avance por proyecto y la lista de sus tareas sin terminar. Solo cuentan los proyectos no archivados que esa persona puede ver, así que los números no revelan que existan otros.
- La regla de visibilidad sigue escrita una sola vez, en `projects`, que ahora también ofrece todos los proyectos visibles sin paginar, para los totales. Los totales se suman de los mismos conteos por proyecto que muestra el listado.
- "Hoy" depende de `timeZone`, un nombre IANA, `UTC` si falta. El instante sale del reloj de la base y el día se calcula en Node, una vez por pedido. Se rechazan los desplazamientos como `+03:00` y las abreviaturas que `Intl` acepta sin ser IANA: para él, `BST` es Bangladesh y no Londres.
- "Mis tareas" se ordena por vencimiento, con las que no tienen fecha al final, y usa la paginación que ya existía, sin cambiarla.
- Cada ruta hace siempre las mismas consultas. Con 200 proyectos y 20.000 tareas, la mediana y el p95 fueron 12,9 / 17,2 ms en el resumen, 12,5 / 16,0 ms en una página de 100 proyectos y 14,0 / 18,6 ms en una de 100 tareas propias entre 3.000. No se agregó ningún índice.
- Limitación conocida: el resumen lee todas las tareas de los proyectos visibles en cada pedido, así que su tiempo crece con ellas.

#### T28 — Baja de un miembro y salir de la organización

2027-01-01 · Opus 5.6

- Owner y Admin dan de baja a un miembro según la matriz de permisos, y cualquiera puede salir, también de una organización archivada. El último Owner activo no puede hacer ninguna de las dos cosas; esa regla está escrita una sola vez y la comparte el cambio de rol.
- La persona pierde en una sola transacción sus asignaciones, participaciones, equipos y las invitaciones pendientes que respaldaba (RN-13), también en lo archivado y lo borrado. Sus tareas y comentarios quedan con su nombre. Si vuelve con una invitación, empieza sin nada de lo anterior.
- Alcanza con bloquear la organización en exclusivo, porque toda escritura la bloquea al menos en compartido. Una baja simultánea con una asignación, un alta en un proyecto o un equipo, un comentario, una invitación o un proyecto nuevo no deja datos de quien ya no es miembro, en ninguno de los dos órdenes.
- Cada módulo borra lo suyo con una sentencia, y la actividad puede registrar varios hechos en un solo `INSERT`. Una baja hace 16 consultas con cualquier cantidad de proyectos, equipos e invitaciones. El cambio de rol también registra así las invitaciones que revoca.
- Un Owner que usa la ruta de baja sobre sí mismo queda registrado como `member.left`, porque nadie lo echó.

#### T29 — Eliminar mi cuenta

2027-01-01 · Opus 5.6

- Una persona elimina su cuenta confirmando con la contraseña. Antes puede consultar qué pasará con cada organización: la deja, la archiva por ser su único miembro, la deja archivada sin Owner o la bloquea. La consulta y la eliminación deciden con la misma función, y la regla del último Owner sigue escrita una sola vez.
- Todo ocurre en una transacción que bloquea primero las organizaciones, por `id`, y después el usuario. Si mientras espera aparece otra organización, deshace y empieza de nuevo, hasta tres intentos. Una sola organización bloqueada, o cualquier fallo, deja todo como estaba.
- Crear una organización y aceptar una invitación ahora bloquean al usuario si sigue activo, y si no responden `401`. Sin eso, la clave foránea aceptaba una membresía nueva de una cuenta recién eliminada.
- Nombre, email y contraseña se reemplazan en la cuenta y en las invitaciones recibidas, con una dirección al azar que nadie puede registrar antes. El email queda libre para una cuenta nueva, que empieza sin nada. Un índice nuevo encuentra las invitaciones por email.
- Las comprobaciones de la contraseña actual se comparten con el cambio de contraseña. Las dos rutas tienen el mismo límite, 5 intentos cada 15 minutos, pero cada una cuenta por separado.
- Limitación conocida: si una organización invita a ese email y lo confirma después de la última búsqueda, la invitación queda pendiente para quien registre el email. El texto libre que escribieron las personas no se modifica.

<!-- insertar: Fase 4 -->

<!-- nuevas fases -->
