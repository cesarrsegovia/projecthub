# ProjectHub

ProjectHub es un SaaS de gestión de proyectos para organizaciones que trabajan con equipos, proyectos y tareas. Varias organizaciones comparten la misma plataforma, y una persona puede pertenecer a más de una. Forma parte de un portfolio de arquitecturas backend; esta es la del monolito modular, con NestJS y PostgreSQL.

**Estado:** el diseño está terminado y la implementación está en curso, en la [fase 0](#hoja-de-ruta). Todavía no hay funciones de negocio ni migraciones. Lo que sigue describe el diseño aprobado, no un producto en funcionamiento.

## Desafíos técnicos

### Aislamiento entre organizaciones

Un `WHERE` olvidado o un ID ajeno no deberían mezclar datos de dos clientes. El diseño combina dos defensas:

- **En la base:** cada tabla del tenant lleva `organization_id`, y las relaciones usan claves foráneas compuestas. PostgreSQL rechaza, por ejemplo, una tarea de una organización que apunte a un proyecto de otra.
- **En la aplicación:** la organización viaja en la URL, se valida contra una membresía activa y toda consulta filtra por ella.

El control de acceso es global: toda ruta exige sesión salvo que se marque como pública, y toda ruta de una organización exige una membresía activa. Así, un endpoint nuevo nace protegido. Ver [ADR-0004](docs/architecture/adr/0004-control-de-acceso-global.md).

Las claves foráneas impiden relaciones cruzadas, pero no lecturas indebidas. Por eso se planifican tests E2E de aislamiento, y Row-Level Security queda como segunda capa para una etapa posterior. Ver [ADR-0001](docs/architecture/adr/0001-estrategia-multi-tenant.md).

### Permisos en dos niveles

Cada persona tiene un rol en la organización (Owner, Admin, Project Manager o Member) y puede tener otro en cada proyecto (Lead, Contributor o Viewer). Owner y Admin controlan todos los proyectos; para el resto decide el rol de proyecto. Pertenecer a un equipo asociado a un proyecto privado solo permite leerlo.

La respuesta también cuida qué se revela: `404` si el recurso no existe o la persona no puede verlo, `403` si puede verlo pero no hacer esa acción, y `409` si tiene permiso pero el proyecto está archivado. Ver la [matriz de permisos](docs/domain/permisos.md).

### Límites entre módulos

Un monolito modular se degrada si cualquier archivo puede importar cualquier otro. Las reglas definidas son que cada tabla tenga un solo módulo dueño, que un módulo solo importe la API pública de otro y que no haya ciclos.

Está planificado que el CI rechace los cambios que importen archivos internos de otro módulo, creen ciclos o usen un módulo fuera del mapa de dependencias. También controlará que el código común no dependa de los módulos y que las reglas de dominio no dependan del framework ni de la base. La propiedad de las tablas no entra en ese control. La verificación [todavía está pendiente](docs/plan/tareas/T03-limites-modulos.md).

### Baja transaccional de un miembro

Dar de baja a alguien implica quitar sus asignaciones y sus membresías de equipos y proyectos, revocar su acceso y registrar el hecho. Todo ocurre en una sola transacción: se completa entero o no cambia nada.

La transacción bloquea la fila de la organización antes de contar los Owners, para que dos bajas simultáneas no la dejen sin ninguno. Ver el [proceso de baja](docs/domain/procesos.md#baja-de-un-miembro).

Eliminar la propia cuenta reutiliza ese proceso en todas las organizaciones de la persona, cierra sus sesiones y anonimiza sus datos personales. Si es la única Owner activa de alguna, la operación se rechaza. Ver [Eliminar mi cuenta](docs/architecture/modulos.md#eliminar-mi-cuenta).

## Arquitectura

ProjectHub se diseñó como una sola aplicación con una sola base de datos, dividida en módulos por área del negocio. La flecha significa "usa a":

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

Este es el núcleo del modelo. El diagrama omite las invitaciones, las sesiones, la recuperación de contraseña, los comentarios, la actividad y las tablas que vinculan personas con equipos y proyectos, y equipos con proyectos.

```mermaid
erDiagram
    users ||--o{ organization_memberships : tiene
    organizations ||--o{ organization_memberships : contiene
    organizations ||--o{ teams : posee
    organizations ||--o{ projects : posee
    projects ||--o{ tasks : contiene
    tasks ||--o{ task_assignments : tiene
    organization_memberships ||--o{ task_assignments : recibe
```

Las tareas se asignan a una membresía y no directamente a un usuario. Así, la base garantiza que la persona asignada tiene una membresía en esa organización; que esté activa lo valida la aplicación.

El modelo completo, con columnas, restricciones e índices, está en el [ERD y diccionario de datos](docs/database/erd.md).

## Decisiones principales

| Decisión | Motivo | Costo aceptado |
|---|---|---|
| [ADR-0001](docs/architecture/adr/0001-estrategia-multi-tenant.md): base y esquema compartidos | Evita multiplicar migraciones y operación por cada cliente | `organization_id` se repite en las tablas hijas y el aislamiento de lectura depende de la aplicación |
| [ADR-0002](docs/architecture/adr/0002-politica-de-borrado.md): borrado según la entidad | Conserva el historial y permite anonimizar los datos personales | Las consultas deben excluir lo archivado y lo borrado |
| [ADR-0003](docs/architecture/adr/0003-orm.md): TypeORM sin sincronización automática | Admite las FK compuestas, los `CHECK` y el bloqueo de filas que usa el modelo | Algunos índices se escriben en SQL y las migraciones se revisan a mano |
| [ADR-0004](docs/architecture/adr/0004-control-de-acceso-global.md): control de acceso global | Un olvido en un módulo no deja una ruta expuesta | Hace falta un test que recorra las rutas y detecte las públicas no previstas |

## Stack

Tecnologías elegidas. Su incorporación es parte de la fase 0.

| Área | Elección |
|---|---|
| Entorno y lenguaje | Node.js 24, TypeScript 6.0 |
| Framework | NestJS 12, con módulos ES |
| Datos | PostgreSQL 18, TypeORM |
| Tests | Vitest, Testcontainers |
| Límites entre módulos | dependency-cruiser |
| Entrega | Docker, GitHub Actions |

Los motivos de las versiones están en el [plan de implementación](docs/plan/plan.md#versiones).

## Hoja de ruta

| Fase | Contenido | Estado |
|---|---|---|
| 0. Base | Esqueleto de la API, conexión a la base, límites entre módulos, Docker y CI | En curso |
| 1. Identidad | Registro, sesión y recuperación de contraseña | Pendiente |
| 2. Organizaciones | Actividad, invitaciones, roles y tests de aislamiento | Pendiente |
| 3. Trabajo | Equipos, proyectos y tareas, con tests de sus permisos | Pendiente |
| 4. Cierre funcional | Baja transaccional, eliminación de cuenta, resumen y tests del resto de los permisos | Pendiente |
| 5. Portfolio | Despliegue, diagramas C4 y demo | Pendiente |

## Documentación

- **Arquitectura**
  - [Módulos y casos de uso](docs/architecture/modulos.md)
  - [ADR-0001: Estrategia multi-tenant](docs/architecture/adr/0001-estrategia-multi-tenant.md)
  - [ADR-0002: Política de borrado](docs/architecture/adr/0002-politica-de-borrado.md)
  - [ADR-0003: ORM](docs/architecture/adr/0003-orm.md)
  - [ADR-0004: Control de acceso global](docs/architecture/adr/0004-control-de-acceso-global.md)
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
