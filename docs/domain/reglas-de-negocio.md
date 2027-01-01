# ProjectHub — Reglas de negocio

| ID | Regla |
|---|---|
| RN-01 | Un usuario puede pertenecer a varias organizaciones |
| RN-02 | Cada organización no archivada tiene al menos un Owner activo. "Activo" se refiere a su membresía: cuando se puedan desactivar cuentas, habrá que decidir qué pasa si la del último Owner se desactiva |
| RN-03 | Un usuario solo accede a recursos de organizaciones donde tiene una membresía activa |
| RN-04 | Un proyecto pertenece a una única organización |
| RN-05 | Un equipo pertenece a una única organización |
| RN-06 | Una tarea pertenece a un proyecto |
| RN-07 | Los participantes de un proyecto son miembros de su organización |
| RN-08 | Las organizaciones no se eliminan: se archivan ([ADR-0002](../architecture/adr/0002-politica-de-borrado.md)) |
| RN-09 | Las invitaciones son de un solo uso, seguras y con vencimiento; hay una sola pendiente por email y organización |
| RN-10 | Los cambios de roles y permisos quedan en el registro de actividad |
| RN-11 | Un proyecto público lo ven todos los miembros activos; uno privado, sus participantes, Owner, Admin y quienes indica RN-12. Ver no implica modificar |
| RN-12 | Los integrantes de un equipo no archivado asociado a un proyecto privado pueden verlo, solo lectura |
| RN-13 | Una invitación pendiente se revoca si quien la respalda deja de poder emitirla, por un cambio de rol o una baja. La respalda quien la creó o, si se reenvió, quien la reenvió último |
| RN-14 | Solo tienen tareas asignadas los participantes Lead o Contributor de su proyecto. Quien sale del proyecto o pasa a Viewer pierde sus asignaciones en la misma operación |

El detalle por rol está en la [matriz de permisos](permisos.md).
