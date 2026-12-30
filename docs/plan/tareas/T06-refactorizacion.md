# T06 — Refactorización de la fase 0

Implementa: Opus 5.6 (agente nuevo, sin código previo en la fase) · Revisan: Neon y Sonnet 5.6 · No se paraleliza

Leé antes `docs/plan/reglas-comunes.md`, la regla 8 de `docs/forma-de-trabajo.md`, `docs/architecture/`, `CHANGELOG.md` y las especificaciones de esta carpeta. Muchas líneas que parecen raras están por un error ya encontrado: buscá ahí el motivo antes de simplificar.

## Objetivo

Que la base sobre la que se construirán los ocho módulos sea lo más simple y clara posible, sin cambiar lo que hace.

## Archivos permitidos

`src/**`, `test/**`, `tools/boundaries/**`, `.dependency-cruiser.mjs`, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.github/workflows/ci.yml`, las configuraciones de Vitest, ESLint y TypeScript, y `package.json` (solo `scripts`). `CHANGELOG.md`, solo para tu entrada.

## Cómo trabajar

1. Ejecutá todos los comandos de aceptación antes de tocar nada y anotá el resultado, incluida la cantidad de tests.
2. Leé todo el código de la fase, no solo los candidatos de abajo.
3. Hacé cambios chicos y volvé a ejecutar los tests después de cada grupo.
4. Cada cambio necesita un motivo concreto: duplicación, complejidad innecesaria, nombre confuso, código sin uso o responsabilidades mezcladas. Lo que está bien no se toca. Terminar con pocos cambios es un resultado válido.

## Candidatos

Son observaciones de revisores, no órdenes. Verificá cada una y descartá las que no se sostengan, explicando por qué:

- `src/common/logging/process-errors.ts`: `FatalProcess`, el parámetro `target` y el `WeakMap` parecen existir solo para los tests.
- `src/common/logging/serializers.ts`: una comprobación al comienzo de `serializeError` parece redundante.
- `src/common/logging/index.ts`: exporta `serializeResponse`, `REDACTED_HEADER_PATHS` y tipos sin uso fuera de la carpeta.
- `src/common/logging/logging.spec.ts` y `test/app.int-spec.ts` son largos: revisá si mezclan temas o repiten preparación.

## Lo que no puede cambiar

- Respuestas HTTP, códigos de error, formato y campos de los logs, variables de entorno, rutas, códigos de salida y tiempos límite.
- Protecciones ya verificadas: los errores de base no muestran consultas ni parámetros por ningún camino, incluidos loggers hijos, `util.inspect` y errores fatales; la conexión se descarta al vencer; se comprueba la transacción antes del `COMMIT`; no se ejecuta DDL al arrancar; las 19 reglas de límites.
- Los tests: podés moverlos, dividirlos o quitar duplicación en la preparación, pero no eliminar casos ni aflojar comprobaciones. Si un caso solo probaba código que quitaste por falta de uso, justificalo en el informe.
- Los comentarios que explican un motivo no evidente se conservan mientras el motivo siga vigente.

## Fuera de alcance

Funciones nuevas, dependencias, cambios en `docs/` y abstracciones pensadas para fases futuras. Si encontrás un error, no lo corrijas: informalo aparte, con la forma de reproducirlo.

## Criterios de aceptación

1. Terminan con código 0: `npm run lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build`.
2. La cantidad de tests no baja, salvo los casos justificados.
3. Si tocaste `Dockerfile`, `.dockerignore`, `docker-compose.yml` o el arranque, la imagen se construye, `/health/ready` responde 200 contra PostgreSQL y `docker stop` cierra la aplicación en orden en menos de 10 s. El código de salida esperado es 143: Nest cierra todo y luego reenvía `SIGTERM` a su propio proceso.
4. No quedan procesos, contenedores ni archivos temporales tuyos.

## Informe final

Además de lo que piden las reglas comunes: una tabla con cada cambio y su motivo, los candidatos descartados con su razón, los errores encontrados y la cantidad de tests antes y después.
