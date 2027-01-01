# ProjectHub

ProjectHub es un SaaS de gestión de proyectos para organizaciones que trabajan con equipos, proyectos y tareas. Varias organizaciones comparten la misma plataforma, y una persona puede pertenecer a más de una. Forma parte de un portfolio de arquitecturas backend; esta es la del monolito modular, con NestJS y PostgreSQL.

**Estado:** están terminados el diseño, la base técnica, la identidad de las personas, las organizaciones y el trabajo con equipos, proyectos y tareas ([fases 0 a 3](#hoja-de-ruta)).

- **Hecho:** la API arranca, se conecta a PostgreSQL y expone sus controles de salud. Hay logs y errores uniformes, soporte para migraciones, límites entre módulos verificados, tests e imagen Docker. De la [fase 1](docs/plan/plan.md#fase-1) están el registro, el inicio y cierre de sesión, la recuperación y el cambio de contraseña, el perfil y el control de acceso por sesión. De la [fase 2](docs/plan/plan.md#fase-2), las organizaciones con sus miembros, roles, invitaciones por correo y registro de actividad. De la [fase 3](docs/plan/plan.md#fase-3), los equipos, los proyectos públicos y privados con sus participantes, y las tareas con tablero Kanban, asignaciones y comentarios.
- **Pendiente:** la baja de miembros, eliminar la cuenta y el resumen general. Tampoco hay frontend: la API se prueba desde Swagger.

Para levantarlo, ver [Puesta en marcha](#puesta-en-marcha).

## Desafíos técnicos

De estos cinco, hoy están implementados los cuatro primeros. La baja de un miembro describe el diseño aprobado.

### Aislamiento entre organizaciones

Un `WHERE` olvidado o un ID ajeno no deberían mezclar datos de dos clientes. Se combinan dos defensas:

- **En la base:** cada tabla del tenant lleva `organization_id`, y las relaciones usan claves foráneas compuestas. PostgreSQL rechaza, por ejemplo, una invitación emitida por alguien que solo es miembro de otra.
- **En la aplicación:** la organización viaja en la URL, se valida contra una membresía activa y toda consulta filtra por ella.

El control de acceso es global: toda ruta exige sesión salvo que se marque como pública, así que un endpoint nuevo nace protegido. Toda ruta de una organización exige además una membresía activa. Ver [ADR-0004](docs/architecture/adr/0004-control-de-acceso-global.md).

Las claves foráneas impiden relaciones cruzadas, pero no lecturas indebidas. Por eso un test recorre todas las rutas registradas y las llama con una persona de otra organización, con un miembro dado de baja y con un ID inexistente: las tres tienen que dar el mismo `404`. Otros prueban los roles de la organización y los niveles de acceso al proyecto en cada ruta, contra tablas escritas a mano. Agregar una ruta sin declararla hace fallar los tests. Row-Level Security queda como segunda capa para una etapa posterior. Ver [ADR-0001](docs/architecture/adr/0001-estrategia-multi-tenant.md).

### Permisos en dos niveles

Cada persona tiene un rol en la organización (Owner, Admin, Project Manager o Member) y puede tener otro en cada proyecto (Lead, Contributor o Viewer). Owner y Admin controlan todos los proyectos; para el resto decide el rol de proyecto. Pertenecer a un equipo asociado a un proyecto privado solo permite leerlo.

La respuesta también cuida qué se revela: `404` si el recurso no existe o la persona no puede verlo, `403` si puede verlo pero no hacer esa acción, y `409` si tiene permiso pero el proyecto está archivado. Un solo lugar del código decide todo esto, y cada ruta de un proyecto declara qué acción realiza: si falta, la aplicación no arranca. Ver la [matriz de permisos](docs/domain/permisos.md).

### Operaciones simultáneas

Dos Owners que se quitan el rol en el mismo instante podrían dejar la organización sin ninguno, y una tarea podría asignarse a alguien justo mientras lo sacan del proyecto. Para evitarlo, toda escritura bloquea primero las filas de las que depende y vuelve a leer los permisos. Quien los pierde mientras espera no guarda su cambio.

Bloquear siempre la organización entera obligaría a todos a escribir de a uno. Por eso los bloqueos van por niveles, en un orden fijo: organización, proyecto, equipo, tarea y comentario. El nivel que cambia se bloquea en exclusiva y los de arriba en modo compartido. Dos personas editan tareas distintas a la vez, pero archivar el proyecto espera a las dos. Las lecturas no esperan. Ver [ADR-0006](docs/architecture/adr/0006-bloqueos-por-niveles.md).

### Límites entre módulos

Un monolito modular se degrada si cualquier archivo puede importar cualquier otro. Las reglas definidas son que cada tabla tenga un solo módulo dueño, que un módulo solo importe la API pública de otro y que no haya ciclos.

`npm run lint:boundaries` lo verifica con 19 reglas de dependency-cruiser. Falla si un cambio importa archivos internos de otro módulo, crea un ciclo o usa un módulo fuera del mapa de dependencias. También controla que el código común no dependa de los módulos y que las reglas de dominio no dependan del framework ni de la base. Un segundo comando, `npm run test:boundaries`, comprueba con ejemplos que cada regla detecte lo que debe. El workflow de CI incluye ambos.

Faltan los módulos `offboarding` y `dashboard`, que las reglas ya contemplan. La propiedad de las tablas no entra en este control. Ver la [especificación](docs/plan/tareas/T03-limites-modulos.md).

### Baja transaccional de un miembro

Dar de baja a alguien implica quitar sus asignaciones y sus membresías de equipos y proyectos, revocar su acceso y registrar el hecho. Todo ocurre en una sola transacción: se completa entero o no cambia nada.

La transacción bloquea la fila de la organización antes de contar los Owners, para que dos bajas simultáneas no la dejen sin ninguno. Ver el [proceso de baja](docs/domain/procesos.md#baja-de-un-miembro).

Eliminar la propia cuenta reutiliza ese proceso en todas las organizaciones de la persona, cierra sus sesiones y anonimiza sus datos personales. Si es la única Owner activa de alguna, la operación se rechaza. Ver [Eliminar mi cuenta](docs/architecture/modulos.md#eliminar-mi-cuenta).

## Arquitectura

ProjectHub es una sola aplicación con una sola base de datos, dividida en módulos por área del negocio. La flecha significa "usa a":

```mermaid
flowchart TD
    dashboard --> tasks
    dashboard --> projects
    offboarding --> tasks
    offboarding --> projects
    offboarding --> teams
    offboarding --> organizations
    offboarding --> identity
    tasks --> projects
    tasks --> organizations
    projects --> teams
    projects --> organizations
    teams --> organizations
    organizations --> identity
```

Para simplificar, el diagrama omite `activity`, el registro de actividad: lo usan todos los módulos menos `identity`. Los controles de sesión y de organización tampoco aparecen, porque se registran una sola vez para toda la aplicación.

**Por qué un monolito modular.** Operaciones como la baja de un miembro atraviesan varios módulos y necesitan ser atómicas. Con una sola base alcanza una transacción de PostgreSQL; con servicios separados haría falta coordinar cambios distribuidos. A cambio, los módulos se despliegan juntos y mantener sus límites exige reglas explícitas.

**Por qué existe `offboarding`.** Si `organizations` se encargara de las bajas, tendría que depender de `teams`, `projects` y `tasks`, que dependen directa o indirectamente de ella. Un módulo aparte evita ese ciclo.

Las responsabilidades de cada módulo, su estructura interna y el recorrido de autorización están en [Módulos y casos de uso](docs/architecture/modulos.md).

## Modelo de datos

Este es el núcleo del modelo. El diagrama omite las invitaciones, las sesiones, la recuperación de contraseña, los comentarios, la actividad y las tablas que vinculan equipos con personas y con proyectos.

```mermaid
erDiagram
    users ||--o{ organization_memberships : tiene
    organizations ||--o{ organization_memberships : contiene
    organizations ||--o{ teams : posee
    organizations ||--o{ projects : posee
    projects ||--o{ tasks : contiene
    tasks ||--o{ task_assignments : tiene
    projects ||--o{ project_memberships : tiene
    organization_memberships ||--o{ project_memberships : participa
    project_memberships ||--o{ task_assignments : recibe
```

Las tareas se asignan a una participación en el proyecto y no directamente a un usuario. Así, la base garantiza que la persona asignada participa en ese proyecto y tiene una membresía en la organización; que esté activa y que su rol admita tareas lo valida la aplicación.

El modelo completo, con columnas, restricciones e índices, está en el [ERD y diccionario de datos](docs/database/erd.md).

## Decisiones principales

| Decisión | Motivo | Costo aceptado |
|---|---|---|
| [ADR-0001](docs/architecture/adr/0001-estrategia-multi-tenant.md): base y esquema compartidos | Evita multiplicar migraciones y operación por cada cliente | `organization_id` se repite en las tablas hijas y el aislamiento de lectura depende de la aplicación |
| [ADR-0002](docs/architecture/adr/0002-politica-de-borrado.md): borrado según la entidad | Conserva el historial y permite anonimizar los datos personales | Las consultas deben excluir lo archivado y lo borrado |
| [ADR-0003](docs/architecture/adr/0003-orm.md): TypeORM sin sincronización automática | Admite las FK compuestas, los `CHECK` y el bloqueo de filas que usa el modelo | Las consultas y algunos índices se escriben en SQL, y las migraciones se revisan a mano |
| [ADR-0004](docs/architecture/adr/0004-control-de-acceso-global.md): control de acceso global | Un olvido en un módulo no deja una ruta expuesta | Hace falta un test que recorra las rutas y detecte las públicas no previstas |
| [ADR-0005](docs/architecture/adr/0005-sesion.md): sesión en la base, con cookie | Cerrar una sesión tiene efecto inmediato y no hay claves de firma ni rotación | Una consulta más por request, y el frontend debe compartir dominio con la API |
| [ADR-0006](docs/architecture/adr/0006-bloqueos-por-niveles.md): bloqueos por niveles, compartidos o exclusivos | Dos personas escriben a la vez en proyectos o equipos distintos, sin perder las garantías de permisos | Hay que respetar un orden fijo y pedir de entrada el bloqueo más fuerte que se vaya a necesitar |

## Stack

Todas están incorporadas al proyecto.

| Área | Elección |
|---|---|
| Entorno y lenguaje | Node.js 24, TypeScript 6.0 |
| Framework | NestJS 12, con módulos ES |
| Datos | PostgreSQL 18, TypeORM |
| Tests | Vitest, Testcontainers |
| Límites entre módulos | dependency-cruiser |
| Entrega | Docker, GitHub Actions |

Los motivos de las versiones están en el [plan de implementación](docs/plan/plan.md#versiones).

## Puesta en marcha

Los comandos son los mismos en Windows (PowerShell) y Linux.

### Requisitos

- Git.
- Node.js 24.7 o posterior de la serie 24, que es la que indica `.nvmrc`. Incluye npm.
- Docker con Compose: Docker Desktop, o Docker Engine con su plugin. Tiene que estar abierto. Se probó con Docker 29 y Compose 5.
- Los puertos 3000 (API), 5433 (PostgreSQL), 1025 y 8025 (Mailpit, el correo de desarrollo) libres.

### Pasos

1. Cloná el repositorio e instalá las dependencias:

   ```sh
   git clone https://github.com/cesarrsegovia/projecthub.git
   cd projecthub
   npm ci
   ```

2. Creá tu `.env`. Los valores de ejemplo sirven para desarrollo sin cambiarlos:

   ```sh
   cp .env.example .env
   ```

3. Levantá PostgreSQL y Mailpit, y esperá a que estén listos:

   ```sh
   docker compose up -d --wait
   ```

4. Creá las tablas:

   ```sh
   npm run migration:run
   ```

5. Arrancá la API, que se reinicia al cambiar el código:

   ```sh
   npm run start:dev
   ```

Repetí el paso 4 cuando una actualización traiga migraciones nuevas.

### Variables de entorno

| Variable | Para qué sirve | Si falta |
|---|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL | La API no arranca |
| `APP_URL` | Dirección del frontend, sin ruta. En producción debe usar `https`, salvo en `localhost` | `http://localhost:5173`. En producción no arranca |
| `SMTP_URL` | Servidor de correo | `smtp://localhost:1025`. En producción no arranca |
| `MAIL_FROM` | Remitente de los correos | `no-reply@projecthub.localhost`. En producción no arranca |
| `TRUST_PROXY_HOPS` | Cantidad de proxies delante de la API, para conocer la IP real | `0` |
| `PORT` | Puerto de la API | `3000` |
| `LOG_LEVEL` | Detalle de los logs | `info` |
| `NODE_ENV` | `development`, `test` o `production` | `development` |

Los caracteres especiales de usuarios y contraseñas dentro de una URL se codifican: `/` es `%2F`.

### Comprobar que funciona

Abrí estas direcciones en el navegador:

| Dirección | Resultado esperado |
|---|---|
| <http://localhost:3000/health/live> | `200` con `"status":"ok"`: el proceso responde. No depende de la base |
| <http://localhost:3000/health/ready> | `200` con `"database":{"status":"up"}`. Si la base no contesta, `503` |
| <http://localhost:3000/docs> | Documentación de la API con Swagger, para probar las rutas. No se publica con `NODE_ENV=production` |
| <http://localhost:8025> | Mailpit: los correos que envía la API en desarrollo, que no salen a internet |

Fuera del navegador, por ejemplo con `curl` o Postman, los `POST`, `PUT`, `PATCH` y `DELETE` deben enviar la cabecera `Origin` con el valor de `APP_URL`. Sin ella, la API responde `403` ([ADR-0005](docs/architecture/adr/0005-sesion.md)). Los que llevan cuerpo deben usar `Content-Type: application/json`; con otro tipo, la respuesta es `415`.

### Probar el recorrido

Desde <http://localhost:3000/docs>:

1. Creá una cuenta con `POST /auth/register`. La contraseña necesita al menos 15 caracteres. La sesión queda iniciada, y `GET /me` devuelve tu perfil.
2. Pedí recuperar la contraseña con `POST /auth/forgot-password` y abrí el correo en <http://localhost:8025>.
3. El enlace del correo apunta a la pantalla de un frontend que todavía no existe. Copiá lo que sigue a `#token=` y envialo con la contraseña nueva a `POST /auth/reset-password`. El enlace dura 30 minutos y sirve una sola vez.
4. Recuperar la contraseña cierra todas las sesiones. Volvé a entrar con `POST /auth/login`.
5. Creá una organización con `POST /organizations` y copiá su `id`. Quedás como Owner.
6. Invitá a otra dirección con `POST /organizations/{organizationId}/invitations` y el rol `MEMBER`. En Mailpit, copiá del enlace lo que sigue a `#token=`. Dura 7 días.
7. Mirá la invitación con `POST /invitations/preview`. Después creá una cuenta con el email invitado, lo que reemplaza tu sesión en el navegador, y aceptá con `POST /invitations/accept`.
8. `GET /organizations` muestra la organización con tu rol nuevo. Copiá tu `id` de `GET /me` y volvé a entrar como Owner.
9. Creá un proyecto con `POST /organizations/{organizationId}/projects`. Nace privado: la otra persona todavía no lo ve. Agregala con `PUT .../projects/{projectId}/members/{userId}` y el rol `CONTRIBUTOR`.
10. Creá una tarea con `POST .../projects/{projectId}/tasks`, asignásela con `PUT .../tasks/{taskId}/assignees/{userId}` y comentala con `POST .../tasks/{taskId}/comments`.
11. Cambiá su estado con `PATCH .../tasks/{taskId}` y mirá el tablero en `GET .../tasks/board`. `GET .../projects/{projectId}/activity` cuenta lo que pasó en el proyecto.

### Detener

`Ctrl+C` detiene la API. `docker compose down` detiene la base y Mailpit, y conserva los datos de la base; `docker compose down -v` también los borra.

## Comandos

Todos necesitan `npm ci`. La última columna indica qué más hace falta.

| Tema | Comando | Qué hace | Requisitos |
|---|---|---|---|
| Ejecución | `npm run start:dev` | Arranca la API y la reinicia al cambiar el código | `.env` y base levantada |
| | `npm run build` | Compila en `dist/` | Ninguno |
| | `npm run start:prod` | Arranca lo compilado | `build`, `.env` y base levantada |
| Tests | `npm test` | Tests unitarios | Ninguno |
| | `npm run test:integration` | Tests contra un PostgreSQL 18 propio, que crea y elimina | Docker abierto. No usa la base de desarrollo |
| Calidad | `npm run lint` | ESLint | Ninguno |
| | `npm run format:check` | Comprueba el formato con Prettier | Ninguno |
| | `npm run typecheck` | Comprueba los tipos | Ninguno |
| Límites | `npm run lint:boundaries` | Comprueba las dependencias entre módulos | Ninguno |
| | `npm run test:boundaries` | Comprueba que las reglas detecten cada infracción | Ninguno |
| Migraciones | `npm run migration:run` | Aplica las pendientes | `.env` y base levantada |
| | `npm run migration:revert` | Revierte la última aplicada | `.env` y base levantada |
| | `npm run migration:generate -- src/common/database/migrations/Nombre` | Crea una migración con las diferencias entre las entidades y la base | `.env`, base levantada y migraciones al día |
| | `npm run migration:run:prod` | Aplica las pendientes desde `dist/` | `build`, `.env` y base levantada |

`migration:generate` termina con error y el mensaje `No changes in database schema were found` cuando la base ya coincide con las entidades. Toda migración generada se revisa a mano antes de aceptarla ([ADR-0003](docs/architecture/adr/0003-orm.md)).

### Imagen Docker

Construir la imagen solo requiere Docker. Para ejecutarla, este ejemplo usa la base de `docker compose up -d --wait` y se conecta a su red, donde PostgreSQL atiende como `postgres:5432`. El puerto 3000 tiene que estar libre: detené antes `start:dev`.

```sh
docker build -t projecthub .
docker run -d --rm --stop-timeout 15 --name projecthub-api --network projecthub_default -p 3000:3000 -e APP_URL=http://localhost:5173 -e SMTP_URL=smtp://mailpit:1025 -e MAIL_FROM=no-reply@projecthub.localhost -e DATABASE_URL=postgresql://projecthub:projecthub@postgres:5432/projecthub projecthub
```

La API responde en las mismas direcciones, salvo `/docs`, porque la imagen usa `NODE_ENV=production`. `docker logs projecthub-api` muestra sus logs y `docker stop projecthub-api` la detiene y elimina el contenedor. Al detenerse, la API termina de enviar los correos en curso, que pueden tardar hasta 8 segundos: `--stop-timeout 15` le da ese margen.

La imagen no aplica migraciones al arrancar. Se ejecutan aparte:

```sh
docker run --rm --network projecthub_default -e DATABASE_URL=postgresql://projecthub:projecthub@postgres:5432/projecthub projecthub npm run migration:run:prod
```

## Problemas frecuentes

| Mensaje | Causa | Solución |
|---|---|---|
| `Bind for 127.0.0.1:5433 failed: port is already allocated` | Otro contenedor usa el puerto 5433 | Detené ese contenedor, o cambiá `5433` por otro puerto en `docker-compose.yml` y en `DATABASE_URL` de `.env` |
| `failed to connect to the docker API` | Docker está cerrado | Abrí Docker y repetí el comando |
| `Could not find a working container runtime strategy` | Los tests de integración no encuentran Docker | Abrí Docker y repetí el comando |
| `Could not connect to the database (ECONNREFUSED)` | La base no está levantada o el puerto de `DATABASE_URL` no coincide | Ejecutá `docker compose up -d --wait` y revisá `.env` |
| `DATABASE_URL is required` | Falta `.env` | Copialo de `.env.example` |
| `EADDRINUSE: address already in use :::3000` | Otro proceso usa el puerto 3000 | Detenelo o cambiá `PORT` en `.env` |

## Hoja de ruta

| Fase | Contenido | Estado |
|---|---|---|
| 0. Base | Esqueleto de la API, conexión a la base, límites entre módulos, Docker y CI | Terminada |
| 1. Identidad | Registro, sesión, recuperación de contraseña y perfil | Terminada |
| 2. Organizaciones | Actividad, invitaciones, roles y tests de aislamiento | Terminada |
| 3. Trabajo | Equipos, proyectos y tareas, con tests de sus permisos | Terminada |
| 4. Cierre funcional | Baja transaccional, eliminación de cuenta, resumen y tests del resto de los permisos | Pendiente |
| 5. Portfolio | Despliegue, diagramas C4 y demo | Pendiente |

## Documentación

- **Arquitectura**
  - [Módulos y casos de uso](docs/architecture/modulos.md)
  - [ADR-0001: Estrategia multi-tenant](docs/architecture/adr/0001-estrategia-multi-tenant.md)
  - [ADR-0002: Política de borrado](docs/architecture/adr/0002-politica-de-borrado.md)
  - [ADR-0003: ORM](docs/architecture/adr/0003-orm.md)
  - [ADR-0004: Control de acceso global](docs/architecture/adr/0004-control-de-acceso-global.md)
  - [ADR-0005: Sesión en la base de datos](docs/architecture/adr/0005-sesion.md)
  - [ADR-0006: Bloqueos por niveles](docs/architecture/adr/0006-bloqueos-por-niveles.md)
- **Dominio**
  - [Reglas de negocio](docs/domain/reglas-de-negocio.md)
  - [Matriz de permisos](docs/domain/permisos.md)
  - [Procesos: invitaciones y baja de un miembro](docs/domain/procesos.md)
- **Datos**
  - [ERD y diccionario de datos](docs/database/erd.md)
- **Desarrollo**
  - [Changelog](CHANGELOG.md): síntesis de cada tarea terminada
  - [Plan de implementación](docs/plan/plan.md)
  - [Forma de trabajo](docs/forma-de-trabajo.md): cómo se reparten la planificación, el código y la revisión entre el dueño del proyecto y agentes de IA
