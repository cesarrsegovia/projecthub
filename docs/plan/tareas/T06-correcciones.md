# T06 — Correcciones

Implementa: Gemini Carbon · Revisan: Neon y Sonnet 5.6

Salen de T06 y de sus revisiones. Los errores ya existían antes de refactorizar. Leé antes `docs/plan/reglas-comunes.md`.

## Archivos permitidos

`src/common/logging/serializers.ts`, `src/common/errors/global-exception.filter.ts`, `src/common/errors/validation.exception.ts`, los specs de esas carpetas, `src/common/config/env.validation.spec.ts`, y `CHANGELOG.md` para tu entrada. T05 trabaja a la vez en `README.md` y en otras entradas del changelog: no los toques.

## 1. Un error 500 causado por un JSON inválido responde 400 y no se registra

`isMalformedJsonBodyError` busca en toda la cadena de causas. Por eso esto responde `400 Malformed JSON in request body` sin dejar log:

```ts
new InternalServerErrorException('x', {
  cause: Object.assign(new SyntaxError('y'), { status: 400 }),
});
```

El serializador usa la misma función: aunque se registrara, el error externo quedaría reemplazado entero por el de JSON inválido.

**Respuesta.** Solo es un cuerpo mal formado si la excepción es el propio error del lector de JSON, o una `HttpException` con estado 400 que lo lleva en su cadena de causas (así lo envuelve Nest; confirmalo en la versión instalada). Cualquier otra excepción sigue su camino normal: conserva su estado y, si es 5xx, se registra.

**Log.** El error externo conserva tipo, stack y mensaje como cualquier otro. Se reemplaza únicamente la causa que es el error de JSON, con el mensaje fijo y sin fragmentos del cuerpo. La envoltura 400 de Nest sigue saneada por completo, porque su propio mensaje cita el cuerpo.

Los ciclos de causas y los getters que lanzan siguen sin romper nada. El caso normal (un cliente manda JSON inválido) no cambia ni en la respuesta ni en el log.

## 2. Tests que faltan

- `PORT` con espacios en los extremos se acepta y se devuelve como número.
- Se quita el fragmento `#...` de una URL sin query string, en la URL y en `referer`.

Comprobá que cada uno falla si se quita el código que protege. Borrá del changelog la limitación sobre el fragmento, que figura en la entrada de T06.

## 3. Exportación sin uso

`formatValidationErrors` no se usa fuera de `validation.exception.ts`: quitale el `export`, salvo que un test lo importe.

## Tests del punto 1

Escribilos primero y comprobá que fallan:

- El ejemplo de arriba responde 500 con mensaje fijo y deja una línea `error`. Lo mismo con un `Error` común y con una 503.
- Con el JSON inválido en el primer y en el segundo nivel de causa.
- En la salida serializada de esos casos, el texto centinela del cuerpo no aparece en el mensaje, el stack ni ningún otro campo, y el tipo y el mensaje del error externo sí.
- La envoltura 400 de Nest sigue respondiendo y registrándose igual que hoy.

## Fuera de alcance

Cualquier otra refactorización.

## Criterios de aceptación

Terminan con código 0: `npm run lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build`.

## Segunda pasada: tests

Implementa: Gemini Neon. Archivos permitidos: `src/common/logging/serializers.spec.ts` y `src/common/errors/global-exception.filter.spec.ts`. Esta vez no agregues entrada en el changelog: ya está cubierta por la de T06.

Agregá estos casos sin tocar el código de producción. Comprobá en una copia temporal que cada uno falla con el cambio indicado:

1. `BadRequestException` → `Error` → error de JSON se reconoce como cuerpo mal formado. Falla si solo se mira la primera causa.
2. Un `JSON.parse` fallido del propio servidor, lanzado tal cual, responde 500 y queda registrado. Falla si se acepta un `SyntaxError` sin `status` 400.
3. Un error que solo se reconoce por `type: 'entity.parse.failed'`, sin ser `SyntaxError`, responde 400 con el mensaje fijo. Falla si se quita esa comprobación.
