# T01 — Correcciones tras la revisión

Implementa: Gemini Carbon · Origen: revisiones de Neon y Sonnet 5.6

Rigen `docs/plan/reglas-comunes.md` y los archivos permitidos de [T01](T01-esqueleto.md).

## Obligatorias

1. **Todo request deja log y lleva `x-request-id`**, también los rechazados al leer el cuerpo (400 por JSON mal formado, 413 por tamaño) y los de `/docs`. El identificador y el log deben actuar antes que el lector del cuerpo y que Swagger. Una sola línea por request.
2. **El 400 por JSON mal formado no devuelve fragmentos del cuerpo.** Mensaje fijo. El log tampoco los incluye.
3. **Los errores registrados no arrastran datos.** El serializador de `err` conserva solo tipo, mensaje, stack y código, también en las causas anidadas. No deben aparecer `query`, `parameters`, `detail` ni `driverError` de un `QueryFailedError`. Aplica a todo el logger, no solo al filtro.
4. **La URL se registra sin query string**, y `req.query` no se registra.
5. **Script `migration:run:prod`:** corre las migraciones desde `dist/common/database/data-source.js` sin dependencias de desarrollo. T02 crea ese archivo.
6. `typeorm-register.mjs` no oculta un fallo al cargar `@swc/core`.

## Simplificaciones

7. Quitar de `src/` lo que existe solo para tests: `setLogSink`, el destino propio y el cambio de nivel del logger raíz. Los tests capturan la salida por su cuenta.
8. Reemplazar `STATUS_CODE_MAP` por los nombres de `HttpStatus`, y quitar la rama inalcanzable que trata `message` como arreglo.
9. Opciones de arranque como objeto literal, sin imports a rutas internas de `@nestjs/common`.

## Tests que faltan

Cada uno debe fallar si se quita el comportamiento que cubre. Comprobalo quitándolo un momento y restaurándolo.

- Puntos 1 a 4. Para el 3, un `QueryFailedError` con un email y un hash ficticios que no aparezcan en la salida.
- La aplicación real no arranca con una variable inválida, a través de `AppConfigModule`.
- `x-request-id` del cliente: uno válido se respeta; uno demasiado largo o con caracteres inválidos se reemplaza.
- `/docs` responde en `development` y da 404 en `production`.
- El cierre ordenado está habilitado.

## No corregir

- `ignoreEnvFile` se evalúa al importar: solo afecta a un proceso que cambia `NODE_ENV` en marcha.
- Un arranque fallido por configuración escribe texto plano y no JSON: ocurre antes de que exista el logger y el mensaje es claro.

## Criterios de aceptación

Los mismos de T01, más los tests anteriores. Actualizá tu entrada de `CHANGELOG.md` en lugar de agregar otra.
