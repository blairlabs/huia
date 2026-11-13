import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { applied, ignored, rejected, type TransitionResult } from "@/shared/state-machine";

export type CampaignStatus = Doc<"emailCampaigns">["status"];

export type CampaignState =
  | { kind: "scheduled" }
  | { kind: "sending"; dispatchStarted: boolean }
  | { kind: "sent" }
  | { kind: "canceled" };

export type CampaignStateSource = Pick<Doc<"emailCampaigns">, "status" | "dispatchStartedAt">;

export type CampaignEvent =
  | { type: "send-requested"; now: number }
  | { type: "cancellation-requested"; now: number }
  | { type: "dispatch-started"; now: number }
  | { type: "batch-finished" }
  | { type: "dispatch-finished"; now: number };

export type CampaignEffect = { type: "cancelScheduledDispatch" } | { type: "startDispatch" };

export type CampaignTransition = TransitionResult<
  CampaignState,
  Partial<Doc<"emailCampaigns">>,
  CampaignEffect
>;

export function initialCampaignState(scheduled: boolean): CampaignState {
  return scheduled ? { kind: "scheduled" } : { kind: "sending", dispatchStarted: false };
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

function isDispatching(state: CampaignState): boolean {
  return state.kind === "sending" && state.dispatchStarted;
}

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
        : rejected(current, "Only scheduled emails can be sent now");
    case "cancellation-requested":
      return current.kind === "scheduled"
        ? applied(
            { kind: "canceled" },
            { status: "canceled", dispatchFunctionId: undefined, updatedAt: event.now },
            [{ type: "cancelScheduledDispatch" }],
          )
        : rejected(current, "Only scheduled emails can be cancelled");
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
      return isDispatching(current) ? applied(current, {}, []) : ignored(current);
    case "dispatch-finished":
      return isDispatching(current)
        ? applied({ kind: "sent" }, { status: "sent", sentAt: event.now, updatedAt: event.now }, [])
        : ignored(current);
  }
}

async function runCampaignEffect(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  effect: CampaignEffect,
): Promise<void> {
  switch (effect.type) {
    case "cancelScheduledDispatch":
      if (campaign.dispatchFunctionId) await ctx.scheduler.cancel(campaign.dispatchFunctionId);

      return;
    case "startDispatch":
      await ctx.scheduler.runAfter(0, internal.communications.campaignDispatch.dispatch, {
        campaignId: campaign._id,
        cursor: null,
      });
  }
}

export async function applyCampaignEvent(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  event: CampaignEvent,
): Promise<CampaignTransition> {
  const transition = transitionCampaign(deriveCampaignState(campaign), event);

  if (transition.outcome === "rejected") throw new ConvexError(transition.reason);

  if (transition.outcome === "ignored") return transition;

  const fields = transition.fields ?? {};

  if (Object.keys(fields).length > 0) await ctx.db.patch("emailCampaigns", campaign._id, fields);

  for (const effect of transition.effects ?? []) await runCampaignEffect(ctx, campaign, effect);

  return transition;
}
