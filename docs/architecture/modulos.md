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
    tasks --> projects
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
| `identity` | `users`, `sessions`, `password_reset_tokens` | Registrarse, iniciar y cerrar sesión, renovar sesión, recuperar y cambiar contraseña, editar perfil |
| `organizations` | `organizations`, `organization_memberships`, `invitations` | Crear, editar, archivar y restaurar; listar mis organizaciones y miembros; cambiar rol; invitar, reenviar, revocar, aceptar y rechazar invitación |
| `teams` | `teams`, `team_memberships` | Crear, editar, archivar y restaurar; agregar y quitar integrantes |
| `projects` | `projects`, `project_memberships`, `project_teams` | Crear, editar, archivar y restaurar; cambiar visibilidad; gestionar participantes y equipos |
| `tasks` | `tasks`, `task_assignments`, `task_comments` | Crear, editar, borrar, cambiar estado, asignar; comentar; vista Kanban |
| `activity` | `activity_logs` | Registrar un hecho; consultar por organización o proyecto |
| `offboarding` | Ninguna | Dar de baja a un miembro; salir de la organización |
| `dashboard` | Ninguna | Resumen de proyectos, tareas pendientes, vencidas y completadas |

`offboarding` existe porque una baja toca cuatro módulos en una sola transacción. Si la hiciera `organizations`, tendría que depender de `teams`, `projects` y `tasks`, y habría un ciclo.

## Reglas de los límites

1. Cada tabla tiene un solo módulo dueño. Los demás no la consultan: usan el servicio público del dueño.
2. Un módulo solo importa el `index.ts` de otro, nunca sus archivos internos.
3. Excepción: `dashboard` puede leer tablas ajenas con consultas de solo lectura.
4. Una transacción puede abarcar varios módulos. El caso de uso la abre y los servicios participan en ella.
5. El CI verifica las reglas 2 y la ausencia de ciclos.

## Estructura

```
src/
├── main.ts
├── app.module.ts
├── common/            configuración, base de datos, logs, errores, correo
└── modules/
    └── projects/
        ├── index.ts          API pública del módulo
        ├── projects.module.ts
        ├── http/             controllers y DTOs
        ├── application/      un archivo por caso de uso
        ├── domain/           reglas sin NestJS ni base de datos
        └── persistence/      entidades y consultas
```

`domain/` se crea solo si el módulo tiene reglas propias. Puertos y adaptadores completos quedan para PayCore, el proyecto hexagonal.

## Autorización de un request

```mermaid
sequenceDiagram
    actor U as Usuario
    participant S as Guard de sesión
    participant O as Guard de organización
    participant C as Caso de uso
    participant P as Política de proyecto
    U->>S: PATCH /organizations/:orgId/projects/:projectId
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
