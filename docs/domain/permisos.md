# ProjectHub — Matriz de permisos

Estado: aprobado

## Nivel organización

Requiere membresía ACTIVE.

| Acción | Owner | Admin | Project Manager | Member |
|---|---|---|---|---|
| Ver organización, miembros y equipos | Sí | Sí | Sí | Sí |
| Editar datos de la organización | Sí | Sí | No | No |
| Archivar o restaurar la organización | Sí | No | No | No |
| Invitar, cambiar rol o dar de baja a PM y Member | Sí | Sí | No | No |
| Invitar, cambiar rol o dar de baja a Admin | Sí | No | No | No |
| Ver las invitaciones pendientes | Sí | Sí | No | No |
| Reenviar o revocar una invitación | Sí | Las de PM y Member | No | No |
| Nombrar, quitar o dar de baja a un Owner | Si queda otro Owner activo | No | No | No |
| Crear, editar, archivar y restaurar equipos | Sí | Sí | No | No |
| Agregar o quitar integrantes de un equipo | Sí | Sí | No | No |
| Crear proyectos | Sí | Sí | Sí | No |
| Ver actividad de toda la organización | Sí | Sí | No | No |
| Salir de la organización | Si no es el último Owner | Sí | Sí | Sí |

## Nivel proyecto

Owner y Admin tienen control total. El resto actúa según su rol en `project_memberships`. "Lector" es quien no participa directamente: cualquier miembro si el proyecto es público, o el integrante de un equipo asociado si es privado (RN-12).

| Acción | Owner / Admin | Lead | Contributor | Viewer | Lector |
|---|---|---|---|---|---|
| Ver proyecto, tareas, comentarios y su actividad | Sí | Sí | Sí | Sí | Sí |
| Comentar | Sí | Sí | Sí | No | No |
| Crear y editar tareas, cambiar estado | Sí | Sí | Sí | No | No |
| Asignar o desasignar participantes en tareas | Sí | Sí | Sí | No | No |
| Borrar tareas | Sí | Sí | No | No | No |
| Editar un comentario | Solo propios | Solo propios | Solo propios | No | No |
| Borrar un comentario | Sí | Sí | Solo propios | No | No |
| Editar datos del proyecto | Sí | Sí | No | No | No |
| Agregar o quitar Contributors y Viewers | Sí | Sí | No | No | No |
| Nombrar o quitar Leads | Sí | No | No | No | No |
| Asociar o quitar equipos | Sí | Sí | No | No | No |
| Cambiar la visibilidad | Sí | No | No | No | No |
| Archivar el proyecto | Sí | Sí | No | No | No |
| Restaurar el proyecto | Sí | No | No | No | No |

## Reglas

- Quien crea un proyecto queda como Lead. Un proyecto puede quedar sin Lead: Owner y Admin siempre lo controlan.
- El estado de un proyecto (`COMPLETED` incluido) es informativo. Solo archivarlo impide escribir.
- El rol Project Manager solo agrega la capacidad de crear proyectos. En proyectos ajenos vale su rol de proyecto.
- Al invitar o cambiar un rol se validan el rol actual y el rol destino. Un Admin solo puede otorgar Project Manager o Member.
- Solo se asignan tareas a participantes con rol Lead o Contributor. Owner y Admin también: primero se agregan al proyecto.
- El responsable de un equipo (`is_lead`) es un dato informativo y no otorga permisos.
- Un equipo archivado deja de dar la lectura de RN-12.
- Un proyecto archivado conserva la lectura para quienes ya la tenían; toda escritura salvo restaurar devuelve `409`.
- Recurso inexistente, de otra organización o sin acceso de lectura: `404`. Visible pero sin permiso para la acción: `403`. Con permiso pero archivado: `409`. Se evalúan en ese orden, primero para la organización y después para el recurso dentro de ella: en una organización archivada, toda escritura da `409` sin mirar el recurso. Se exceptúan restaurarla, salir de ella y eliminar la propia cuenta.
