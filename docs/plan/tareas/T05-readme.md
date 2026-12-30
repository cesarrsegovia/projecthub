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

Requisitos, puesta en marcha local y comandos, probados uno por uno contra el proyecto real.

## Criterios de aceptación

1. Todos los enlaces relativos apuntan a archivos existentes.
2. Ninguna afirmación contradice `docs/` ni presenta como hecho algo planificado.
3. La sintaxis de los diagramas Mermaid es válida.
