import { describe, expect, it } from "vite-plus/test";
import {
  activeSessionCheckInRules,
  checkInSessionLabel,
  createCheckInSessionId,
  createDefaultCheckInSessions,
  diffSessionCheckIns,
  earliestTicketCheckInAt,
  getActiveCheckInSession,
  hasDuplicateCheckInSessionName,
  isCheckInSessionDeleting,
  isMultiSessionEvent,
  liveCheckInSessions,
  matchesSessionCheckInRules,
  nextDefaultCheckInSessionName,
  normalizeSessionCheckInFilter,
} from "@/shared/check-in-sessions";

describe("check-in sessions domain helpers", () => {
  it("generates Convex-safe session IDs that never start with _ or $", () => {
    for (let index = 0; index < 30; index += 1) {
      const id = createCheckInSessionId();

      expect(id.startsWith("s_")).toBe(true);
      expect(id.startsWith("$")).toBe(false);
      expect(id.startsWith("_")).toBe(false);
    }
  });

  it("initialises a single default Session 1 and marks it active", () => {
    const defaults = createDefaultCheckInSessions();

    expect(defaults.checkInSessions).toHaveLength(1);
    expect(defaults.checkInSessions[0]?.name).toBe("Session 1");
    expect(defaults.checkInSessions[0]?.checkedInCount).toBe(0);
    expect(defaults.activeCheckInSessionId).toBe(defaults.checkInSessions[0]?.id);
    expect(isMultiSessionEvent(defaults)).toBe(false);
  });

  it("computes the next unused default Session n name case-insensitively", () => {
    expect(nextDefaultCheckInSessionName([{ name: "Session 1" }])).toBe("Session 2");
    expect(nextDefaultCheckInSessionName([{ name: "Session 1" }, { name: "Session 2" }])).toBe(
      "Session 3",
    );
    expect(nextDefaultCheckInSessionName([{ name: "Session 1" }, { name: "session 3" }])).toBe(
      "Session 4",
    );
  });

  it("detects duplicate session names case-insensitively while ignoring excluded IDs", () => {
    const sessions = [
      { id: "s_1", name: "Morning" },
      { id: "s_2", name: "Evening" },
    ];

    expect(hasDuplicateCheckInSessionName(sessions, "  morning  ")).toBe(true);
    expect(hasDuplicateCheckInSessionName(sessions, "MORNING", "s_1")).toBe(false);
    expect(hasDuplicateCheckInSessionName(sessions, "Afternoon")).toBe(false);
  });

  it("finds the earliest check-in timestamp across valid sessions", () => {
    const checkIns = {
      s_deleted: { at: 500 },
      s_2: { at: 2_000 },
      s_1: { at: 1_000 },
    };

    expect(earliestTicketCheckInAt(checkIns)).toBe(500);
    expect(earliestTicketCheckInAt(checkIns, new Set(["s_1", "s_2"]))).toBe(1_000);
    expect(earliestTicketCheckInAt({})).toBeNull();
  });

  it("evaluates AND session filter rules and prunes unknown session IDs", () => {
    const sessions = [
      { id: "s_1", name: "Session 1", checkedInCount: 1 },
      { id: "s_2", name: "Session 2", checkedInCount: 1 },
    ];

    const normalized = normalizeSessionCheckInFilter(sessions, {
      s_1: "checked-in",
      s_2: "not-checked-in",
      s_deleted: "checked-in",
    });

    expect(normalized).toEqual({ s_1: "checked-in", s_2: "not-checked-in" });

    const rules = activeSessionCheckInRules(sessions, normalized);

    expect(matchesSessionCheckInRules({ s_1: { at: 1 } }, rules)).toBe(true);
    expect(matchesSessionCheckInRules({ s_1: { at: 1 }, s_2: { at: 2 } }, rules)).toBe(false);
    expect(matchesSessionCheckInRules({}, rules)).toBe(false);
  });

  it("filters live sessions and rejects missing active session IDs without fallback", () => {
    const live = { id: "s_1", name: "Session 1", checkedInCount: 1 };
    const deleting = { id: "s_2", name: "Session 2", checkedInCount: 2, deletingAt: 1234 };
    const sessions = [live, deleting];

    expect(isCheckInSessionDeleting(live)).toBe(false);
    expect(isCheckInSessionDeleting(deleting)).toBe(true);
    expect(checkInSessionLabel(live)).toBe("Session 1");
    expect(checkInSessionLabel(deleting)).toBe("Session 2 (deleting)");
    expect(liveCheckInSessions(sessions).map((session) => session.id)).toEqual(["s_1"]);
    expect(() =>
      getActiveCheckInSession({ checkInSessions: sessions, activeCheckInSessionId: "s_missing" }),
    ).toThrow("active check-in session not found");
  });

  it("diffs session check-ins cleanly across newly added and deleted sessions", () => {
    const sessions = [
      { id: "s_1", name: "Session 1", checkedInCount: 0 },
      { id: "s_2", name: "Session 2", checkedInCount: 0 },
    ];

    expect(
      diffSessionCheckIns(sessions, { s_1: false }, { s_1: false, s_2: false }),
    ).toBeUndefined();
    expect(diffSessionCheckIns(sessions, { s_1: false }, { s_1: false, s_2: true })).toEqual({
      s_2: true,
    });
    expect(
      diffSessionCheckIns(
        sessions,
        { s_1: false, s_deleted: true },
        { s_1: false, s_deleted: true },
      ),
    ).toBeUndefined();
    expect(
      diffSessionCheckIns(
        sessions,
        { s_1: false, s_deleted: true },
        { s_1: false, s_deleted: false },
      ),
    ).toEqual({ s_deleted: false });
  });
});
