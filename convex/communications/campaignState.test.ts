import { describe, expect, it } from "vitest";
import {
  campaignStatusForState,
  deriveCampaignState,
  initialCampaignState,
  transitionCampaign,
  type CampaignEvent,
  type CampaignState,
} from "./campaignState";

const NOW = 1_000;
const scheduled: CampaignState = { kind: "scheduled" };
const sending: CampaignState = { kind: "sending", dispatchStarted: false };
const dispatching: CampaignState = { kind: "sending", dispatchStarted: true };
const sent: CampaignState = { kind: "sent" };
const canceled: CampaignState = { kind: "canceled" };

const sendRequested: CampaignEvent = { type: "send-requested", now: NOW };
const cancellationRequested: CampaignEvent = { type: "cancellation-requested", now: NOW };
const dispatchStarted: CampaignEvent = { type: "dispatch-started", now: NOW };
const batchFinished: CampaignEvent = { type: "batch-finished" };
const dispatchFinished: CampaignEvent = { type: "dispatch-finished", now: NOW };

describe("initialCampaignState", () => {
  it("starts a campaign scheduled or sending", () => {
    expect(initialCampaignState(true)).toEqual(scheduled);
    expect(initialCampaignState(false)).toEqual(sending);
  });
});

describe("transitionCampaign", () => {
  it("sends a scheduled campaign now by cancelling its scheduled dispatch and starting one", () => {
    expect(transitionCampaign(scheduled, sendRequested)).toEqual({
      outcome: "applied",
      state: sending,
      fields: {
        status: "sending",
        scheduledFor: undefined,
        dispatchFunctionId: undefined,
        updatedAt: NOW,
      },
      effects: [{ type: "cancelScheduledDispatch" }, { type: "startDispatch" }],
    });
  });

  it("cancels a scheduled campaign and its scheduled dispatch", () => {
    expect(transitionCampaign(scheduled, cancellationRequested)).toEqual({
      outcome: "applied",
      state: canceled,
      fields: { status: "canceled", dispatchFunctionId: undefined, updatedAt: NOW },
      effects: [{ type: "cancelScheduledDispatch" }],
    });
  });

  it("starts dispatch exactly once", () => {
    for (const state of [scheduled, sending]) {
      expect(transitionCampaign(state, dispatchStarted)).toEqual({
        outcome: "applied",
        state: dispatching,
        fields: {
          status: "sending",
          dispatchFunctionId: undefined,
          dispatchStartedAt: NOW,
          updatedAt: NOW,
        },
        effects: [],
      });
    }

    for (const state of [dispatching, sent, canceled]) {
      expect(transitionCampaign(state, dispatchStarted)).toEqual({ outcome: "ignored", state });
    }
  });

  it("finishes a batch without changing state and then marks the campaign sent", () => {
    expect(transitionCampaign(dispatching, batchFinished)).toMatchObject({
      outcome: "applied",
      state: dispatching,
    });
    expect(transitionCampaign(dispatching, dispatchFinished)).toEqual({
      outcome: "applied",
      state: sent,
      fields: { status: "sent", sentAt: NOW, updatedAt: NOW },
      effects: [],
    });
  });

  it("rejects send-now and cancel from every state except scheduled", () => {
    for (const state of [sending, dispatching, sent, canceled]) {
      expect(transitionCampaign(state, sendRequested)).toMatchObject({
        outcome: "rejected",
        reason: "Only scheduled emails can be sent now",
      });
      expect(transitionCampaign(state, cancellationRequested)).toMatchObject({
        outcome: "rejected",
        reason: "Only scheduled emails can be cancelled",
      });
    }
  });

  it("ignores a stale batch or finish outside dispatch", () => {
    for (const state of [scheduled, sending, sent, canceled]) {
      expect(transitionCampaign(state, batchFinished)).toEqual({ outcome: "ignored", state });
      expect(transitionCampaign(state, dispatchFinished)).toEqual({ outcome: "ignored", state });
    }
  });
});

describe("deriveCampaignState", () => {
  it("derives the state and whether dispatch has started", () => {
    expect(deriveCampaignState({ status: "scheduled" })).toEqual(scheduled);
    expect(deriveCampaignState({ status: "sending" })).toEqual(sending);
    expect(deriveCampaignState({ status: "sending", dispatchStartedAt: 1 })).toEqual(dispatching);
    expect(deriveCampaignState({ status: "sent" })).toEqual(sent);
    expect(deriveCampaignState({ status: "canceled" })).toEqual(canceled);
  });

  it("maps every state to its stored status", () => {
    expect(campaignStatusForState(scheduled)).toBe("scheduled");
    expect(campaignStatusForState(sending)).toBe("sending");
    expect(campaignStatusForState(dispatching)).toBe("sending");
    expect(campaignStatusForState(sent)).toBe("sent");
    expect(campaignStatusForState(canceled)).toBe("canceled");
  });
});
