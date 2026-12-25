import { describe, expect, it } from "vite-plus/test";
import { hasUnsavedChanges, shouldResetForm } from "@/hooks/use-synced-form";

describe("shouldResetForm", () => {
  it("resets an unedited form but keeps edits to the same record", () => {
    expect(shouldResetForm(true, false)).toBe(true);
    expect(shouldResetForm(false, false)).toBe(false);
  });

  it("resets after a switch to another record, even with edits", () => {
    expect(shouldResetForm(false, true)).toBe(true);
    expect(shouldResetForm(true, true)).toBe(true);
  });
});

describe("hasUnsavedChanges", () => {
  it("reports edits only", () => {
    expect(hasUnsavedChanges({ isDefaultValue: true })).toBe(false);
    expect(hasUnsavedChanges({ isDefaultValue: false })).toBe(true);
  });
});
