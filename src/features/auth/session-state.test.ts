import { describe, expect, it } from "vite-plus/test";
import type { Session } from "@/features/auth/oidc";
import {
  initialAuthSessionState,
  sessionOf,
  transitionAuthSession,
  type AuthSessionEvent,
  type AuthSessionState,
} from "@/features/auth/session-state";

const SESSION: Session = {
  idToken: "id-token",
  refreshToken: "refresh-token",
  expiresAt: 1_000,
};

const NEXT_SESSION: Session = {
  idToken: "next-id-token",
  refreshToken: "next-refresh-token",
  expiresAt: 2_000,
};

const booting: AuthSessionState = initialAuthSessionState;
const anonymous: AuthSessionState = { kind: "anonymous", epoch: 0 };
const pkcePending: AuthSessionState = { kind: "pkce-pending", epoch: 0, session: null };
const authenticated: AuthSessionState = { kind: "authenticated", epoch: 0, session: SESSION };
const refreshing: AuthSessionState = { kind: "refreshing", epoch: 0, session: SESSION };
const expired: AuthSessionState = { kind: "expired", epoch: 0, session: SESSION };

const rejected: AuthSessionState = {
  kind: "rejected",
  epoch: 0,
  session: null,
  message: null,
};

const rejectedWithSession: AuthSessionState = {
  kind: "rejected",
  epoch: 0,
  session: SESSION,
  message: "Sign-in failed.",
};

function apply(state: AuthSessionState, event: AuthSessionEvent): AuthSessionState {
  return transitionAuthSession(state, event);
}

describe("session-restored", () => {
  it("becomes anonymous when storage holds no session", () => {
    expect(apply(booting, { type: "session-restored", session: null })).toEqual({
      kind: "anonymous",
      epoch: 0,
    });
  });

  it("becomes authenticated when storage holds a session", () => {
    expect(apply(booting, { type: "session-restored", session: SESSION })).toEqual({
      kind: "authenticated",
      epoch: 0,
      session: SESSION,
    });
  });

  it("does nothing once the session has already been restored", () => {
    expect(apply(anonymous, { type: "session-restored", session: SESSION })).toBe(anonymous);
    expect(apply(authenticated, { type: "session-restored", session: null })).toBe(authenticated);
  });
});

describe("sign-in-started", () => {
  it("waits for the callback without a session", () => {
    expect(apply(anonymous, { type: "sign-in-started" })).toEqual(pkcePending);
  });

  it("keeps an existing session while the issuer round trip runs", () => {
    expect(apply(authenticated, { type: "sign-in-started" })).toEqual({
      kind: "pkce-pending",
      epoch: 0,
      session: SESSION,
    });
  });

  it("keeps the session a rejection reported", () => {
    expect(apply(rejectedWithSession, { type: "sign-in-started" })).toEqual({
      kind: "pkce-pending",
      epoch: 0,
      session: SESSION,
    });
  });

  it("does nothing before storage has been read", () => {
    expect(apply(booting, { type: "sign-in-started" })).toBe(booting);
  });

  it("does nothing when a sign-in is already pending", () => {
    expect(apply(pkcePending, { type: "sign-in-started" })).toBe(pkcePending);
  });
});

describe("callback-started", () => {
  it("waits for the token exchange without a session", () => {
    expect(apply(anonymous, { type: "callback-started" })).toEqual(pkcePending);
  });

  it("keeps an existing session while the token exchange runs", () => {
    expect(apply(authenticated, { type: "callback-started" })).toEqual({
      kind: "pkce-pending",
      epoch: 0,
      session: SESSION,
    });
  });

  it("ignores a second exchange for the same callback", () => {
    expect(apply(pkcePending, { type: "callback-started" })).toBe(pkcePending);
  });

  it("does nothing before storage has been read", () => {
    expect(apply(booting, { type: "callback-started" })).toBe(booting);
  });
});

describe("callback-succeeded", () => {
  it("publishes the session and starts a new epoch", () => {
    expect(apply(pkcePending, { type: "callback-succeeded", session: SESSION })).toEqual({
      kind: "authenticated",
      epoch: 1,
      session: SESSION,
    });
  });

  it("replaces an existing session", () => {
    expect(apply(authenticated, { type: "callback-succeeded", session: NEXT_SESSION })).toEqual({
      kind: "authenticated",
      epoch: 1,
      session: NEXT_SESSION,
    });
  });

  it("recovers from a rejected session", () => {
    expect(apply(rejected, { type: "callback-succeeded", session: SESSION })).toEqual({
      kind: "authenticated",
      epoch: 1,
      session: SESSION,
    });
  });
});

describe("callback-failed", () => {
  it("rejects without a session", () => {
    expect(
      apply(pkcePending, { type: "callback-failed", message: "State did not match." }),
    ).toEqual({
      kind: "rejected",
      epoch: 0,
      session: null,
      message: "State did not match.",
    });
  });

  it("keeps an existing session instead of signing the admin out", () => {
    const next = apply(authenticated, { type: "callback-failed", message: "State did not match." });

    expect(next).toEqual({
      kind: "rejected",
      epoch: 0,
      session: SESSION,
      message: "State did not match.",
    });
    expect(sessionOf(next)).toBe(SESSION);
  });
});

describe("refresh-started", () => {
  it("marks a valid session as refreshing", () => {
    expect(apply(authenticated, { type: "refresh-started", epoch: 0 })).toEqual(refreshing);
  });

  it("retries with an expired session", () => {
    expect(apply(expired, { type: "refresh-started", epoch: 0 })).toEqual(refreshing);
  });

  it("keeps a single refresh in flight", () => {
    expect(apply(refreshing, { type: "refresh-started", epoch: 0 })).toBe(refreshing);
  });

  it("ignores a refresh from an earlier epoch", () => {
    expect(apply(authenticated, { type: "refresh-started", epoch: 4 })).toBe(authenticated);
  });

  it("does nothing without a session to refresh", () => {
    expect(apply(anonymous, { type: "refresh-started", epoch: 0 })).toBe(anonymous);
    expect(apply(pkcePending, { type: "refresh-started", epoch: 0 })).toBe(pkcePending);
  });

  it("refreshes a session kept through a pending or failed sign-in", () => {
    const pendingWithSession: AuthSessionState = {
      kind: "pkce-pending",
      epoch: 0,
      session: SESSION,
    };

    for (const state of [pendingWithSession, rejectedWithSession]) {
      const started = apply(state, { type: "refresh-started", epoch: 0 });

      expect(started).toEqual(refreshing);
      expect(
        apply(started, { type: "refresh-succeeded", epoch: 0, session: NEXT_SESSION }),
      ).toEqual({ kind: "authenticated", epoch: 0, session: NEXT_SESSION });
    }
  });
});

describe("refresh-succeeded", () => {
  it("publishes the refreshed session", () => {
    expect(
      apply(refreshing, { type: "refresh-succeeded", epoch: 0, session: NEXT_SESSION }),
    ).toEqual({
      kind: "authenticated",
      epoch: 0,
      session: NEXT_SESSION,
    });
  });

  it("ignores a result with no refresh in flight", () => {
    expect(
      apply(authenticated, { type: "refresh-succeeded", epoch: 0, session: NEXT_SESSION }),
    ).toBe(authenticated);
  });

  it("ignores a result from an earlier epoch", () => {
    expect(apply(refreshing, { type: "refresh-succeeded", epoch: 3, session: NEXT_SESSION })).toBe(
      refreshing,
    );
  });
});

describe("refresh-rejected", () => {
  it("drops the session the issuer rejected", () => {
    const next = apply(refreshing, { type: "refresh-rejected", epoch: 0 });

    expect(next).toEqual({
      kind: "rejected",
      epoch: 0,
      session: null,
      message: null,
    });
    expect(sessionOf(next)).toBeNull();
  });

  it("ignores a rejection from an earlier epoch", () => {
    expect(apply(refreshing, { type: "refresh-rejected", epoch: 3 })).toBe(refreshing);
  });
});

describe("refresh-unavailable", () => {
  it("keeps an unexpired session on a transient failure", () => {
    expect(
      apply(refreshing, {
        type: "refresh-unavailable",
        epoch: 0,
        reason: "transient",
        expired: false,
      }),
    ).toEqual(authenticated);
  });

  it("marks a session expired on a transient failure", () => {
    expect(
      apply(refreshing, {
        type: "refresh-unavailable",
        epoch: 0,
        reason: "transient",
        expired: true,
      }),
    ).toEqual(expired);
  });

  it("drops an expired session with no refresh token", () => {
    expect(
      apply(refreshing, {
        type: "refresh-unavailable",
        epoch: 0,
        reason: "no_refresh_token",
        expired: true,
      }),
    ).toEqual(anonymous);
  });

  it("keeps an unexpired session with no refresh token", () => {
    expect(
      apply(refreshing, {
        type: "refresh-unavailable",
        epoch: 0,
        reason: "no_refresh_token",
        expired: false,
      }),
    ).toEqual(authenticated);
  });

  it("ignores a result from an earlier epoch", () => {
    expect(
      apply(refreshing, {
        type: "refresh-unavailable",
        epoch: 3,
        reason: "transient",
        expired: true,
      }),
    ).toBe(refreshing);
  });
});

describe("signed-out", () => {
  it("clears the session and starts a new epoch", () => {
    expect(apply(authenticated, { type: "signed-out" })).toEqual({ kind: "anonymous", epoch: 1 });
  });

  it("cancels a refresh in flight", () => {
    expect(apply(refreshing, { type: "signed-out" })).toEqual({ kind: "anonymous", epoch: 1 });
  });

  it("clears a rejected session", () => {
    expect(apply(rejectedWithSession, { type: "signed-out" })).toEqual({
      kind: "anonymous",
      epoch: 1,
    });
  });

  it("does nothing when the admin is already signed out", () => {
    expect(apply({ kind: "anonymous", epoch: 2 }, { type: "signed-out" })).toEqual({
      kind: "anonymous",
      epoch: 3,
    });
  });
});

describe("session epoch", () => {
  it("discards a refresh that lands after sign-out", () => {
    const started = apply(authenticated, { type: "refresh-started", epoch: 0 });
    const signedOut = apply(started, { type: "signed-out" });

    expect(apply(signedOut, { type: "refresh-succeeded", epoch: 0, session: NEXT_SESSION })).toBe(
      signedOut,
    );
    expect(sessionOf(signedOut)).toBeNull();
  });

  it("discards a rejected refresh that lands after sign-out", () => {
    const started = apply(authenticated, { type: "refresh-started", epoch: 0 });
    const signedOut = apply(started, { type: "signed-out" });

    expect(apply(signedOut, { type: "refresh-rejected", epoch: 0 })).toBe(signedOut);
  });

  it("discards a refresh that lands after a callback replaced the session", () => {
    const started = apply(authenticated, { type: "refresh-started", epoch: 0 });
    const replaced = apply(started, { type: "callback-succeeded", session: NEXT_SESSION });

    expect(apply(replaced, { type: "refresh-succeeded", epoch: 0, session: SESSION })).toBe(
      replaced,
    );
  });

  it("keeps a callback session when an old refresh is rejected", () => {
    const started = apply(authenticated, { type: "refresh-started", epoch: 0 });
    const replaced = apply(started, { type: "callback-succeeded", session: NEXT_SESSION });

    expect(apply(replaced, { type: "refresh-rejected", epoch: 0 })).toBe(replaced);
    expect(sessionOf(replaced)).toBe(NEXT_SESSION);
  });
});

describe("sessionOf", () => {
  it("has no session while booting or anonymous", () => {
    expect(sessionOf(booting)).toBeNull();
    expect(sessionOf(anonymous)).toBeNull();
  });

  it("carries the session through a pending PKCE exchange", () => {
    expect(sessionOf(pkcePending)).toBeNull();
    expect(sessionOf({ kind: "pkce-pending", epoch: 0, session: SESSION })).toBe(SESSION);
  });

  it("has the session while it is valid, refreshing or expired", () => {
    expect(sessionOf(authenticated)).toBe(SESSION);
    expect(sessionOf(refreshing)).toBe(SESSION);
    expect(sessionOf(expired)).toBe(SESSION);
  });

  it("has no session after a refresh rejection", () => {
    expect(sessionOf(rejected)).toBeNull();
  });

  it("keeps the session a callback failure did not clear", () => {
    expect(sessionOf(rejectedWithSession)).toBe(SESSION);
  });
});
