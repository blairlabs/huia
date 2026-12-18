import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { shouldNeverHappen } from "@/shared/defects";
import { CHECK_IN_SESSION_NAME_MAX_CHARS, MAX_CHECK_IN_SESSIONS } from "@/shared/limits";
import { randomToken } from "@/shared/random-token";
import type { CheckInFilter, SessionCheckInFilter } from "@/shared/table-page";

/** Name of the first Check-in session on a new Event. */
export const DEFAULT_CHECK_IN_SESSION_NAME = "Session 1";

/** Keeps generated session IDs from starting with `_` or `$` when used as Convex record keys. */
export const CHECK_IN_SESSION_ID_PREFIX = "s_";

/** Error message for the Event-wide creation cap, which counts sessions still being deleted. */
export const CHECK_IN_SESSION_LIMIT_MESSAGE = `An event can have at most ${MAX_CHECK_IN_SESSIONS} check-in sessions`;

/** Trims the name and bounds its length to 1–`CHECK_IN_SESSION_NAME_MAX_CHARS` Unicode code points; uniqueness is checked separately. */
export const checkInSessionNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a session name")
  .max(
    CHECK_IN_SESSION_NAME_MAX_CHARS,
    `Session name must be ${CHECK_IN_SESSION_NAME_MAX_CHARS} characters or fewer`,
  );

/** Creation input; omit `name` to number from the stored session count plus one. Blank names are invalid. */
export const createCheckInSessionArgs = z.object({
  eventId: zid("events"),
  name: checkInSessionNameSchema.optional(),
});

/** Rename input only. The mutation checks permissions, session ownership and deletion state, and name uniqueness. */
export const renameCheckInSessionArgs = z.object({
  eventId: zid("events"),
  sessionId: z.string(),
  name: checkInSessionNameSchema,
});

/**
 * An Event's attendance slot with its own Check-in count, not the Event-wide unique count.
 * `deletingAt` is a Unix timestamp in milliseconds, present while deletion is in progress.
 */
export type CheckInSession = {
  readonly id: string;
  readonly name: string;
  readonly checkedInCount: number;
  readonly deletingAt?: number;
};

/** Check-in time in Unix milliseconds. The acting Membership ID is optional here but required on stored Ticket entries. */
export type TicketCheckInEntry = {
  readonly at: number;
  readonly by?: string;
};

/** One Ticket's Check-ins keyed by session ID; an absent key means not checked in. */
export type TicketCheckIns = Readonly<Record<string, TicketCheckInEntry>>;

/** One session's required Check-in status, combined with other rules using AND. */
export type SessionCheckInRule = {
  readonly sessionId: string;
  readonly status: CheckInFilter;
};

/** Generates a random ID that can also be used as a Convex record key. */
export function createCheckInSessionId(): string {
  return `${CHECK_IN_SESSION_ID_PREFIX}${randomToken(9)}`;
}

/** An Event's ordered sessions and the ID of the session selected Event-wide. */
export type EventCheckInSessions = {
  checkInSessions: CheckInSession[];
  activeCheckInSessionId: string;
};

/** Starts a new Event with one active session, a fresh ID and zero Check-ins. */
export function createDefaultCheckInSessions(): EventCheckInSessions {
  const id = createCheckInSessionId();

  return {
    checkInSessions: [{ id, name: DEFAULT_CHECK_IN_SESSION_NAME, checkedInCount: 0 }],
    activeCheckInSessionId: id,
  };
}

/** Treats any defined `deletingAt` as in progress; the timestamp's age does not matter. */
export function isCheckInSessionDeleting(
  session: Pick<CheckInSession, "id" | "deletingAt">,
): boolean {
  return session.deletingAt !== undefined;
}

/** Appends “(deleting)” to the display label without changing the stored name. */
export function checkInSessionLabel(
  session: Pick<CheckInSession, "id" | "name" | "deletingAt">,
): string {
  return isCheckInSessionDeleting(session) ? `${session.name} (deleting)` : session.name;
}

/** Excludes sessions being deleted, preserving the supplied order. */
export function liveCheckInSessions<T extends Pick<CheckInSession, "id" | "deletingAt">>(
  sessions: readonly T[],
): T[] {
  return sessions.filter((session) => session.deletingAt === undefined);
}

/** Reports whether the Event has more than one session, including any being deleted. */
export function isMultiSessionEvent(event: {
  readonly checkInSessions: readonly CheckInSession[];
}): boolean {
  return event.checkInSessions.length > 1;
}

/** Looks up an ID without excluding deleting sessions; returns `undefined` if absent. */
export function findCheckInSession<T extends Pick<CheckInSession, "id">>(
  sessions: readonly T[],
  sessionId: string,
): T | undefined {
  return sessions.find((session) => session.id === sessionId);
}

/**
 * Resolves the stored active ID without checking whether the session is live.
 *
 * @throws {Error} If no session has the stored active ID.
 */
export function getActiveCheckInSession<T extends Pick<CheckInSession, "id">>(event: {
  readonly checkInSessions: readonly T[];
  readonly activeCheckInSessionId: string;
}): T {
  const active = findCheckInSession(event.checkInSessions, event.activeCheckInSessionId);

  if (!active) shouldNeverHappen("Event active check-in session not found");

  return active;
}

/** Makes a comparison key by trimming and lowercasing, not a name for display. */
export function normalizeCheckInSessionName(name: string): string {
  return name.trim().toLowerCase();
}

/** Compares trimmed, lowercased names without locale collation, optionally skipping the session being renamed. */
export function hasDuplicateCheckInSessionName(
  sessions: readonly Pick<CheckInSession, "id" | "name">[],
  candidateName: string,
  excludeSessionId?: string,
): boolean {
  const normalized = normalizeCheckInSessionName(candidateName);

  return sessions.some(
    (session) =>
      session.id !== excludeSessionId && normalizeCheckInSessionName(session.name) === normalized,
  );
}

/** Starts `Session n` at the supplied session count plus one and skips names taken after normalisation. */
export function nextDefaultCheckInSessionName(
  sessions: readonly Pick<CheckInSession, "name">[],
): string {
  const taken = new Set(sessions.map((session) => normalizeCheckInSessionName(session.name)));

  let number = sessions.length + 1;

  while (taken.has(`session ${number}`)) {
    number += 1;
  }

  return `Session ${number}`;
}

/** Checks for an own entry at the session ID; an absent Check-in map counts as unchecked. */
export function isTicketCheckedInForSession(
  checkIns: TicketCheckIns | undefined,
  sessionId: string,
): boolean {
  return checkIns !== undefined && Object.hasOwn(checkIns, sessionId);
}

/** Reads the Ticket's own entry for the session, or `null` when none is recorded. */
export function ticketCheckInForSession<T extends TicketCheckInEntry>(
  checkIns: Readonly<Record<string, T>> | undefined,
  sessionId: string,
): T | null {
  if (!checkIns || !Object.hasOwn(checkIns, sessionId)) return null;

  return checkIns[sessionId] ?? null;
}

/** Tests for any recorded Check-in without checking whether its session is still live. */
export function hasAnyTicketCheckIn(checkIns: TicketCheckIns | undefined): boolean {
  return checkIns !== undefined && Object.keys(checkIns).length > 0;
}

/**
 * Returns the earliest recorded Unix timestamp in milliseconds, or `null` if none qualify.
 * Omit `validSessionIds` to consider every entry; an empty set considers none.
 */
export function earliestTicketCheckInAt(
  checkIns: TicketCheckIns | undefined,
  validSessionIds?: ReadonlySet<string>,
): number | null {
  if (!checkIns) return null;

  let earliest: number | null = null;

  for (const [sessionId, entry] of Object.entries(checkIns)) {
    if (validSessionIds && !validSessionIds.has(sessionId)) continue;

    if (earliest === null || entry.at < earliest) earliest = entry.at;
  }

  return earliest;
}

/** Builds rules in supplied session order, ignoring unknown filter IDs but not checking session liveness. */
export function activeSessionCheckInRules(
  sessions: readonly Pick<CheckInSession, "id">[],
  filter: SessionCheckInFilter | undefined,
): SessionCheckInRule[] {
  if (!filter) return [];

  const rules: SessionCheckInRule[] = [];

  for (const session of sessions) {
    if (!Object.hasOwn(filter, session.id)) continue;

    const status = filter[session.id];

    if (status) rules.push({ sessionId: session.id, status });
  }

  return rules;
}

/** Prunes filter entries outside the supplied sessions; returns `undefined` when no rules remain. */
export function normalizeSessionCheckInFilter(
  sessions: readonly Pick<CheckInSession, "id">[],
  filter: SessionCheckInFilter | undefined,
): SessionCheckInFilter | undefined {
  const rules = activeSessionCheckInRules(sessions, filter);

  if (rules.length === 0) return undefined;

  return Object.fromEntries(rules.map((rule) => [rule.sessionId, rule.status]));
}

/** Requires every rule to match; an empty rule list accepts every Ticket. */
export function matchesSessionCheckInRules(
  checkIns: TicketCheckIns | undefined,
  rules: readonly SessionCheckInRule[],
): boolean {
  return rules.every((rule) => {
    const checkedIn = isTicketCheckedInForSession(checkIns, rule.sessionId);

    return rule.status === "checked-in" ? checkedIn : !checkedIn;
  });
}

/**
 * Diffs two snapshots, not a partial update: omitting a previously checked session emits `false`.
 * Retains changed IDs from either snapshot even if they are not in the supplied sessions.
 * Returns `undefined` if nothing changed; the diff does not validate whether updates can be applied.
 */
export function diffSessionCheckIns(
  sessions: readonly Pick<CheckInSession, "id">[],
  initial: Readonly<Record<string, boolean | undefined>>,
  submitted: Readonly<Record<string, boolean | undefined>>,
): Record<string, boolean> | undefined {
  const sessionIds = new Set([
    ...Object.keys(initial),
    ...Object.keys(submitted),
    ...sessions.map((session) => session.id),
  ]);

  const changes: Record<string, boolean> = {};

  for (const sessionId of sessionIds) {
    const before = initial[sessionId] ?? false;
    const after = submitted[sessionId] ?? false;

    if (after !== before) changes[sessionId] = after;
  }

  return Object.keys(changes).length > 0 ? changes : undefined;
}
