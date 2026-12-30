# T01 — Correcciones 5

Implementa: Gemini Neon · Revisan: Neon y Sonnet 5.6, junto con T06

Salen de la prueba general de la fase 0. Leé antes `docs/plan/reglas-comunes.md`.

## Archivos permitidos

`src/common/config/env.validation.ts` y su spec, `src/common/errors/global-exception.filter.ts` y su spec, `test/health.int-spec.ts` y `test/app.int-spec.ts` solo si comprueban un mensaje que cambia, y `CHANGELOG.md` para tu entrada.

## 1. `DATABASE_URL` con espacios en los extremos

`new URL()` ignora esos espacios y la validación pasa, pero el valor se devuelve sin recortar y la conexión falla después con un error confuso.

Recortá el valor antes de validarlo y devolvé el valor recortado. Los espacios interiores y el resto de la validación quedan igual.

## 2. Mensajes de los errores 5xx

El filtro oculta el mensaje de las excepciones HTTP 500, pero en las demás 5xx (502, 503, 504…) devuelve al cliente el que traiga la excepción y también lo escribe como texto en el log. Si algún código le pasa un detalle interno, se filtra por los dos lados.

- Toda `HttpException` con estado 500 o mayor responde un mensaje fijo según el estado, nunca el de la excepción. Para 500 sigue siendo `Internal server error`; para 503, `Service unavailable`. Definí uno equivalente para 502 y 504, y uno genérico para el resto.
- El texto del log también es fijo. El objeto de error se sigue registrando en `err`, con el requestId.
- `statusCode`, `code` (incluido el código explícito) y `requestId` no cambian. Los 4xx tampoco.

## Fuera de alcance

El nivel de la línea de acceso HTTP, el comportamiento con `LOG_LEVEL=silent` y cualquier refactorización.

## Tests

Escribilos primero y comprobá que fallan antes del cambio:

- URL con espacios al inicio, al final y en ambos: se acepta y se devuelve recortada.
- 502, 503, 504 y otro 5xx creados con un texto centinela, como cadena y como objeto con `message`: el centinela no aparece en la respuesta ni en el texto del log, y `code` se conserva.
- Un 4xx con mensaje propio lo sigue devolviendo.

## Criterios de aceptación

Terminan con código 0: `npm run lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build`.
