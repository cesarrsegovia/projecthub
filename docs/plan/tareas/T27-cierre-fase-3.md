# T27 — Refactorización de cierre de la fase 3

Implementa: Opus 5.6, un agente que no haya participado en la fase · Depende de: T20 a T26 · En paralelo: nada

Leé antes `docs/plan/reglas-comunes.md`, `docs/forma-de-trabajo.md`, `docs/architecture/modulos.md`, todos los ADR, `docs/domain/permisos.md` y `docs/domain/reglas-de-negocio.md`.

## Archivos permitidos

`src/**`, `test/**` y `CHANGELOG.md`. Las migraciones no se tocan: ya están publicadas.

## Requisitos

1. Repasar todo el código de la fase: `teams`, `projects`, `tasks`, los cambios en `activity`, `organizations` y `common`, y sus tests. También las correcciones de T20 a T26, que no tuvieron otra ronda de revisión.
2. Refactorizar donde mejore de verdad: duplicación entre módulos, nombres, archivos con más de una responsabilidad, código o exportaciones sin uso, comentarios que ya no son ciertos. No refactorizar por gusto: cada cambio lleva su motivo en el informe.
3. El comportamiento no cambia, salvo el punto 4. Los tests existentes siguen pasando sin debilitarse. Un test solo cambia si su duplicación es lo que se corrige.
4. **Cuerpos que no son JSON.** Hoy, un `PATCH` con `Content-Type: text/plain` responde `200` sin guardar nada. En toda la API, un pedido con cuerpo cuyo tipo no sea JSON responde `415 UNSUPPORTED_MEDIA_TYPE`, con el formato de error común. Un pedido sin cuerpo no cambia. Se resuelve en un solo lugar, con tests. El orden respecto de la sesión y los permisos no debe revelar nada que hoy no se revele.
5. Comprobar que ninguna transacción use una segunda conexión: toda consulta hecha dentro de una va por su `manager`.
6. Si aparece un error de comportamiento, se corrige con un test que falle antes. Si la corrección cambia una decisión documentada, informalo sin aplicarla.

7. Pendientes de la revisión de T26:
   - Los archivos de comentarios de `tasks/application/` pasan a `application/comments/`, como ya están las asignaciones en `assignees/`.
   - `comments.controller.ts` usa los textos de `http/api-descriptions.ts` en vez de repetirlos.
   - Un test fija que editar y borrar un comentario bloquean la tarea en modo compartido. Hoy, cambiarlos a exclusivo no hace fallar nada.
8. En `CHANGELOG.md`, la entrada de T23 dice que nadie usa todavía el registro de retiros: lo usa T25. Corregir esa frase.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. El informe lista lo cambiado con su motivo, y lo que se decidió no tocar.

## Fuera de alcance

Funciones nuevas, dependencias nuevas, `docs/` y README, que actualiza el coordinador.
