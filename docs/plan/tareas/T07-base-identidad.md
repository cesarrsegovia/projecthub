# T07 — Base de identidad

Implementa: Gemini Carbon · Depende de: fase 0 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/database/erd.md`, `docs/architecture/modulos.md` y los ADR 0003 y 0005.

## Objetivo

Dejar listas las dependencias, la configuración y las tablas que usan T08 a T11. Sin rutas ni casos de uso.

## Archivos permitidos

`package.json`, `package-lock.json`, `.env.example`, `src/common/config/**`, `src/common/database/data-source.ts`, `src/common/database/migrations/**`, `src/modules/identity/persistence/**`, `src/modules/identity/identity.module.ts`, `src/modules/identity/index.ts`, `src/app.module.ts`, `src/app.setup.ts` y `test/**`.

## Requisitos

### Dependencias

1. Esta tarea autoriza instalar, y ninguna otra de la fase: `@nestjs/throttler`, `nodemailer` y `cookie`; en desarrollo, `testcontainers` (la misma versión que ya usa `@testcontainers/postgresql`) y `@types/nodemailer` si el paquete no trae tipos.
2. `engines.node` pasa a `>=24.7.0`: es la primera versión con `crypto.argon2`.

### Configuración

3. Variables nuevas, validadas como las actuales y sin mostrar valores en los errores:

| Variable | Regla | Fuera de producción | En producción |
|---|---|---|---|
| `APP_URL` | Origen `http` o `https`, sin ruta, query, fragmento ni credenciales. Se guarda normalizada con `URL.origin` | `http://localhost:5173` | Obligatoria y `https`, salvo `localhost` |
| `SMTP_URL` | `smtp:` o `smtps:` con host | `smtp://localhost:1025` | Obligatoria |
| `MAIL_FROM` | Una dirección de email | `no-reply@projecthub.localhost` | Obligatoria |
| `TRUST_PROXY_HOPS` | Entero de 0 a 10 | `0` | `0` |

4. `data-source.ts` valida solo `DATABASE_URL`: aplicar migraciones en producción no debe exigir las variables de correo.
5. `configureApp` aplica `TRUST_PROXY_HOPS` a `trust proxy` de Express. Con 0, `X-Forwarded-For` no cambia `req.ip`.
6. `.env.example` incluye las variables nuevas.

### Tablas

7. Una migración, revisada a mano y con `down`, crea `users`, `sessions` y `password_reset_tokens` según el ERD: restricciones `CHECK` y FK con nombre explícito, `ON DELETE RESTRICT`, índice único sobre `lower(email)` e índices por `user_id`.
8. Entidades en `persistence/`. `Session` y `PasswordResetToken` conocen a `User`; `User` no los conoce. Sin `cascade` ni `eager`.
9. `passwordHash`, `tokenHash` no se cargan por defecto (`select: false`).
10. El índice sobre `lower(email)` se declara en la entidad de forma que TypeORM no intente borrarlo.
11. `IdentityModule` registra las entidades y se importa en `app.module`. `index.ts` exporta solo el módulo, nunca las entidades.

## Tests

- Unitarios de cada variable: valor por defecto, inválido, obligatorio en producción, y que el error no muestre el valor de `SMTP_URL`.
- Integración: cada restricción rechaza lo que debe (email repetido con otras mayúsculas, `status` desconocido, ACTIVE sin contraseña, hash repetido, borrar un usuario con sesiones); la migración se revierte y se vuelve a aplicar.
- `trust proxy` con 0 y con 1.

## Criterios de aceptación

1. Con las migraciones aplicadas, `migration:generate` informa que no hay cambios. Borrá cualquier archivo que genere la prueba.
2. `migration:run:prod` funciona con `NODE_ENV=production` y solo `DATABASE_URL`.
3. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
4. `npm audit --omit=dev` no informa vulnerabilidades, o se detallan.

Para probar las migraciones usá una base temporal propia (Testcontainers u otro contenedor que después borres). No apliques nada en la base de `docker-compose.yml`.

## Fuera de alcance

Rutas, guards, hash de contraseñas, envío de correos y README.
