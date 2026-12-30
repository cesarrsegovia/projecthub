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

## Versiones

| Herramienta | Elección | Motivo |
|---|---|---|
| Node.js | 24 | `testcontainers`, `nestjs-pino` y `dependency-cruiser` no aceptan Node 20 |
| NestJS | 12, ESM | Versión actual, publicada como módulo ES |
| TypeScript | 6.0 | `typescript-eslint` 8.79 no admite la 7 |
| Tests | Vitest | Ejecuta ESM sin configuración experimental, a diferencia de Jest |
| PostgreSQL local | Puerto 5433 | El 5432 está ocupado en la máquina de Cesar |
| Paquetes | npm | Viene con Node |

## Antes de empezar (Cesar)

1. Instalar y activar Node 24.
2. Abrir Docker Desktop.
3. Commitear los documentos, para que el código quede en un diff aparte.
