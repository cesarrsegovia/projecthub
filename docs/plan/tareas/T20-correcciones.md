# T20 — Correcciones

Implementa: Sonnet 5.6 · Depende de: revisión de T20

Valen los archivos permitidos y las reglas de [T20](T20-base-trabajo.md). Sin cambios de comportamiento.

1. `src/modules/organizations/index.ts` exporta también los tipos que devuelven o piden sus servicios públicos: membresía, perfil, organización de un miembro y modo de bloqueo. Sin eso, `teams` y `projects` no pueden nombrarlos.
2. Quitar el reexport sin uso de `OrganizationLockMode` en `organization-access.service.ts`.
3. `member-profiles.service.ts`: la comprobación "un miembro sin usuario" queda en un solo lugar.
4. `organizations.repository.ts`: el comentario de `lock()` explica a quién espera cada modo.
5. `organization-access.int-spec.ts`: los nombres de los casos parametrizados de bloqueo se leen bien (hoy muestran `NaN`).
6. `work-persistence.int-spec.ts`: los rechazos de asignaciones comprueban qué restricción los produjo, y se agrega el caso de asignar a una persona de otra organización.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `lint:boundaries`, `test:boundaries`, `build` y los tests de integración de los archivos afectados pasan.
