# T01 — Cierre del saneamiento de logs

Implementa: Sonnet 5.6 (Neon sin cuota) · Origen: revisión de Sonnet 5.6 · En paralelo con T02

Rigen `docs/plan/reglas-comunes.md`. El diseño de [T01-correcciones-3](T01-correcciones-3.md) está aprobado: no se rediseña.

## Archivos permitidos

`src/common/logging/**`, `src/main.ts` y la entrada de T01 en `CHANGELOG.md`. T02 trabaja en `src/app.module.ts`, `src/common/database/`, `src/common/health/` y `test/`: no tocarlos.

## Cambios

1. **Errores fuera de toda llamada.** Una promesa rechazada sin manejar, o una excepción no capturada, hace que Node imprima el error con `util.inspect`, que ignora `toJSON` y muestra la consulta y los parámetros. Registrarla como `fatal` con el logger de la aplicación y terminar el proceso con código 1, asegurando que la línea llegue a escribirse. Un segundo error durante la salida no debe impedirla. Los manejadores se instalan una sola vez, desde `main.ts`, y no al importar módulos en los tests.
2. **El registro alternativo conserva el error.** Cuando una llamada no se puede serializar, hoy se pierde todo salvo el mensaje. Incluir también `err`, saneado, si la llamada traía uno. No debe poder lanzar.
3. **Errores del cliente de base de datos.** Un timeout o un corte de conexión no traen SQLSTATE y salen todos como `Database error`. Conservar el mensaje original solo si coincide exactamente con una lista cerrada de textos fijos de `pg` y `pg-pool`, tomados del código instalado. Cualquier otro sigue como `Database error`.
4. **Test faltante:** `error({ err: a }, 'mensaje', b)` conserva `a`.
5. **Limitación:** agregar, en el comentario del código y en el changelog, que una copia del error (`{ ...error }`) tampoco se puede sanear. Ajustar en el changelog que los demás errores conservan sus datos como argumento, en `err` o en el primer nivel del objeto, no a cualquier profundidad.
6. **Consola y arranque.** Nest imprime con `util.inspect` los errores que ocurren al construir los módulos, antes de que intervenga nuestro logger. Los errores de base de datos definen también `[util.inspect.custom]`, con la misma forma segura.

## Criterios de aceptación

1. `lint`, `format:check`, `typecheck`, `test` y `lint:boundaries` pasan.
2. Los puntos 1 a 4 y 6 tienen un test que falla si se quita el cambio.
3. Con un proceso real, una promesa rechazada con un `QueryFailedError` termina con código 1, deja una línea JSON `fatal` y no muestra consulta ni parámetros en stdout ni en stderr.

## Limitación aceptada

Si un `onModuleDestroy` u otro hook de cierre falla con un error de base de datos, Nest registra además `error.stack` como texto, que puede incluir el mensaje de PostgreSQL. No se corrige en el logger. Los hooks de cierre que usen la base deben capturar y registrar sus propios errores.
