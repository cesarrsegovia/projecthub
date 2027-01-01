# T22 — Correcciones

Implementa: Opus 5.6 · Depende de: revisión de T22

Valen las reglas de [T22](T22-proyectos.md). Archivos permitidos: los de T22, `src/common/validation/**`, `src/modules/activity/domain/activity-record.ts` y los tests que se indican.

1. **Rutas que esquivan el control.** El test automático falla si una ruta registrada bajo `/projects/` tiene como segmento siguiente un parámetro o comodín que no sea `:projectId`. El test que lee las rutas de Express sigue cubriendo `RouterModule`; un comentario en el chequeo de arranque dice que no se admite para estas rutas.
2. **Modo de bloqueo por acción.** `ProjectAccessService.lock()` no compila con una acción que cambia el proyecto, sus participantes o sus equipos y modo compartido, ni con una de tareas o comentarios y modo exclusivo. Si el modo se deduce siempre de la acción, es preferible que deje de ser un parámetro.
3. **Test:** un Lead que envía `visibility` con el valor actual junto con otros campos recibe `200` y se guardan.
4. **Test:** mientras una escritura espera el bloqueo de la organización, la fila del proyecto sigue libre. Falla si se invierte el orden.
5. **`common/validation`:** la regla de nombre visible acepta un máximo opcional, 100 por defecto, para el título de una tarea (200).
6. **`common/validation`:** un texto con carácter nulo o mal formado se rechaza con un mensaje propio, no con el de la longitud.
7. Reajustar el comentario largo de `activity-record.ts`.
8. `created_at` de un proyecto se asigna con `clock_timestamp()`, con su test: un alta que esperó un bloqueo no queda fechada antes de esa espera.

## Criterios de aceptación

Los de T22, con la integración completa. Cada test nuevo se comprueba rompiendo en una copia lo que dice cubrir.
