# T08 — Correcciones

Implementa: Opus 5.6 (Gemini sin cuota) · Depende de: T08 · En paralelo con: T09

Leé antes `docs/plan/reglas-comunes.md` y la especificación [T08](T08-correo.md).

## Archivos permitidos

`src/common/mail/**`, `src/common/background/**`, `test/mail.int-spec.ts`, `test/support/mailpit.ts` y `test/support/global-setup.ts`. No toques lo de T09.

## Cambios

1. **Plazo total de envío.** Los límites actuales solo cortan por inactividad: un servidor que contesta algo cada 4 segundos mantiene el envío abierto sin fin. `send` termina siempre en 8 segundos o menos, por debajo de los 10 del apagado, y al vencer cierra la conexión. Conservá los límites de 5 segundos por etapa. Verificá en el código de Nodemailer instalado si `signal` cierra el socket; si no, buscá otra forma.
2. **Tareas agregadas durante el apagado.** Nest ejecuta `beforeApplicationShutdown`, después cierra el servidor HTTP esperando las peticiones en curso, y por último `onApplicationShutdown`, donde TypeORM cierra la base. Hoy una petición en curso que llama a `run()` después de la primera espera pierde su tarea. Toda tarea agregada antes de que termine de cerrarse el servidor HTTP tiene que esperarse antes de cerrar la base y el transporte de correo.
   - La espera total sigue siendo de 10 segundos como máximo, contados desde la primera.
   - La opción preferida es esperar también en `onApplicationShutdown`, siempre que el orden entre módulos que aplica Nest garantice que ocurre antes del cierre de TypeORM. Comprobalo en el código de la versión instalada, no solo en una prueba. Si no lo garantiza, detenete e informá las alternativas.
   - Actualizá la especificación de este comportamiento en un comentario breve del servicio.
3. **TLS con credenciales.** Con `smtp:` y credenciales, exigí `STARTTLS` (`requireTLS`). Sin credenciales, como Mailpit, no se exige.
4. **Test del log de Nodemailer.** Nodemailer escribe con `console.log`, que Vitest intercepta: el espía sobre `process.stdout.write` no lo ve. Hacé que la comprobación también lo detecte y demostralo activando `logger` a mano.

Actualizá la entrada de T08 en `CHANGELOG.md`.

## Tests

- Un servidor que demora cada respuesta 4 segundos, y otro que manda una línea de continuación cada 4 segundos sin terminar: `send` falla dentro del plazo y el servidor ve cerrarse la conexión.
- Con la aplicación real: una petición en curso agrega una tarea que consulta la base después de iniciado el apagado, y la tarea termina bien.
- Credenciales con un servidor que no ofrece `STARTTLS`: falla sin enviar usuario ni contraseña.

Los tests lentos corren a la vez entre sí.

## Criterios de aceptación

ESLint y Prettier sobre los archivos de T08, `typecheck`, `test`, `test/mail.int-spec.ts`, `lint:boundaries`. Cada test nuevo falla si se quita su corrección. No ejecutes `build`: T09 corre a la vez.
