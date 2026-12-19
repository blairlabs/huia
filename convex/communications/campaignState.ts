import type { Doc, Id } from "@/convex/_generated/dataModel";
import { applied, ignored, rejected } from "@/shared/state-machine";
import type { TransitionResult } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";

/** Persisted status values of an email Campaign record. */
export type CampaignStatus = Doc<"emailCampaigns">["status"];

/** Derived state-machine representation of a Campaign's lifecycle. */
export type CampaignState =
  | { kind: "scheduled" }
  | { kind: "sending"; dispatchStarted: boolean }
  | { kind: "sent" }
  | { kind: "canceled" };

/** Minimal Campaign document fields required to derive `CampaignState`. */
export type CampaignStateSource = Pick<Doc<"emailCampaigns">, "status" | "dispatchStartedAt">;

/** Domain events driving Campaign scheduling, dispatch batches, and completion. */
export type CampaignEvent =
  | { type: "send-requested"; now: number }
  | { type: "cancellation-requested"; now: number }
  | { type: "dispatch-started"; now: number }
  | {
      type: "batch-finished";
      now: number;
      batch: { deliveryIds: Id<"emailDeliveries">[]; nextCursor: string | null };
    }
  | { type: "dispatch-finished"; now: number };

/** Side effects emitted by `transitionCampaign` for the caller to run after persistence. */
export type CampaignEffect =
  | { type: "cancelScheduledDispatch" }
  | { type: "startDispatch" }
  | { type: "settleBatch"; deliveryIds: Id<"emailDeliveries">[] }
  | { type: "continueDispatch"; nextCursor: string | null };

/** Transition outcome for a Campaign state change, carrying field patches and effects. */
export type CampaignTransition = TransitionResult<
  CampaignState,
  Partial<Doc<"emailCampaigns">>,
  CampaignEffect
>;

/** Return the initial `CampaignState` (`scheduled` or `sending` before dispatch starts) when creating a Campaign. */
export function initialCampaignState(scheduled: boolean): CampaignState {
  return scheduled ? { kind: "scheduled" } : { kind: "sending", dispatchStarted: false };
}

/** Reconstruct `CampaignState` from a persisted Campaign record's status and dispatch timestamp. */
export function deriveCampaignState(campaign: CampaignStateSource): CampaignState {
  switch (campaign.status) {
    case "scheduled":
      return { kind: "scheduled" };
    case "sending":
      return { kind: "sending", dispatchStarted: campaign.dispatchStartedAt !== undefined };
    case "sent":
      return { kind: "sent" };
    case "canceled":
      return { kind: "canceled" };
    default:
      return casesHandled(campaign.status);
  }
}

function isDispatching(state: CampaignState): boolean {
  return state.kind === "sending" && state.dispatchStarted;
}

/** Purely compute the next `CampaignState`, field patch, and side effects for a `CampaignEvent`. */
export function transitionCampaign(
  current: CampaignState,
  event: CampaignEvent,
): CampaignTransition {
  switch (event.type) {
    case "send-requested":
      return current.kind === "scheduled"
        ? applied(
            { kind: "sending", dispatchStarted: false },
            {
              status: "sending",
              scheduledFor: undefined,
              dispatchFunctionId: undefined,
              updatedAt: event.now,
            },
            [{ type: "cancelScheduledDispatch" }, { type: "startDispatch" }],
          )
        : rejected(current, "Only a scheduled campaign can be sent now");
    case "cancellation-requested":
      return current.kind === "scheduled"
        ? applied(
            { kind: "canceled" },
            { status: "canceled", dispatchFunctionId: undefined, updatedAt: event.now },
            [{ type: "cancelScheduledDispatch" }],
          )
        : rejected(current, "Only a scheduled campaign can be cancelled");
    case "dispatch-started":
      return current.kind === "scheduled" ||
        (current.kind === "sending" && !current.dispatchStarted)
        ? applied(
            { kind: "sending", dispatchStarted: true },
            {
              status: "sending",
              dispatchFunctionId: undefined,
              dispatchStartedAt: event.now,
              updatedAt: event.now,
            },
            [],
          )
        : ignored(current);
    case "batch-finished":
      return isDispatching(current)
        ? applied(current, { activeBatch: undefined, updatedAt: event.now }, [
            { type: "settleBatch", deliveryIds: event.batch.deliveryIds },
            { type: "continueDispatch", nextCursor: event.batch.nextCursor },
          ])
        : ignored(current);
    case "dispatch-finished":
      return isDispatching(current)
        ? applied({ kind: "sent" }, { status: "sent", sentAt: event.now, updatedAt: event.now }, [])
        : ignored(current);
    default:
      return casesHandled(event);
  }
}
