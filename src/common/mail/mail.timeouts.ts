export const MAIL_CONNECTION_TIMEOUT_MS = 5_000;
export const MAIL_GREETING_TIMEOUT_MS = 5_000;
export const MAIL_SOCKET_TIMEOUT_MS = 5_000;
export const MAIL_DNS_TIMEOUT_MS = 5_000;

// The limits above restart with every reply, so this one bounds the whole send.
// With the time a server has to close its side, it must stay at 8 seconds: less
// than the shutdown waits for background tasks.
export const MAIL_SEND_TIMEOUT_MS = 7_500;
export const MAIL_CLOSE_TIMEOUT_MS = 500;
