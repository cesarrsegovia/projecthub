# ProjectHub — ERD y diccionario de datos

Versión 1.3 · Aprobado · PostgreSQL · Todas las tablas están migradas

## Diagrama

```mermaid
erDiagram
    users ||--o{ organization_memberships : tiene
    users ||--o{ sessions : abre
    users ||--o{ password_reset_tokens : solicita
    organizations ||--o{ organization_memberships : contiene
    organizations ||--o{ invitations : emite
    organizations ||--o{ teams : posee
    organizations ||--o{ projects : posee
    organizations ||--o{ activity_logs : registra
    organization_memberships ||--o{ team_memberships : integra
    organization_memberships ||--o{ project_memberships : participa
    organization_memberships ||--o{ task_assignments : asigna
    organization_memberships ||--o{ task_comments : escribe
    teams ||--o{ team_memberships : agrupa
    teams ||--o{ project_teams : colabora
    projects ||--o{ project_teams : involucra
    projects ||--o{ project_memberships : incluye
    project_memberships ||--o{ task_assignments : recibe
    projects ||--o{ tasks : contiene
    projects |o--o{ activity_logs : agrupa
    tasks ||--o{ task_assignments : tiene
    tasks ||--o{ task_comments : recibe
```

## Convenciones

- PK `id UUID`, salvo en las tablas de unión.
- Fechas en `TIMESTAMPTZ`, salvo `start_date` y `due_date`, que son días sin hora (`DATE`). `created_at` y `updated_at` son `NOT NULL`. `sessions`, `password_reset_tokens` y `activity_logs` solo llevan `created_at`.
- `created_at` y `updated_at` los pone la base, el segundo con un trigger en cada `UPDATE`; la aplicación no los escribe. En las tablas de la fase 3 son la hora de la sentencia, posterior a la espera de los bloqueos, y coinciden mientras el registro no se modifique.
- Toda FK usa `ON DELETE RESTRICT`.
- Toda tabla del tenant lleva `organization_id NOT NULL`.
- Las tablas referenciadas dentro del tenant declaran `UNIQUE (organization_id, id)`, y las hijas usan FK compuesta. Así PostgreSQL rechaza cruces entre organizaciones.
- "Miembro" en una FK significa `(organization_id, user_id)` → `organization_memberships`. La FK garantiza que la membresía existe, no que esté activa: eso lo valida la aplicación.

## Tablas globales

| Tabla | Columnas | Restricciones |
|---|---|---|
| `users` | `id`, `email`, `password_hash` NULL, `first_name`, `last_name`, `status`, `anonymized_at` NULL | único `lower(email)`; `status` en ACTIVE, DISABLED, ANONYMIZED; `password_hash` obligatorio si ACTIVE |
| `organizations` | `id`, `name`, `slug`, `archived_at` NULL | `slug` único, en minúsculas ASCII, números y guiones |
| `sessions` | `id`, `user_id`, `token_hash`, `expires_at`, `revoked_at` NULL | hash único |
| `password_reset_tokens` | `id`, `user_id`, `token_hash`, `expires_at`, `used_at` NULL | hash único |

## Tablas del tenant

Todas incluyen `organization_id`.

| Tabla | Columnas | Restricciones |
|---|---|---|
| `organization_memberships` | `id`, `user_id`, `role`, `status`, `joined_at`, `revoked_at` NULL | `UNIQUE (organization_id, user_id)`; `role` en OWNER, ADMIN, PROJECT_MANAGER, MEMBER; `status` en ACTIVE, REVOKED; `revoked_at` presente solo si REVOKED |
| `invitations` | `id`, `invited_email`, `role`, `token_hash`, `invited_by_user_id`, `status`, `expires_at`, `accepted_at` NULL | `token_hash` único; `status` en PENDING, ACCEPTED, REJECTED, REVOKED; `role` distinto de OWNER; `accepted_at` presente solo si ACCEPTED; invitador = miembro |
| `teams` | `id`, `name`, `description` NULL, `created_by_user_id`, `archived_at` NULL | `UNIQUE (organization_id, id)`; nombre único entre los no archivados; creador = miembro |
| `team_memberships` | `team_id`, `user_id`, `is_lead`, `joined_at` | PK `(team_id, user_id)`; FK compuesta a `teams`; miembro |
| `projects` | `id`, `name`, `description` NULL, `visibility`, `status`, `start_date` NULL, `due_date` NULL, `created_by_user_id`, `archived_at` NULL | `UNIQUE (organization_id, id)`; `visibility` en PUBLIC, PRIVATE; `status` en PLANNED, ACTIVE, COMPLETED; `due_date >= start_date`; creador = miembro |
| `project_memberships` | `project_id`, `user_id`, `role`, `joined_at` | PK `(project_id, user_id)`; `UNIQUE (organization_id, project_id, user_id)`; `role` en LEAD, CONTRIBUTOR, VIEWER; FK compuesta a `projects`; miembro |
| `project_teams` | `project_id`, `team_id`, `assigned_at` | PK `(project_id, team_id)`; FK compuestas a `projects` y `teams` |
| `tasks` | `id`, `project_id`, `title`, `description` NULL, `status`, `priority`, `due_date` NULL, `created_by_user_id`, `completed_at` NULL, `deleted_at` NULL | `UNIQUE (organization_id, id)` y `UNIQUE (organization_id, project_id, id)`; `status` en TODO, IN_PROGRESS, IN_REVIEW, DONE; `priority` en LOW, MEDIUM, HIGH, URGENT; `completed_at` presente solo si DONE; FK compuesta a `projects`; creador = miembro |
| `task_assignments` | `project_id`, `task_id`, `user_id`, `assigned_by_user_id`, `assigned_at` | PK `(task_id, user_id)`; FK `(organization_id, project_id, task_id)` a `tasks`; FK `(organization_id, project_id, user_id)` a `project_memberships`: solo se asigna a participantes (RN-14); asignador = miembro |
| `task_comments` | `id`, `task_id`, `author_user_id`, `content`, `deleted_at` NULL | FK compuesta a `tasks`; autor = miembro |
| `activity_logs` | `id`, `project_id` NULL, `actor_user_id` NULL, `action`, `resource_type`, `resource_id`, `metadata` JSONB NULL, `created_at` | FK compuesta a `projects` si hay `project_id`; actor = miembro o NULL (sistema); solo se insertan filas; `metadata` sin datos personales. |

## Índices

PostgreSQL no indexa las FK automáticamente. Las PK y los `UNIQUE` ya cubren el resto.

```sql
CREATE UNIQUE INDEX ON users (lower(email));
CREATE UNIQUE INDEX ON invitations (organization_id, lower(invited_email)) WHERE status = 'PENDING';
CREATE UNIQUE INDEX ON teams (organization_id, lower(name)) WHERE archived_at IS NULL;

CREATE INDEX ON invitations (lower(invited_email));
CREATE INDEX ON organization_memberships (user_id);
CREATE INDEX ON sessions (user_id);
CREATE INDEX ON password_reset_tokens (user_id);
CREATE INDEX ON team_memberships (organization_id, user_id);
CREATE INDEX ON project_memberships (organization_id, user_id);
CREATE INDEX ON project_teams (organization_id, team_id);
CREATE INDEX ON task_assignments (organization_id, user_id, project_id);
CREATE INDEX ON projects (organization_id, created_at) WHERE archived_at IS NULL;
CREATE INDEX ON tasks (organization_id, project_id, status) WHERE deleted_at IS NULL;
CREATE INDEX ON tasks (organization_id, due_date) WHERE deleted_at IS NULL AND status <> 'DONE';
CREATE INDEX ON task_comments (organization_id, task_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX ON activity_logs (organization_id, created_at DESC);
CREATE INDEX ON activity_logs (organization_id, project_id, created_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX ON activity_logs (organization_id, resource_type, resource_id);
```

## Reglas que valida la aplicación

- RN-02: en una organización no archivada siempre queda un Owner activo. En la misma transacción se bloquea la fila de la organización (`SELECT ... FOR UPDATE`) y se cuentan los Owners.
- Solo las membresías ACTIVE dan acceso.
- Una invitación vencida sigue PENDING; reenviarla renueva token y expiración.
- Un proyecto archivado es de solo lectura, incluidas sus tareas.
- La FK de una asignación garantiza que la persona participa del proyecto; que su rol sea Lead o Contributor lo valida la aplicación.

## Acceso a proyectos por equipo

RN-12: los integrantes de un equipo no archivado asociado a un proyecto privado pueden verlo, con acceso de solo lectura. Para modificarlo hace falta una fila propia en `project_memberships` con un rol que lo permita, o un rol organizacional administrativo (Owner o Admin).
