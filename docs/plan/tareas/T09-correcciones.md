# T09 — Correcciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T09

Leé antes `docs/plan/reglas-comunes.md` y la especificación [T09](T09-sesion.md).

## Archivos permitidos

`src/modules/identity/**`, `src/common/access/**` y `test/**`, salvo los archivos de T08.

## Cambios

1. **Contraseñas enormes.** `normalize('NFC')` tiene costo cuadrático con diacríticos combinantes: unos 96 kB bloquean el proceso hasta 1,5 segundos, y basta un inicio de sesión con un email cualquiera. Ninguna contraseña recibida se normaliza sin acotar antes su largo en unidades UTF-16. El tope deja margen para las de 128 puntos de código válidas después de normalizar, aunque lleguen descompuestas.
   - En el registro responde el error de largo de siempre.
   - En el inicio de sesión responde el mismo `401` y calcula un solo hash, como los demás fallos.
   - La protección va donde cubra también las contraseñas que reciba T10.
2. **Test de rutas.** Hoy no detecta que se marque como pública una ruta de la lista de las que piden sesión, porque `@CurrentUser()` responde el mismo `401`. Tiene que distinguir por la protección aplicada y no solo por la respuesta. Demostralo con `@Public()` en `GET /me` y en `logout`.
3. **Emails solo ASCII.** Un surrogate suelto en el email da `500`, porque `IsEmail` lanza una excepción, y un espacio de ancho cero crea una cuenta distinta que se ve igual. Todo email con caracteres fuera de ASCII visible responde `400 VALIDATION_ERROR`, en el registro y en el inicio de sesión, sin ejecutar un validador que pueda lanzar. También evita que la base y Node pasen a minúsculas de forma distinta. T10 reutiliza la misma regla.
4. **Texto mal formado.** Nombre, apellido y contraseña con surrogates sueltos (`isWellFormed`) responden `400 VALIDATION_ERROR`: hoy el nombre se guarda alterado y dos contraseñas distintas pueden quedar iguales.
5. **Nombres invisibles.** Nombre y apellido necesitan al menos una letra o un número de cualquier alfabeto.

No se corrige: `Cache-Control: no-store` falta cuando falla la lectura del cuerpo. Esas respuestas no llevan datos de la persona.

Actualizá la entrada de T09 en `CHANGELOG.md` si corresponde.

## Tests

Las dos entradas patológicas (diacríticos alternados y agrupados) en registro e inicio de sesión, sin depender de tiempos ajustados: comprobá que no se normaliza, o usá un margen amplio. Surrogates sueltos en cada campo de texto de cada ruta, y nombres en alfabetos no latinos aceptados. También una contraseña válida de 128 puntos de código enviada descompuesta.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. Cada test nuevo falla si se quita su corrección.
