import type { DataSource } from 'typeorm';

/** The saved activity of every organization, in order, without ids or dates. */
export function readActivity(
  dataSource: DataSource,
): Promise<Array<Record<string, unknown>>> {
  return dataSource.query(
    `SELECT "organization_id", "actor_user_id", "action", "resource_type", "resource_id", "metadata"
     FROM "activity_logs" ORDER BY "created_at"`,
  );
}

/** The saved activity, in order, also with its project. Without ids or dates. */
export function readProjectActivity(dataSource: DataSource): Promise<
  Array<{
    readonly organizationId: string;
    readonly projectId: string | null;
    readonly resourceId: string;
    readonly resourceType: string;
    readonly actorUserId: string | null;
    readonly action: string;
    readonly metadata: unknown;
  }>
> {
  return dataSource.query(
    `SELECT "organization_id" AS "organizationId",
       "project_id" AS "projectId", "resource_id" AS "resourceId",
       "resource_type" AS "resourceType", "actor_user_id" AS "actorUserId",
       "action", "metadata"
     FROM "activity_logs" ORDER BY "created_at"`,
  );
}
