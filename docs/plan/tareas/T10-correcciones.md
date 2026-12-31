# T10 — Correcciones

Implementa: Sonnet 5.6, junto con T11 (Gemini sin cuota) · Depende de: T10

Leé antes `docs/plan/reglas-comunes.md` y la especificación [T10](T10-contrasena.md).

## Archivos permitidos

`src/modules/identity/**`, `src/common/mail/**`, `src/common/errors/**` y `test/**`.

## Cambios

1. **Email que no puede recibir correo.** `"ana"@example.com`, con las comillas, se puede registrar, pero `Mailer` lo rechaza: esa cuenta nunca podría recuperar su contraseña. `EmailField` y `Mailer` usan una sola regla para decidir si una dirección es válida, definida en `src/common/mail`. Conservá la comprobación de ASCII antes de `isEmail`, que puede lanzar.
2. **Tests de atomicidad.** Al recuperar y al cambiar la contraseña, un fallo en la última escritura de la transacción revierte todo: el hash, el token y las sesiones quedan como estaban, y no sale ningún correo. Hoy solo se prueba el fallo de la primera escritura, y solo al recuperar. Demostrá que los tests fallan si la revocación de sesiones sale de la transacción.
3. **JSON muy anidado.** Un cuerpo con 3000 arreglos anidados da `500`, porque `class-transformer` agota la pila. Un cuerpo con más de 20 niveles responde `400 VALIDATION_ERROR` antes de transformarlo. La comprobación no es recursiva.
4. **Respuestas de validación enormes.** Un arreglo de 30.000 objetos vacíos produce un `400` de 2 MB. La respuesta lleva como máximo 50 detalles, y el armado se detiene ahí.

No se corrige:

- El trabajo en segundo plano de `forgot-password` no tiene tope. Lo acotan los límites por IP y por email; si hiciera falta más, corresponde una cola.
- Ese trabajo demora cerca de 1 ms al pedido siguiente si la cuenta está activa. El registro ya revela si un email tiene cuenta. Se vuelve a mirar cuando se verifiquen los emails.

Actualizá la entrada de T10 en `CHANGELOG.md`, con esas limitaciones.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan.
