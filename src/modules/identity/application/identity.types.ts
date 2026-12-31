export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

export interface StartedSession {
  readonly profile: UserProfile;
  /** Only for the cookie: the database keeps its hash. */
  readonly sessionToken: string;
}
