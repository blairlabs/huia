import { ConvexError } from "convex/values";
import { describe, expect, it } from "vite-plus/test";
import { settleUpload } from "@/components/ui/upload";

function file(name: string) {
  return new File(["x"], name, { type: "image/png" });
}

function rejectWithConvexError() {
  return Promise.reject(new ConvexError("Logo is too large"));
}

function rejectWithPlainError() {
  return Promise.reject(new Error("socket hang up"));
}

describe("settleUpload", () => {
  const files = [file("logo.png")];

  it("reports success", async () => {
    expect(await settleUpload(async () => {}, files)).toEqual({ kind: "idle" });
  });

  it("shows the message of an expected Convex rejection", async () => {
    expect(await settleUpload(rejectWithConvexError, files)).toEqual({
      kind: "error",
      errors: ["Logo is too large"],
    });
  });

  it("hides the message of an unexpected rejection behind the fallback", async () => {
    expect(await settleUpload(rejectWithPlainError, files)).toEqual({
      kind: "error",
      errors: ["Could not confirm the upload. Check what was added, then add anything missing."],
    });
  });
});
