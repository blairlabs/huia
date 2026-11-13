import { describe, expect, it } from "vitest";
import { idleSaveState, saveReducer } from "./auto-save";

describe("saveReducer", () => {
  it("shows a save in flight", () => {
    expect(saveReducer(idleSaveState(), { type: "save-started" })).toEqual({
      status: "saving",
      pending: 1,
      failed: false,
    });
  });

  it("shows saved once a lone save succeeds", () => {
    const saving = saveReducer(idleSaveState(), { type: "save-started" });

    expect(saveReducer(saving, { type: "save-succeeded" })).toEqual({ status: "saved" });
  });

  it("shows failed once a lone save fails", () => {
    const saving = saveReducer(idleSaveState(), { type: "save-started" });

    expect(saveReducer(saving, { type: "save-failed" })).toEqual({ status: "failed" });
  });

  it("stays saving until the last concurrent save settles", () => {
    const first = saveReducer(idleSaveState(), { type: "save-started" });
    const both = saveReducer(first, { type: "save-started" });

    expect(both).toEqual({ status: "saving", pending: 2, failed: false });

    const oneLeft = saveReducer(both, { type: "save-succeeded" });

    expect(oneLeft).toEqual({ status: "saving", pending: 1, failed: false });
    expect(saveReducer(oneLeft, { type: "save-succeeded" })).toEqual({ status: "saved" });
  });

  it("keeps a concurrent failure even when the other save succeeds", () => {
    const first = saveReducer(idleSaveState(), { type: "save-started" });
    const both = saveReducer(first, { type: "save-started" });
    const failedOnce = saveReducer(both, { type: "save-failed" });

    expect(failedOnce).toEqual({ status: "saving", pending: 1, failed: true });
    expect(saveReducer(failedOnce, { type: "save-succeeded" })).toEqual({ status: "failed" });
  });

  it("clears the failure when the next save succeeds", () => {
    const failed = saveReducer(saveReducer(idleSaveState(), { type: "save-started" }), {
      type: "save-failed",
    });

    const savingAgain = saveReducer(failed, { type: "save-started" });

    expect(savingAgain).toEqual({ status: "saving", pending: 1, failed: false });
    expect(saveReducer(savingAgain, { type: "save-succeeded" })).toEqual({ status: "saved" });
  });
});
