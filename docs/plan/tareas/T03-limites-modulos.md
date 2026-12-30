# T03 — Límites entre módulos

Implementa: Gemini Neon · Depende de: T01 · En paralelo con T02 y T04

Leé antes `docs/plan/reglas-comunes.md` y `docs/architecture/modulos.md`.

## Objetivo

Que romper los límites del monolito modular haga fallar un comando.

## Archivos permitidos

`.dependency-cruiser.mjs` y `tools/boundaries/**`. No toques `package.json` ni `src/`.

## Requisitos

`npm run lint:boundaries` falla si:

1. Hay un ciclo de dependencias en `src/`.
2. Un módulo de `src/modules/A` importa de `src/modules/B` algo distinto de su `index.ts`.
3. `src/common` importa de `src/modules`.
4. Un archivo de `domain/` importa NestJS, TypeORM o carpetas `http/` o `persistence/`.
5. Un módulo usa a otro fuera del mapa de dependencias de `modulos.md`.

`src/app.module.ts` y `src/main.ts` componen la aplicación: pueden importar el `index.ts` de cualquier módulo.

Los imports que son solo de tipos también cuentan. Cada regla lleva un mensaje que explica cómo corregirla.

## Verificación

En `tools/boundaries/fixtures/` armá un caso inválido por regla y uno válido, y un script de Node que compruebe que cada caso dispara exactamente la regla esperada. Los fixtures no deben entrar en el build; si interfieren con lint o typecheck, informalo en lugar de cambiar otra configuración.

## Criterios de aceptación

1. `npm run lint:boundaries` pasa sobre el `src/` actual.
2. El script de verificación pasa con los cinco casos inválidos y el válido.

## Fuera de alcance

Crear módulos de negocio.
