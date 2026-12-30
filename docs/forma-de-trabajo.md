# Forma de trabajo

| Rol | Modelo | Responsabilidad |
|---|---|---|
| Coordinador | Opus 5.6 | Planifica con Cesar, escribe especificaciones y documentación. No escribe ni ejecuta código |
| Implementador, tareas complejas o largas | Gemini Carbon | Código y tests según la especificación |
| Implementador, tareas cortas o livianas | Gemini Neon | Código y tests según la especificación |
| Revisor 1 | Gemini Neon | Prueba la tarea terminada |
| Revisor 2 | Sonnet 5.6 | Revisa la tarea terminada |
| Consulta de decisiones | Gemini Carbon | Contrasta ideas con el coordinador |

## Reglas

1. Ninguna tarea empieza sin especificación: objetivo, contexto, archivos permitidos, criterios de aceptación, tests y fuera de alcance.
2. Las tareas que no comparten archivos van en paralelo sobre el mismo directorio, cada una limitada a los archivos de su especificación. Si dos tareas comparten archivos (incluidos `package.json` y el lockfile), van una después de la otra. La excepción es `CHANGELOG.md`, con el cuidado que indica la regla 12 de las [reglas comunes](plan/reglas-comunes.md).
3. Toda tarea terminada pasa por los dos revisores. Las correcciones las hacen subagentes.
4. Cesar decide qué se integra. Cada implementador deja una síntesis de su trabajo en `CHANGELOG.md`.
5. Si el coordinador consulta a Carbon, le cuenta a Cesar el contexto completo, lo discutido y lo decidido.
6. Si un modelo no está disponible, no se reemplaza sin consultar.
7. **Solo Cesar hace commits y push.** Ni el coordinador ni los subagentes ejecutan `git commit`, `git push`, `merge`, `rebase` ni nada que cree o reescriba historial. Toda especificación debe incluir esta prohibición. Los cambios quedan en el directorio de trabajo para que Cesar los revise, y el coordinador le sugiere el mensaje de commit.
