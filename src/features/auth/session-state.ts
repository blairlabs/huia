import type { Session } from "@/features/auth/oidc";

export type RefreshUnavailableReason = "no_refresh_token" | "transient";

export type AuthSessionState =
  | { readonly kind: "booting"; readonly epoch: number }
  | { readonly kind: "anonymous"; readonly epoch: number }
  | {
      readonly kind: "pkce-pending";
      readonly epoch: number;
      readonly session: Session | null;
    }
  | { readonly kind: "authenticated"; readonly epoch: number; readonly session: Session }
  | { readonly kind: "refreshing"; readonly epoch: number; readonly session: Session }
  | { readonly kind: "expired"; readonly epoch: number; readonly session: Session }
  | {
      readonly kind: "rejected";
      readonly epoch: number;
      readonly session: Session | null;
      readonly message: string | null;
    };

export type AuthSessionEvent =
  | { readonly type: "session-restored"; readonly session: Session | null }
  | { readonly type: "sign-in-started" }
  | { readonly type: "callback-started" }
  | { readonly type: "callback-succeeded"; readonly session: Session }
  | { readonly type: "callback-failed"; readonly message: string }
  | { readonly type: "refresh-started"; readonly epoch: number }
  | { readonly type: "refresh-succeeded"; readonly epoch: number; readonly session: Session }
  | { readonly type: "refresh-rejected"; readonly epoch: number }
  | {
      readonly type: "refresh-unavailable";
      readonly epoch: number;
      readonly reason: RefreshUnavailableReason;
      readonly expired: boolean;
    }
  | { readonly type: "signed-out" };

export const initialAuthSessionState: AuthSessionState = { kind: "booting", epoch: 0 };

export function sessionOf(state: AuthSessionState): Session | null {
  switch (state.kind) {
    case "booting":
    case "anonymous":
      return null;
    case "pkce-pending":
    case "rejected":
      return state.session;
    case "authenticated":
    case "refreshing":
    case "expired":
      return state.session;
  }
}

function pkcePending(state: AuthSessionState): AuthSessionState {
  return { kind: "pkce-pending", epoch: state.epoch, session: sessionOf(state) };
}

function refreshingFrom(state: AuthSessionState): AuthSessionState {
  const session = sessionOf(state);

  return session ? { kind: "refreshing", epoch: state.epoch, session } : state;
}

function isCurrentRefresh(
  state: AuthSessionState,
  epoch: number,
): state is Extract<AuthSessionState, { kind: "refreshing" }> {
  return state.kind === "refreshing" && state.epoch === epoch;
}

export function transitionAuthSession(
  state: AuthSessionState,
  event: AuthSessionEvent,
): AuthSessionState {
  switch (event.type) {
    case "session-restored":
      if (state.kind !== "booting") return state;

      return event.session
        ? { kind: "authenticated", epoch: state.epoch, session: event.session }
        : { kind: "anonymous", epoch: state.epoch };

    case "sign-in-started":
      if (state.kind === "booting" || state.kind === "pkce-pending") return state;

      return pkcePending(state);

    case "callback-started":
      if (state.kind === "booting" || state.kind === "pkce-pending") return state;

      return pkcePending(state);

    case "callback-succeeded":
      return { kind: "authenticated", epoch: state.epoch + 1, session: event.session };

    case "callback-failed":
      return {
        kind: "rejected",
        epoch: state.epoch,
        session: sessionOf(state),
        message: event.message,
      };

    case "refresh-started":
      if (state.epoch !== event.epoch) return state;

      if (state.kind === "refreshing") return state;

      return refreshingFrom(state);

    case "refresh-succeeded":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      return { kind: "authenticated", epoch: state.epoch, session: event.session };

    case "refresh-rejected":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      return { kind: "rejected", epoch: state.epoch, session: null, message: null };

    case "refresh-unavailable":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      if (!event.expired) {
        return { kind: "authenticated", epoch: state.epoch, session: state.session };
      }

      if (event.reason === "no_refresh_token") {
        return { kind: "anonymous", epoch: state.epoch };
      }

      return { kind: "expired", epoch: state.epoch, session: state.session };

    case "signed-out":
      return { kind: "anonymous", epoch: state.epoch + 1 };
  }
}
