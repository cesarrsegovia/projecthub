import { isActiveUser, type UserRecord } from './domain/user.policy.js';

export type IdentityPublicContract = UserRecord;
export { isActiveUser };
