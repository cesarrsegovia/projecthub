# Forma de trabajo

| Rol | Modelo | Responsabilidad |
|---|---|---|
| Coordinador | Opus 5.6 | Planifica con Cesar, escribe especificaciones y documentación. No escribe ni ejecuta código |
| Implementador, tareas complejas o largas | Gemini Carbon | Código y tests según la especificación |
| Implementador, tareas cortas o livianas | Gemini Neon | Código y tests según la especificación |
| Revisor 1 | Gemini Neon | Prueba la tarea terminada |
| Revisor 2 | Sonnet 5.6 | Revisa la tarea terminada |
| Consulta de decisiones | Gemini Carbon | Contrasta ideas con el coordinador |

**Desde el 31/12/2026 no se usa Gemini, hasta que Cesar avise.** Lo reemplazan Opus 5.6 en las tareas complejas o largas y Sonnet 5.6 en las livianas. Revisan un agente de cada uno, distintos del que implementó.

## Reglas

1. Ninguna tarea empieza sin especificación: objetivo, contexto, archivos permitidos, criterios de aceptación, tests y fuera de alcance.
2. Las tareas que no comparten archivos van en paralelo sobre el mismo directorio, cada una limitada a los archivos de su especificación. Si dos tareas comparten archivos (incluidos `package.json` y el lockfile), van una después de la otra. La excepción es `CHANGELOG.md`, con el cuidado que indica la regla 12 de las [reglas comunes](plan/reglas-comunes.md).
3. Toda tarea terminada pasa por los dos revisores. Las correcciones las hacen subagentes.
4. Cesar decide qué se integra. Cada implementador deja una síntesis de su trabajo en `CHANGELOG.md`.
5. Si el coordinador consulta a Carbon, le cuenta a Cesar el contexto completo, lo discutido y lo decidido.
6. Si un modelo alcanza su cuota, el trabajo no se frena: el coordinador lo reemplaza por otro de características similares, sin consultar, y le avisa a Cesar. Tareas complejas o largas, Opus 5.6; tareas livianas, el que el coordinador elija. Cuando la cuota vuelve, se retoma el reparto de la tabla. Quien revisa no es el mismo agente que implementó.
7. **Solo Cesar hace commits y push.** Ni el coordinador ni los subagentes ejecutan `git commit`, `git push`, `merge`, `rebase` ni nada que cree o reescriba historial. Toda especificación debe incluir esta prohibición. Los cambios quedan en el directorio de trabajo para que Cesar los revise, y el coordinador le sugiere el mensaje de commit.
8. **Cada fase cierra con una refactorización.** Un agente nuevo, que no haya implementado nada en esa fase, repasa todo el código aplicado y refactoriza donde haga falta. El coordinador elige el modelo según el tamaño y la complejidad de la fase.
   - No cambia el comportamiento ni agrega funciones: los tests existentes deben seguir pasando sin debilitarse. Si encuentra un error, lo informa aparte.
   - Cada cambio necesita un motivo concreto: duplicación, complejidad innecesaria, nombres confusos, código sin uso o responsabilidades mezcladas. Si algo está bien, no se toca.
   - Pasa por los dos revisores, como cualquier tarea.
