# T07 — Correcciones

Implementa: Gemini Neon · Depende de: T07

Leé antes `docs/plan/reglas-comunes.md` y la especificación [T07](T07-base-identidad.md).

## Archivos permitidos

`src/common/config/env.validation.ts`, `src/common/config/env.validation.spec.ts` y `test/identity-persistence.int-spec.ts`.

## Cambios

1. `SMTP_URL` se rechaza si tiene ruta (salvo `/`), query o fragmento. Hoy `smtp://user:12/34@host` pasa la validación y Nodemailer se conecta a otro servidor.
2. `APP_URL` se rechaza si el texto recibido tiene una ruta, aunque `URL` la reduzca a `/`: `https://a.example/x/..`, `https://a.example/.` y `https://a.example/%2e`. También sin las dos barras (`https:a.example`) y con comodín (`https://*.a.example`). Se aceptan una barra final y mayúsculas en el esquema o el host.
3. `DATABASE_URL` vuelve a la validación anterior a T07: quitá el rechazo de espacios, que no estaba pedido.
4. El test que revierte y reaplica la migración no puede depender de que sea la última. Usá una base propia dentro del contenedor de los tests: aplicá todas, revertí todas, comprobá que no queden tablas de identidad y volvé a aplicarlas. Eliminá esa base al terminar, también si el test falla.

Cada cambio de los puntos 1 y 2 lleva casos aceptados y rechazados. Si al hacerlo podés simplificar los validadores sin cambiar nada más, hacelo.

Actualizá la entrada de T07 en `CHANGELOG.md` solo si algo de lo que dice deja de ser cierto.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries` y `build` pasan. Los tests nuevos fallan si se quita la corrección: demostralo y restaurá el código.
