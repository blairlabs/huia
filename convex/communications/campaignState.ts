import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";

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

export type CampaignTransition =
  | { outcome: "transition"; state: CampaignState }
  | { outcome: "ignored" }
  | { outcome: "illegal"; message: string };

function transitionTo(state: CampaignState): CampaignTransition {
  return { outcome: "transition", state };
}

function illegal(message: string): CampaignTransition {
  return { outcome: "illegal", message };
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
        return illegal("Schedule or send the email first");
    }
  }

  switch (event) {
    case "schedule":
      return illegal("This email is already scheduled");
    case "send-now":
      return current.kind === "scheduled"
        ? transitionTo({ kind: "sending", dispatchStarted: false })
        : illegal("Only scheduled emails can be sent now");
    case "cancel":
      return current.kind === "scheduled"
        ? transitionTo({ kind: "canceled" })
        : illegal("Only scheduled emails can be cancelled");
    case "dispatch-started":
      switch (current.kind) {
        case "scheduled":
          return transitionTo({ kind: "sending", dispatchStarted: true });
        case "sending":
          return current.dispatchStarted
            ? { outcome: "ignored" }
            : transitionTo({ kind: "sending", dispatchStarted: true });
        case "sent":
        case "canceled":
          return { outcome: "ignored" };
      }

    case "batch-finished":
      return current.kind === "sending" && current.dispatchStarted
        ? transitionTo(current)
        : illegal("The email is not sending");
    case "sent":
      return current.kind === "sending" && current.dispatchStarted
        ? transitionTo({ kind: "sent" })
        : illegal("The email is not sending");
  }
}

export function applyCampaignEvent(
  current: CampaignState | null,
  event: CampaignEvent,
): CampaignState {
  const transition = campaignTransition(current, event);

  switch (transition.outcome) {
    case "transition":
      return transition.state;
    case "illegal":
      throw new ConvexError(transition.message);
    case "ignored":
      throw new ConvexError("This email cannot make that change");
  }
}
