# ProjectHub — Módulos y casos de uso

Estado: aprobado

## Mapa de dependencias

La flecha significa "usa a". No hay ciclos.

```mermaid
flowchart TD
    dashboard --> tasks
    dashboard --> projects
    dashboard --> activity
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
    tasks --> activity
    projects --> activity
    teams --> activity
    organizations --> activity
    offboarding --> activity
```

## Módulos

| Módulo | Tablas propias | Casos de uso |
|---|---|---|
| `identity` | `users`, `sessions`, `password_reset_tokens` | Registrarse, iniciar y cerrar sesión, recuperar y cambiar contraseña, editar perfil. La sesión se renueva sola ([ADR-0005](adr/0005-sesion.md)) |
| `organizations` | `organizations`, `organization_memberships`, `invitations` | Crear, ver, editar, archivar y restaurar; listar mis organizaciones y miembros; cambiar rol; invitar, listar, reenviar y revocar invitaciones; ver una por su enlace, aceptarla y rechazarla |
| `teams` | `teams`, `team_memberships` | Crear, editar, archivar y restaurar; agregar y quitar integrantes |
| `projects` | `projects`, `project_memberships`, `project_teams` | Crear, editar, archivar y restaurar; cambiar visibilidad; gestionar participantes y equipos; consultar la actividad del proyecto |
| `tasks` | `tasks`, `task_assignments`, `task_comments` | Crear, editar, borrar, cambiar estado, asignar; comentar; vista Kanban |
| `activity` | `activity_logs` | Registrar un hecho; consultar por organización y por proyecto |
| `offboarding` | Ninguna | Dar de baja a un miembro; salir de la organización; eliminar mi cuenta |
| `dashboard` | Ninguna | Resumen de proyectos, tareas pendientes, vencidas y completadas; avance por proyecto; "mis tareas" |

`offboarding` existe porque una baja modifica datos de cuatro módulos, y registra la actividad, en una sola transacción. Si la hiciera `organizations`, tendría que depender de `teams`, `projects` y `tasks`, y habría un ciclo.

### Quitar a un participante que tiene tareas

Quitar a alguien de un proyecto, o pasarlo a Viewer, también borra sus asignaciones (RN-14), que son de `tasks`. Como `tasks` ya depende de `projects`, la dependencia se invierte: `projects` publica un punto de extensión y `tasks` registra en él, al arrancar, quién borra las asignaciones. `projects` lo llama dentro de su transacción, sin saber de tareas. Si nadie se registrara, la FK de `task_assignments` impediría la salida en vez de dejar datos sueltos.

En `offboarding` no hace falta: está por encima de los dos y los llama en orden.

## Reglas de los límites

1. Cada tabla tiene un solo módulo dueño. Los demás no la consultan: usan el servicio público del dueño.
2. Un módulo solo importa el `index.ts` de otro, nunca sus archivos internos.
3. Excepción: `dashboard` puede leer tablas ajenas con consultas de solo lectura.
4. Una transacción puede abarcar varios módulos. El caso de uso la abre y los servicios participan en ella.
5. Las relaciones entre entidades son de un solo lado: `Session` conoce a `User`, no al revés. Entre módulos no hay relaciones de TypeORM: solo el ID y la FK, declarada por nombre ([ADR-0003](adr/0003-orm.md)).
6. El CI verifica la regla 2, la ausencia de ciclos, el mapa de dependencias y que `common` y `domain/` no importen lo que no deben ([T03](../plan/tareas/T03-limites-modulos.md)).

## Estructura

```
src/
├── main.ts
├── app.module.ts
├── common/            configuración, base de datos, salud, logs, errores, control de acceso, reglas de email, tareas en segundo plano, correo, validaciones, tokens secretos, paginación
└── modules/
    └── projects/
        ├── index.ts          API pública del módulo
        ├── projects.module.ts
        ├── http/             controllers y DTOs
        ├── application/      un archivo por caso de uso; con subcarpetas por tema si crece
        ├── domain/           reglas sin NestJS ni base de datos
        └── persistence/      entidades y consultas
```

`domain/` se crea solo si el módulo tiene reglas propias. Puertos y adaptadores completos quedan para PayCore, el proyecto hexagonal.

## Eliminar mi cuenta

Revoca todas las membresías con el mismo proceso de baja, cierra las sesiones y anonimiza los datos personales, incluido el email en `invitations`. Es una sola transacción: bloquea las organizaciones ordenadas por `id`, para evitar interbloqueos. Si la persona es la única Owner activa de una organización:

| Situación | Resultado |
|---|---|
| Hay otros miembros activos | `409`: primero nombra otro Owner o archiva la organización |
| Es el único miembro activo | La organización se archiva en la misma transacción |
| La organización ya está archivada | No bloquea |

Una organización archivada puede quedar sin Owner, y entonces no se puede restaurar desde la aplicación. Por eso hay una consulta previa, que dice qué pasará con cada organización. Después se confirma con la contraseña; es inmediato e irreversible.

Sus tareas y comentarios quedan, con un nombre fijo en lugar del suyo. Las invitaciones pendientes que había recibido se revocan. Si vuelve a registrarse con el mismo email, es una cuenta nueva.

## Autorización de un request

Los guards de sesión y de organización son globales y se registran en `app.module` ([ADR-0004](adr/0004-control-de-acceso-global.md)). Por eso no aparecen en el mapa de dependencias.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant S as Guard de sesión
    participant O as Guard de organización
    participant C as Caso de uso
    participant P as Política de proyecto
    U->>S: PATCH /organizations/:organizationId/projects/:projectId
    S->>O: usuario autenticado
    O->>O: busca membresía ACTIVE
    alt sin membresía
        O-->>U: 404
    end
    O->>C: contexto con usuario, organización y rol
    C->>P: nivel de acceso al proyecto
    alt no puede verlo
        P-->>U: 404
    else puede verlo pero no editarlo
        P-->>U: 403
    else está archivado
        P-->>U: 409
    else permitido
        C-->>U: 200
    end
```
