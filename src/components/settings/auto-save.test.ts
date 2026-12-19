import { describe, expect, it, vi } from "vite-plus/test";
import { initialSaveState, runSave, saveReducer } from "@/components/settings/auto-save-state";
import { toastManager } from "@/components/ui/toast";

describe("saveReducer", () => {
  it("shows a save in flight", () => {
    expect(saveReducer(initialSaveState(), { type: "save-started" })).toEqual({
      kind: "saving",
      pending: 1,
      failed: false,
    });
  });

  it("shows saved once a lone save succeeds", () => {
    const saving = saveReducer(initialSaveState(), { type: "save-started" });

    expect(saveReducer(saving, { type: "save-succeeded" })).toEqual({ kind: "saved" });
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

  it("turns a returned callback failure into one error toast and a failed save", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

    try {
      const result = await runSave(
        () => Promise.resolve({ ok: false, message: "Could not upload" } as const),
        { errorLabel: "Fallback" },
      );

      expect(result).toEqual({ ok: false, message: "Could not upload" });
      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith({ title: "Could not upload", type: "error" });
    } finally {
      add.mockRestore();
    }
  });

  it("reports a returned failure's cause once and toasts its message once without a rejection", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");
    const report = vi.fn<(cause: unknown) => void>();
    const cause = new Error("Upload response did not include a storage id");

    try {
      const result = await runSave(
        () => Promise.resolve({ ok: false, message: "Could not upload logo", cause } as const),
        { errorLabel: "Could not upload logo" },
        report,
      );

      expect(result).toEqual({ ok: false, message: "Could not upload logo", cause });
      expect(report).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith(cause);
      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith({ title: "Could not upload logo", type: "error" });
    } finally {
      add.mockRestore();
    }
  });

  it("reports a rejection once and toasts its fallback label once", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");
    const report = vi.fn<(cause: unknown) => void>();
    const cause = new Error("Canvas 2D context unavailable");

    try {
      const result = await runSave(
        () => Promise.reject(cause),
        { errorLabel: "Could not upload icon" },
        report,
      );

      expect(result).toEqual({ ok: false, message: "Could not upload icon" });
      expect(report).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith(cause);
      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith({ title: "Could not upload icon", type: "error" });
    } finally {
      add.mockRestore();
    }
  });
});
