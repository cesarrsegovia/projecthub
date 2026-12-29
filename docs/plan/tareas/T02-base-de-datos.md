# T02 — Base de datos

Implementa: Gemini Carbon · Depende de: T01 · En paralelo con T03 y T04

Leé antes `docs/plan/reglas-comunes.md`, `docs/architecture/adr/0003-orm.md` y las convenciones de `docs/database/erd.md`.

## Objetivo

Conexión a PostgreSQL con TypeORM, migraciones y tests de integración contra una base real.

## Archivos permitidos

`docker-compose.yml`, `src/common/database/**`, `src/common/health/**`, `src/app.module.ts`, `test/**` y la configuración de Vitest para integración. No toques `package.json`.

## Requisitos

1. `docker-compose.yml` con PostgreSQL 18, puerto 5433 del host, volumen con nombre y healthcheck. Credenciales de desarrollo coherentes con `.env.example`.
2. `DatabaseModule` con configuración compartida entre la aplicación y `data-source.ts`, que usa la CLI. `synchronize: false` y `migrationsRun: false`.
3. Nombres de columnas en `snake_case` y propiedades en `camelCase`, mediante una estrategia de nombres propia. Fechas en `timestamptz`.
4. Las migraciones corren tanto desde TypeScript en desarrollo como desde `dist` en producción.
5. Un mecanismo de transacciones que permita a un caso de uso abrir una transacción y a servicios de otros módulos participar pasando el `EntityManager` de forma explícita. Sin `AsyncLocalStorage` ni librerías nuevas.
6. `GET /health/ready` responde 200 con la base disponible y 503 si no. `/health/live` no cambia.
7. Utilidad de tests que levanta PostgreSQL con Testcontainers una vez por ejecución, corre las migraciones y limpia datos entre tests.

No crees tablas de negocio. Si una prueba necesita una tabla, creala dentro del test.

## Tests

- Una transacción con dos servicios confirma ambos cambios y, si el segundo falla, revierte ambos.
- `/health/ready` con base disponible y caída.
- La estrategia de nombres.

## Criterios de aceptación

1. `docker compose up -d --wait` deja la base sana en 5433.
2. `migration:run` y `migration:revert` terminan con código 0 aunque no haya migraciones, o se informa el comportamiento real de TypeORM.
3. `lint`, `typecheck`, `test`, `test:integration` y `build` pasan.

## Fuera de alcance

Entidades de negocio, Row-Level Security, datos de ejemplo.
