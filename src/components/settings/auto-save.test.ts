import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { initialSaveState, runSave, saveReducer } from "@/components/settings/auto-save-state";
import { toastManager } from "@/components/ui/toast";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("saveReducer", () => {
  it("shows a save in flight", () => {
    expect(saveReducer(initialSaveState(), { type: "save-started" })).toEqual({
      kind: "saving",
      pending: 1,
      failed: false,
    });
  });

  it("shows failed once a lone save fails", () => {
    const saving = saveReducer(initialSaveState(), { type: "save-started" });

    expect(saveReducer(saving, { type: "save-failed" })).toEqual({ kind: "failed" });
  });

  it("stays saving until the last concurrent save settles", () => {
    const first = saveReducer(initialSaveState(), { type: "save-started" });
    const both = saveReducer(first, { type: "save-started" });

    expect(both).toEqual({ kind: "saving", pending: 2, failed: false });

    const oneLeft = saveReducer(both, { type: "save-succeeded" });

    expect(oneLeft).toEqual({ kind: "saving", pending: 1, failed: false });
    expect(saveReducer(oneLeft, { type: "save-succeeded" })).toEqual({ kind: "saved" });
  });

  it("keeps a concurrent failure even when the other save succeeds", () => {
    const first = saveReducer(initialSaveState(), { type: "save-started" });
    const both = saveReducer(first, { type: "save-started" });
    const failedOnce = saveReducer(both, { type: "save-failed" });

    expect(failedOnce).toEqual({ kind: "saving", pending: 1, failed: true });
    expect(saveReducer(failedOnce, { type: "save-succeeded" })).toEqual({ kind: "failed" });
  });

  it("clears the failure when the next save succeeds", () => {
    const failed = saveReducer(saveReducer(initialSaveState(), { type: "save-started" }), {
      type: "save-failed",
    });

    const savingAgain = saveReducer(failed, { type: "save-started" });

    expect(savingAgain).toEqual({ kind: "saving", pending: 1, failed: false });
    expect(saveReducer(savingAgain, { type: "save-succeeded" })).toEqual({ kind: "saved" });
  });

  it("reports a returned failure's cause once and toasts its message, not the fallback label, once without a rejection", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");
    const report = vi.fn<(cause: unknown) => void>();
    const cause = new Error("Upload response did not include a storage id");

    const result = await runSave(
      () => Promise.resolve({ ok: false, message: "Could not upload logo", cause } as const),
      { errorLabel: "Fallback" },
      report,
    );

    expect(result).toEqual({ ok: false, message: "Could not upload logo", cause });
    expect(report).toHaveBeenCalledExactlyOnceWith(cause);
    expect(add).toHaveBeenCalledExactlyOnceWith({ title: "Could not upload logo", type: "error" });
  });

  it("reports a rejection once and toasts its fallback label once", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");
    const report = vi.fn<(cause: unknown) => void>();
    const cause = new Error("Canvas 2D context unavailable");

    const result = await runSave(
      () => Promise.reject(cause),
      { errorLabel: "Could not upload icon" },
      report,
    );

    expect(result).toEqual({ ok: false, message: "Could not upload icon" });
    expect(report).toHaveBeenCalledExactlyOnceWith(cause);
    expect(add).toHaveBeenCalledExactlyOnceWith({ title: "Could not upload icon", type: "error" });
  });
});
