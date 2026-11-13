import { describe, expect, it } from "vitest";
import {
  applyCampaignEvent,
  campaignStatusForState,
  campaignTransition,
  deriveCampaignState,
  type CampaignState,
} from "./campaignState";

const scheduled: CampaignState = { kind: "scheduled" };
const sending: CampaignState = { kind: "sending", dispatchStarted: false };
const dispatching: CampaignState = { kind: "sending", dispatchStarted: true };
const sent: CampaignState = { kind: "sent" };
const canceled: CampaignState = { kind: "canceled" };

describe("campaignTransition", () => {
  it("starts a campaign by scheduling it or sending it now", () => {
    expect(campaignTransition(null, "schedule")).toEqual({
      outcome: "applied",
      state: scheduled,
    });
    expect(campaignTransition(null, "send-now")).toEqual({
      outcome: "applied",
      state: sending,
    });
  });

  it("moves a scheduled campaign to sending, canceled or dispatching", () => {
    expect(campaignTransition(scheduled, "send-now")).toEqual({
      outcome: "applied",
      state: sending,
    });
    expect(campaignTransition(scheduled, "cancel")).toEqual({
      outcome: "applied",
      state: canceled,
    });
    expect(campaignTransition(scheduled, "dispatch-started")).toEqual({
      outcome: "applied",
      state: dispatching,
    });
  });

  it("starts dispatch exactly once", () => {
    expect(campaignTransition(sending, "dispatch-started")).toEqual({
      outcome: "applied",
      state: dispatching,
    });
    expect(campaignTransition(dispatching, "dispatch-started")).toEqual({
      outcome: "ignored",
      state: dispatching,
    });
  });

  it("finishes a batch without changing state and then marks the campaign sent", () => {
    expect(campaignTransition(dispatching, "batch-finished")).toEqual({
      outcome: "applied",
      state: dispatching,
    });
    expect(campaignTransition(dispatching, "sent")).toEqual({
      outcome: "applied",
      state: sent,
    });
  });

  it("rejects send-now and cancel from every state except scheduled", () => {
    for (const state of [sending, dispatching, sent, canceled]) {
      expect(campaignTransition(state, "send-now")).toMatchObject({ outcome: "rejected" });
      expect(campaignTransition(state, "cancel")).toMatchObject({ outcome: "rejected" });
    }
  });

  it("rejects scheduling an existing campaign", () => {
    for (const state of [scheduled, sending, dispatching, sent, canceled]) {
      expect(campaignTransition(state, "schedule")).toMatchObject({ outcome: "rejected" });
    }
  });

  it("ignores a late dispatch and rejects later batch or sent events", () => {
    for (const state of [sent, canceled]) {
      expect(campaignTransition(state, "dispatch-started")).toEqual({
        outcome: "ignored",
        state,
      });
      expect(campaignTransition(state, "batch-finished")).toMatchObject({ outcome: "rejected" });
      expect(campaignTransition(state, "sent")).toMatchObject({ outcome: "rejected" });
    }
  });

  it("rejects batch and sent events before dispatch", () => {
    for (const state of [scheduled, sending]) {
      expect(campaignTransition(state, "sent")).toMatchObject({ outcome: "rejected" });
      expect(campaignTransition(state, "batch-finished")).toMatchObject({ outcome: "rejected" });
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
});

describe("applyCampaignEvent", () => {
  it("throws the transition message for a command the state rejects", () => {
    expect(() => applyCampaignEvent(sent, "cancel")).toThrow(
      "Only scheduled emails can be cancelled",
    );
    expect(() => applyCampaignEvent(dispatching, "send-now")).toThrow(
      "Only scheduled emails can be sent now",
    );
  });

  it("throws when a duplicate dispatch event is applied as a command", () => {
    expect(() => applyCampaignEvent(dispatching, "dispatch-started")).toThrow(
      "This email cannot make that change",
    );
  });

  it("maps every state to its stored status", () => {
    expect(campaignStatusForState(scheduled)).toBe("scheduled");
    expect(campaignStatusForState(sending)).toBe("sending");
    expect(campaignStatusForState(dispatching)).toBe("sending");
    expect(campaignStatusForState(sent)).toBe("sent");
    expect(campaignStatusForState(canceled)).toBe("canceled");
  });
});
