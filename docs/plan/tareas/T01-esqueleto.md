# T01 — Esqueleto de la aplicación

Implementa: Gemini Carbon · Depende de: nada

Leé antes `docs/plan/reglas-comunes.md`, `docs/plan/plan.md` (versiones) y `docs/architecture/modulos.md` (estructura).

## Objetivo

Una API NestJS 12 en ESM que arranca, valida su configuración y responde errores uniformes, con las herramientas de calidad funcionando.

## Archivos permitidos

Todo en la raíz y en `src/` y `test/`, excepto `docs/`, `.github/`, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.dependency-cruiser.*` y `README.md`.

## Requisitos

1. NestJS 12, TypeScript 6.0 estricto, ESM, npm. `engines.node` en `>=24` y `.nvmrc`.
2. Dependencias instaladas para toda la fase 0: `@nestjs/config`, `@nestjs/typeorm`, `typeorm`, `pg`, `@nestjs/terminus`, `@nestjs/swagger`, `nestjs-pino` con sus pares, `class-validator`, `class-transformer`; de desarrollo: Vitest, `supertest`, ESLint, `typescript-eslint`, Prettier, `dependency-cruiser` y `@testcontainers/postgresql`.
3. Scripts: `start:dev`, `build`, `start:prod`, `lint`, `format:check`, `typecheck`, `test` (unitarios), `test:integration`, `lint:boundaries` (`depcruise src`), `migration:run`, `migration:revert` y `migration:generate`. Los de migraciones y `lint:boundaries` los completan T02 y T03: definí el comando y no crees sus archivos. Las rutas acordadas son `src/common/database/data-source.ts` y `.dependency-cruiser.mjs`.
4. `src/common/config`: variables validadas al arrancar. `NODE_ENV`, `PORT` (3000), `LOG_LEVEL`, `DATABASE_URL`. Si falta o es inválida una obligatoria, el proceso termina con un mensaje que la nombra y no muestra valores. `.env.example` usa el puerto 5433.
5. `src/common/logging`: logs JSON con identificador por request, devuelto en `x-request-id`. Se ocultan `authorization`, `cookie` y `set-cookie`.
6. `src/common/errors`: filtro global con la forma `{ statusCode, code, message, details?, requestId }`. Los errores de validación detallan los campos. Los inesperados responden 500 genérico y se registran con su stack, que nunca llega al cliente.
7. Validación global de DTOs: transforma, y rechaza propiedades desconocidas.
8. `GET /health/live` responde 200 sin depender de la base. La lógica de arranque compartida entre `main.ts` y los tests vive en una sola función.
9. Swagger en `/docs`, deshabilitado en producción. Cierre ordenado habilitado.
10. `.gitignore`, `.editorconfig` y `.gitattributes` con LF.
11. Vitest separa unitarios (`src/**/*.spec.ts`) de integración (`test/**/*.int-spec.ts`). La inyección de dependencias por tipo debe funcionar en los tests: los decoradores necesitan emitir metadatos.

## Tests

- Configuración: válida, variable faltante y valor inválido.
- Filtro: error HTTP, error de validación y error inesperado sin filtrar detalles.
- Integración: `/health/live`, cabecera `x-request-id` y 404 con el formato común.

## Criterios de aceptación

1. `npm ci`, `npm run lint`, `format:check`, `typecheck`, `test`, `test:integration` y `build` terminan con código 0. Ningún test de esta tarea requiere Docker.
2. `npm run start:prod` responde en `/health/live`.
3. Sin `DATABASE_URL` el proceso falla con un mensaje claro.

## Fuera de alcance

Conexión a la base, entidades, módulos de negocio, autenticación, Docker y CI.
