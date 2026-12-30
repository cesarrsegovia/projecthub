# T02 — Correcciones

Implementa: Opus 5.6 (Carbon sin cuota) · Origen: revisiones de Opus y Sonnet 5.6

Rigen `docs/plan/reglas-comunes.md` y los archivos permitidos de [T02](T02-base-de-datos.md).

## Importantes

1. **El pool no se recupera de un corte silencioso.** Una consulta sin respuesta retiene su conexión para siempre; con las 10 ocupadas, la API queda sin base hasta reiniciarla. Toda consulta necesita un tiempo límite que además **destruya** la conexión vencida. `query_timeout` solo no alcanza: devuelve al pool la conexión muerta. Vale también dentro de una transacción, donde no debe quedar otra espera sin límite por el `ROLLBACK`. Límite de 30 s para la aplicación y uno corto, propio, para `/health/ready`. Las migraciones no llevan límite.
   - Test con el pool lleno: congelar las conexiones, restaurar la red solo para las nuevas y comprobar que `/health/ready` y una consulta común se recuperan. Los tiempos deben poder acortarse en el test.
2. **La aplicación no ejecuta DDL al arrancar.** `installExtensions: false` y `uuidExtension: 'pgcrypto'`, que usa `gen_random_uuid()`, incluida en PostgreSQL. Test: una entidad con UUID genera ese valor por defecto y la base no suma extensiones.
3. **Una transacción abortada no puede informar éxito.** Si un caso de uso captura un error de PostgreSQL y sigue, el `COMMIT` se convierte en `ROLLBACK` sin avisar. Antes de confirmar, comprobar que la transacción sigue válida y rechazar si no. Test con ese caso, y otro donde un savepoint permite continuar y guarda.
4. **El vencimiento de `/health/ready` se registra** nombrando la base, igual que un error.

## Menores

5. `TransactionRunner`: documentar que quien participa debe usar el `manager` recibido, que un repositorio inyectado queda fuera de la transacción y que anidar `run` puede agotar el pool.
6. Límite total al conectar en el arranque, también si la base acepta las credenciales y después calla.
7. Cuando el fallo de conexión no trae código, indicar el motivo solo si coincide con una lista cerrada de textos fijos sin datos. Reutilizar la que ya existe en `src/common/logging` exportándola, sin duplicarla; esa carpeta se puede tocar solo para eso.
8. Registrar los errores de conexiones ociosas del pool.
9. El patrón de migraciones no debe cargar `*.spec.ts`.
10. Swagger documenta el 503 de `/health/ready` con el formato real.
11. Changelog: corregir "se recupera sola" y "termina enseguida" según el resultado. En la entrada de T01, aclarar que un getter que lanza en la raíz de un objeto pasado al `Logger` de Nest sí hace fallar la llamada.

## Aceptado, no se corrige

- Sin script para revertir migraciones en producción: se corrige con una migración nueva.
- Una petición HTTP a medio enviar demora el cierre hasta que la plataforma mata el proceso. Se revisa en la fase 5, con el despliegue.
- La CLI de TypeORM muestra consultas y parámetros: las migraciones no llevan datos sensibles.

## Criterios de aceptación

1. `lint`, `format:check`, `typecheck`, `test`, `test:integration` (dos veces), `lint:boundaries`, `test:boundaries` y `build` pasan.
2. Los puntos 1 a 4, 6, 8 y 9 tienen un test que falla si se quita el cambio.
3. No quedan conexiones abiertas ni procesos colgados al cerrar la aplicación, tampoco después de un vencimiento.

## Agregado tras la revisión final

12. **Límites también en PostgreSQL**, solo para la aplicación, no para las migraciones: `statement_timeout` de 25 s, menor que el del cliente, e `idle_in_transaction_session_timeout` de 30 s. Sin ellos, el servidor sigue ejecutando la consulta que el cliente abandonó: puede guardar una escritura ya informada como fallida, retener bloqueos y acumular conexiones.
    - Test: un `UPDATE` bloqueado por otra sesión vence, no se guarda al liberarse el bloqueo y la conexión sigue sirviendo.
    - Test: una transacción inactiva más allá del límite se corta y libera sus bloqueos, sin tumbar el proceso.
13. `TransactionRunner`: documentar que las consultas sobre el `manager` van en serie, sin `Promise.all`, y que un vencimiento durante el `COMMIT` deja el resultado sin confirmar.
14. Changelog: los límites, y dos avisos para el despliegue: algunos poolers, como PgBouncer, pueden rechazar esos parámetros, y un proceso largo necesita ampliarlos.
