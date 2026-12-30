# T05 — README y changelog

Implementa: Opus 5.6 · Primera entrega en paralelo con T01 · Segunda al cerrar T06

Leé antes `docs/plan/reglas-comunes.md` y toda la carpeta `docs/`.

## Objetivo

Que alguien que evalúa el portfolio entienda en un par de minutos qué es ProjectHub, qué problema técnico resuelve y por qué está diseñado así.

## Archivos permitidos

`README.md` y `CHANGELOG.md` en la raíz. Nada más: otro agente está creando el resto del proyecto en la misma carpeta.

## Primera entrega

En español, con diagramas Mermaid que GitHub pueda mostrar:

1. Qué es y para quién, en pocas líneas, y estado real: diseño terminado, implementación en curso.
2. Los desafíos técnicos: aislamiento entre organizaciones con FK compuestas, permisos en dos niveles, límites entre módulos verificados en CI (planificado) y baja transaccional.
3. Arquitectura: mapa de módulos y por qué un monolito modular.
4. Modelo de datos resumido, con enlace al ERD.
5. Decisiones principales, con enlace a cada ADR.
6. Stack y hoja de ruta por fases.
7. Índice de la documentación.

No incluyas instrucciones de instalación ni comandos: todavía no existen. Distinguí siempre lo hecho de lo planificado. Sin insignias, capturas, métricas ni funciones inventadas, y sin lenguaje publicitario. Resumí y enlazá en lugar de copiar los documentos.

## Changelog

`CHANGELOG.md` en español, inspirado en Keep a Changelog y sin versiones hasta la primera publicación:

1. Encabezado breve que explique el formato y cómo agregar una entrada, para que la siga cualquier agente.
2. Sección "Sin publicar", agrupada por fase. Cada tarea lleva identificador, título, fecha y modelo que la implementó, con una síntesis de 2 a 6 puntos: qué se agregó o cambió, decisiones relevantes y limitaciones conocidas.
3. Una entrada para la etapa de diseño y la de T05. Las demás tareas las escribe quien las implementa: no las anticipes.

La síntesis cuenta resultados, no pasos ni listas de archivos.

## Segunda entrega

Archivos permitidos: `README.md`, `CHANGELOG.md` y nada más.

1. **Puesta en marcha:** requisitos con versiones, clonado, `.env` a partir de `.env.example`, base de datos con Docker Compose, arranque y cómo comprobar que funciona (`/health/live`, `/health/ready` y `/docs`). Que alguien que nunca vio el proyecto lo levante siguiendo solo el README, en Windows o Linux.
2. **Comandos:** una tabla con los scripts de `package.json` que usa una persona, agrupados por tema, y los requisitos de cada uno (por ejemplo, Docker abierto para los tests de integración). Incluí migraciones, y cómo construir y ejecutar la imagen.
3. **Problemas frecuentes:** solo los comprobados, como el puerto 5433 ocupado por otro contenedor o Docker cerrado.
4. **Estado real:** la fase 0 está terminada salvo el CI, cuyo workflow existe pero todavía no se ejecutó con éxito en GitHub. No digas que pasa. Actualizá lo que ahora es falso: los límites entre módulos ya se verifican con 19 reglas, y hay base, tests e imagen. Las funciones de negocio, las tablas y las migraciones siguen pendientes. Distinguí lo hecho de lo planificado en todo el documento.
5. **Changelog:** corregí las frases que quedaron viejas (T02 "pendiente", conexión a PostgreSQL sin verificar, segunda entrega de T05 "al cerrar T04") sin cambiar el resto, y actualizá la entrada de T05.

Probá cada comando que escribas en una copia limpia del repositorio, en una carpeta nueva de `%TEMP%`, con su propio `npm ci`. Usá otro nombre de proyecto de Compose (`-p`) y, si el puerto 5433 está ocupado, otro puerto, para no tocar el volumen `projecthub_postgres_data`. Borrá al final la copia y solo los contenedores y volúmenes que creaste.

## Criterios de aceptación

1. Todos los enlaces relativos apuntan a archivos existentes.
2. Ninguna afirmación contradice `docs/` ni presenta como hecho algo planificado.
3. La sintaxis de los diagramas Mermaid es válida.
