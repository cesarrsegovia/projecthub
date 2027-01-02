# ProjectHub — Plan de implementación

Estado: aprobado

## Fases

| Fase | Contenido | Resultado verificable |
|---|---|---|
| 0. Base | T01 a T06 | La API arranca, conecta a PostgreSQL y pasa lint, tests y build |
| 1. Identidad | `identity` | Registro, sesión y recuperación de contraseña |
| 2. Organizaciones | `activity`, `organizations` | Invitaciones, roles y tests de aislamiento entre organizaciones |
| 3. Trabajo | `teams`, `projects`, `tasks` | Permisos de equipos, proyectos y tareas cubiertos por tests |
| 4. Cierre funcional | `offboarding`, `dashboard` | Baja transaccional, eliminación de cuenta, resumen y resto de la matriz de permisos cubierta por tests |
| 5. Portfolio | Despliegue, README final, diagramas C4, demo | API publicada |

Cada fase cierra con una refactorización de todo su código, según la regla 8 de la [forma de trabajo](../forma-de-trabajo.md).

Las especificaciones de cada fase se escriben y aprueban al terminar la anterior.

## Fase 0

```mermaid
flowchart LR
    T01[T01 Esqueleto] --> T02[T02 Base de datos]
    T01 --> T03[T03 Límites entre módulos]
    T01 --> T04[T04 Docker y CI]
    T02 --> T06[T06 Refactorización]
    T03 --> T06
    T04 --> T06
    T06 --> T05[T05 README, segunda entrega]
```

| Tarea | Implementa | Revisan | Paralelo |
|---|---|---|---|
| [T01](tareas/T01-esqueleto.md) | Gemini Carbon | Neon y Sonnet 5.6 | No |
| [T02](tareas/T02-base-de-datos.md) | Gemini Carbon | Neon y Sonnet 5.6 | Con T03 y T04 |
| [T03](tareas/T03-limites-modulos.md) | Gemini Neon | Neon y Sonnet 5.6 | Con T02 y T04 |
| [T04](tareas/T04-docker-ci.md) | Gemini Neon | Neon y Sonnet 5.6 | Con T02 y T03 |
| [T05](tareas/T05-readme.md) | Opus 5.6 | Neon y Sonnet 5.6 | Primera entrega con T01; segunda después de T06 |
| [T06](tareas/T06-refactorizacion.md) | Opus 5.6; [correcciones](tareas/T06-correcciones.md), Gemini Carbon | Neon y Sonnet 5.6 | No |

T01 instala todas las dependencias de la fase para que las otras no compitan por `package.json`.

## Fase 1

```mermaid
flowchart LR
    T07[T07 Base de identidad] --> T08[T08 Correo]
    T07 --> T09[T09 Registro y sesión]
    T08 --> T10[T10 Recuperar y cambiar contraseña]
    T09 --> T10
    T10 --> T11[T11 Perfil]
    T11 --> T12[T12 Refactorización y README]
```

| Tarea | Implementa | Revisan | Paralelo |
|---|---|---|---|
| [T07](tareas/T07-base-identidad.md) | Gemini Carbon; [correcciones](tareas/T07-correcciones.md), Gemini Neon | Neon y Sonnet 5.6 | No |
| [T08](tareas/T08-correo.md) | Gemini Neon; [correcciones](tareas/T08-correcciones.md), Opus 5.6 | Sonnet 5.6, dos agentes | Con T09 |
| [T09](tareas/T09-sesion.md) | Gemini Carbon; terminada por Opus 5.6; [correcciones](tareas/T09-correcciones.md), Opus 5.6 | Sonnet 5.6, dos agentes | Con T08 |
| [T10](tareas/T10-contrasena.md) | Opus 5.6; [correcciones](tareas/T10-correcciones.md), Sonnet 5.6 | Sonnet 5.6, dos agentes | No |
| [T11](tareas/T11-perfil.md) | Sonnet 5.6 | Sonnet 5.6 y Opus 5.6 | No |
| [T12](tareas/T12-refactorizacion.md) | Opus 5.6 | Sonnet 5.6, dos agentes | No |

Gemini se quedó sin cuota durante T08 y T09: desde ahí implementaron y revisaron Opus 5.6 y Sonnet 5.6, siempre con agentes distintos.

Decisiones de la fase:

| Tema | Decisión |
|---|---|
| Sesión | En la base, con cookie ([ADR-0005](../architecture/adr/0005-sesion.md)) |
| Verificar el email | Queda para más adelante. Hasta entonces no se puede cambiar el email, y el registro revela si ya tiene cuenta |
| Contraseñas | Argon2id incluido en Node; mínimo de 15 caracteres, sin reglas de composición |
| Correo | SMTP; Mailpit en desarrollo. El proveedor real se elige en la fase 5 |
| Fuerza bruta | Límites en memoria. Con más de una instancia hará falta un almacén compartido |

## Fase 2

```mermaid
flowchart LR
    T13[T13 Base] --> T14[T14 Organizaciones y acceso]
    T14 --> T15[T15 Consulta de actividad]
    T14 --> T16[T16 Miembros y roles]
    T15 --> T17[T17 Emitir invitaciones]
    T16 --> T17
    T17 --> T18[T18 Responder invitaciones]
    T18 --> T19[T19 Refactorización y README]
```

| Tarea | Implementa | Revisan | Paralelo |
|---|---|---|---|
| [T13](tareas/T13-base-organizaciones.md) | Gemini Carbon; [correcciones](tareas/T13-correcciones.md), Gemini Neon | Neon y Sonnet 5.6 | No |
| [T14](tareas/T14-organizaciones.md) | Opus 5.6 (Gemini sin cuota), también las [correcciones](tareas/T14-correcciones.md) | Sonnet 5.6 y Opus 5.6 | No |
| [T15](tareas/T15-actividad.md) | Sonnet 5.6 (Gemini sin cuota) | Sonnet 5.6 y Opus 5.6 | Con T16 |
| [T16](tareas/T16-miembros.md) | Opus 5.6 (Gemini sin cuota) | Sonnet 5.6 y Opus 5.6 | Con T15 |
| [T17](tareas/T17-emitir-invitaciones.md) | Opus 5.6 (Gemini sin cuota), también las [correcciones](tareas/T17-correcciones.md) | Sonnet 5.6 y Opus 5.6 | No |
| [T18](tareas/T18-responder-invitaciones.md) | Opus 5.6 (Gemini sin cuota), también las [correcciones](tareas/T18-correcciones.md) | Sonnet 5.6 y Opus 5.6 | No |
| [T19](tareas/T19-refactorizacion.md) | Opus 5.6 | Sonnet 5.6, dos agentes | No |

Decisiones de la fase:

| Tema | Decisión |
|---|---|
| Consultas | SQL a mano en todos los módulos ([ADR-0003](../architecture/adr/0003-orm.md)) |
| Aceptar una invitación | Solo con el enlace del correo, que vence a los 7 días, y con una sesión del mismo email. No hay lista de invitaciones recibidas |
| `slug` | Automático a partir del nombre. No cambia al renombrar |
| Listados | Paginados por cursor |
| Dar de baja a un miembro o salir | Fase 4, con `offboarding`. Hasta entonces no se puede |
| Invitaciones de quien pierde permisos | Se revocan (RN-13), para que nadie deje preparada una vuelta |
| `updated_at` | Lo actualiza un trigger |
| `Cache-Control: no-store` | Global |

## Fase 3

```mermaid
flowchart LR
    T20[T20 Base] --> T21[T21 Equipos]
    T20 --> T22[T22 Proyectos y acceso]
    T21 --> T23[T23 Participantes y equipos asociados]
    T22 --> T23
    T22 --> T24[T24 Tareas y Kanban]
    T23 --> T25[T25 Asignaciones]
    T24 --> T25
    T24 --> T26[T26 Comentarios]
    T25 --> T27[T27 Refactorización y README]
    T26 --> T27
```

| Tarea | Implementa | Revisan | Paralelo |
|---|---|---|---|
| [T20](tareas/T20-base-trabajo.md) | Gemini Carbon; [correcciones](tareas/T20-correcciones.md), Sonnet 5.6, y [segunda ronda](tareas/T20-correcciones-2.md), Opus 5.6 | Neon y Sonnet 5.6 | No |
| [T21](tareas/T21-equipos.md) | Sonnet 5.6; la empezó Gemini Neon, que se quedó sin cuota; [correcciones](tareas/T21-correcciones.md), Sonnet 5.6 | Sonnet 5.6 y Opus 5.6 | Con T22 |
| [T22](tareas/T22-proyectos.md) | Opus 5.6 (Gemini sin cuota), también las [correcciones](tareas/T22-correcciones.md) | Sonnet 5.6 y Opus 5.6 | Con T21 |
| [T23](tareas/T23-participantes.md) | Opus 5.6, también las [correcciones](tareas/T23-correcciones.md) | Sonnet 5.6 y Opus 5.6 | Con T24 |
| [T24](tareas/T24-tareas.md) | Opus 5.6, también las [correcciones](tareas/T24-correcciones.md) | Sonnet 5.6 y Opus 5.6 | Con T23 |
| [T25](tareas/T25-asignaciones.md) | Opus 5.6 | Sonnet 5.6 y Opus 5.6 | Con T26 |
| [T26](tareas/T26-comentarios.md) | Sonnet 5.6 | Sonnet 5.6 y Opus 5.6 | Con T25 |
| [T27](tareas/T27-cierre-fase-3.md) | Opus 5.6, también las [correcciones](tareas/T27-correcciones.md) | Sonnet 5.6 y Opus 5.6 | No |

Decisiones de la fase:

| Tema | Decisión |
|---|---|
| Bloqueos | Compartidos y por niveles ([ADR-0006](../architecture/adr/0006-bloqueos-por-niveles.md)) |
| Quien sale de un proyecto o pasa a Viewer | Se le desasignan las tareas en la misma operación (RN-14) |
| Orden del Kanban | Por prioridad y después por antigüedad. Sin orden manual |
| Estados de una tarea | Se pasa de cualquiera a cualquiera. `completed_at` acompaña a `DONE` |
| Ediciones simultáneas | Solo se guardan los campos enviados; en un mismo campo queda el último cambio |
| Fuera de la fase | Restaurar tareas borradas, etiquetas, subtareas, adjuntos, menciones y búsqueda. "Mis tareas" va en la fase 4 |

## Fase 4

```mermaid
flowchart LR
    T28[T28 Baja y salida] --> T29[T29 Eliminar mi cuenta]
    T29 --> T31[T31 Refactorización, permisos y README]
    T30[T30 Resumen y mis tareas] --> T31
```

| Tarea | Implementa | Revisan | Paralelo |
|---|---|---|---|
| [T28](tareas/T28-baja-y-salida.md) | Opus 5.6 | Sonnet 5.6 y Opus 5.6 | Con T30 |
| [T29](tareas/T29-eliminar-cuenta.md) | Opus 5.6 | Sonnet 5.6 y Opus 5.6 | No |
| [T30](tareas/T30-resumen-y-mis-tareas.md) | Opus 5.6 | Sonnet 5.6 y Opus 5.6 | Con T28 |
| [T31](tareas/T31-cierre-fase-4.md) | Opus 5.6 | Sonnet 5.6 y Opus 5.6 | No |

Decisiones de la fase:

| Tema | Decisión |
|---|---|
| Salir de una organización archivada | Se permite, salvo al último Owner. Dar de baja a otro, no |
| Eliminar la cuenta | Consulta previa y confirmación con la contraseña. Inmediato, sin período de arrepentimiento |
| Cuenta eliminada | Nombre fijo en sus tareas y comentarios, cuyo texto se conserva |
| Invitaciones que había recibido | Se revocan y se borra su email |
| Resumen | Totales y avance por proyecto, solo de los proyectos no archivados que cada persona ve |
| Tarea vencida | Pendiente con fecha anterior a hoy, en el huso que indica el cliente; si falta, UTC |
| "Mis tareas" | Por organización; solo las no terminadas, por fecha límite |

### A tener en cuenta en las próximas fases

- **Fase 5:** al desplegar, dar al menos 15 segundos para detener la API; elegir el proveedor de correo y evaluar un tope de correos por destinatario. Hoy una casilla puede recibir unas 30 invitaciones por hora de una misma persona.
- **Sin fecha:** verificar emails. Hasta entonces, quien tenga el enlace de una invitación puede crear la cuenta con ese email y aceptarla.

## Versiones

| Herramienta | Elección | Motivo |
|---|---|---|
| Node.js | 24 (24.7 o posterior) | Trae Argon2; `testcontainers`, `nestjs-pino` y `dependency-cruiser` no aceptan Node 20 |
| NestJS | 12, ESM | Versión actual, publicada como módulo ES |
| TypeScript | 6.0 | `typescript-eslint` 8.79 no admite la 7 |
| Tests | Vitest | Ejecuta ESM sin configuración experimental, a diferencia de Jest |
| PostgreSQL local | Puerto 5433 | El 5432 está ocupado en la máquina de Cesar |
| Paquetes | npm | Viene con Node |

## Antes de empezar (Cesar)

1. Instalar y activar Node 24.
2. Abrir Docker Desktop.
3. Commitear los documentos, para que el código quede en un diff aparte.
