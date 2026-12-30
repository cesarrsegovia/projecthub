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
- Limitación conocida: el workflow de CI todavía no se ejecutó con éxito en GitHub, y el README lo dice. Los comandos de Docker Compose y la construcción de la imagen se probaron solo en Windows.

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
- Limitación conocida: la ejecución real del workflow en GitHub Actions queda sin verificar localmente (se validó el YAML, los scripts referenciados y las versiones de las acciones). El contenedor se verificó después con PostgreSQL, una vez terminada T02.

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

<!-- nuevas fases -->
