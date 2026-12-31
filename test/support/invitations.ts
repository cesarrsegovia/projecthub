import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  generateSecretToken,
  hashSecretToken,
} from '../../src/common/tokens/index.js';
import type { MailpitMessage } from './mailpit.js';

const LINK_PATTERN =
  /^http:\/\/localhost:5173\/invitations#token=([A-Za-z0-9_-]{43})$/m;

export function readInvitationToken(message: MailpitMessage): string {
  const token = LINK_PATTERN.exec(message.text.replaceAll('\r\n', '\n'))?.[1];
  if (token === undefined) {
    throw new Error('The email has no invitation link');
  }
  return token;
}

export interface NewTestInvitation {
  readonly organizationId: string;
  readonly invitedByUserId: string;
  readonly to?: string | undefined;
  readonly role?: string | undefined;
  readonly status?: string | undefined;
  /** PostgreSQL dates. */
  readonly createdAt?: string | undefined;
  readonly expiresAt?: string | undefined;
}

/** Straight into the database, without an email. */
export async function insertInvitation(
  app: INestApplication,
  {
    organizationId,
    invitedByUserId,
    to = `${randomUUID()}@example.com`,
    role = 'MEMBER',
    status = 'PENDING',
    createdAt = 'now',
    expiresAt = 'tomorrow',
  }: NewTestInvitation,
): Promise<{ id: string; token: string }> {
  const token = generateSecretToken();
  const [{ id }] = await app.get(DataSource).query<[{ id: string }]>(
    `INSERT INTO "invitations"
       ("organization_id", "invited_email", "role", "token_hash", "invited_by_user_id",
        "status", "accepted_at", "created_at", "expires_at")
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'ACCEPTED' THEN now() END, $7, $8)
     RETURNING "id"`,
    [
      organizationId,
      to,
      role,
      hashSecretToken(token),
      invitedByUserId,
      status,
      createdAt,
      expiresAt,
    ],
  );
  return { id, token };
}
