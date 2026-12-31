# T19 — Refactorización de cierre de la fase 2

Implementa: Opus 5.6, un agente que no haya implementado nada en la fase · Depende de: T13 a T18 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, la regla 8 de `docs/forma-de-trabajo.md`, `docs/architecture/modulos.md` y los ADR.

## Objetivo

Repasar todo el código de la fase 2 y refactorizar donde haga falta. `organizations` es el modelo para `teams`, `projects` y `tasks`: importa que sea claro y fácil de copiar.

## Archivos permitidos

`src/**` y `test/**`. La migración de T13 no se modifica si ya fue subida al repositorio.

## Requisitos

1. No cambia comportamiento, contratos ni mensajes. Si encontrás un error, informalo aparte.
2. Cada cambio tiene un motivo concreto: duplicación, complejidad innecesaria, nombres confusos, código sin uso o responsabilidades mezcladas. Lo que está bien no se toca.
3. Revisá en especial: que la decisión de acceso esté escrita una sola vez, que toda escritura del tenant use el bloqueo compartido, que toda consulta del tenant filtre por `organization_id`, y la preparación repetida entre tests, como el recorrido de páginas.
4. Los tests existentes siguen pasando sin debilitarse. Si se elimina alguno, se justifica.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. El informe enumera cada cambio con su motivo.

El README lo actualiza el coordinador.
