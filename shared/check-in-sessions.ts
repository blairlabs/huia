import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { CHECK_IN_SESSION_NAME_MAX_CHARS, MAX_CHECK_IN_SESSIONS } from "@/shared/limits";
import { randomToken } from "@/shared/random-token";
import type { CheckInFilter, SessionCheckInFilter } from "@/shared/table-page";

export const DEFAULT_CHECK_IN_SESSION_NAME = "Session 1";

export const CHECK_IN_SESSION_ID_PREFIX = "s_";

export const CHECK_IN_SESSION_LIMIT_MESSAGE = `An event can have at most ${MAX_CHECK_IN_SESSIONS} check-in sessions`;

export const checkInSessionNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a session name")
  .max(
    CHECK_IN_SESSION_NAME_MAX_CHARS,
    `Session name must be ${CHECK_IN_SESSION_NAME_MAX_CHARS} characters or fewer`,
  );

export const createCheckInSessionArgs = z.object({
  eventId: zid("events"),
  name: checkInSessionNameSchema.optional(),
});

export const renameCheckInSessionArgs = z.object({
  eventId: zid("events"),
  sessionId: z.string().min(1),
  name: checkInSessionNameSchema,
});

export type CheckInSession = {
  readonly id: string;
  readonly name: string;
  readonly checkedInCount: number;
  readonly deletingAt?: number;
};

export type TicketCheckInEntry = {
  readonly at: number;
  readonly by?: string;
};

export type TicketCheckIns = Readonly<Record<string, TicketCheckInEntry>>;

export type SessionCheckInRule = {
  readonly sessionId: string;
  readonly status: CheckInFilter;
};

export function createCheckInSessionId(): string {
  return `${CHECK_IN_SESSION_ID_PREFIX}${randomToken(9)}`;
}

export type EventCheckInSessions = {
  checkInSessions: CheckInSession[];
  activeCheckInSessionId: string;
};

export function createDefaultCheckInSessions(): EventCheckInSessions {
  const id = createCheckInSessionId();

  return {
    checkInSessions: [{ id, name: DEFAULT_CHECK_IN_SESSION_NAME, checkedInCount: 0 }],
    activeCheckInSessionId: id,
  };
}

export function isCheckInSessionDeleting(
  session: Pick<CheckInSession, "id" | "deletingAt">,
): boolean {
  return session.deletingAt !== undefined;
}

export function checkInSessionLabel(
  session: Pick<CheckInSession, "id" | "name" | "deletingAt">,
): string {
  return isCheckInSessionDeleting(session) ? `${session.name} (deleting)` : session.name;
}

export function liveCheckInSessions<T extends Pick<CheckInSession, "id" | "deletingAt">>(
  sessions: readonly T[],
): T[] {
  return sessions.filter((session) => session.deletingAt === undefined);
}

export function isMultiSessionEvent(event: {
  readonly checkInSessions: readonly CheckInSession[];
}): boolean {
  return event.checkInSessions.length > 1;
}

export function findCheckInSession<T extends Pick<CheckInSession, "id">>(
  sessions: readonly T[],
  sessionId: string,
): T | undefined {
  return sessions.find((session) => session.id === sessionId);
}

export function getActiveCheckInSession<T extends Pick<CheckInSession, "id">>(event: {
  readonly checkInSessions: readonly T[];
  readonly activeCheckInSessionId: string;
}): T {
  const active = findCheckInSession(event.checkInSessions, event.activeCheckInSessionId);

  if (!active) throw new Error("Event active check-in session not found");

  return active;
}

export function normalizeCheckInSessionName(name: string): string {
  return name.trim().toLowerCase();
}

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

export function isTicketCheckedInForSession(
  checkIns: TicketCheckIns | undefined,
  sessionId: string,
): boolean {
  return checkIns !== undefined && Object.hasOwn(checkIns, sessionId);
}

export function ticketCheckInForSession<T extends TicketCheckInEntry>(
  checkIns: Readonly<Record<string, T>> | undefined,
  sessionId: string,
): T | null {
  if (!checkIns || !Object.hasOwn(checkIns, sessionId)) return null;

  return checkIns[sessionId] ?? null;
}

export function hasAnyTicketCheckIn(checkIns: TicketCheckIns | undefined): boolean {
  return checkIns !== undefined && Object.keys(checkIns).length > 0;
}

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

export function normalizeSessionCheckInFilter(
  sessions: readonly Pick<CheckInSession, "id">[],
  filter: SessionCheckInFilter | undefined,
): SessionCheckInFilter | undefined {
  const rules = activeSessionCheckInRules(sessions, filter);

  if (rules.length === 0) return undefined;

  return Object.fromEntries(rules.map((rule) => [rule.sessionId, rule.status]));
}

export function matchesSessionCheckInRules(
  checkIns: TicketCheckIns | undefined,
  rules: readonly SessionCheckInRule[],
): boolean {
  return rules.every((rule) => {
    const checkedIn = isTicketCheckedInForSession(checkIns, rule.sessionId);

    return rule.status === "checked-in" ? checkedIn : !checkedIn;
  });
}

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
