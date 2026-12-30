export interface UserRecord {
  readonly id: string;
}

export function isActiveUser(user: UserRecord): boolean {
  return user.id.length > 0;
}
