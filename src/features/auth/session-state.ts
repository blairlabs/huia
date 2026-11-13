import type { Session } from "./oidc";

export type RefreshUnavailableReason = "no_refresh_token" | "transient";

export type AuthSessionState =
  | { readonly status: "booting"; readonly epoch: number }
  | { readonly status: "anonymous"; readonly epoch: number }
  | {
      readonly status: "pkce-pending";
      readonly epoch: number;
      readonly session: Session | null;
    }
  | { readonly status: "authenticated"; readonly epoch: number; readonly session: Session }
  | { readonly status: "refreshing"; readonly epoch: number; readonly session: Session }
  | { readonly status: "expired"; readonly epoch: number; readonly session: Session }
  | {
      readonly status: "rejected";
      readonly epoch: number;
      readonly session: Session | null;
      readonly message: string | null;
    };

export type AuthSessionEvent =
  | { readonly type: "restore"; readonly session: Session | null }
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

export const initialAuthSessionState: AuthSessionState = { status: "booting", epoch: 0 };

export function sessionOf(state: AuthSessionState): Session | null {
  switch (state.status) {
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
  return { status: "pkce-pending", epoch: state.epoch, session: sessionOf(state) };
}

function isCurrentRefresh(
  state: AuthSessionState,
  epoch: number,
): state is Extract<AuthSessionState, { status: "refreshing" }> {
  return state.status === "refreshing" && state.epoch === epoch;
}

export function transitionAuthSession(
  state: AuthSessionState,
  event: AuthSessionEvent,
): AuthSessionState {
  switch (event.type) {
    case "restore":
      if (state.status !== "booting") return state;

      return event.session
        ? { status: "authenticated", epoch: state.epoch, session: event.session }
        : { status: "anonymous", epoch: state.epoch };

    case "sign-in-started":
      if (state.status === "booting" || state.status === "pkce-pending") return state;

      return pkcePending(state);

    case "callback-started":
      if (state.status === "booting" || state.status === "pkce-pending") return state;

      return pkcePending(state);

    case "callback-succeeded":
      return { status: "authenticated", epoch: state.epoch + 1, session: event.session };

    case "callback-failed":
      return {
        status: "rejected",
        epoch: state.epoch,
        session: sessionOf(state),
        message: event.message,
      };

    case "refresh-started":
      if (state.epoch !== event.epoch) return state;

      if (state.status !== "authenticated" && state.status !== "expired") return state;

      return { status: "refreshing", epoch: state.epoch, session: state.session };

    case "refresh-succeeded":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      return { status: "authenticated", epoch: state.epoch, session: event.session };

    case "refresh-rejected":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      return { status: "rejected", epoch: state.epoch, session: null, message: null };

    case "refresh-unavailable":
      if (!isCurrentRefresh(state, event.epoch)) return state;

      if (!event.expired) {
        return { status: "authenticated", epoch: state.epoch, session: state.session };
      }

      if (event.reason === "no_refresh_token") {
        return { status: "anonymous", epoch: state.epoch };
      }

      return { status: "expired", epoch: state.epoch, session: state.session };

    case "signed-out":
      return { status: "anonymous", epoch: state.epoch + 1 };
  }
}
