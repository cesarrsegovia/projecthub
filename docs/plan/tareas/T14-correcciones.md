# T14 — Correcciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T14 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md` y la especificación T14.

## Archivos permitidos

`src/common/access/**`, `src/common/pagination/**`, `src/common/database/transaction-runner.ts`, `src/common/validation/**`, `src/modules/organizations/**`, `src/modules/activity/persistence/**`, `test/**` y `CHANGELOG.md`.

## Requisitos

1. **Tests automáticos de escrituras.** La tabla de roles por ruta admite un cuerpo válido por fila, y con él se comprueba, para toda ruta que no sea de lectura:
   - con la organización archivada, un rol permitido recibe `409 ORGANIZATION_ARCHIVED`, salvo las rutas de una lista explícita, que hoy solo tiene restaurar;
   - la escritura espera si otra transacción tiene bloqueada la organización, y vuelve a comprobar el rol después;
   - un rol permitido supera también las comprobaciones del caso de uso, no solo el guard.

   Agregar una ruta de escritura sin cuerpo válido, cuando lo necesita, hace fallar el test. Comprobá que se detectan los tres defectos: sin bloqueo, con `@AllowArchivedOrganization()` de más y con roles distintos en el caso de uso.
2. **Paginación.** Una función de `common/pagination` recibe las columnas de fecha e `id`, la dirección y la página pedida, y entrega todas las partes de la consulta que deben coincidir: columnas de posición, condición, orden, límite y parámetros. Un listado no puede elegir una sin las otras. Con tests en ambas direcciones contra PostgreSQL. El listado de organizaciones la usa.
3. **Bloqueo sin membresía.** El repositorio ofrece un bloqueo que devuelve si la organización existe y si está archivada, para T18. `lock()` del servicio lo reutiliza.
4. **Orden de bloqueos.** El comentario del servicio dice la regla: toda transacción que escribe en una organización, aunque solo registre actividad, la bloquea primero.
5. `TransactionRunner` pide `READ COMMITTED` de forma explícita: la relectura después del bloqueo depende de eso. Un test lo comprueba con otro valor por defecto en la conexión.
6. Las excepciones `INSUFFICIENT_ROLE` y `ORGANIZATION_ARCHIVED` se pueden reutilizar, como la de `404`.
7. Los roles existen como constante, de la que salen el tipo y los valores de Swagger.
8. La comprobación de arranque omite los métodos que no son rutas.
9. La clasificación de rutas de los tests usa el mismo criterio que el guard para reconocer `:organizationId`.
10. **Fecha de la actividad.** Al registrar un hecho, `created_at` se toma con `clock_timestamp()`, no con `now()`, que es la hora de inicio de la transacción. Como se registra con la organización bloqueada, el orden por fecha coincide con el de los cambios. Un test lo comprueba con dos transacciones, donde la que empezó primero registra después.
11. **Nombres visibles.** La regla de `common/validation` rechaza caracteres de control, saltos de línea y párrafo, y marcas que cambian la dirección del texto. Vale también para el nombre y apellido de las personas. Los emojis compuestos y los alfabetos que se escriben de derecha a izquierda siguen siendo válidos.
12. El `slug` usa `NFKD`, para no perder ligaduras ni letras de ancho completo.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Los contratos HTTP no cambian, salvo lo que piden los puntos 11 y 12.
