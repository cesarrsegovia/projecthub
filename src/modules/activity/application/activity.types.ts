import type {
  ActivityAction,
  ActivityMetadata,
} from '../domain/activity-record.js';

export interface RecordActivityInput {
  readonly organizationId: string;
  readonly projectId?: string | null | undefined;
  readonly actorUserId: string | null;
  readonly action: ActivityAction;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly metadata?: ActivityMetadata | undefined;
}

/** A recorded entry, as it is read back. */
export interface ActivityEntry {
  readonly id: string;
  readonly projectId: string | null;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly actorUserId: string | null;
  readonly metadata: ActivityMetadata | null;
  readonly createdAt: Date;
}
