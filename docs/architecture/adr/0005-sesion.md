# ADR-0005: Sesión en la base de datos

Estado: aceptado

## Contexto

El esquema inicial suponía un token de acceso corto y otro de renovación. La API es un monolito con una sola base y ya consulta la membresía en cada request.

## Decisión

La sesión es un código aleatorio de 256 bits que viaja en una cookie. La base guarda solo su hash SHA-256 y cada request la busca por esa clave única.

- Vence a los 7 días sin uso y a los 30 días de creada, lo que ocurra primero. Se renueva sola con el uso.
- La cookie es `HttpOnly`, `SameSite=Lax` y, en producción, `Secure` con prefijo `__Host-`.
- Toda escritura, pública o no, comprueba el origen: se acepta con `Sec-Fetch-Site: same-origin` o con `Origin` igual a `APP_URL`. Si no, `403`. `SameSite` solo no alcanza contra CSRF.

## Alternativas

| Opción | Por qué no ahora |
|---|---|
| JWT corto con token de renovación | Una sesión cerrada sigue sirviendo hasta que vence el JWT. Suma claves de firma, rotación y renovaciones simultáneas. Conviene cuando varios servicios validan sin compartir base |
| JWT consultando la base en cada request | Tiene el costo de ambas opciones y ninguna ventaja aquí |

## Consecuencias

- Cerrar sesión, recuperar la contraseña o desactivar una cuenta tiene efecto inmediato.
- Cada request con sesión hace una consulta más.
- El frontend tiene que compartir dominio registrable con la API, por ejemplo `app.` y `api.` del mismo dominio.
- Un cliente que no sea un navegador debe enviar `Origin` en las escrituras.
