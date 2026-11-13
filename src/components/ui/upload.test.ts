import { describe, expect, it } from "vitest";
import { idleUploadWidgetState, uploadWidgetReducer, uploadWidgetView } from "./upload";

function file(name: string) {
  return new File(["x"], name, { type: "image/png" });
}

describe("uploadWidgetReducer", () => {
  it("starts idle with nothing selected", () => {
    expect(uploadWidgetView(idleUploadWidgetState())).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: [],
    });
  });

  it("shows validation errors and no files when the selection is rejected", () => {
    const state = uploadWidgetReducer(idleUploadWidgetState(), {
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

    const chosen = uploadWidgetReducer(idleUploadWidgetState(), {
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
    const chosen = uploadWidgetReducer(idleUploadWidgetState(), {
      type: "files-selected",
      files: [file("logo.png")],
      errors: [],
    });

    const uploading = uploadWidgetReducer(chosen, { type: "upload-started" });

    const failed = uploadWidgetReducer(uploading, {
      type: "upload-failed",
      message: "Upload failed",
    });

    expect(uploadWidgetView(failed)).toEqual({
      selectedFiles: [],
      uploading: false,
      errors: ["Upload failed"],
    });
  });

  it("resets back to idle", () => {
    const chosen = uploadWidgetReducer(idleUploadWidgetState(), {
      type: "files-selected",
      files: [file("logo.png")],
      errors: [],
    });

    expect(uploadWidgetReducer(chosen, { type: "reset" })).toEqual({ status: "idle" });
  });

  it("ignores an empty selection with no validation errors", () => {
    const error = uploadWidgetReducer(idleUploadWidgetState(), {
      type: "files-selected",
      files: [],
      errors: ["Choose one file only."],
    });

    const cleared = uploadWidgetReducer(error, {
      type: "files-selected",
      files: [],
      errors: [],
    });

    expect(cleared).toEqual({ status: "idle" });
  });
});
