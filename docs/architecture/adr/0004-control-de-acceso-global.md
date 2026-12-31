# ADR-0004: Control de acceso global

Estado: aceptado

## Contexto

Casi todas las rutas necesitan sesión y membresía activa. Si cada módulo activara el control, un olvido expondría datos, y `activity`, `tasks` y `dashboard` tendrían que depender de `organizations`; en `activity` se formaría un ciclo.

## Decisión

- El guard de sesión (de `identity`) y el de organización (de `organizations`) se registran una sola vez, en `app.module`, en ese orden.
- Toda ruta exige sesión, salvo las marcadas como públicas de forma explícita.
- Toda ruta con `:organizationId` exige una membresía ACTIVE en esa organización; si no la hay, responde `404`.
- Los decoradores y los tipos del contexto (usuario, organización, rol) viven en `common`, sin importar módulos.
- Aceptar o rechazar una invitación exige sesión pero no lleva `:organizationId`, porque quien la recibe todavía no es miembro. La autorizan el token y que el email de la sesión coincida con el invitado.
- El rol de organización requerido se declara con un decorador. El guard evalúa en orden: membresía (`404`), rol (`403`) y organización archivada en una escritura (`409`).
- El guard decide con lo que lee al empezar. Los casos de uso que escriben bloquean la organización y vuelven a comprobar lo mismo dentro de la transacción: a quien pierde el rol en ese instante no se le guarda el cambio. El acceso a un proyecto lo decide la política de `projects`.
- `activity` expone la consulta por organización. La consulta por proyecto se expone desde `projects`.
- El email de una cuenta no se verifica por ahora. Las invitaciones recibidas no se muestran solo porque coincide el email: hace falta el token enviado a esa casilla. No hay lista de invitaciones recibidas.

## Consecuencias

- Un endpoint nuevo nace protegido.
- `app.module` es el único lugar que conoce ambos guards.
- Hace falta un test que recorra las rutas registradas y falle si alguna pública no está en una lista esperada, o si una ruta sin `:organizationId` no está en la lista esperada de rutas que solo piden sesión (perfil, crear y listar mis organizaciones, aceptar y rechazar una invitación).
