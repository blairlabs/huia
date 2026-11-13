import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { applied, ignored, rejected, type TransitionResult } from "@/shared/state-machine";

export type CampaignStatus = Doc<"emailCampaigns">["status"];

export type CampaignState =
  | { kind: "scheduled" }
  | { kind: "sending"; dispatchStarted: boolean }
  | { kind: "sent" }
  | { kind: "canceled" };

export type CampaignStateSource = Pick<Doc<"emailCampaigns">, "status" | "dispatchStartedAt">;

export type CampaignEvent =
  | "schedule"
  | "send-now"
  | "cancel"
  | "dispatch-started"
  | "batch-finished"
  | "sent";

export type CampaignTransition = TransitionResult<CampaignState | null>;

function transitionTo(state: CampaignState): CampaignTransition {
  return applied(state);
}

function illegal(state: CampaignState | null, message: string): CampaignTransition {
  return rejected(state, message);
}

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
  }
}

export function campaignStatusForState(state: CampaignState): CampaignStatus {
  return state.kind;
}

export function campaignTransition(
  current: CampaignState | null,
  event: CampaignEvent,
): CampaignTransition {
  if (current === null) {
    switch (event) {
      case "schedule":
        return transitionTo({ kind: "scheduled" });
      case "send-now":
        return transitionTo({ kind: "sending", dispatchStarted: false });
      default:
        return illegal(null, "Schedule or send the email first");
    }
  }

  switch (event) {
    case "schedule":
      return illegal(current, "This email is already scheduled");
    case "send-now":
      return current.kind === "scheduled"
        ? transitionTo({ kind: "sending", dispatchStarted: false })
        : illegal(current, "Only scheduled emails can be sent now");
    case "cancel":
      return current.kind === "scheduled"
        ? transitionTo({ kind: "canceled" })
        : illegal(current, "Only scheduled emails can be cancelled");
    case "dispatch-started":
      switch (current.kind) {
        case "scheduled":
          return transitionTo({ kind: "sending", dispatchStarted: true });
        case "sending":
          return current.dispatchStarted
            ? ignored(current)
            : transitionTo({ kind: "sending", dispatchStarted: true });
        case "sent":
        case "canceled":
          return ignored(current);
      }

    case "batch-finished":
      return current.kind === "sending" && current.dispatchStarted
        ? transitionTo(current)
        : illegal(current, "The email is not sending");
    case "sent":
      return current.kind === "sending" && current.dispatchStarted
        ? transitionTo({ kind: "sent" })
        : illegal(current, "The email is not sending");
  }
}

export function applyCampaignEvent(
  current: CampaignState | null,
  event: CampaignEvent,
): CampaignState {
  const transition = campaignTransition(current, event);

  switch (transition.outcome) {
    case "applied":
      if (transition.state === null) throw new ConvexError("This email cannot make that change");

      return transition.state;
    case "rejected":
      throw new ConvexError(transition.reason);
    case "ignored":
      throw new ConvexError("This email cannot make that change");
  }
}
