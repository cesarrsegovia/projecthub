# T12 — Refactorización de la fase 1

Implementa: Opus 5.6 (agente nuevo, sin código previo en la fase) · Revisan: dos agentes que no implementaron · No se paraleliza

Leé antes `docs/plan/reglas-comunes.md`, la regla 8 de `docs/forma-de-trabajo.md`, `docs/architecture/`, `CHANGELOG.md` y las especificaciones T07 a T11 con sus correcciones. Muchas líneas que parecen raras están por un error ya encontrado: buscá ahí el motivo antes de simplificar.

## Objetivo

Que `identity`, el primer módulo de negocio, sirva de modelo para los siete que faltan: simple, claro y sin repetición, sin cambiar lo que hace.

## Archivos permitidos

`src/**`, `test/**`, las configuraciones de Vitest, ESLint y TypeScript, y `package.json` (solo `scripts`). `CHANGELOG.md`, solo para tu entrada.

## Cómo trabajar

1. Ejecutá todos los comandos de aceptación antes de tocar nada y anotá el resultado, incluida la cantidad de tests.
2. Leé todo el código de la fase, no solo los candidatos.
3. Hacé cambios chicos y volvé a ejecutar los tests que correspondan después de cada grupo.
4. Cada cambio necesita un motivo concreto: duplicación, complejidad innecesaria, nombre confuso, código sin uso o responsabilidades mezcladas. Lo que está bien no se toca. Terminar con pocos cambios es un resultado válido.

## Candidatos

Son observaciones, no órdenes. Verificá cada una y descartá las que no se sostengan, explicando por qué:

- `src/common/config/env.validation.ts`: 360 líneas; las variables obligatorias en producción repiten la misma estructura.
- `src/common/mail/mail.options.ts` vuelve a validar lo que ya validó la configuración, y `mailer.service.ts` valida otra vez `MAIL_FROM`.
- `src/modules/identity/persistence/users.repository.ts`: tres consultas de bloqueo y tres de lectura muy parecidas.
- Las consultas usan SQL escrito a mano y las entidades de TypeORM solo sirven para el esquema. No lo cambies: informá si te parece un buen modelo para los módulos que siguen, con ventajas y costos.
- Funciones o tipos exportados que solo usan los tests, o nadie.
- `test/password.int-spec.ts` pasa las 1000 líneas, y `mail`, `auth` y `access` son largos: revisá si mezclan temas o repiten preparación.
- Ayudas de `test/support/` que se superponen.

## Correcciones incluidas

Son las únicas excepciones a no cambiar el comportamiento. Hacelas primero, con su test:

1. `MAIL_FROM` se valida al arrancar con la misma regla que usa `Mailer`. Hoy `ñandú@dominio` pasa la configuración y falla después con un error suelto. Ubicá la regla donde `config` y `mail` puedan usarla sin formar un ciclo.
2. El test de `PATCH /me` comprueba que `updated_at` avance: hoy acepta la fecha anterior.

## Lo que no puede cambiar

- Respuestas HTTP, códigos de error, formato y campos de los logs, variables de entorno, rutas, tablas, migración, cookies, textos de los correos, límites y tiempos.
- Protecciones ya verificadas: el orden de los bloqueos, la comprobación del hash dentro de la transacción, Argon2 fuera de ella, un hash por inicio fallido, el largo acotado antes de normalizar, el email comprobado como ASCII antes de `isEmail`, la doble espera del apagado, los módulos que no pueden ser globales y los límites entre módulos.
- Los tests: podés moverlos, dividirlos o quitar duplicación en la preparación, pero no eliminar casos ni aflojar comprobaciones. Si un caso solo probaba código que quitaste por falta de uso, justificalo en el informe.
- Los comentarios que explican un motivo no evidente, mientras siga vigente.

## Fuera de alcance

Funciones nuevas, dependencias, cambios en `docs/` y `README.md`, y abstracciones pensadas para fases futuras. Si encontrás un error, no lo corrijas: informalo aparte, con la forma de reproducirlo.

## Criterios de aceptación

1. Terminan con código 0: `lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build`.
2. La cantidad de tests no baja, salvo los casos justificados.
3. La aplicación compilada arranca en modo producción contra un PostgreSQL temporal, y funcionan registro, inicio, perfil y cierre de sesión.
4. No quedan procesos, contenedores ni archivos temporales tuyos.

## Informe final

Además de lo que piden las reglas comunes: una tabla con cada cambio y su motivo, los candidatos descartados con su razón, los errores encontrados y la cantidad de tests antes y después.
