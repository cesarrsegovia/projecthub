# T04 — Imagen Docker, CI y README

Implementa: Gemini Neon · Depende de: T01 · En paralelo con T02 y T03

Leé antes `docs/plan/reglas-comunes.md`, `docs/plan/plan.md` y `package.json`.

## Objetivo

Empaquetar la API y verificar cada cambio de forma automática.

## Archivos permitidos

`Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml` y `README.md`. `docker-compose.yml` es de T02: no lo toques.

## Requisitos

1. Dockerfile multietapa con Node 24: solo dependencias de producción en la imagen final, usuario sin privilegios, `NODE_ENV=production`, healthcheck sobre `/health/live` y recepción correcta de `SIGTERM`.
2. Workflow en `push` a `main` y en pull requests, con permisos de solo lectura, caché de npm y cancelación de ejecuciones anteriores de la misma rama.
3. Trabajos en paralelo: calidad (`lint`, `format:check`, `typecheck`, `lint:boundaries`), tests unitarios, tests de integración, y build de la imagen sin publicarla.
4. Acciones de terceros fijadas a una versión mayor concreta, verificada en su repositorio.
5. README en español: qué es, estado actual, requisitos, puesta en marcha local, comandos y enlaces a `docs/`. Describe solo lo que existe hoy.

## Criterios de aceptación

1. `docker build` termina bien y el contenedor, con una `DATABASE_URL` de ejemplo, responde en `/health/live`. Si T02 en curso lo impide, informá en qué punto.
2. `docker stop` cierra en menos de 10 segundos y el proceso no corre como root.
3. El YAML del workflow es válido y usa solo scripts existentes. La ejecución real en GitHub queda sin verificar: decilo en el informe.

## Fuera de alcance

Despliegue, publicación de imágenes y secretos.
