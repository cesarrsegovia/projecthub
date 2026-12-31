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
