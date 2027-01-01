# T29 — Eliminar mi cuenta

Implementa: Opus 5.6 · Depende de: T28 · En paralelo: no

Leé antes `docs/plan/reglas-comunes.md`, `docs/architecture/modulos.md` ("Eliminar mi cuenta"), `docs/domain/reglas-de-negocio.md`, los ADR-0002, ADR-0005 y ADR-0006, y la especificación T28.

## Archivos permitidos

- `src/modules/offboarding/**`, `test/account-deletion.int-spec.ts` y `test/support/offboarding.ts`.
- En `identity`, `organizations` y `activity`: solo lo que piden los requisitos, con sus tests.
- Una migración, para el índice del punto 7, y su entidad.
- Con ediciones puntuales: las tablas de rutas de `test/support/` y los tests que enumeran migraciones o índices.

## Requisitos

1. Rutas, en `offboarding`:

| Ruta | Resultado |
|---|---|
| `GET /me/deletion` | `200`: `canDelete` y `organizations`, con `id`, `name` y `outcome` de cada membresía activa. No cambia nada |
| `POST /me/deletion`, con `currentPassword` | `204`, y borra la cookie de sesión. Mismo límite de intentos que cambiar la contraseña |

2. `outcome` de cada organización. Es la misma función la que informa y la que decide al eliminar, y usa la misma consulta de Owners que `LastOwnerService`, para que RN-02 siga escrita una sola vez:

| Situación | `outcome` |
|---|---|
| No es la única Owner activa | `LEAVE` |
| Única Owner activa, con otros miembros activos, no archivada | `BLOCKED` |
| Único miembro activo, no archivada | `ARCHIVE`: se archiva. No se podrá restaurar |
| Única Owner activa, ya archivada, haya o no otros miembros | `LEAVE_WITHOUT_OWNER`: no se podrá restaurar |

`canDelete` es falso si alguna es `BLOCKED`. Swagger explica las consecuencias de cada valor.

3. Errores al eliminar, en orden: `400 VALIDATION_ERROR`, `400 INVALID_CURRENT_PASSWORD`; ya dentro de la transacción, `401` si la cuenta o la sesión dejaron de ser válidas, `400 INVALID_CURRENT_PASSWORD` si cambió la contraseña, `409 ACCOUNT_DELETION_CONFLICT` si se agotaron los reintentos del punto 5.4 y `409 ACCOUNT_DELETION_BLOCKED` si alguna organización es `BLOCKED`. Con cualquiera de ellos no cambió nada en ninguna.
4. La contraseña se verifica antes de abrir la transacción, porque Argon2 es lento. Dentro se comprueba que no cambiaron ni la cuenta, ni la contraseña, ni la sesión, como en `change-password.use-case.ts`. Reutilizá esa lógica, no la copies.
5. Una sola transacción, todo o nada:
   1. Busca las organizaciones afectadas: donde tiene membresía activa **y** donde hay invitaciones a su email, en cualquier estado.
   2. Las bloquea en exclusiva, ordenadas por `id`.
   3. Después bloquea el usuario (`FOR UPDATE`) y hace las comprobaciones del punto 4. El orden siempre es organización y después usuario.
   4. Vuelve a buscar las organizaciones. Si apareció una que no está bloqueada, **deshace y reintenta la transacción completa**: no la bloquea en ese momento, porque rompería el orden. Después de 3 intentos, `409 ACCOUNT_DELETION_CONFLICT`.
   5. Decide los `outcome` con lo que lee ahora. Si hay un bloqueo, termina sin escribir.
   6. En cada organización aplica la baja de T28. Cuando corresponde, también la archiva. `ArchiveOrganizationUseCase` no sirve aquí, porque abre su propia transacción y exige un Owner: su escritura y su registro pasan a un servicio que recibe el `manager`, y lo usan los dos.
   7. En las organizaciones bloqueadas, y solo en ellas, revoca las invitaciones pendientes que había recibido y reemplaza su email en todas, en cualquier estado.
   8. Cierra todas las sesiones, invalida los tokens de recuperación y anonimiza el usuario.
6. Datos anonimizados: nombre `Usuario`, apellido `eliminado`, sin contraseña, `status = ANONYMIZED` y `anonymized_at`. El email pasa a `deleted-<uuid>@deleted.invalid`, con un UUID **al azar, no el del usuario**: ese lo conocen sus compañeros, y alguien podría registrar antes esa dirección y trabar la eliminación. En las invitaciones se usa el mismo reemplazo. El email original queda libre para registrarse otra vez, como cuenta nueva y sin sus membresías anteriores.
7. Un índice en `invitations (lower(invited_email))`, para no recorrer la tabla. Migración nueva, con su `down`.
8. **Nadie puede entrar a una organización mientras su cuenta se elimina.** Crear una organización y aceptar una invitación hoy insertan la membresía sin bloquear el usuario: la FK espera a la eliminación y después la acepta, porque la fila sigue existiendo, y quedaría un miembro fantasma. `identity` ofrece "bloqueá este usuario si sigue activo" (`FOR KEY SHARE`, con `status = 'ACTIVE'`), y las dos operaciones lo llaman antes de insertar la membresía, después de bloquear la organización si la hay. Si ya no está activo, `401`, como una sesión cerrada.
9. Actividad, en cada organización y sin datos personales: lo mismo que registra T28. Solo `member.left` suma `reason: "account_deleted"`; los hechos de proyectos, equipos e invitaciones respaldadas conservan el motivo de T28. Además, `organization.archived` con `reason: "last_member_left"`; `invitation.revoked` con `reason: "invitee_account_deleted"` y actor nulo, porque quien se va puede no ser miembro de esa organización.
10. El email original no queda en ninguna tabla. Excepción aceptada: si otra organización invita a ese email mientras se elimina la cuenta, y lo confirma después de la segunda búsqueda, vale como una invitación hecha después de la eliminación. Queda pendiente para quien se registre con ese email, y no produce errores ni un miembro fantasma. Cubrila con un test. Las tareas y los comentarios se conservan y muestran el nombre fijo.

## Tests

- Cada `outcome`, en la consulta y al eliminar, y varias organizaciones con resultados distintos en una misma cuenta. Con una `BLOCKED`, ninguna cambia.
- Se busca el email y el nombre originales en todas las columnas de texto y `jsonb` de la base: no aparecen, salvo en el texto libre que escribieron las personas.
- Las sesiones de otros dispositivos, los enlaces de recuperación y el login anterior dejan de servir. Registrarse otra vez con ese email da una cuenta nueva, sin organizaciones ni invitaciones.
- Todo o nada: un fallo al anonimizar, que es el último paso, no cambia nada en ninguna organización.
- Concurrencia, con esperas reales y en los dos órdenes: eliminar la cuenta mientras se crea una organización, se acepta una invitación, se inicia sesión, se cambia la contraseña, otra persona la da de baja, el otro Owner sale, y dos eliminaciones a la vez de la misma cuenta y de dos Owners de las mismas organizaciones. Nunca queda una membresía activa de una cuenta anonimizada, ni una organización activa sin Owner, ni un interbloqueo, ni un `500`.
- El reintento del punto 5.4 y su límite.
- Nadie puede trabar la eliminación registrando direcciones `@deleted.invalid`.

## Criterios de aceptación

`lint`, `format:check`, `typecheck`, `test`, `test:integration`, `lint:boundaries`, `test:boundaries` y `build` pasan. La migración se aplica y se revierte. Las rutas figuran en Swagger. Sin dependencias nuevas.

`test:integration` es lento: partilo con `--shard` y corré las partes a la vez, sin omitir ninguna y sin sobrecargar la máquina.

## Fuera de alcance

Período de arrepentimiento, exportar los datos, aviso por correo, cuentas desactivadas, borrar comentarios y README.
