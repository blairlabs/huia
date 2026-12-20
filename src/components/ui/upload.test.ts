import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vite-plus/test";
import { toastManager } from "@/components/ui/toast";
import {
  initialUploadWidgetState,
  settleRemove,
  settleUpload,
  uploadWidgetReducer,
  uploadWidgetView,
} from "@/components/ui/upload";

function file(name: string) {
  return new File(["x"], name, { type: "image/png" });
}

describe("uploadWidgetReducer", () => {
  it("starts idle with nothing selected", () => {
    expect(uploadWidgetView(initialUploadWidgetState())).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: [],
    });
  });

  it("shows validation errors and no files when the selection is rejected", () => {
    const state = uploadWidgetReducer(initialUploadWidgetState(), {
      type: "files-selected",
      files: [],
      errors: ["logo.png must be PNG."],
    });

    expect(uploadWidgetView(state)).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: ["logo.png must be PNG."],
    });
  });

  it("keeps the preview available while uploading then clears it on success", () => {
    const selected = file("logo.png");

    const chosen = uploadWidgetReducer(initialUploadWidgetState(), {
      type: "files-selected",
      files: [selected],
      errors: [],
    });

    const uploading = uploadWidgetReducer(chosen, { type: "upload-started" });

    expect(uploadWidgetView(uploading)).toEqual({
      selectedFiles: [selected],
      uploading: true,
      errors: [],
    });
    expect(uploadWidgetView(uploadWidgetReducer(uploading, { type: "upload-succeeded" }))).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: [],
    });
  });

  it("reports an upload failure and clears the selection", () => {
    const chosen = uploadWidgetReducer(initialUploadWidgetState(), {
      type: "files-selected",
      files: [file("logo.png")],
      errors: [],
    });

    const uploading = uploadWidgetReducer(chosen, { type: "upload-started" });

    const failed = uploadWidgetReducer(uploading, {
      type: "upload-failed",
      message:
        "Could not confirm the upload. Check which files were added, then choose only the ones that weren't.",
    });

    expect(uploadWidgetView(failed)).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: [
        "Could not confirm the upload. Check which files were added, then choose only the ones that weren't.",
      ],
    });
  });

  it("resets back to idle", () => {
    const chosen = uploadWidgetReducer(initialUploadWidgetState(), {
      type: "files-selected",
      files: [file("logo.png")],
      errors: [],
    });

    expect(uploadWidgetReducer(chosen, { type: "reset-requested" })).toEqual({ kind: "idle" });
  });

  it("ignores an empty selection with no validation errors", () => {
    const error = uploadWidgetReducer(initialUploadWidgetState(), {
      type: "files-selected",
      files: [],
      errors: ["Choose one file only."],
    });

    const cleared = uploadWidgetReducer(error, {
      type: "files-selected",
      files: [],
      errors: [],
    });

    expect(cleared).toEqual({ kind: "idle" });
  });
});

describe("closed unions", () => {
  it("treats an event outside the union as a defect", () => {
    expect(() =>
      uploadWidgetReducer(
        initialUploadWidgetState(),
        // @ts-expect-error -- Simulate a runtime event outside the closed union.
        { type: "unknown" },
      ),
    ).toThrow("Unhandled union case");
  });

  it("treats a state outside the union as a defect", () => {
    expect(() =>
      uploadWidgetView(
        // @ts-expect-error -- Simulate a runtime state outside the closed union.
        { kind: "unknown" },
      ),
    ).toThrow("Unhandled union case");
  });
});

function rejectWithConvexError() {
  return Promise.reject(new ConvexError("Logo is too large"));
}

function rejectWithPlainError() {
  return Promise.reject(new Error("socket hang up"));
}

describe("settleUpload", () => {
  const files = [file("logo.png")];

  it("reports success", async () => {
    expect(await settleUpload(async () => {}, files)).toEqual({ type: "upload-succeeded" });
  });

  it("shows the message of an expected Convex rejection", async () => {
    expect(await settleUpload(rejectWithConvexError, files)).toEqual({
      type: "upload-failed",
      message: "Logo is too large",
    });
  });

  it("hides the message of an unexpected rejection behind the fallback", async () => {
    expect(await settleUpload(rejectWithPlainError, files)).toEqual({
      type: "upload-failed",
      message:
        "Could not confirm the upload. Check which files were added, then choose only the ones that weren't.",
    });
  });
});

describe("settleRemove", () => {
  it("turns a rejected remove into one error toast instead of an unhandled rejection", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

    try {
      await settleRemove(() => Promise.reject(new Error("socket hang up")));

      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith({ title: "Remove failed", type: "error" });
    } finally {
      add.mockRestore();
    }
  });

  it("shows the message of an expected Convex rejection", async () => {
    const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

    try {
      await settleRemove(() => Promise.reject(new ConvexError("Image is in use")));

      expect(add).toHaveBeenCalledWith({ title: "Image is in use", type: "error" });
    } finally {
      add.mockRestore();
    }
  });
});
