# T01 — Segunda ronda de correcciones

Implementa: Gemini Carbon · Origen: verificación de Neon y Sonnet 5.6 · **Hacer antes de T02** · En paralelo con T03 y T04

Rigen `docs/plan/reglas-comunes.md` y los archivos permitidos de [T01](T01-esqueleto.md).

1. **Importante.** El serializador de errores solo cubre la clave `err`. Un error registrado con `logger.error('mensaje', error)` o `logger.error({ error })` escribe `query`, `parameters` y `detail` completos. Todo `Error` debe pasar por `serializeError`, sin importar la clave. Tests con esas dos formas y un `QueryFailedError`.
2. `isMalformedJsonBodyError` se desborda si las causas de un error forman un ciclo, y se pierde el error original.
3. El 404 de una ruta inexistente devuelve la URL con su query string. Usar un mensaje sin ella.
4. La cabecera `referer` se registra con su query string. Quitarla.
5. `AggregateError` pierde sus errores internos en el log. Serializarlos con las mismas reglas.

6. **Mensajes de PostgreSQL.** Pueden incluir el valor recibido, por ejemplo `invalid input syntax for type uuid: "persona@ejemplo.com"`. En los logs, el mensaje de un `QueryFailedError`, y el del error del driver de `pg` cuando llega solo o como causa, se reemplaza por un texto fijo con su código SQLSTATE, por ejemplo `Database error (22P02)`; sin código, `Database error`.
   - El stack repite el mensaje original, que puede ocupar varias líneas: quitarlo también de ahí y conservar los marcos.
   - Conservar `code` y, si existen, `constraint`, `table` y `column`: son nombres del esquema, no datos.
   - Aplica en cualquier nivel de causas y dentro de `AggregateError`.
   - El test busca el valor en la línea de log completa, no solo en `message`.
7. El test `injects ConfigService into AppConfigService by type metadata` falló una vez en frío, con un timeout de 5 s según un revisor. Buscar la causa. Si es el costo de la primera carga, moverla fuera del tiempo del test; no subir el timeout sin explicarlo. Si no se reproduce, informarlo sin cambiar nada.

Los puntos 1 a 6 llevan un test que falle si se quita la corrección. Al terminar, quitar de la entrada de T01 en `CHANGELOG.md` la limitación que queda resuelta.

## Decisión registrada

Cesar decidió el 2026-12-30 reemplazar en los logs los mensajes de PostgreSQL por su código, en lugar de aceptarlos y documentarlos.
