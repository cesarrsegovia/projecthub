# Reglas comunes para subagentes

1. **Git es de solo lectura.** Se permiten `git status`, `git diff` y `git log`. Prohibido `add`, `commit`, `push`, `stash`, `checkout`, `reset`, `merge`, `rebase` y cualquier otra orden que modifique el índice, el historial o descarte cambios.
2. Creá o modificá solo los archivos permitidos por tu especificación. Puede haber otros agentes trabajando en la misma carpeta: no toques, reviertas ni formatees lo suyo.
3. Si la especificación es ambigua, contradictoria o imposible, detenete e informalo. No improvises decisiones de diseño.
4. No instales dependencias salvo que tu especificación lo autorice. No instales nada global.
5. Consultá la documentación oficial de la versión instalada antes de usar una API que no conozcas bien.
6. Sin secretos reales en archivos. `.env` no se versiona; `.env.example` sí, con valores de ejemplo.
7. TypeScript estricto, sin `any` ni supresiones de lint sin justificar. Código e identificadores en inglés; documentación en español.
8. No desactives ni debilites tests, lint o reglas para que algo pase.
9. Entorno: Windows 11, Node 24, npm, Docker Desktop. Los scripts de npm deben funcionar en Windows y Linux.
10. Detené los procesos y contenedores que hayas iniciado. No toques otros, incluido el PostgreSQL del puerto 5432.
11. No lances otros subagentes.
12. **Al terminar, agregá tu entrada en `CHANGELOG.md`**, aunque no figure entre tus archivos permitidos. Otros agentes pueden estar escribiendo en él: releelo justo antes, insertá solo tu entrada con una edición puntual, comprobá que quedó y que no se perdió ninguna otra. Nunca lo reescribas completo. Seguí el formato que indica el propio archivo.
13. En los logs se registra el objeto de error, nunca `error.message` ni `error.stack` como texto: un texto ya armado no se puede sanear. Los hooks de cierre de Nest que usen la base capturan y registran sus propios errores, porque Nest registra el stack como texto. Los objetos van siempre bajo una clave (`{ user }`, no `user`): en la raíz se ignora su `toJSON` y saldrían campos que ocultan. Tampoco se copia el mensaje de un error dentro de otro: el original va en `cause`, donde sí se sanea.
14. Las consultas van en SQL a mano dentro de `persistence/`, con parámetros y un test de integración cada una ([ADR-0003](../architecture/adr/0003-orm.md)). Las fechas salen del reloj de la base.
15. Toda transacción que escribe en una organización, aunque solo registre actividad, bloquea primero la fila de la organización y después lo demás, en el orden y con el modo del [ADR-0006](../architecture/adr/0006-bloqueos-por-niveles.md). Otro orden, o pasar un bloqueo de compartido a exclusivo, produce interbloqueos.

## Informe final

- Archivos creados o modificados.
- Cada criterio de aceptación: cumplido o no, con el comando ejecutado y su resultado real.
- Desvíos, dudas y lo que no pudiste verificar.

## Reglas para revisores

- No modifiques archivos del proyecto, tampoco `CHANGELOG.md`. Reportá, no corrijas.
- Ejecutá vos los criterios de aceptación; no confíes en el informe del implementador.
- Buscá comportamientos que los tests no cubren.
- Cada hallazgo lleva archivo y línea, cómo reproducirlo y severidad: bloqueante, importante o menor. Si no hay hallazgos, decilo.
