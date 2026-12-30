# T01 — Segunda ronda de correcciones

Implementa: Gemini Neon · Origen: verificación de Neon y Sonnet 5.6 · **Pendiente: hacer antes de T02**

Rigen `docs/plan/reglas-comunes.md` y los archivos permitidos de [T01](T01-esqueleto.md).

1. **Importante.** El serializador de errores solo cubre la clave `err`. Un error registrado con `logger.error('mensaje', error)` o `logger.error({ error })` escribe `query`, `parameters` y `detail` completos. Todo `Error` debe pasar por `serializeError`, sin importar la clave. Tests con esas dos formas y un `QueryFailedError`.
2. `isMalformedJsonBodyError` se desborda si las causas de un error forman un ciclo, y se pierde el error original.
3. El 404 de una ruta inexistente devuelve la URL con su query string. Usar un mensaje sin ella.
4. La cabecera `referer` se registra con su query string. Quitarla.
5. `AggregateError` pierde sus errores internos en el log. Serializarlos con las mismas reglas.

Cada punto lleva un test que falle si se quita la corrección. Al terminar, quitar de la entrada de T01 en `CHANGELOG.md` la limitación que queda resuelta.

## Por decidir con Cesar

Algunos mensajes de PostgreSQL incluyen el valor recibido, por ejemplo `invalid input syntax for type uuid: "persona@ejemplo.com"`. Opciones: aceptarlo y documentarlo, o reemplazar en los logs el mensaje de `QueryFailedError` por su código.
