# T31 — Refactorización de cierre de la fase 4

Implementa: Opus 5.6, un agente que no haya participado en la fase · Depende de: T28 a T30 · En paralelo: nada

Leé antes `docs/plan/reglas-comunes.md`, `docs/forma-de-trabajo.md` (regla 8), `docs/architecture/modulos.md`, todos los ADR, `docs/domain/permisos.md` y `docs/domain/reglas-de-negocio.md`.

## Archivos permitidos

`src/**`, `test/**` y `CHANGELOG.md`. Las migraciones publicadas no se tocan.

## Requisitos

1. Repasar todo el código de la fase: `offboarding`, `dashboard`, los cambios en `identity`, `organizations`, `teams`, `projects`, `tasks`, `activity` y `common`, y sus tests. También las correcciones de T28 a T30, que no tuvieron otra ronda de revisión.
2. Como es la última fase funcional, mirar además si los ocho módulos siguen los mismos criterios de estructura, nombres, errores y textos de Swagger. Solo se corrige lo que confunda a quien lee.
3. Refactorizar donde mejore de verdad: duplicación, nombres, responsabilidades mezcladas, código o exportaciones sin uso, comentarios que ya no son ciertos. Cada cambio lleva su motivo en el informe. El comportamiento no cambia y los tests no se debilitan.
4. **Matriz de permisos cubierta.** Recorrer cada fila y cada regla de `permisos.md`, y cada regla RN-01 a RN-14, e indicar qué test la comprueba. Agregar los que falten. El informe incluye esa tabla completa.
5. Comprobar que ninguna transacción use una segunda conexión. `countOtherConnections()`, hoy en `test/support/offboarding.ts`, repite un control escrito en los tests de asignaciones, participantes y equipos de proyecto: que los cuatro compartan uno solo, en un archivo de soporte propio.
6. **Test inestable.** En `test/organizations-persistence.int-spec.ts`, `ignores an explicit updated_at value…` falla a veces por 1 ms. Encontrar la causa y corregirla sin agregar esperas ni tolerancias arbitrarias. Buscar otros tests con el mismo problema. Demostrarlo con repeticiones.
7. Si aparece un error de comportamiento, se corrige con un test que falle antes. Si la corrección cambia una decisión documentada, informalo sin aplicarla.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. El informe lista lo cambiado con su motivo, lo que se decidió no tocar y la tabla del punto 4.

`test:integration` se corre en partes con `--shard`, dos a la vez como mucho: con más, Windows se queda sin puertos.

## Fuera de alcance

Funciones nuevas, dependencias nuevas, `docs/` y README, que actualiza el coordinador.
