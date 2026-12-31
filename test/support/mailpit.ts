import { setTimeout as delay } from 'node:timers/promises';
import { inject } from 'vitest';

const DEFAULT_WAIT_TIMEOUT_MS = 5_000;
const DEFAULT_POLL_INTERVAL_MS = 100;
const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

interface MailpitAddressDto {
  Name: string;
  Address: string;
}

interface MailpitMessageSummaryDto {
  ID: string;
  To: MailpitAddressDto[] | null | undefined;
  Cc: MailpitAddressDto[] | null | undefined;
  Bcc: MailpitAddressDto[] | null | undefined;
}

interface MailpitSearchResponseDto {
  messages: MailpitMessageSummaryDto[] | null | undefined;
}

interface MailpitMessageDto {
  ID: string;
  From: MailpitAddressDto | null | undefined;
  To: MailpitAddressDto[] | null | undefined;
  Subject: string;
  Text: string;
  HTML: string;
}

interface MailpitAddress {
  name: string;
  address: string;
}

export interface MailpitMessage {
  id: string;
  from: MailpitAddress;
  to: MailpitAddress[];
  subject: string;
  text: string;
  html: string;
}

interface WaitForMessageOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
  predicate?: (message: MailpitMessage) => boolean;
}

function mapAddress(dto: MailpitAddressDto | null | undefined): MailpitAddress {
  return {
    name: dto?.Name ?? '',
    address: dto?.Address ?? '',
  };
}

function mapAddresses(
  dtos: MailpitAddressDto[] | null | undefined,
): MailpitAddress[] {
  return (dtos ?? []).map(mapAddress);
}

function mapMessage(dto: MailpitMessageDto): MailpitMessage {
  return {
    id: dto.ID,
    from: mapAddress(dto.From),
    to: mapAddresses(dto.To),
    subject: dto.Subject,
    text: dto.Text,
    html: dto.HTML,
  };
}

function hasRecipient(
  summary: MailpitMessageSummaryDto,
  normalizedRecipient: string,
): boolean {
  const allRecipients = [
    ...(summary.To ?? []),
    ...(summary.Cc ?? []),
    ...(summary.Bcc ?? []),
  ];
  return allRecipients.some(
    (entry) => entry.Address.toLowerCase() === normalizedRecipient,
  );
}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(Math.max(timeoutMs, 1)),
  });
  if (!response.ok) {
    throw new Error(
      `Mailpit request failed with status ${response.status} for ${url}`,
    );
  }
  return (await response.json()) as T;
}

async function findMessagesWithTimeout(
  recipient: string,
  requestTimeoutMs: number,
): Promise<MailpitMessage[]> {
  const baseUrl = inject('mailpitUrl').replace(/\/+$/, '');
  const normalizedRecipient = recipient.trim().toLowerCase();
  const query = `to:"${normalizedRecipient}"`;
  const searchUrl = `${baseUrl}/api/v1/search?query=${encodeURIComponent(query)}`;

  const searchResult = await fetchJson<MailpitSearchResponseDto>(
    searchUrl,
    requestTimeoutMs,
  );

  const matchingSummaries = (searchResult.messages ?? []).filter((summary) =>
    hasRecipient(summary, normalizedRecipient),
  );

  const details = await Promise.all(
    matchingSummaries.map((summary) =>
      fetchJson<MailpitMessageDto>(
        `${baseUrl}/api/v1/message/${encodeURIComponent(summary.ID)}`,
        requestTimeoutMs,
      ),
    ),
  );

  return details.map(mapMessage);
}

/** Finds all messages currently stored in Mailpit addressed to `recipient`. */
export async function findMessagesFor(
  recipient: string,
): Promise<MailpitMessage[]> {
  return findMessagesWithTimeout(recipient, DEFAULT_REQUEST_TIMEOUT_MS);
}

/** Polls Mailpit until a message for `recipient` arrives or `timeoutMs` elapses. */
export async function waitForMessageFor(
  recipient: string,
  options: WaitForMessageOptions = {},
): Promise<MailpitMessage> {
  const {
    timeoutMs = DEFAULT_WAIT_TIMEOUT_MS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    predicate,
  } = options;

  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      break;
    }

    let messages: MailpitMessage[];
    try {
      messages = await findMessagesWithTimeout(
        recipient,
        Math.min(remaining, DEFAULT_REQUEST_TIMEOUT_MS),
      );
    } catch (error: unknown) {
      if (Date.now() >= deadline) {
        break;
      }
      throw error;
    }

    const found =
      predicate === undefined
        ? messages[0]
        : messages.find((message) => predicate(message));
    if (found !== undefined) {
      return found;
    }

    const sleepMs = Math.min(pollIntervalMs, deadline - Date.now());
    if (sleepMs <= 0) {
      break;
    }
    await delay(sleepMs);
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for a Mailpit message for ${recipient}`,
  );
}
