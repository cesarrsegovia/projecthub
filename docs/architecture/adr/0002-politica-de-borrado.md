# ADR-0002: Política de borrado

Estado: aceptado

## Contexto

El historial debe conservarse, pero los datos personales no necesariamente para siempre.

## Decisión

| Entidad | Al "borrar" |
|---|---|
| Organizaciones, proyectos y equipos | Se archivan (`archived_at`) y se pueden restaurar |
| Tareas y comentarios | Borrado lógico (`deleted_at`) |
| Usuarios | Se anonimizan los datos personales, incluido su email en `invitations`, y la fila queda |
| Membresías de organización | Pasan a `REVOKED`; si la persona vuelve, se reactivan |
| Asignaciones y membresías de equipo o proyecto | Borrado físico; el hecho queda en `activity_logs` |

## Consecuencias

- Las consultas deben excluir lo archivado y lo borrado.
- Revocar una membresía quita asignaciones en la misma transacción.
- Quién estuvo asignado a una tarea en el pasado solo se reconstruye desde `activity_logs`.
- `activity_logs.metadata` no guarda datos personales, para que anonimizar sea efectivo.
