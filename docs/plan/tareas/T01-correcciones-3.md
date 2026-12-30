# T01 — Tercera ronda: rediseño del saneamiento de logs

Implementa: Opus 5.6 (Carbon sin cuota) · Origen: revisiones de Neon y Sonnet 5.6 · **Hacer antes de T02**

Rigen `docs/plan/reglas-comunes.md`, los archivos permitidos de [T01](T01-esqueleto.md) y la decisión registrada en [T01-correcciones-2](T01-correcciones-2.md). `package.json`, `.dependency-cruiser.mjs` y `tools/` no se tocan.

## Por qué

La solución actual recorre y clona todo lo que se registra para encontrar errores, y adivina cuáles son de PostgreSQL. Los revisores comprobaron que:

- pierde el `toJSON` de los objetos, y así expone campos que ocultaban;
- no alcanza al contexto de los loggers hijos (`child`, `assign`, `runInContext`), donde salen `query` y `parameters`;
- puede lanzar desde una llamada de log (getter que lanza, objeto muy profundo);
- borra el mensaje de errores ajenos a PostgreSQL por tener `severity` o un `code` de 5 caracteres.

## Diseño

1. **Los errores de base de datos definen su propia forma segura.** `QueryFailedError`, `EntityNotFoundError` de TypeORM y `DatabaseError` de `pg` reciben un `toJSON` en su prototipo, una sola vez y desde un único archivo. `JSON.stringify` lo respeta en cualquier clave, profundidad o logger hijo.
2. **Se reconocen por clase**, nunca por `code`, `severity` ni nombre.
3. **La forma segura** contiene `type`, `message` fijo, `stack` sin el mensaje original y, si existen, `code`, `constraint`, `table` y `column`. Para `EntityNotFoundError`, el mensaje es `Entity not found`, sin el criterio de búsqueda.
4. **`serializeError`** se conserva para la clave `err`: tipo, mensaje, stack, causas (también las primitivas) y errores internos de `AggregateError`, con protección ante ciclos y un límite de profundidad. Ante un error de base de datos, a cualquier nivel, usa la forma segura.
5. **Hook mínimo de Pino**, solo para lo que `toJSON` no cubre: que `msg` no se derive del mensaje original, y que un `Error` recibido como argumento o en el primer nivel del objeto pase por `serializeError`. No recorre más allá del primer nivel, no clona otros valores y no modifica los objetos del llamador.
6. Se elimina todo el recorrido recursivo, las heurísticas de PostgreSQL y los `formatters` que queden sin uso.

Si algo de este diseño no funciona con las versiones instaladas, detenete e informalo con la prueba.

Se conserva lo aprobado de la segunda ronda: puntos 2, 3, 4, 5 y 7.

## Tests

Sobre el logger real y mirando la línea completa:

- `QueryFailedError`, `pg.DatabaseError` y `EntityNotFoundError`: como argumento, con mensaje y contexto, en `err`, en otra clave, anidados, en un arreglo, como causa, en un `AggregateError`, y en `child`, `assign` y `runInContext`.
- Un objeto con `toJSON` propio conserva su salida y no expone lo que oculta.
- Un getter que lanza y una cadena de 20.000 causas no hacen lanzar al logger.
- Un error con `code: '40001'`, otro con `severity: 'ERROR'` y uno de red conservan su mensaje.
- El objeto original no se modifica.

Cada comportamiento lleva un test que falla si se lo quita. Un fallo debe terminar en un error de test, no en un bucle infinito.

## Limitación aceptada

Un texto ya armado (`error.message` o `error.stack` pasados como string) no se puede sanear con seguridad. La regla es registrar siempre el objeto de error. Documentarla en el changelog y, en una línea, junto al código.

## Criterios de aceptación

1. `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries` y `build` pasan.
2. `src/common/logging/serializers.ts` y lo que se agregue suman bastante menos que las 459 líneas actuales. Informar la cifra.
3. La entrada de T01 en `CHANGELOG.md` describe el resultado final sin afirmar más de lo probado; la precarga del punto 7 está solo en `env.validation.spec.ts`.
