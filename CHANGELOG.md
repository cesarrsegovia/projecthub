# Changelog

Síntesis del trabajo terminado en ProjectHub. El formato se inspira en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/), pero agrupa por fase y tarea. No hay versiones hasta la primera publicación.

## Cómo agregar una entrada

1. Terminá la tarea y releé este archivo justo antes de editarlo.
2. Buscá el comentario `insertar` de tu fase, al final de su sección, y poné tu entrada justo encima, con una línea en blanco antes y otra después. Conservá el comentario.
3. Hacé una edición puntual. No reescribas el archivo ni cambies entradas ajenas.
4. Releé el archivo: tu entrada tiene que estar y no puede faltar ninguna otra.

Si tu fase todavía no tiene sección, creala encima del comentario `nuevas fases`, con su propio comentario `insertar`. Si tu tarea recibe correcciones después de la revisión, actualizá su entrada en lugar de agregar otra.

Plantilla:

```markdown
#### TNN — Título de la tarea

AAAA-MM-DD · Modelo que la implementó

- Qué se agregó o cambió.
- Decisión relevante y su motivo.
- Limitación conocida: qué falta o qué no se verificó.
```

Escribí de 2 a 6 puntos, en español. Contá resultados, no pasos ni listas de archivos, y no presentes como hecho algo pendiente.

## Sin publicar

### Diseño

#### Diseño inicial

2026-12-29 · Opus 5.6

- Definidos los módulos y sus dependencias, el modelo de datos, las reglas de negocio, la matriz de permisos y los procesos de invitación y baja.
- Arquitectura de monolito modular, para que las operaciones que cruzan módulos se resuelvan en una sola transacción.
- Aislamiento entre organizaciones con base y esquema compartidos, claves foráneas compuestas y filtro por organización.
- Decididos también el borrado según la entidad, TypeORM como ORM y el control de acceso global, para que un endpoint nuevo nazca protegido.
- Plan de implementación en seis fases, con las tareas de la fase 0 especificadas.
- Limitación conocida: Row-Level Security queda para una etapa posterior; hasta entonces, el aislamiento de lectura depende de la aplicación.

<!-- insertar: Diseño -->

### Fase 0: Base

#### T05 — README y changelog (primera entrega)

2026-12-29 · Opus 5.6

- README con el problema técnico, la arquitectura, el modelo de datos resumido, las decisiones, la hoja de ruta y el índice de la documentación.
- Changelog con un punto de inserción por fase, para que varios agentes agreguen entradas sin pisarse.
- El README separa lo hecho de lo planificado, porque la implementación recién empieza.
- Limitación conocida: faltan los requisitos, la puesta en marcha y los comandos, que llegan con la segunda entrega, al cerrar T04.

#### T01 — Esqueleto de la aplicación

2026-12-29 · Gemini Carbon

- API base en NestJS 12 (ESM) y TypeScript 6.0 estricto con validación de entorno al arranque sin exponer valores, filtro global de errores uniforme, validación global de DTOs, `GET /health/live`, Swagger fuera de producción y cierre ordenado.
- Logging HTTP JSON montado antes del lector de cuerpo y de Swagger para que todo request —incluidos 400 por JSON inválido, 413 por tamaño y `/docs`— emita una única línea con `x-request-id`, sin query string ni fragmentos del cuerpo, ocultando cabeceras sensibles y restringiendo la serialización de errores (y causas anidadas) a tipo, mensaje, stack y código.
- Configuradas las herramientas de calidad y pruebas de la fase 0 (ESLint con chequeo de tipos estricto, Prettier en LF y Vitest con SWC separando unitarios e integración) junto con las dependencias y scripts acordados, incluido `migration:run:prod` sobre JavaScript compilado sin dependencias de desarrollo y un hook ESM con `@swc/core` para las migraciones en TypeScript.
- Limitación conocida: `lint:boundaries` y `migration:*` quedan declarados pero dependen de la configuración y conexión real a PostgreSQL que agregan T02 y T03.
- Limitación conocida: la serialización segura de errores solo cubre la clave `err`; un error registrado de otra forma puede arrastrar datos de la consulta. Se corrige antes de T02.

<!-- insertar: Fase 0 -->

<!-- nuevas fases -->
