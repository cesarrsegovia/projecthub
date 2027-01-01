# ProjectHub — Procesos

## Estados de una invitación

```mermaid
stateDiagram-v2
    [*] --> PENDING: se invita
    PENDING --> PENDING: reenvío (nuevo token y expiración)
    PENDING --> ACCEPTED: acepta antes de expirar
    PENDING --> REJECTED: rechaza
    PENDING --> REVOKED: se cancela
    ACCEPTED --> [*]
    REJECTED --> [*]
    REVOKED --> [*]
```

## Baja de un miembro

```mermaid
sequenceDiagram
    actor A as Owner o Admin
    participant API
    participant DB as PostgreSQL
    A->>API: DELETE /organizations/:organizationId/members/:userId
    API->>API: valida membresía activa y permiso del actor
    API->>DB: BEGIN
    API->>DB: bloquea la organización (FOR UPDATE)
    alt es el último Owner activo
        API->>DB: ROLLBACK
        API-->>A: 409 Conflict
    else
        API->>DB: borra asignaciones, membresías de equipo y de proyecto
        API->>DB: revoca las invitaciones pendientes que respalda (RN-13)
        API->>DB: membresía pasa a REVOKED
        API->>DB: inserta en activity_logs
        API->>DB: COMMIT
        API-->>A: 204 No Content
    end
```

Salir de la organización (`POST /organizations/:organizationId/leave`) sigue el mismo proceso sobre uno mismo. A diferencia de la baja, se permite con la organización archivada, salvo al último Owner.
