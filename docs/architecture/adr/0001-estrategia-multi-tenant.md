# ADR-0001: Estrategia multi-tenant

Estado: aceptado

## Contexto

Varias organizaciones usan la misma plataforma y ninguna puede ver ni modificar datos de otra. Un usuario puede pertenecer a varias.

## Decisión

Una base PostgreSQL y un esquema compartidos, con `organization_id` en toda tabla del tenant.

- FK compuestas `(organization_id, id)` para impedir relaciones cruzadas.
- La organización activa viaja en cada request (`/organizations/:organizationId/...`) y el backend la valida contra una membresía activa. No requiere volver a iniciar sesión.
- Toda consulta del tenant filtra por `organization_id`. Hay dos excepciones: listar mis organizaciones filtra por usuario, y buscar una invitación por su enlace filtra por el hash del token, porque la organización todavía no se conoce.

## Alternativas

| Opción | Por qué no ahora |
|---|---|
| Un esquema por organización | Las migraciones se multiplican por cada cliente |
| Una base por organización | Costo y operación desproporcionados para el MVP |
| Filtrar solo en la aplicación | Un `WHERE` olvidado o un ID cruzado rompe el aislamiento |

## Consecuencias

- `organization_id` se repite en tablas hijas a cambio de integridad.
- Las FK no impiden leer datos ajenos: eso depende del filtro y la autorización. Se necesitan tests E2E de aislamiento.
- Row-Level Security queda como segunda capa para una etapa posterior.
