# T24 — Correcciones de la revisión

Implementa: el mismo agente de T24 · Los archivos permitidos son los de [T24](T24-tareas.md)

1. Un test exige que todo lo que hace `TaskAccessService.lock()`, incluida la relectura de la tarea, use la conexión de la transacción. Hoy, quitar `manager` de esa relectura no hace fallar nada. Comprobalo rompiéndolo en una copia fuera del repositorio.
2. En `CHANGELOG.md`, la entrada de T24 dice que el orden por prioridad no se midió con muchas tareas. Ya se midió, con 120.000 tareas en la base y todo en memoria (mediana / p95): en un proyecto de 5.000, el listado tarda 5,7 / 8,3 ms y el tablero 7,0 / 10,7 ms; en uno de 20.000, 17,5 / 22,2 ms y 25,4 / 44,2 ms. Se decidió no agregar un índice: al tablero casi no lo mejora, porque igual cuenta cada columna entera.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `lint:boundaries` y `test/tasks.int-spec.ts` pasan.
