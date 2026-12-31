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

### A decidir antes de la fase 2

`identity` es el modelo para los demás módulos. De sus revisiones quedan estas preguntas:

- **Consultas:** `identity` usa SQL a mano. ¿Todo así, o el repositorio de TypeORM para altas y ediciones simples?
- **`updated_at`:** con SQL a mano, cada `UPDATE` tiene que asignarlo. ¿Regla escrita o trigger?
- **`Cache-Control: no-store`:** hoy lo configura cada módulo. ¿Pasa a ser global?
- **Columnas repetidas:** el perfil se lee en dos repositorios con la misma lista, y TypeScript no avisa si a una le falta un campo.
- **Detalles menores:** la respuesta `429` dice `ThrottlerException: Too Many Requests`, un nombre interno, y en `change-password` el texto del error dice `password` aunque el campo sea `newPassword`.
- **Invitaciones:** sin emails verificados, no se listan solo por coincidir el email ([ADR-0004](../architecture/adr/0004-control-de-acceso-global.md)).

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
