import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  paginate,
  type Page,
  type PageRequest,
  type PositionedRow,
} from '../../../common/pagination/index.js';
import type {
  InvitationPreview,
  PendingInvitation,
} from '../application/invitations/invitations.types.js';
import type { InvitationRole } from '../domain/invitation-role.js';
import type { InvitationStatus } from './invitation.entity.js';

const PENDING_INVITATION_COLUMNS = `
         i."id",
         i."invited_email" AS "email",
         i."role",
         i."invited_by_user_id" AS "invitedByUserId",
         i."expires_at" AS "expiresAt",
         i."expires_at" <= now() AS "expired",
         i."created_at" AS "createdAt"`;

// Not `now()`, the time when the transaction began: it may have been waiting.
const CAN_BE_ANSWERED = `i."status" = 'PENDING' AND i."expires_at" > clock_timestamp()`;

const NEW_EXPIRATION = `now() + interval '7 days'`;

export interface NewInvitation {
  readonly organizationId: string;
  readonly email: string;
  readonly role: InvitationRole;
  readonly invitedByUserId: string;
  readonly tokenHash: string;
}

export interface InvitationRoleAndStatus {
  readonly role: InvitationRole;
  readonly status: InvitationStatus;
}

/** One that can be answered. */
export interface ReceivedInvitation {
  readonly id: string;
  readonly email: string;
  readonly role: InvitationRole;
}

export type RevokedInvitation = Pick<ReceivedInvitation, 'id' | 'role'>;

export interface InvitationToPreview extends Omit<
  InvitationPreview,
  'inviterName'
> {
  readonly invitedByUserId: string;
  readonly isOrganizationArchived: boolean;
}

/**
 * Every date comes from the clock of the database, never from the API's. The
 * caller must lock the organization before any method that receives a
 * `manager`.
 */
@Injectable()
export class InvitationsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Returns `undefined` if the organization has another pending invitation for
   * that email, expired or not.
   */
  async insertIfNonePending(
    manager: EntityManager,
    invitation: NewInvitation,
  ): Promise<PendingInvitation | undefined> {
    const [created] = await manager.query<PendingInvitation[]>(
      `INSERT INTO "invitations" AS i
         ("organization_id", "invited_email", "role", "invited_by_user_id", "token_hash", "status", "expires_at")
       VALUES ($1, $2, $3, $4, $5, 'PENDING', ${NEW_EXPIRATION})
       ON CONFLICT ("organization_id", lower("invited_email")) WHERE "status" = 'PENDING' DO NOTHING
       RETURNING ${PENDING_INVITATION_COLUMNS}`,
      [
        invitation.organizationId,
        invitation.email,
        invitation.role,
        invitation.invitedByUserId,
        invitation.tokenHash,
      ],
    );
    return created;
  }

  /** From the newest to the oldest, including the expired ones. */
  async listPending(
    organizationId: string,
    page: PageRequest,
  ): Promise<Page<PendingInvitation>> {
    const pagination = paginate({
      dateColumn: 'i."created_at"',
      idColumn: 'i."id"',
      direction: 'DESC',
      page,
      parameters: [organizationId],
    });
    const rows = await this.dataSource.query<
      Array<PendingInvitation & PositionedRow>
    >(
      `SELECT ${PENDING_INVITATION_COLUMNS},
         ${pagination.positionColumns}
       FROM "invitations" i
       WHERE i."organization_id" = $1
         AND i."status" = 'PENDING'
         AND ${pagination.conditionOrderAndLimit}`,
      pagination.parameters,
    );
    return pagination.toPage(rows);
  }

  /** `undefined` if it does not exist or belongs to another organization. */
  async findRoleAndStatus(
    manager: EntityManager,
    organizationId: string,
    invitationId: string,
  ): Promise<InvitationRoleAndStatus | undefined> {
    const [invitation] = await manager.query<InvitationRoleAndStatus[]>(
      `SELECT "role", "status"
       FROM "invitations"
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, invitationId],
    );
    return invitation;
  }

  /** `undefined` if the token does not give the right to answer. */
  async findToPreview(
    tokenHash: string,
  ): Promise<InvitationToPreview | undefined> {
    const [invitation] = await this.dataSource.query<InvitationToPreview[]>(
      `SELECT
         o."name" AS "organizationName",
         o."archived_at" IS NOT NULL AS "isOrganizationArchived",
         i."invited_by_user_id" AS "invitedByUserId",
         i."role",
         i."invited_email" AS "email",
         i."expires_at" AS "expiresAt"
       FROM "invitations" i
       JOIN "organizations" o ON o."id" = i."organization_id"
       WHERE i."token_hash" = $1 AND ${CAN_BE_ANSWERED}`,
      [tokenHash],
    );
    return invitation;
  }

  /**
   * Only to know which organization to lock, so this one does not need it.
   * Whether the invitation can be answered is for `lockReceived()` to tell.
   */
  async findOrganizationId(
    manager: EntityManager,
    tokenHash: string,
  ): Promise<string | undefined> {
    const [invitation] = await manager.query<Array<{ organizationId: string }>>(
      `SELECT "organization_id" AS "organizationId"
       FROM "invitations"
       WHERE "token_hash" = $1`,
      [tokenHash],
    );
    return invitation?.organizationId;
  }

  /** `undefined` if the token does not give the right to answer, or not now. */
  async lockReceived(
    manager: EntityManager,
    organizationId: string,
    tokenHash: string,
  ): Promise<ReceivedInvitation | undefined> {
    const [invitation] = await manager.query<ReceivedInvitation[]>(
      `SELECT i."id", i."invited_email" AS "email", i."role"
       FROM "invitations" i
       WHERE i."organization_id" = $1
         AND i."token_hash" = $2
         AND ${CAN_BE_ANSWERED}
       FOR UPDATE`,
      [organizationId, tokenHash],
    );
    return invitation;
  }

  /** The caller must have locked the invitation. */
  async accept(
    manager: EntityManager,
    organizationId: string,
    invitationId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "invitations" SET "status" = 'ACCEPTED', "accepted_at" = clock_timestamp()
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, invitationId],
    );
  }

  /** The caller must have locked the invitation. */
  async reject(
    manager: EntityManager,
    organizationId: string,
    invitationId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "invitations" SET "status" = 'REJECTED'
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, invitationId],
    );
  }

  /**
   * The previous token stops working, and `renewedByUserId` backs the
   * invitation from now on. The caller must have checked that it is pending.
   */
  async renew(
    manager: EntityManager,
    organizationId: string,
    invitationId: string,
    tokenHash: string,
    renewedByUserId: string,
  ): Promise<PendingInvitation> {
    const [[renewed]] = await manager.query<[[PendingInvitation], number]>(
      `UPDATE "invitations" i
       SET "token_hash" = $3,
           "expires_at" = ${NEW_EXPIRATION},
           "invited_by_user_id" = $4
       WHERE i."organization_id" = $1 AND i."id" = $2
       RETURNING ${PENDING_INVITATION_COLUMNS}`,
      [organizationId, invitationId, tokenHash, renewedByUserId],
    );
    return renewed;
  }

  /** The caller must have checked that the invitation is pending. */
  async revoke(
    manager: EntityManager,
    organizationId: string,
    invitationId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "invitations" SET "status" = 'REVOKED'
       WHERE "organization_id" = $1 AND "id" = $2`,
      [organizationId, invitationId],
    );
  }

  /**
   * The pending ones, also expired because they could be sent again, that the
   * user backs for any of those roles.
   */
  async revokeBackedBy(
    manager: EntityManager,
    organizationId: string,
    backerUserId: string,
    roles: readonly InvitationRole[],
  ): Promise<RevokedInvitation[]> {
    const [revoked] = await manager.query<[RevokedInvitation[], number]>(
      `UPDATE "invitations" SET "status" = 'REVOKED'
       WHERE "organization_id" = $1
         AND "invited_by_user_id" = $2
         AND "role" = ANY($3::text[])
         AND "status" = 'PENDING'
       RETURNING "id", "role"`,
      [organizationId, backerUserId, roles],
    );
    return revoked;
  }

  /**
   * The organizations that have invited that email, whatever became of the
   * invitation. Only to know which ones to lock, so this one does not need it.
   */
  async findOrganizationIdsByEmail(
    manager: EntityManager,
    normalizedEmail: string,
  ): Promise<string[]> {
    const organizations = await manager.query<
      Array<{ organizationId: string }>
    >(
      `SELECT DISTINCT "organization_id" AS "organizationId"
       FROM "invitations"
       WHERE lower("invited_email") = $1`,
      [normalizedEmail],
    );
    return organizations.map(({ organizationId }) => organizationId);
  }

  /** The pending ones for that email, also expired. */
  async revokeSentTo(
    manager: EntityManager,
    organizationIds: readonly string[],
    normalizedEmail: string,
  ): Promise<Array<RevokedInvitation & { readonly organizationId: string }>> {
    const [revoked] = await manager.query<
      [Array<RevokedInvitation & { organizationId: string }>, number]
    >(
      `UPDATE "invitations" SET "status" = 'REVOKED'
       WHERE "organization_id" = ANY($1::uuid[])
         AND lower("invited_email") = $2
         AND "status" = 'PENDING'
       RETURNING "id", "role", "organization_id" AS "organizationId"`,
      [organizationIds, normalizedEmail],
    );
    return revoked;
  }

  /** Whatever their status. */
  async replaceEmail(
    manager: EntityManager,
    organizationIds: readonly string[],
    normalizedEmail: string,
    replacement: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE "invitations" SET "invited_email" = $3
       WHERE "organization_id" = ANY($1::uuid[])
         AND lower("invited_email") = $2`,
      [organizationIds, normalizedEmail, replacement],
    );
  }
}
