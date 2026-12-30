export interface DatabaseConnectionConfig {
  readonly schema: string;
}

export const DEFAULT_DATABASE_CONFIG: DatabaseConnectionConfig = {
  schema: 'public',
};
