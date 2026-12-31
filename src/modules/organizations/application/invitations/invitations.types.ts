import type { InvitationRole } from '../../domain/invitation-role.js';

/**
 * An invitation without an answer, as the organization sees it. The token is
 * never part of it: only the email has it.
 */
export interface PendingInvitation {
  readonly id: string;
  readonly email: string;
  readonly role: InvitationRole;
  readonly invitedByUserId: string;
  readonly expiresAt: Date;
  /** It is still pending, and can be sent again. */
  readonly expired: boolean;
  readonly createdAt: Date;
}

/** What someone with the link sees before answering. */
export interface InvitationPreview {
  readonly organizationName: string;
  readonly inviterName: string;
  readonly role: InvitationRole;
  readonly email: string;
  readonly expiresAt: Date;
}
