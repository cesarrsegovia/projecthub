# ADR-0006: Bloqueos por niveles

Estado: aceptado

## Contexto

Cada transacción que escribe en una organización bloqueaba su fila en exclusiva. Es correcto, pero pone en fila a todas las personas de la organización, y las tareas y comentarios se escriben mucho más que los roles.

## Decisión

Se bloquea de afuera hacia adentro: **organización, proyecto, equipo, tarea, comentario**. Cada nivel se bloquea en exclusiva (`FOR UPDATE`) si la operación lo cambia, y compartido (`FOR SHARE`) si solo necesita que no cambie.

| Operación | Organización | Proyecto | Equipo | Tarea |
|---|---|---|---|---|
| Datos, roles, membresías o invitaciones de la organización | Exclusivo | | | |
| Crear un equipo o un proyecto | Compartido | | | |
| Cambiar un equipo o sus integrantes | Compartido | | Exclusivo | |
| Cambiar el nombre de un equipo | Exclusivo | | Exclusivo | |
| Cambiar un proyecto, sus participantes o sus equipos | Compartido | Exclusivo | Compartido, si se asocia uno | |
| Crear una tarea | Compartido | Compartido | | |
| Cambiar una tarea o sus asignaciones | Compartido | Compartido | | Exclusivo |
| Comentar | Compartido | Compartido | | Compartido |

La baja de un miembro quita participantes, integrantes y asignaciones sin bloquear proyectos, equipos ni tareas: tiene la organización en exclusiva, y toda otra escritura necesita al menos el compartido.

Las cuentas se bloquean después de la organización. Eliminar una bloquea primero todas sus organizaciones, ordenadas por `id`, y después la cuenta, en exclusiva. Crear una organización y aceptar una invitación bloquean la cuenta con `FOR KEY SHARE`, para que nadie entre a una organización mientras su cuenta se elimina.

Después de cada bloqueo se releen, en otra sentencia, los permisos y el estado de ese nivel.

## Consecuencias

- Dos personas pueden escribir a la vez en tareas distintas. Un cambio de rol o un archivado espera a las escrituras en curso y frena las que lo necesitan.
- Una transacción nunca pasa un bloqueo de compartido a exclusivo: dos que lo hagan a la vez se bloquean entre sí. Pide desde el principio el que va a necesitar.
- El nombre de un equipo es único en la organización. Si dos equipos intercambian sus nombres a la vez, cada transacción espera en el índice único a la otra, aunque hayan bloqueado filas distintas. Por eso renombrar bloquea la organización en exclusiva, desde el principio y siempre que el pedido traiga `name`.
- Con escrituras muy seguidas, quien pide el exclusivo puede esperar más, porque los compartidos no hacen fila detrás de él. Las transacciones son cortas y el límite por sentencia acota la espera.
